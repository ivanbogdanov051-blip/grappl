// PeerJS star network: the first peer to claim the room id becomes host and relays all messages.
// If the host leaves, remaining peers race to claim the room id (host migration).
/* global Peer */

// ---- Connection helpers (make joining work on more networks) ----
// STUN lets most home networks connect directly. Phones on mobile data, school/work Wi-Fi and strict
// routers also need a TURN relay. Get a free one (20 GB/month) at https://www.metered.ca/tools/openrelay/
// then paste your app's credentials URL below, e.g.
//   'https://YOURAPP.metered.live/api/v1/turn/credentials?apiKey=YOUR_KEY'
// You can also test one without editing code by adding ?turn=<that url> to the game link.
const TURN_CREDENTIALS_URL = '';

const STUN = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

let iceServersPromise = null;
function getIceServers() {
  if (iceServersPromise) return iceServersPromise;
  iceServersPromise = (async () => {
    let url = TURN_CREDENTIALS_URL;
    try { url = new URLSearchParams(location.search).get('turn') || url; } catch (e) { /* ignore */ }
    if (!url) return STUN;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 5000);
      const res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
      clearTimeout(t);
      const turn = await res.json();
      if (Array.isArray(turn) && turn.length) return [...STUN, ...turn];
    } catch (e) { console.warn('[net] TURN credentials failed, using STUN only', e); }
    return STUN;
  })();
  return iceServersPromise;
}

const JOIN_TIMEOUT = 15000; // mobile networks can take a while to find a route

export class Net {
  constructor(handlers) {
    this.h = handlers;
    this.peer = null;
    this.conns = new Map();
    this.hostConn = null;
    this.isHost = false;
    this.id = null;
    this.ready = false;
    this.room = null;
    this.iceServers = STUN;
    this.failedJoins = 0;
  }
  async start(room) {
    this.room = room;
    this.status('Connecting…');
    this.iceServers = await getIceServers();
    this.tryHost();
  }
  status(s) { if (this.h.onStatus) this.h.onStatus(s); }
  peerOpts() { return { debug: 1, config: { iceServers: this.iceServers } }; }

  cleanup() {
    this.ready = false;
    for (const c of this.conns.values()) { try { c.close(); } catch (e) { /* ignore */ } }
    this.conns.clear();
    if (this.hostConn) { try { this.hostConn.close(); } catch (e) { /* ignore */ } }
    this.hostConn = null;
    if (this.peer) { try { this.peer.destroy(); } catch (e) { /* ignore */ } }
    this.peer = null;
  }

  tryHost() {
    this.cleanup();
    const peer = new Peer(this.room, this.peerOpts());
    this.peer = peer;
    peer.on('open', (id) => {
      if (peer !== this.peer) return;
      this.isHost = true; this.id = id; this.ready = true; this.failedJoins = 0;
      this.status('host');
      this.h.onReady(id);
    });
    peer.on('connection', (c) => this.addClient(c));
    peer.on('error', (err) => {
      if (peer !== this.peer) return;
      if (err.type === 'unavailable-id') this.joinAsClient();
      else this.fail(err);
    });
    peer.on('disconnected', () => {
      if (peer === this.peer && !peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch (e) { /* ignore */ } }, 1000);
    });
  }

  joinAsClient() {
    this.cleanup();
    this.status(this.failedJoins ? this.slowMsg() : 'Joining…');
    const peer = new Peer(this.peerOpts());
    this.peer = peer;
    peer.on('open', (id) => {
      if (peer !== this.peer) return;
      this.id = id; this.isHost = false;
      const c = peer.connect(this.room, { reliable: true });
      this.hostConn = c;
      const to = setTimeout(() => {
        if (c.open || peer !== this.peer) return;
        this.failedJoins++;
        this.status(this.slowMsg());
        this.retryLater();
      }, JOIN_TIMEOUT);
      c.on('open', () => {
        clearTimeout(to);
        if (peer !== this.peer) return;
        this.ready = true; this.failedJoins = 0;
        this.status('client');
        this.h.onReady(id);
      });
      c.on('data', (d) => this.h.onMessage(d));
      c.on('close', () => {
        if (peer !== this.peer) return;
        this.ready = false;
        this.status('Host left – reconnecting…');
        this.h.onHostLost && this.h.onHostLost();
        this.retryLater(true);
      });
      c.on('error', () => {});
    });
    peer.on('error', (err) => {
      if (peer !== this.peer) return;
      if (err.type === 'peer-unavailable') this.retryLater(true);
      else this.fail(err);
    });
  }

  slowMsg() {
    if (this.failedJoins < 2) return 'Still connecting…';
    return this.iceServers.length > STUN.length
      ? 'Can\'t reach the host – retrying…'
      : 'Can\'t reach the host (your network may block it) – retrying…';
  }

  retryLater(fast) {
    this.ready = false;
    const d = (fast ? 300 : 800) + Math.random() * 1800;
    const myPeer = this.peer;
    setTimeout(() => { if (this.peer === myPeer) this.tryHost(); }, d);
  }

  fail(err) {
    console.warn('[net]', err.type, err);
    const msg = { network: 'No connection to the game server – retrying…', 'server-error': 'Game server busy – retrying…', 'socket-error': 'No connection to the game server – retrying…', 'socket-closed': 'Lost the game server – retrying…', 'browser-incompatible': 'This browser can\'t play online – try Chrome, Edge, Firefox or Safari' };
    this.status(msg[err.type] || 'Network problem: ' + err.type + ' – retrying…');
    if (err.type !== 'browser-incompatible') this.retryLater();
  }

  addClient(c) {
    c.on('open', () => { this.conns.set(c.peer, c); });
    c.on('data', (d) => {
      this.h.onMessage(d);
      for (const [id, o] of this.conns) if (id !== c.peer && o.open) o.send(d);
    });
    c.on('close', () => {
      this.conns.delete(c.peer);
      this.h.onLeave(c.peer);
      const m = { t: 'leave', id: c.peer };
      for (const o of this.conns.values()) if (o.open) o.send(m);
    });
    c.on('error', () => {});
  }

  send(m) {
    if (!this.ready) return;
    if (this.isHost) { for (const c of this.conns.values()) if (c.open) c.send(m); }
    else if (this.hostConn && this.hostConn.open) this.hostConn.send(m);
  }
}
