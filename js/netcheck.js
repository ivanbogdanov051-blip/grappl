// Checks every message that another browser sent through the Arena room. Other browsers are never trusted:
// a message must be about the sender's own things, have the right shape and sane numbers. Returns a clean copy or null.
import { ENEMY_TYPES } from './enemytypes.js';
import { HOOK_DEF } from './upgrades.js';

const WORLD = 1e6;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const n = (v, lo = -WORLD, hi = WORLD) => typeof v === 'number' && v >= lo && v <= hi;
const id = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64 && /^[\x21-\x7e]+$/.test(v);
const vec = (v) => Array.isArray(v) && v.length === 3 && v.every((q) => n(q));
const opt = (v, lo, hi) => v === undefined || v === null || n(v, lo, hi);
const LOOKS = ['box', 'dirt', 'rock', 'log', 'ice', 'struct', 'crystal'];
const HIT = { pull: 'a', yank: 'a', swap: 'b', tp: 'b', bump: 'd', latch: null, burn: null, tether: 'a' };
const colour = (v) => n(v, 0, 0xffffff) ? v | 0 : 0x888888;

// [width, height, depth, look, colour, is a whole building]: what someone carries with the GROUND GRABBER
export function cleanHeld(h) {
  if (!Array.isArray(h) || !n(h[0], 0.05, 60) || !n(h[1], 0.05, 60) || !n(h[2], 0.05, 60)) return 0;
  return [h[0], h[1], h[2], LOOKS.includes(h[3]) ? h[3] : 'box', colour(h[4]), h[5] ? 1 : 0];
}
function parts(list) {
  if (list === undefined) return undefined;
  if (!Array.isArray(list) || !list.length || list.length > 160) return null;
  const out = [];
  for (const q of list) {
    if (!q || ![q.x, q.y, q.z].every((v) => n(v, -80, 80))) return null;
    if (q.roof) { if (!n(q.r, 0, 20) || !n(q.h, 0, 12)) return null; out.push({ roof: 1, x: q.x, y: q.y, z: q.z, r: q.r, h: q.h, color: colour(q.color) }); continue; }
    if (![q.sx, q.sy, q.sz].every((v) => n(v, 0, 30))) return null;
    out.push({ x: q.x, y: q.y, z: q.z, sx: q.sx, sy: q.sy, sz: q.sz, color: colour(q.color), surf: n(q.surf, 0, 9) ? q.surf | 0 : 0, ...(q.deco ? { deco: 1 } : {}) });
  }
  return out;
}

// world edits; they may be someone else's that get passed on to a player who joined late
export function cleanOp(op, world) {
  if (!op || typeof op !== 'object' || !id(op.id)) return null;
  const xyz = [op.x, op.y, op.z].every((v) => n(v));
  const isl = () => typeof op.I === 'string' && /^-?\d{1,4}_-?\d{1,4}(_\w{1,12})?$/.test(op.I) && (() => { const I = world.islandById(op.I); return !!I && I.kind !== 'spawn'; })();
  switch (op.o) {
    case 'place': {
      const p = parts(op.parts), max = p ? 80 : 8;
      if (!xyz || p === null || !id(op.pid) || ![op.sx, op.sy, op.sz].every((v) => n(v, 0.01, max + 12))) return null;
      return { o: 'place', id: op.id, pid: op.pid, x: op.x, y: op.y, z: op.z, sx: op.sx, sy: op.sy, sz: op.sz, look: LOOKS.includes(op.look) ? op.look : 'box', color: colour(op.color), surf: n(op.surf, 0, 9) ? op.surf | 0 : 0, ...(p ? { parts: p } : {}) };
    }
    case 'unplace': return id(op.pid) ? { o: 'unplace', id: op.id, pid: op.pid, ...(op.all ? { all: 1 } : {}) } : null;
    case 'crater': return xyz && n(op.r, 0.5, 30) ? { o: 'crater', id: op.id, x: op.x, y: op.y, z: op.z, r: op.r, g: op.g ? 1 : 0 } : null;
    case 'dig': return xyz && n(op.r, 0.5, 4) && isl() ? { o: 'dig', id: op.id, I: op.I, x: op.x, y: op.y, z: op.z, r: op.r } : null;
    case 'tree': case 'rock': return Number.isInteger(op.i) && op.i >= 0 && op.i < 5000 && isl() ? { o: op.o, id: op.id, I: op.I, i: op.i } : null;
    case 'lift': return (Number.isInteger(op.st) || id(op.st)) && isl() ? { o: 'lift', id: op.id, I: op.I, st: op.st } : null;
    case 'cut': return Array.isArray(op.b) && op.b.length === 6 && op.b.every((v) => n(v)) && Array.isArray(op.c) && op.c.length === 4 && op.c.every((v) => n(v)) && isl() ? { o: 'cut', id: op.id, I: op.I, b: op.b.slice(), c: op.c.slice() } : null;
  }
  return null;
}

/* from: room id of the sender · sid: the prefix of everything the sender's game creates · game: to look up names */
export function cleanMessage(m, from, sid, game) {
  if (!m || typeof m !== 'object') return null;
  const mine = (v) => id(v) && (v.startsWith(sid + '-') || v.startsWith(sid + '#'));
  const actor = (v) => v === from || (id(v) && v.startsWith(sid + '#'));
  // names are looked up here instead of being taken from the message
  const nameOf = (v) => { if (v === game.player.id) return game.name; const r = game.remotes.get(v); return r ? r.name : v === from ? 'Player' : 'Grappler'; };
  switch (m.t) {
    case 's': {
      const p = m.p;
      if (!p || ![p.x, p.y, p.z, p.vx, p.vy, p.vz, p.yw, p.hx, p.hy, p.hz].every((v) => n(v)) || !n(p.pt, -2, 2) || !n(p.hp, -1e5, 1e4) || !n(p.mh, 1, 1e4) || !n(p.hs, 0, 4) || !n(p.hk, 0, 20)) return null;
      if (!Array.isArray(m.e) || m.e.length > 60) return null;
      const e = m.e.filter((a) => Array.isArray(a) && a.length === 14 && id(a[0]) && a[0].startsWith(sid + '#') && a.slice(1, 13).every((v) => n(v)) && typeof a[13] === 'string' && own(ENEMY_TYPES, a[13]));
      return { t: 's', e, p: { id: from, n: p.n, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, yw: p.yw, pt: p.pt, hp: p.hp, mh: p.mh, d: p.d ? 1 : 0, hs: p.hs | 0, hx: p.hx, hy: p.hy, hz: p.hz, hk: p.hk | 0,
        c: n(p.c, 0, Number.MAX_SAFE_INTEGER) ? p.c : 0, gm: n(p.gm, 0, Number.MAX_SAFE_INTEGER) ? p.gm : 0, ho: Array.isArray(p.ho) ? p.ho.filter((k) => typeof k === 'string' && own(HOOK_DEF, k)).slice(0, 20) : [], gr: cleanHeld(p.gr) } };
    }
    case 'hook': return [m.x, m.y, m.z].every((v) => n(v)) && n(m.st, 0, 4) && n(m.hk, 0, 20) ? { t: 'hook', id: from, st: m.st | 0, hk: m.hk | 0, x: m.x, y: m.y, z: m.z, gr: cleanHeld(m.gr) } : null;
    case 'act': return m.a === 'jump' ? { t: 'act', id: from, a: 'jump' } : null;
    case 'hit': {
      if (!id(m.target) || !actor(m.attacker) || typeof m.mode !== 'string' || !own(HIT, m.mode)) return null;
      const need = HIT[m.mode];
      if (need && !vec(m[need])) return null;
      if (m.mode === 'tether' && !n(m.L, 0.1, 500)) return null;
      if (!opt(m.dmg, 0, 2000) || !opt(m.k, 0, 20) || !opt(m.stun, 0, 10) || !opt(m.freeze, 0, 10) || !opt(m.spd, 0, 200)) return null;
      const h = { t: 'hit', target: m.target, mode: m.mode, attacker: m.attacker, aname: nameOf(m.attacker) };
      for (const k of ['dmg', 'k', 'stun', 'freeze', 'spd', 'L']) if (typeof m[k] === 'number') h[k] = m[k];
      for (const k of ['a', 'b', 'd']) if (vec(m[k])) h[k] = m[k].slice();
      for (const k of ['grab', 'big', 'parry', 'thorns']) if (m[k]) h[k] = 1;
      return h;
    }
    case 'kill': {
      if (!id(m.killer)) return null;
      const base = { t: 'kill', killer: m.killer, kname: nameOf(m.killer), vkind: m.vkind };
      if (m.vkind === 'player') return { ...base, vname: nameOf(from), reward: 50, drop: null, gems: 0 };
      // an enemy: the reward comes from our own table, not from the message
      const T = Object.values(ENEMY_TYPES).find((q) => q.name === m.vname);
      if (!T) return null;
      const drop = T.drop && m.drop && m.drop.k === T.drop ? { k: T.drop, at: vec(m.drop.at) ? m.drop.at.slice() : null } : null;
      return { ...base, vkind: 'enemy', vname: T.name, reward: T.reward, drop, gems: T.boss && n(m.gems, 0, 5) ? m.gems | 0 : 0 };
    }
    case 'bag': return mine(m.id) && [m.x, m.y, m.z].every((v) => n(v)) && Number.isSafeInteger(m.n) && m.n > 0 ? { t: 'bag', id: m.id, x: m.x, y: m.y, z: m.z, n: m.n, k: m.k === 'gem' ? 'gem' : 'coin' } : null;
    case 'bagTake': return id(m.id) ? { t: 'bagTake', id: m.id } : null;
    case 'wed': { const op = cleanOp(m.op, game.world); return op && { t: 'wed', op }; }
    case 'wlog': { if (!Array.isArray(m.ops)) return null; const ops = m.ops.slice(0, 600).map((o) => cleanOp(o, game.world)).filter(Boolean); return ops.length ? { t: 'wlog', ops } : null; }
    case 'throw': {
      const p = parts(m.parts);
      if (p === null || !mine(m.id) || !actor(m.owner) || ![m.x, m.y, m.z].every((v) => n(v)) || ![m.vx, m.vy, m.vz].every((v) => n(v, -500, 500)) || ![m.sx, m.sy, m.sz].every((v) => n(v, 0.01, 80))) return null;
      return { t: 'throw', id: m.id, x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, sx: m.sx, sy: m.sy, sz: m.sz, look: LOOKS.includes(m.look) ? m.look : 'box', color: colour(m.color), surf: n(m.surf, 0, 9) ? m.surf | 0 : 0, owner: m.owner, oname: nameOf(m.owner), ...(p ? { parts: p } : {}) };
    }
    case 'orb': return mine(m.id) && [m.x, m.y, m.z].every((v) => n(v)) && n(m.ot, 0, 10) ? { t: 'orb', id: m.id, x: m.x, y: m.y, z: m.z, ot: m.ot, ...(m.end ? { end: 1 } : {}) } : null;
    case 'gift': {
      if (!id(m.to)) return null;
      const g = { t: 'gift', to: m.to, from, fn: nameOf(from), tn: nameOf(m.to) };
      if (m.k === 'hook') return typeof m.h === 'string' && own(HOOK_DEF, m.h) ? { ...g, k: 'hook', h: m.h } : null;
      return (m.k === 'coin' || m.k === 'gem') && Number.isSafeInteger(m.n) && m.n > 0 ? { ...g, k: m.k, n: m.n } : null;
    }
    case 'bye': return { t: 'bye' };
  }
  return null;
}
