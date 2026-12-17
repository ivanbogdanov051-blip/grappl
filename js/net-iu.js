// Rooms in IU Arena. Same interface as the PeerJS Net (start / send / cleanup / ready / id), but the site carries the messages.
// There is no host: everyone sends to everyone. One connection per page: leaving to the menu only goes quiet, coming back uses it again.
import { cleanMessage } from './netcheck.js';

export const iu = globalThis.IUArena || null;

const RATE = 17;           // packets per second on average (the room is sized for 20)
const BURST = 3;           // an action may go out at once even if a position was just sent
const MAX = 3900;          // bytes per packet (the room allows 4 KiB)
const PIECE = 1500;        // characters per piece of a message that is too big for one packet
const enc = new TextEncoder();
const size = (v) => enc.encode(typeof v === 'string' ? v : JSON.stringify(v)).length;

const link = { asked: false, online: false, lost: false, self: null, players: new Set(), net: null };
function listen() {
  iu.on('room', (r) => {
    if (!r || typeof r.self !== 'string' || !Array.isArray(r.players)) return;
    link.self = r.self;
    link.players = new Set(r.players.map((p) => p && p.id).filter((v) => typeof v === 'string' && v !== r.self));
    link.online = true; link.lost = false;
    if (link.net) link.net.onRoom();
  });
  iu.on('message', (m) => { if (link.net && m) link.net.receive(m.from, m.data); });
  iu.on('offline', () => {
    link.online = false; link.lost = true; link.players.clear();
    if (link.net) link.net.onOffline();
  });
}

// Packets seen so far, by the sender's session. It outlives leaving and coming back, so a repeated packet never counts twice.
const sessions = new Map(); // session -> { from, max, seen, state }
let seq = 0;

export class IuNet {
  constructor(handlers) {
    this.h = handlers;
    this.ready = false; this.id = null; this.isHost = false;
    this.received = 0;      // real actions by other players that were carried out here
    this.resync = false;
    this.state = null; this.events = []; this.bulk = [];
    this.timer = null; this.lastState = -1e9; this.soon = false;
    this.tokens = BURST; this.tokenT = performance.now(); this.pieceN = 0;
    this.parts = new Map(); this.flow = new Map(); this.known = new Set();
    this.log = null; this.logT = null;
  }
  start(session) {
    this.session = session;
    if (!iu) return;
    link.net = this;
    this.h.onStatus('Connecting…');
    if (!link.asked) { link.asked = true; listen(); iu.join(); }
    else if (link.online) this.onRoom();
    else if (link.lost) { link.lost = false; iu.join(); } // the player went online again after the connection was lost
  }
  cleanup() {
    if (this.ready) { this.events = [{ t: 'bye' }]; this.state = null; this.bulk = []; this.flush(true); }
    this.ready = false;
    clearTimeout(this.timer); clearTimeout(this.logT); this.timer = this.logT = null;
    if (link.net === this) link.net = null;
  }
  onRoom() {
    const changed = this.id !== link.self;
    for (const id of this.known) if (!link.players.has(id)) { this.known.delete(id); this.flow.delete(id); this.dropPieces(id); this.h.onLeave(id); }
    for (const id of link.players) this.known.add(id);
    this.id = link.self;
    if (!this.ready || changed) { this.ready = true; this.h.onStatus('client'); this.h.onReady(this.id); }
  }
  onOffline() {
    if (!this.ready) return;
    this.ready = false; this.resync = true;
    clearTimeout(this.timer); clearTimeout(this.logT); this.timer = this.logT = null;
    this.state = null; this.events = []; this.bulk = []; this.log = null;
    this.parts.clear(); this.flow.clear(); this.known.clear();
    this.h.onStatus('Connection lost – waiting to reconnect…');
    this.h.onHostLost();
  }

  // ---- sending: the newest position replaces the last unsent one, actions are never dropped, world history goes last
  send(m) {
    if (!this.ready) return;
    if (m.t === 's') this.state = m;
    else if (m.t === 'wlog') { this.queueLog(m.ops); return; }
    else this.push(this.events, m);
    this.plan(m.t !== 's');
  }
  push(list, m) {
    const text = JSON.stringify(m);
    if (size(text) < MAX - 200) { list.push(m); return; }
    const id = ++this.pieceN, total = Math.ceil(text.length / PIECE);
    for (let i = 0; i < total; i++) list.push({ t: '+', id, i, total, d: text.slice(i * PIECE, (i + 1) * PIECE) });
  }
  // everyone who sees a new player wants to tell them about holes and thrown blocks: one of them is enough
  queueLog(ops) {
    this.log = ops;
    if (this.logT) return;
    this.logT = setTimeout(() => {
      this.logT = null;
      if (!this.ready || !this.log) return;
      let group = [], bytes = 0;
      for (const op of this.log) {
        const b = size(op);
        if (group.length && bytes + b > 2600) { this.push(this.bulk, { t: 'wlog', ops: group }); group = []; bytes = 0; }
        group.push(op); bytes += b + 1;
      }
      if (group.length) this.push(this.bulk, { t: 'wlog', ops: group });
      this.log = null; this.resync = false;
      this.plan();
    }, 600);
  }
  sendsLogTo(newcomer) {
    if (this.resync) return true;
    let first = this.id;
    for (const id of link.players) if (id !== newcomer && id < first) first = id;
    return first === this.id;
  }
  // actions leave right after the current step; positions leave one packet in reserve for them
  plan(action) {
    if (this.soon) return;
    const t = performance.now();
    this.tokens = Math.min(BURST, this.tokens + (t - this.tokenT) * RATE / 1000); this.tokenT = t;
    const need = (action || this.events.length ? 1 : 2) - this.tokens;
    if (need <= 0) {
      clearTimeout(this.timer); this.timer = null; this.soon = true;
      queueMicrotask(() => { this.soon = false; this.flush(); });
    } else if (this.timer === null || action) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { this.timer = null; this.plan(); }, Math.ceil(need * 1000 / RATE));
    }
  }
  flush(now) {
    if (!this.ready || (!now && !this.state && !this.events.length && !this.bulk.length)) return;
    // an action travels together with where the player is
    const moved = this.events.some((m) => m.t === 'hook' || m.t === 'act');
    if (this.events.length && !this.state && !now && (moved || performance.now() - this.lastState > 150)) this.state = this.h.getState();
    const packet = { v: 1, s: this.session, n: ++seq, m: [] };
    let room = MAX - size(packet);
    if (moved && this.state) room -= size(this.events[0]) + 1; // the action must fit next to the position
    const add = (m) => { const b = size(m) + 1; if (b > room) return false; room -= b; packet.m.push(m); return true; };
    if (this.state) {
      // too many enemies for one packet: the ones furthest from the player stay out
      const st = this.state, p = st.p; this.state = null; this.lastState = performance.now();
      if (size(st) + 1 > room) st.e.sort((a, b) => Math.hypot(a[1] - p.x, a[3] - p.z) - Math.hypot(b[1] - p.x, b[3] - p.z));
      while (!add(st) && st.e.length) st.e = st.e.slice(0, -2);
    }
    if (moved) room = MAX - size(packet);
    while (this.events.length && add(this.events[0])) this.events.shift();
    if (!this.events.length && this.bulk.length && add(this.bulk[0])) this.bulk.shift();
    this.tokens--;
    if (packet.m.length) { try { iu.send(packet); } catch (e) { console.warn('[net]', e); } }
    if (this.events.length || this.bulk.length) this.plan();
  }

  // ---- receiving
  receive(from, p) {
    if (!this.ready || typeof from !== 'string' || from === this.id || !link.players.has(from)) return;
    if (!p || typeof p !== 'object' || p.v !== 1 || typeof p.s !== 'string' || !/^[a-z0-9]{1,12}$/.test(p.s) || p.s === this.session) return;
    if (!Number.isSafeInteger(p.n) || p.n < 1 || !Array.isArray(p.m) || p.m.length > 80) return;
    const t = performance.now();
    let f = this.flow.get(from);
    if (!f || t - f.t > 10000) this.flow.set(from, (f = { t, n: 0 }));
    if (++f.n > 600) return; // flooding (counted over 10 s: after a hiccup many packets can arrive at once)
    let S = sessions.get(p.s);
    if (!S) { S = { from, max: 0, seen: new Set() }; sessions.set(p.s, S); if (sessions.size > 64) sessions.delete(sessions.keys().next().value); }
    else if (S.from !== from) { if (link.players.has(S.from)) return; S.from = from; } // the same player came back under a new id
    if (p.n <= S.max - 200 || S.seen.has(p.n)) return; // a repeat
    const late = p.n < S.max;
    S.seen.add(p.n); S.max = Math.max(S.max, p.n);
    if (S.seen.size > 400) for (const k of S.seen) if (k <= S.max - 200) S.seen.delete(k);
    for (let m of p.m) {
      if (m && m.t === '+') { m = this.collect(from, m); if (!m) continue; }
      const c = cleanMessage(m, from, p.s, this.h.game);
      if (!c || (late && (c.t === 's' || c.t === 'hook'))) continue; // an old position must not replace a newer one
      if (c.t === 'bye') { this.h.onLeave(from); continue; }
      if (this.h.onMessage(c) !== false && c.t !== 's' && c.t !== 'wlog') this.received++;
    }
  }
  dropPieces(from) { for (const k of this.parts.keys()) if (k.startsWith(from + ' ')) this.parts.delete(k); }
  collect(from, q) {
    if (!Number.isInteger(q.id) || !Number.isInteger(q.total) || q.total < 2 || q.total > 40 || !Number.isInteger(q.i) || q.i < 0 || q.i >= q.total || typeof q.d !== 'string' || q.d.length > PIECE) return null;
    const key = from + ' ' + q.id;
    let P = this.parts.get(key);
    if (!P) {
      if ([...this.parts.keys()].filter((k) => k.startsWith(from + ' ')).length >= 6) this.dropPieces(from);
      this.parts.set(key, (P = { total: q.total, got: new Map() }));
    }
    if (P.total !== q.total) return null;
    P.got.set(q.i, q.d);
    if (P.got.size < P.total) return null;
    this.parts.delete(key);
    let text = '';
    for (let i = 0; i < P.total; i++) text += P.got.get(i);
    try { return JSON.parse(text); } catch (e) { return null; }
  }
}
