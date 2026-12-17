// What a save is made of (used by the IU Arena version). Personal settings and valuables are kept apart.
// Everything read from storage is checked: types, ranges and known item names.
import { UPGRADES, MAX_LEVEL, ABILITY, PASSIVE, HOOK_DEF } from './upgrades.js';
import { isCallsign } from './callsign.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
// only "is it a possible amount": there is deliberately no "too rich" limit here
const amount = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
const flags = (v, known, skip) => { const out = {}; for (const k of Object.keys(obj(v)).sort()) if (v[k] === true && has(known, k) && k !== skip) out[k] = true; return out; };
const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined);

export function cleanProgress(s) {
  s = obj(s);
  const up = {};
  for (const u of UPGRADES) { const l = obj(s.up)[u.key]; if (Number.isInteger(l) && l > 0) up[u.key] = Math.min(MAX_LEVEL, l); }
  return { coins: amount(s.coins), gems: amount(s.gems), up, abil: flags(s.abil, ABILITY), passive: flags(s.passive, PASSIVE), hooks: flags(s.hooks, HOOK_DEF, 'normal') };
}

export function cleanSettings(s) {
  s = obj(s);
  const out = {
    name: isCallsign(s.name) ? s.name : undefined,
    sens: num(s.sens, 0.2, 3), musicVol: num(s.musicVol, 0, 1),
    invertY: typeof s.invertY === 'boolean' ? s.invertY : undefined,
    quality: s.quality === 'high' || s.quality === 'low' ? s.quality : undefined,
    hookSel: typeof s.hookSel === 'string' && has(HOOK_DEF, s.hookSel) ? s.hookSel : undefined,
    hidden: flags(s.hidden, ABILITY),
  };
  for (const k in out) if (out[k] === undefined) delete out[k];
  return out;
}

export function progressLine(p) {
  const own = (o) => Object.keys(o).join(',') || '-';
  return `coins ${p.coins} | gems ${p.gems} | up ${Object.entries(p.up).map(([k, v]) => k + v).join(',') || '-'} | abil ${own(p.abil)} | passive ${own(p.passive)} | hooks ${own(p.hooks)}`;
}
