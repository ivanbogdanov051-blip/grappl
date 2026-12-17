import * as THREE from 'three';
import { integrate, launchTo, wallClimb, applyTether } from './entity.js';
import { KILL_Y, SPAWN, G, inSafeZone } from './world.js';
import { ABILITY, HOOK_DEF } from './upgrades.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;
export const HOOK = { IDLE: 0, FLYING: 1, ATTACHED: 2, LATCHED: 3, RETRACT: 4 };
// hook (shop key) -> what the flying hook does
export const HOOK_MODE = { normal: 'normal', grabber: 'grab', lightrope: 'light', boomerang: 'boom', frost: 'frost', warp: 'warp', wind: 'wind', thunder: 'thunder', magma: 'magma', vine: 'vine', magnet: 'magnet', harpoon: 'harpoon', doublegem: 'gem', zipline: 'zip', omega: 'omega' };
// DOUBLE GEM HOOK, hook 1: one of these is added to every hit
const GEM_FX = [['shock', '⚡ SHOCK'], ['stun', '💫 STUN'], ['burn', '🔥 BURN'], ['freeze', '❄️ FREEZE'], ['blast', '💥 BLAST'], ['drain', '🩸 DRAIN']];
export const MODE_HOOK = Object.fromEntries(Object.entries(HOOK_MODE).map(([k, v]) => [v, k]));
const _a = new V(), _b = new V(), _c = new V(), _f = new V();
const UP = new V(0, 1, 0);

export class Player {
  constructor(game) {
    this.game = game;
    this.id = 'me';
    this.kind = 'player';
    this.pos = new V(0, SPAWN.y + 5, 0);
    this.vel = new V();
    this.yaw = 0; this.pitch = 0;
    this.radius = 0.55; this.height = 1.45; this.eyeH = 1.22;
    this.onGround = false; this.inWater = false; this.ground = null;
    this.climbT = 0; this.hitWall = false; this.wallN = { x: 0, z: 0 }; this.wallGap = 0;
    this.hp = 100; this.dead = false; this.deadT = 0; this.lastAttacker = null;
    this.hook = { state: HOOK.IDLE, pos: new V(), dir: new V(), dist: 0, target: null, anchor: new V() };
    this.safe = true;
    this.cd = {}; this.parryT = 0; this.parried = new Set(); this.shieldT = 0; this.glideT = 0; this.superShot = 0; this.hist = []; this.histT = 0;
    this.slowT = 0; this.cloakT = 0; this.jetT = 0; this.vampT = 0; this.rageT = 0; this.snipeT = 0; this.laserT = 0;
    this.runT = 0; this.dj = false; this.angelCd = 0; this.lastGround = null; this.lgT = 0;
    this.stunT = 0; this.held = null; this.yankCd = 0; this.tether = { a: new V(), L: 0, t: 0 }; this.warpCd = 0; this.windN = 2; this.windT = 0;
    this.hook2 = { state: HOOK.IDLE, pos: new V(), dir: new V(), dist: 0 }; this.gem2Cd = 0;
    this.boostT = 0; this.zip = null;
  }
  has(k) { return !!(this.game.save.passive || {})[k]; }
  get stats() { return this.game.stats; }
  eye(out = new V()) { return out.set(this.pos.x, this.pos.y + this.eyeH, this.pos.z); }
  forward(out = new V()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  respawn() {
    const a = Math.random() * TAU, d = Math.random() * 5;
    this.pos.set(SPAWN.x + Math.cos(a) * d, this.game.world.spawnTop() + 1.5, SPAWN.z + Math.sin(a) * d);
    this.vel.set(0, 0, 0);
    this.hp = this.stats.health;
    this.braking = false;
    this.dead = false;
    this.hook.state = HOOK.IDLE;
    this.yaw = Math.random() * TAU;
    this.pitch = 0;
    this.lastAttacker = null;
    this.climbT = 0;
    this.hist.length = 0; this.superShot = 0; this.parryT = 0; this.shieldT = 0; this.glideT = 0;
    this.slowT = 0; this.cloakT = 0; this.jetT = 0; this.vampT = 0; this.rageT = 0; this.snipeT = 0; this.laserT = 0;
    this.runT = 0; this.dj = false; this.lastGround = null; this.lsUsed = false; this.blizT = 0; this.slamming = false;
    this.stunT = 0; this.tether.t = 0; this.game.grab.clearHeld(this); this.hook2.state = HOOK.IDLE;
    this.boostT = 0; this.zip = null;
    this.game.ui.hideDeath();
  }
  die(msg) {
    if (this.dead) return;
    this.dead = true;
    this.deadT = 5; this.laserT = 0;
    this.hp = 0;
    this.hook.state = HOOK.IDLE; this.hook2.state = HOOK.IDLE; this.game.grab.clearHeld(this); this.tether.t = 0; this.zip = null; this.boostT = 0;
    this.game.onLocalDeath(this, msg);
  }

  // ---- actions
  jump() { this.vel.y = 9.5; this.onGround = false; this.game.sfx.jump(); this.game.onJump(); }
  shoot() {
    if (this.dead) return;
    const g = this.game, s = this.stats, h = this.hook;
    if (this.stunT > 0) { g.ui.toast('💫 You are stunned!'); return; }
    const kind = g.hookKind();
    if (kind === 'grabber') {
      // GROUND GRABBER: first click rips a piece out, second click throws it
      if (this.held) { g.grab.throwHeld(this); g.recoil = 1.4; return; }
      if (h.state !== HOOK.IDLE) return;
    }
    if (kind === 'boomerang' && h.state === HOOK.FLYING) { h.back = true; return; } // call it back early
    if (kind === 'frost' && h.state === HOOK.FLYING && h.kind === 'frost') { this.freezeHook(); return; }
    if (kind === 'warp' && h.state === HOOK.IDLE && this.warpCd > 0) return;
    // tap again while the hook is still flying: WIND dashes you toward it, WARP teleports you to it
    if (kind === 'wind' && h.state === HOOK.FLYING && h.kind === 'wind') { this.windDash(h.pos); return; }
    if (kind === 'warp' && h.state === HOOK.FLYING && h.kind === 'warp') { this.warpTo(null, h.pos.clone()); return; }
    // ZIPLINE: click again (while it flies or once it stopped) and you ride the path it took
    if (h.kind === 'zip' && (h.state === HOOK.FLYING || h.state === HOOK.ATTACHED)) { this.startZip(); return; }
    if (this.zip) return;
    if (h.state === HOOK.IDLE) {
      const o = _a.copy(g.camera.position);
      const f = this.forward(_f);
      // the hook travels exactly along the crosshair ray (rope is drawn from the gun muzzle)
      h.pos.copy(o).addScaledVector(f, 0.4);
      h.dir.copy(f);
      h.dist = 0.4; h.target = null; h.swap = false; h.bomb = false; h.carry = null;
      h.kind = HOOK_MODE[kind] || 'normal';
      h.back = false; h.backed = false; h.hitSet = null; h.t = 0; h.leechT = 0; h.curl = Math.random() < 0.5 ? -1 : 1; h.magnetT = 0; h.pierced = null; h.homing = null;
      if (h.kind === 'wind') h.swap = true; // the Wind Hook always swap-attacks
      h.path = h.kind === 'zip' ? [h.pos.clone()] : null; h.ptT = 0; h.wall = false;
      h.super = h.kind === 'normal' && this.superShot > 0 && !this.onGround;
      h.snipe = h.kind === 'normal' && this.snipeT > 0;
      if (h.snipe) { this.snipeT = 0; h.super = false; g.sfx.parry(); }
      if (h.super) { this.superShot = 0; g.ui.toast('⚡ SUPER SHOT'); }
      h.state = HOOK.FLYING;
      g.sfx.shoot();
      g.recoil = 1;
    } else if (h.state === HOOK.ATTACHED) {
      _a.copy(this.pos); _a.y += 0.7;
      const mul = h.super ? 2 : h.kind === 'gem' ? 1.45 : h.kind === 'omega' ? 1.6 : 1; // the gem and omega hooks pull way harder
      launchTo(this, _a, h.anchor, s.pull * mul, s.climbUp * mul, true, 1.6);
      this.climbT = 1.5;
      h.state = HOOK.IDLE;
      g.sfx.zip();
    } else if (h.state === HOOK.LATCHED) {
      if (h.kind === 'light' && this.yankCd > 0) return;
      const tg = g.getEntity(h.target);
      if (tg && !tg.dead) {
        this.yankTarget(tg, 0.5);
        // LIGHTROPE: the rope stays on, now as a short leash
        if (h.kind === 'light') { h.L = 4.5; this.yankCd = 0.8; g.ui.toast('🪢 Leashed! Click to yank again · Q lets go'); return; }
      }
      h.state = HOOK.IDLE;
    }
  }
  // pull whoever is on the end of the hook right up to you
  yankTarget(tg, dmgK) {
    const g = this.game;
    _a.subVectors(this.pos, tg.pos); _a.y = 0;
    if (_a.lengthSq() < 1e-4) _a.set(0, 0, 1);
    _a.normalize();
    const pt = this.eye(_b).addScaledVector(_a, 5);
    pt.y += 1.5;
    g.deliverHit(tg.id, { mode: 'yank', dmg: Math.round(this.stats.damage * dmgK), a: pt.toArray(), attacker: this.id, aname: g.name });
    g.sfx.zip();
  }
  // DOUBLE GEM HOOK, hook 2: the other hand fires a hook that summons your yellow grapplers where it lands
  shoot2() {
    const g = this.game, h2 = this.hook2;
    if (this.dead || g.hookKind() !== 'doublegem') return false;
    if (this.stunT > 0) { g.ui.toast('💫 You are stunned!'); return false; }
    if (h2.state !== HOOK.IDLE) return false;
    if (this.gem2Cd > 0) { g.ui.toast(`👥 Hook 2 recharging (${Math.ceil(this.gem2Cd)} s)`); return false; }
    const f = this.forward(_f);
    _c.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); // your left hand
    h2.pos.copy(g.camera.position).addScaledVector(f, 0.4).addScaledVector(_c, 0.25);
    h2.dir.copy(f); h2.dist = 0; h2.state = HOOK.FLYING;
    g.sfx.shoot(); g.recoil2 = 1;
    return true;
  }
  updateHook2(dt) {
    const h2 = this.hook2, g = this.game, s = this.stats;
    if (h2.state === HOOK.FLYING) {
      const step = s.hookSpeed * 1.6 * dt;
      const wh = g.world.raycast(h2.pos, h2.dir, step);
      const wd = wh ? wh.dist : Infinity;
      const eh = g.hitTestEntities(h2.pos, h2.dir, step, this.id, false);
      if ((eh && eh.dist < wd) || wh) {
        const tg = eh && eh.dist < wd ? eh.ent : null;
        h2.pos.copy(tg ? tg.pos : wh.point);
        if (tg) h2.pos.y += 0.7 * (tg.scale || 1);
        h2.state = HOOK.RETRACT;
        if (this.safe || inSafeZone(h2.pos)) { g.ui.toast('🛡️ No summoning in the safe zone'); g.sfx.cancel(); return; }
        if (tg && !(tg.kind === 'player' && inSafeZone(tg.pos))) g.deliverHit(tg.id, { mode: 'latch', dmg: Math.round(s.damage * 0.6), attacker: this.id, aname: g.name });
        g.summonAllies(this, h2.pos.clone(), tg);
        this.gem2Cd = 5;
      } else {
        h2.pos.addScaledVector(h2.dir, step); h2.dist += step;
        if (h2.dist >= s.range * 1.2) h2.state = HOOK.RETRACT;
      }
    } else if (h2.state === HOOK.RETRACT) {
      g.muzzleWorld(_a, g.gun2);
      _b.subVectors(_a, h2.pos);
      const d = _b.length(), st = 260 * dt;
      if (d <= st) h2.state = HOOK.IDLE; else h2.pos.addScaledVector(_b, st / d);
    }
  }
  cancel() {
    const h = this.hook;
    if (this.held) { this.game.grab.dropHeld(this); return; }
    if (this.zip) { this.endZip(); return; }
    if (h.kind === 'boom' && h.state === HOOK.FLYING) { h.back = true; return; }
    if (this.snipeT > 0 && h.state === HOOK.IDLE) { this.snipeT = 0; this.game.ui.toast('🎯 Snipe cancelled'); return; }
    if (h.state === HOOK.FLYING || h.state === HOOK.ATTACHED || h.state === HOOK.LATCHED) {
      h.state = HOOK.RETRACT;
      this.game.sfx.cancel();
    }
  }

  useAbility(key) {
    const g = this.game, A = ABILITY[key];
    if (this.dead || !A) return false;
    if ((this.cd[key] || 0) > 0) return false;
    if (this.stunT > 0) { g.ui.toast('💫 You are stunned!'); return false; }
    const hk = g.hookKind();
    if ((HOOK_DEF[hk].block || []).includes(key)) {
      g.ui.toast(`${A.icon} ${A.name} only works with the Standard Hook (Tab to switch hooks)`);
      return false;
    }
    const f = this.forward(_f);
    switch (key) {
      case 'swap': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const h = this.hook;
        h.pos.copy(g.camera.position).addScaledVector(f, 0.4);
        h.dir.copy(f); h.dist = 0.4; h.target = null;
        h.state = HOOK.FLYING; h.swap = true; h.bomb = false; h.super = false; h.kind = 'normal'; h.snipe = false;
        g.sfx.shoot(); g.recoil = 1;
        break;
      }
      case 'leap':
        this.vel.y = 40; this.onGround = false; this.pos.y += 0.1; this.braking = false;
        this.superShot = 10;
        g.particles.burst(this.pos, 0xffd23a, 18, 8, 0.25);
        g.sfx.zip(); g.ui.toast('🦘 Next mid-air shot is ×2!');
        break;
      case 'dash':
        this.vel.set(f.x * 38, Math.max(f.y * 38, 0) + 5, f.z * 38);
        this.onGround = false; this.braking = false; this.pos.y += 0.05;
        g.sfx.zip(); g.shake(0.25);
        break;
      case 'shock':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        g.shockwave(this);
        break;
      case 'bomb': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const h = this.hook;
        h.pos.copy(g.camera.position).addScaledVector(f, 0.4);
        h.dir.copy(f); h.dist = 0.4; h.target = null;
        h.state = HOOK.FLYING; h.bomb = true; h.swap = false; h.super = false; h.kind = 'normal'; h.snipe = false;
        g.sfx.shoot(); g.recoil = 1;
        break;
      }
      case 'magnet': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        f.y = 0; f.normalize();
        const pt = this.eye(_b).addScaledVector(f, 3);
        let n = 0;
        const pull = (ent) => {
          if (ent.dead || ent === this || ent.pos.distanceTo(this.pos) > 35) return;
          g.deliverHit(ent.id, { mode: 'pull', dmg: 10, a: pt.toArray(), attacker: this.id, aname: g.name });
          n++;
        };
        g.enemies.forEach(pull);
        g.remotes.forEach(pull);
        _a.copy(this.pos); _a.y += 0.8;
        g.particles.burst(_a, 0xc77dff, 30, 12, 0.22);
        g.sfx.zip();
        g.ui.toast(n ? `🧲 Pulled in ${n}!` : '🧲 Nobody in range');
        break;
      }
      case 'titanslam':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        g.shockwave(this, 18, 35, 1.5);
        _a.copy(this.pos); _a.y += 0.3;
        g.particles.burst(_a, 0xff7a2a, 40, 16, 0.4);
        g.shake(0.9);
        break;
      case 'thunder': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const o = g.camera.position;
        const wh = g.world.raycast(o, f, 120);
        let pt = wh ? wh.point.clone() : o.clone().addScaledVector(f, 60);
        const eh = g.hitTestEntities(o, f, wh ? wh.dist : 120, this.id, false);
        if (eh) pt = o.clone().addScaledVector(f, eh.dist);
        g.addStrike(pt, 0.45, 7, 45, this, false, false, 4);
        break;
      }
      case 'blackhole': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const o = g.camera.position;
        const wh = g.world.raycast(o, f, 80);
        let pt = wh ? wh.point.clone() : o.clone().addScaledVector(f, 40);
        const eh = g.hitTestEntities(o, f, wh ? wh.dist : 80, this.id, false);
        if (eh) pt = o.clone().addScaledVector(f, eh.dist);
        pt.y += 2;
        g.addWell(pt, this);
        break;
      }
      case 'missiles':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        if (!g.fireMissiles(this)) { g.ui.toast('🐝 No targets within 70 m'); return false; }
        break;
      case 'fireball': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        g.fireBolt(this, f);
        break;
      }
      case 'frost': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        let n = 0;
        const fr = (ent) => {
          if (ent.dead || ent === this || ent.pos.distanceTo(this.pos) > 16) return;
          const dx = ent.pos.x - this.pos.x, dz = ent.pos.z - this.pos.z, l = Math.hypot(dx, dz) || 1;
          g.deliverHit(ent.id, { mode: 'bump', dmg: 10, k: 0.3, d: [dx / l, 0, dz / l], freeze: 3, attacker: this.id, aname: g.name });
          n++;
        };
        g.enemies.forEach(fr); g.remotes.forEach(fr);
        _a.copy(this.pos); _a.y += 0.6;
        g.particles.burst(_a, 0xbfefff, 50, 16, 0.35); g.particles.burst(_a, 0xffffff, 20, 9, 0.25);
        g.sfx.parry(); g.ui.toast(n ? `❄️ Froze ${n}!` : '❄️ Nobody in range');
        break;
      }
      case 'cloak':
        this.cloakT = 5;
        _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0xdddddd, 20, 5, 0.3);
        g.sfx.cancel(); g.ui.toast('👻 Invisible for 5 s');
        break;
      case 'chain':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        if (!g.chainLightning(this)) { g.ui.toast('🌩️ No enemy within 35 m'); return false; }
        break;
      case 'tornado': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        let n = 0;
        const tw = (ent) => {
          if (ent.dead || ent === this || ent.pos.distanceTo(this.pos) > 14) return;
          const dx = ent.pos.x - this.pos.x, dz = ent.pos.z - this.pos.z, l = Math.hypot(dx, dz) || 1;
          g.deliverHit(ent.id, { mode: 'bump', dmg: 12, k: 4.2, d: [dx / l * 0.18, 0, dz / l * 0.18], attacker: this.id, aname: g.name });
          n++;
        };
        g.enemies.forEach(tw); g.remotes.forEach(tw);
        for (let i = 0; i < 6; i++) { _a.copy(this.pos); _a.y += i * 1.5; g.particles.burst(_a, 0xd8e4ee, 12, 6 + i, 0.3); }
        g.sfx.zip(); g.shake(0.3); g.ui.toast(n ? `🌪️ Launched ${n}!` : '🌪️ Nobody in range');
        break;
      }
      case 'mine':
        if (this.safe) { g.ui.toast('🛡️ No mines in the safe zone'); return false; }
        g.placeMine(this);
        break;
      case 'timewarp':
        g.warpT = 5;
        g.sfx.parry(); g.ui.toast('⏳ Time slowed!');
        break;
      case 'jetpack':
        this.jetT = 2.5;
        if (this.onGround) { this.pos.y += 0.1; this.vel.y = 8; this.onGround = false; }
        this.braking = false;
        g.sfx.zip(); g.ui.toast('🚀 Jetpack! Look where you want to fly');
        break;
      case 'vampire':
        this.vampT = 6;
        _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0xb0002a, 22, 6, 0.25);
        g.sfx.buy(); g.ui.toast('🩸 Vampire: hits heal you');
        break;
      case 'rage':
        this.rageT = 5;
        _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0xff3a1a, 26, 8, 0.25);
        g.sfx.hurt(); g.shake(0.3); g.ui.toast('😡 RAGE: double damage!');
        break;
      case 'meteor': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const o = g.camera.position;
        const wh = g.world.raycast(o, f, 120);
        let pt = wh ? wh.point.clone() : o.clone().addScaledVector(f, 60);
        const eh = g.hitTestEntities(o, f, wh ? wh.dist : 120, this.id, false);
        if (eh) pt = o.clone().addScaledVector(f, eh.dist);
        g.meteorRain(this, pt, 7, 9, false);
        break;
      }
      case 'snipe': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        if (this.hook.state !== HOOK.IDLE) this.hook.state = HOOK.IDLE;
        // lock onto the closest enemy / player in sniping range
        const maxD = this.stats.range * 3;
        let best = null, bd = maxD;
        const test = (ent) => { if (ent.dead || ent === this) return; const d = ent.pos.distanceTo(this.pos); if (d < bd) { bd = d; best = ent; } };
        g.enemies.forEach(test); g.remotes.forEach(test);
        if (best) {
          const e = this.eye(_a), sc = best.scale || 1;
          const dx = best.pos.x - e.x, dy = best.pos.y + 0.7 * sc - e.y, dz = best.pos.z - e.z;
          this.yaw = Math.atan2(-dx, -dz); this.pitch = Math.atan2(dy, Math.hypot(dx, dz));
        }
        this.snipeT = 8;
        g.sfx.cancel();
        g.ui.toast(best ? `🎯 Locked on ${best.name} (${Math.round(bd)} m). Shoot!` : '🎯 Sniper ready (no target in range). Shoot!');
        break;
      }
      case 'barrage':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        if (!g.fireMissiles(this, { targets: 6, per: 2, maxD: 100, R: 6, DMG: 40, color: 0xff5a3a })) { g.ui.toast('🎆 No targets within 100 m'); return false; }
        g.ui.toast('🎆 MISSILE BARRAGE!'); g.shake(0.3);
        break;
      case 'laser':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        this.laserT = 3.5; this.laserTick = 0;
        g.ui.toast('🔴 DEATH LASER! Keep aiming'); g.sfx.parry();
        break;
      case 'nuke': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const o = g.camera.position;
        const wh = g.world.raycast(o, f, 160);
        let pt = wh ? wh.point.clone() : o.clone().addScaledVector(f, 90);
        const eh = g.hitTestEntities(o, f, wh ? wh.dist : 160, this.id, false);
        if (eh) pt = o.clone().addScaledVector(f, eh.dist);
        g.nuke(this, pt);
        break;
      }
      case 'spear':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        g.fireBolt(this, f, { speed: 140, R: 1.8, DMG: 55, color: 0xdfe6ee, size: 0.5 });
        break;
      case 'decoy':
        g.addDecoy(this);
        g.sfx.cancel(); g.ui.toast('🧍 Decoy placed: bots are chasing it');
        break;
      case 'anchor':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        this.slamming = true; this.slamY = this.pos.y; this.braking = false; this.glideT = 0; this.jetT = 0;
        if (this.onGround) { this.vel.set(0, 17, 0); this.onGround = false; this.pos.y += 0.1; this.slamDelay = 0.4; }
        else { this.vel.set(this.vel.x * 0.2, -55, this.vel.z * 0.2); this.slamDelay = 0; }
        g.sfx.zip();
        break;
      case 'overcharge':
        for (const k in this.cd) if (k !== 'overcharge') this.cd[k] = 0;
        _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0x6fffb0, 30, 8, 0.25);
        g.sfx.buy(); g.ui.toast('🔋 All cooldowns reset!');
        break;
      case 'blink': {
        const o = this.eye(_a);
        const wh = g.world.raycast(o, f, 20);
        const dist = wh ? Math.max(0, wh.dist - 1.2) : 20;
        if (dist < 1.5) { g.ui.toast('💫 Something is in the way'); return false; }
        _b.copy(this.pos); _b.y += 0.8; g.particles.burst(_b, 0xb48bff, 18, 6, 0.2);
        this.pos.addScaledVector(f, dist);
        const gy = g.world.groundAt(this.pos.x, this.pos.y + 1.5, this.pos.z);
        if (gy !== null && gy > this.pos.y - 0.05 && gy - this.pos.y < 2) this.pos.y = gy + 0.05;
        this.braking = false; this.hist.length = 0;
        _b.copy(this.pos); _b.y += 0.8; g.particles.burst(_b, 0xb48bff, 18, 6, 0.2);
        g.sfx.cancel();
        break;
      }
      case 'blizzard':
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        this.blizT = 4; this.blizTick = 0;
        g.sfx.parry(); g.ui.toast('🌨️ BLIZZARD!');
        break;
      case 'shadowstep': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const o = g.camera.position;
        const eh = g.hitTestEntities(o, f, 60, this.id, false);
        let tg = eh ? eh.ent : null;
        if (!tg) {
          let bd = 60;
          const t2 = (e) => { if (e.dead || e === this) return; const d = e.pos.distanceTo(this.pos); if (d < bd) { bd = d; tg = e; } };
          g.enemies.forEach(t2); g.remotes.forEach(t2);
        }
        if (!tg) { g.ui.toast('🗡️ No enemy within 60 m'); return false; }
        _b.subVectors(tg.pos, this.pos).setY(0);
        if (_b.lengthSq() < 1e-4) _b.set(0, 0, 1);
        _b.normalize();
        const back = 2.2 + (tg.scale || 1) * 0.8;
        const bx = tg.pos.x + _b.x * back, bz = tg.pos.z + _b.z * back;
        const gy = g.world.groundAt(bx, tg.pos.y + 3, bz);
        _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0x8a1030, 20, 6, 0.2);
        this.pos.set(bx, gy !== null && Math.abs(gy - tg.pos.y) < 5 ? gy + 0.05 : tg.pos.y + 0.5, bz);
        this.vel.set(0, 0, 0); this.braking = false; this.hook.state = HOOK.IDLE; this.hist.length = 0;
        this.yaw = Math.atan2(_b.x, _b.z); this.pitch = 0;
        g.deliverHit(tg.id, { mode: 'bump', dmg: 60, k: 1.6, d: [-_b.x, 0, -_b.z], attacker: this.id, aname: g.name });
        _a.copy(tg.pos); _a.y += 0.8 * (tg.scale || 1); g.particles.burst(_a, 0xff2a4a, 30, 10, 0.25);
        g.sfx.hit(); g.ui.hitMarker(); g.shake(0.4); g.ui.toast('🗡️ BACKSTAB!');
        break;
      }
      case 'boulder': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        g.boulderToss(this);
        break;
      }
      case 'cage': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const o = g.camera.position;
        const eh = g.hitTestEntities(o, f, 50, this.id, false);
        let tg = eh ? eh.ent : null;
        if (!tg) {
          let bd = 50;
          const t2 = (e) => { if (e.dead || e === this) return; const d = e.pos.distanceTo(this.pos); if (d < bd) { bd = d; tg = e; } };
          g.enemies.forEach(t2); g.remotes.forEach(t2);
        }
        if (!tg) { g.ui.toast('⛓️ No enemy within 50 m'); return false; }
        if (!g.cage(this, tg)) { g.ui.toast('⛓️ Cannot build a cage there'); return false; }
        g.ui.toast(`⛓️ ${tg.name} is locked up!`);
        break;
      }
      case 'parry':
        this.parryT = 2; this.parried.clear();
        _a.copy(this.pos); _a.y += 0.8;
        g.particles.burst(_a, 0xffd23a, 24, 7, 0.2);
        g.sfx.parry(); g.ui.toast('⚔️ PARRY!');
        break;
      case 'shield':
        this.shieldT = 4;
        _a.copy(this.pos); _a.y += 0.8;
        g.particles.burst(_a, 0x6fd3ff, 24, 6, 0.2);
        g.sfx.buy();
        break;
      case 'glide':
        this.glideT = 6;
        if (this.vel.y < 0) this.vel.y *= 0.3;
        g.sfx.jump(); g.ui.toast('🪂 Gliding!');
        break;
      case 'heal':
        if (this.hp >= this.stats.health) { g.ui.toast('💚 Already at full health'); return false; }
        this.hp = Math.min(this.stats.health, this.hp + 50);
        _a.copy(this.pos); _a.y += 0.8;
        g.particles.burst(_a, 0x4dff88, 26, 6, 0.2);
        g.sfx.coin();
        break;
      // ---- RARE SHOP abilities
      case 'boost':
        this.boostT = 10;
        _a.copy(this.pos); _a.y += 0.6;
        g.particles.burst(_a, 0xff9a2a, 30, 10, 0.3); g.particles.burst(_a, 0xffe14a, 16, 6, 0.25);
        g.sfx.zip(); g.ui.toast(this.onGround ? '🚀 SUPER BOOST! Jump: 10× speed in the air for 10 s' : '🚀 SUPER BOOST! 10× speed in the air for 10 s');
        break;
      case 'timestop': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        let n = 0;
        const fr = (ent) => {
          if (ent.dead || ent === this || ent.pos.distanceTo(this.pos) > 80) return;
          g.deliverHit(ent.id, { mode: 'burn', dmg: 30, freeze: 6, attacker: this.id, aname: g.name });
          n++;
        };
        g.enemies.forEach(fr); g.remotes.forEach(fr);
        _a.copy(this.pos); _a.y += 0.8;
        g.particles.burst(_a, 0xbfe0ff, 90, 32, 0.5); g.particles.burst(_a, 0xffffff, 40, 18, 0.4);
        g.shake(0.4); g.sfx.parry(); g.ui.toast(n ? `⏱️ TIME STOP! Froze ${n}` : '⏱️ Nobody within 80 m');
        break;
      }
      case 'orbital': {
        if (this.safe) { g.ui.toast('🛡️ No attacking from the safe zone'); return false; }
        const o = g.camera.position;
        const wh = g.world.raycast(o, f, 250);
        let pt = wh ? wh.point.clone() : o.clone().addScaledVector(f, 120);
        const eh = g.hitTestEntities(o, f, wh ? wh.dist : 250, this.id, false);
        if (eh) pt = o.clone().addScaledVector(f, eh.dist);
        g.orbitalStrike(this, pt);
        g.sfx.parry(); g.ui.toast('🛰️ ORBITAL STRIKE locking on… aim to steer the beam!');
        break;
      }
      case 'rewind': {
        if (this.hist.length < 3) return false;
        _a.copy(this.pos); _a.y += 0.7;
        g.particles.burst(_a, 0x7fd4ff, 16, 6, 0.2);
        this.pos.copy(this.hist[0]);
        this.vel.set(0, 0, 0); this.braking = false; this.climbT = 0;
        this.hist.length = 0;
        this.hook.state = HOOK.IDLE;
        _a.copy(this.pos); _a.y += 0.7;
        g.particles.burst(_a, 0x7fd4ff, 16, 6, 0.2);
        g.sfx.buy();
        break;
      }
    }
    this.cd[key] = A.cd * (this.has('quickcharge') ? 0.75 : 1) * (this.has('timelord') ? 0.5 : 1);
    return true;
  }

  applyHit(hit) {
    if (this.dead) return;
    const g = this.game;
    if (inSafeZone(this.pos)) { g.ui.toast('🛡️ Safe zone protected you'); return; }
    if (this.parryT > 0) {
      if (hit.attacker && hit.attacker !== this.id && !this.parried.has(hit.attacker)) {
        this.parried.add(hit.attacker);
        const pt = this.eye(_b);
        g.deliverHit(hit.attacker, { mode: 'yank', spd: 120, dmg: 50, parry: true, a: pt.toArray(), attacker: this.id, aname: g.name });
        g.ui.toast(`⚔️ PARRIED ${hit.aname}!`); g.sfx.parry(); g.shake(0.4);
        _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0xffd23a, 30, 12, 0.25);
      }
      return;
    }
    if (this.shieldT > 0) { if (hit.mode !== 'tether') { g.ui.toast('🛡️ Blocked!'); _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0x6fd3ff, 10, 5, 0.15); } return; }
    if (hit.grab && hit.mode === 'bump') { hit = { ...hit, stun: 0, k: Math.max(hit.k || 1, hit.big ? 4.2 : 3.4) }; g.ui.toast(`💥 ${hit.aname} SMASHED you away!`); }
    if (hit.mode === 'tether') {
      if (!Array.isArray(hit.a) || !(hit.L > 0)) return;
      if (this.tether.t <= 0) g.ui.toast(`🪢 ${hit.aname} has you on a rope! You can't get away`);
      this.tether.a.fromArray(hit.a); this.tether.L = Math.max(2, +hit.L); this.tether.t = 0.45;
      return;
    }
    this.lastAttacker = { id: hit.attacker, name: hit.aname, t: performance.now() };
    if (hit.mode === 'tp' && Array.isArray(hit.b) && hit.b.every(isFinite)) {
      // WARP HOOK: someone swapped places with you
      _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0x9b6bff, 18, 6, 0.2);
      this.pos.fromArray(hit.b); this.vel.set(0, 0, 0); this.braking = false; this.hist.length = 0; this.hook.state = HOOK.IDLE; g.grab.clearHeld(this);
      _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0x5ff2ff, 18, 6, 0.2);
      g.ui.toast(`🌀 ${hit.aname} warped you away!`);
    }
    const dmg = (hit.dmg || 0) * (this.has('ironskin') ? 0.75 : 1);
    this.hp -= dmg;
    if (dmg > 0 && this.has('thorns') && !hit.thorns && hit.attacker && hit.attacker !== this.id) {
      g.deliverHit(hit.attacker, { mode: 'burn', dmg: 10, thorns: true, attacker: this.id, aname: g.name });
    }
    this.lastHurt = g.time;
    g.hurtFlash(); g.shake(0.5); g.sfx.hurt();
    if (hit.freeze) { this.slowT = Math.max(this.slowT, hit.freeze); g.ui.toast(`❄️ Frozen by ${hit.aname}! You're slowed`); }
    if (hit.stun) { this.stunT = Math.max(this.stunT, Math.min(3, hit.stun)); g.ui.toast(`💫 STUNNED by ${hit.aname}!`); }
    if (hit.mode === 'pull' || hit.mode === 'yank') {
      _a.fromArray(hit.a);
      launchTo(this, this.pos, _a, hit.spd || (hit.mode === 'yank' ? 44 : 38), hit.mode === 'yank' ? 1 : 3, hit.mode === 'pull' || !!hit.parry);
      this.climbT = 0;
      g.ui.toast(hit.mode === 'pull' ? `🪝 Hooked by ${hit.aname}!` : `🪝 Yanked by ${hit.aname}!`);
    } else if (hit.mode === 'swap') {
      _a.fromArray(hit.b);
      launchTo(this, this.pos, _a, 45, 2, true);
      this.climbT = 0;
      g.ui.toast(`🔄 SWAPPED by ${hit.aname}! Grapple to safety!`);
    } else if (hit.mode === 'bump') {
      const k = hit.k || 1;
      this.vel.x += hit.d[0] * 15 * k; this.vel.z += hit.d[2] * 15 * k; this.vel.y = 7 + 5 * (k - 1); this.braking = false;
      this.onGround = false;
    } else if (hit.mode === 'latch') {
      g.ui.toast(`⚠️ ${hit.aname} hooked you!`);
    }
    if (this.hp <= 0 && this.has('laststand') && !this.lsUsed) {
      this.lsUsed = true; this.hp = 1; this.shieldT = 2;
      _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0xffffff, 30, 9, 0.3);
      g.ui.toast('🛡️ LAST STAND! Get out of there!'); g.sfx.parry();
    }
    if (this.hp <= 0) this.die(`Taken out by ${hit.aname}`);
  }

  // ---- per frame
  update(dt, input) {
    const g = this.game;
    if (this.dead) {
      this.deadT -= dt;
      g.ui.deathCount(Math.max(0, Math.ceil(this.deadT)));
      if (this.deadT <= 0) this.respawn();
      return;
    }
    const s = this.stats;
    const stunned = this.stunT > 0;
    if (stunned) { this.stunT -= dt; if (Math.random() < dt * 10) { _a.copy(this.pos); _a.y += 1.6; g.particles.burst(_a, 0xffe14a, 1, 2, 0.15); } }
    if (this.yankCd > 0) this.yankCd -= dt;
    if (this.warpCd > 0) this.warpCd -= dt;
    if (this.gem2Cd > 0) this.gem2Cd -= dt;
    const mx = stunned ? 0 : input.mx, my = stunned ? 0 : input.my;
    let wx = -Math.sin(this.yaw) * my + Math.cos(this.yaw) * mx;
    let wz = -Math.cos(this.yaw) * my - Math.sin(this.yaw) * mx;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const running = input.run || input.stickMag > 0.92;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.runT > 0 && wl < 0.1) this.runT = 0; // RUNNER stops as soon as you let go of the keys
    const adr = this.has('adrenaline') && this.hp < s.health * 0.3 ? 1.4 : 1;
    const maxSp = (this.runT > 0 ? Math.max(34, s.speed * 2.2) : (running ? s.speed : 7) * (this.slowT > 0 ? 0.45 : 1) * adr) * (this.held ? 0.8 : 1);
    if (this.onGround) {
      if (hs > maxSp + 1) {
        const k = Math.max(0, 1 - 3.5 * dt);
        this.vel.x *= k; this.vel.z *= k;
        this.vel.x += wx * 20 * dt; this.vel.z += wz * 20 * dt;
      } else {
        const k = Math.min(1, 14 * dt);
        this.vel.x += (wx * maxSp - this.vel.x) * k;
        this.vel.z += (wz * maxSp - this.vel.z) * k;
      }
      if (!stunned && input.consumeJump()) this.jump();
    } else {
      const air = (this.glideT > 0 ? 34 : this.has('aircontrol') ? 40 : 16) * dt;
      const nvx = this.vel.x + wx * air, nvz = this.vel.z + wz * air;
      const nhs = Math.hypot(nvx, nvz), lim = Math.max(hs, this.glideT > 0 ? 24 : maxSp);
      if (nhs > lim && nhs > 0) { this.vel.x = (nvx / nhs) * lim; this.vel.z = (nvz / nhs) * lim; }
      else { this.vel.x = nvx; this.vel.z = nvz; }
      if (this.boostT > 0 && !this.zip && wl > 0.1) {
        // SUPER BOOST: 10× your normal speed while your feet are off the ground
        const top = Math.min(130, (running ? s.speed : 7) * 10 * adr), bk = Math.min(1, 3 * dt);
        this.vel.x += (wx * top - this.vel.x) * bk; this.vel.z += (wz * top - this.vel.z) * bk;
      }
      const drag = Math.max(0, 1 - 0.04 * dt);
      this.vel.x *= drag; this.vel.z *= drag;
      if (this.inWater && input.consumeJump()) { this.vel.y = 8; g.onJump(); }
      else if (!this.inWater && (this.has('skyking') || (!this.dj && this.has('doublejump'))) && input.consumeJump()) {
        this.dj = true; this.vel.y = Math.max(this.vel.y, 0) + 10.5; this.braking = false;
        g.particles.burst(this.pos, 0xffffff, 14, 5, 0.2); g.sfx.jump(); g.onJump();
      }
    }
    this.climbT -= dt;
    for (const k in this.cd) if (this.cd[k] > 0) this.cd[k] -= dt;
    if (this.shieldT > 0) this.shieldT -= dt;
    if (this.parryT > 0) this.parryT -= dt;
    for (const k of ['slowT', 'cloakT', 'vampT', 'rageT', 'snipeT', 'boostT']) if (this[k] > 0) this[k] -= dt;
    if (this.boostT > 0 && !this.onGround && Math.random() < dt * 40) { _b.copy(this.pos); _b.y += 0.5; g.particles.burst(_b, Math.random() < 0.5 ? 0xff9a2a : 0xffe14a, 2, 3, 0.2); }
    if (this.jetT > 0) {
      this.jetT -= dt;
      const jf = this.forward(_c);
      _a.set(jf.x * 27, Math.max(jf.y * 27, 3), jf.z * 27);
      this.vel.lerp(_a, Math.min(1, 3.5 * dt));
      this.vel.y += G * dt; // cancel gravity while the jets fire
      this.braking = false;
      if (Math.random() < dt * 40) { _b.copy(this.pos); g.particles.burst(_b, Math.random() < 0.5 ? 0xffb020 : 0xff5a1a, 2, 4, 0.2); }
    }
    if (this.glideT > 0) { this.glideT -= dt; if (this.onGround && this.glideT < 5.7) this.glideT = 0; else if (this.vel.y < -3.5) this.vel.y = -3.5; }
    if (this.superShot > 0) { this.superShot -= dt; if (this.onGround && this.superShot < 9.5) this.superShot = 0; }
    this.histT -= dt;
    if (this.histT <= 0) { this.histT = 0.1; this.hist.push(this.pos.clone()); if (this.hist.length > 30) this.hist.shift(); }
    if (this.slamming && this.slamDelay > 0) { this.slamDelay -= dt; if (this.slamDelay <= 0) { this.slamY = Math.max(this.slamY, this.pos.y); this.vel.set(this.vel.x * 0.2, -55, this.vel.z * 0.2); } }
    else if (this.slamming && this.vel.y > -55) this.vel.y = -55;
    if (this.slamming) { _b.copy(this.pos); _b.y += 1; if (Math.random() < dt * 40) g.particles.burst(_b, 0xdfe6ee, 2, 2, 0.15); }
    const wasAir = !this.onGround, preSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (g.hookKind() === 'wind') {
      // WIND HOOK: low gravity, dash charges come back on the ground (and slowly in the air)
      if (!this.onGround && !(this.jetT > 0)) this.vel.y += G * 0.5 * dt;
      const maxN = this.has('tailwind') ? 3 : 2;
      if (this.onGround) this.windN = maxN;
      else if (this.windN < maxN) { this.windT += dt; if (this.windT > 1.6) { this.windT = 0; this.windN++; } }
    }
    if (this.zip) this.updateZip(dt);
    integrate(this, dt, g.world);
    if (this.tether.t > 0) { this.tether.t -= dt; applyTether(this, this.tether.a, this.tether.L, 0.8); }
    wallClimb(this, s.climbReach, s.climbSpeed);
    if (this.onGround) this.dj = false;
    if (this.slamming && (this.onGround || this.inWater) && !(this.slamDelay > 0)) {
      this.slamming = false;
      const drop = Math.max(0, this.slamY - this.pos.y);
      const dmg = Math.round(25 + Math.min(35, drop * 0.7));
      g.blast(this.pos, g.ownerOf(this), 10, dmg, true, true, 1.5);
      _b.copy(this.pos); _b.y += 0.3;
      g.particles.burst(_b, 0xdfe6ee, 40, 16, 0.35); g.particles.burst(_b, 0x6a5a4a, 26, 10, 0.45);
      g.shake(0.7); g.sfx.thunk(); g.sfx.hurt();
      this.vel.x = 0; this.vel.z = 0;
    }
    if (this.dead || this.pos.y < KILL_Y) this.slamming = false;
    if (this.runT > 0) {
      this.runT -= dt;
      if (Math.random() < dt * 30) { _b.copy(this.pos); _b.y += 0.2; g.particles.burst(_b, 0xffe08a, 2, 3, 0.2); }
    }
    // RUNNER: only after a real jump / flight (not every little hop while sprinting), with a short cooldown
    if (wasAir && this.onGround && preSpeed > 15 && this.has('runner') && this.airT > 0.45 && !(this.runCd > 0) && wl > 0.1) {
      g.ui.toast('🏃 RUNNER!'); g.sfx.zip();
      this.runT = 2; this.runCd = 3.5;
      const k = Math.max(preSpeed, 34) / (preSpeed || 1);
      this.vel.x *= k; this.vel.z *= k;
    }
    if (this.runCd > 0) this.runCd -= dt;
    this.airT = this.onGround || this.inWater ? 0 : (this.airT || 0) + dt;
    if (this.angelCd > 0) this.angelCd -= dt;
    this.lgT -= dt;
    if (this.onGround && !this.inWater && this.ground && this.lgT <= 0) { this.lgT = 0.3; (this.lastGround = this.lastGround || new V()).copy(this.pos); }
    if (this.has('angel') && this.angelCd <= 0 && this.lastGround && this.vel.y < -20 && this.pos.y < this.lastGround.y - 60) {
      this.angelCd = 60;
      _a.copy(this.pos); g.particles.burst(_a, 0xfff2b0, 20, 8, 0.3);
      this.pos.copy(this.lastGround); this.pos.y += 1.5;
      this.vel.set(0, 4, 0); this.braking = false; this.hook.state = HOOK.IDLE;
      _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0xfff2b0, 36, 9, 0.35);
      g.sfx.buy(); g.ui.toast('😇 Guardian Angel saved you!');
    }
    this.updateHook(dt);
    if (this.hook2.state !== HOOK.IDLE) this.updateHook2(dt);
    this.safe = inSafeZone(this.pos);
    if (this.hp < s.health) {
      const rg = this.has('regen');
      const calm = g.time - (this.lastHurt || -99) > (rg ? 2 : 4);
      const rate = (this.safe ? 15 : calm ? (rg ? 18 : 6) : 0) + (this.has('immortal') ? 8 : 0);
      this.hp = Math.min(s.health, this.hp + rate * dt);
    }
    const c = g.world.collectCoins(this.pos, this.has('coinmagnet') ? 12 : undefined);
    if (c) g.addCoins(c * 2, true);
    if (this.pos.y < KILL_Y) this.die('You fell into the clouds!');
  }

  // OMEGA HOOK: everything it hits explodes
  omegaBlast(at) {
    const g = this.game;
    g.blast(at.clone(), g.ownerOf(this), 6, 35, true, true, 1.3);
    g.crater(at.clone(), 2.6);
    g.particles.burst(at, 0xb07aff, 30, 13, 0.35); g.particles.burst(at, 0xffe14a, 16, 9, 0.3); g.particles.burst(at, 0x1a1a1a, 10, 6, 0.45);
    g.sfx.near('thunk', at);
    if (at.distanceTo(this.pos) < 30) g.shake(0.3);
  }

  // ZIPLINE HOMING HOOK: you steer it like a camera drone; it records its path for you to ride
  updateZipHook(dt) {
    const h = this.hook, g = this.game, s = this.stats;
    this.forward(h.dir); // it flies wherever you look
    const step = Math.min(s.hookSpeed, 160) * 0.5 * dt;
    h.t += dt;
    const wh = g.world.raycast(h.pos, h.dir, step);
    const wd = wh ? wh.dist : Infinity;
    const eh = this.safe ? null : g.hitTestEntities(h.pos, h.dir, step, this.id, false);
    if (eh && eh.dist < wd) {
      // attacks work like a normal hook hit, but the target gets pulled to you
      const tg = eh.ent;
      h.pos.copy(tg.pos); h.pos.y += 0.7 * (tg.scale || 1);
      this.yankTarget(tg, 1);
      if (this.has('burning')) g.addDot(tg.id, g.ownerOf(this), 8, 5);
      g.sfx.hit(); g.ui.hitMarker(); g.ui.toast(`🎢 Pulled ${tg.name} to you!`);
      g.particles.burst(h.pos, 0x5ff2ff, 16, 7, 0.2);
      h.state = HOOK.RETRACT; h.path = null;
      return;
    }
    if (wh) {
      h.pos.copy(wh.point); h.anchor.copy(wh.point);
      h.state = HOOK.ATTACHED; h.wall = true; h.t = 0;
      g.sfx.thunk(); g.particles.burst(h.pos, 0x5ff2ff, 12, 5, 0.2);
      g.ui.toast(g.ui.touch ? '🎢 Tap ZIP to ride the line' : '🎢 Click to ZIP along the line');
      return;
    }
    h.pos.addScaledVector(h.dir, step);
    h.dist += step; h.ptT += step;
    if (h.ptT >= 1.5 && h.path.length < 600) { h.ptT = 0; h.path.push(h.pos.clone()); }
    if (h.dist >= 380 || h.t > 7) { h.state = HOOK.ATTACHED; h.anchor.copy(h.pos); h.wall = false; h.t = 0; } // it hovers at the end of its line
  }
  startZip() {
    const h = this.hook, g = this.game;
    if (!h.path || this.dead) return;
    const path = h.path.slice();
    const end = h.pos.clone();
    if (h.wall) end.addScaledVector(h.dir, -1.2); // stop just short of the wall
    path.push(end);
    let len = 0;
    for (let i = 1; i < path.length; i++) len += path[i].distanceTo(path[i - 1]);
    this.zip = { path, i: 1, speed: 90, t: 0, maxT: len / 90 + 2, stuck: 0, last: null };
    h.state = HOOK.IDLE; h.path = null;
    this.glideT = 0; this.jetT = 0; this.slamming = false;
    g.sfx.zip(); g.ui.toast('🎢 ZIP!');
  }
  updateZip(dt) {
    const z = this.zip, g = this.game;
    z.t += dt;
    // the path was recorded at eye height; move the feet along it
    let T = null;
    while (z.i < z.path.length) {
      T = _c.copy(z.path[z.i]); T.y -= this.eyeH;
      if (T.distanceTo(this.pos) > Math.max(1.2, z.speed * dt * 1.2)) break;
      z.i++;
    }
    if (z.i >= z.path.length || z.t > z.maxT) { this.endZip(); return; }
    // something in the way: let go
    if (z.last && z.t > 0.2 && z.last.distanceTo(this.pos) < z.speed * dt * 0.2) z.stuck += dt; else z.stuck = 0;
    (z.last = z.last || new V()).copy(this.pos);
    if (z.stuck > 0.25) { this.endZip(); return; }
    _a.subVectors(T, this.pos).normalize();
    this.vel.copy(_a).multiplyScalar(z.speed);
    this.vel.y += G * dt; // cancels gravity in integrate
    this.onGround = false; this.braking = false; this.climbT = 0.5;
    if (Math.random() < dt * 50) { _b.copy(this.pos); _b.y += 0.8; g.particles.burst(_b, 0x5ff2ff, 2, 2, 0.2); }
  }
  endZip() {
    if (!this.zip) return;
    this.zip = null;
    // keep flying the same way you were going, just not quite as fast
    const sp = this.vel.length();
    if (sp > 45) this.vel.multiplyScalar(45 / sp);
    this.climbT = 1;
  }

  // BOOMERANG HOOK: curves out, comes back, slices everyone on the way and brings back coins / bags
  updateBoomerang(dt) {
    const h = this.hook, g = this.game, s = this.stats;
    h.t += dt;
    if (!h.hitSet) h.hitSet = new Set();
    if (!h.bags) h.bags = [];
    g.muzzleWorld(_a);
    if (!h.back) {
      h.dir.applyAxisAngle(UP, h.curl * 0.6 * dt).normalize();
      const step = s.hookSpeed * 0.7 * dt;
      const wh = g.world.raycast(h.pos, h.dir, step);
      if (wh) {
        h.pos.copy(wh.point).addScaledVector(h.dir, -0.3); h.back = true;
        g.particles.burst(h.pos, 0xffb070, 10, 5, 0.15); g.sfx.near('thunk', h.pos);
      } else {
        h.pos.addScaledVector(h.dir, step); h.dist += step;
        if (h.dist >= s.range * 0.55) h.back = true;
      }
    } else {
      if (!h.backed) { h.backed = true; if (this.has('razorang')) h.hitSet.clear(); } // RAZOR: hits everyone again on the way back
      // on the way back it flies through walls (it always finds you)
      _b.subVectors(_a, h.pos);
      const d = _b.length(), step = (s.hookSpeed * 0.8 + h.t * 20) * dt;
      if (d <= step + 0.6 || h.t > 8) { this.catchBoomerang(); return; }
      h.dir.copy(_b).divideScalar(d);
      h.pos.addScaledVector(h.dir, step);
    }
    if (!this.safe) {
      const test = (ent) => {
        if (!ent || ent.dead || ent === this || h.hitSet.has(ent.id)) return;
        if (ent.kind === 'player' && inSafeZone(ent.pos)) return;
        const sc = ent.scale || 1;
        _c.set(ent.pos.x, ent.pos.y + 0.7 * sc, ent.pos.z);
        if (_c.distanceTo(h.pos) > 1.4 + 0.75 * sc) return;
        h.hitSet.add(ent.id);
        const l = Math.hypot(h.dir.x, h.dir.z) || 1;
        g.deliverHit(ent.id, { mode: 'bump', dmg: Math.round(s.damage * 1.1 * (this.has('razorang') ? 1.5 : 1)), k: 0.7, d: [h.dir.x / l, 0, h.dir.z / l], attacker: this.id, aname: g.name });
        if (this.has('burning')) g.addDot(ent.id, g.ownerOf(this), 8, 5);
        g.sfx.hit(); g.ui.hitMarker(); g.particles.burst(_c, 0xff9a40, 12, 6, 0.2);
      };
      g.enemies.forEach(test); g.remotes.forEach(test);
    }
    // scoop up coins and bags
    const c = g.world.collectCoins(h.pos, 2.6);
    if (c) { h.loot = (h.loot || 0) + c; g.sfx.coin(); }
    for (const b of g.bags) if (!h.bags.includes(b) && b.pos.distanceTo(h.pos) < 3) h.bags.push(b);
    for (const b of h.bags) if (g.bags.includes(b)) b.pos.copy(h.pos).setY(h.pos.y - 0.6);
  }
  catchBoomerang() {
    const h = this.hook, g = this.game;
    h.state = HOOK.IDLE;
    if (h.loot) { g.addCoins(h.loot * 2, true); g.ui.toast(`🪃 Brought back ${h.loot * 2} coins`); h.loot = 0; }
    for (const b of h.bags || []) if (g.bags.includes(b)) b.pos.copy(this.pos);
    h.bags = []; h.hitSet = null;
    g.sfx.cancel();
  }
  // WIND HOOK: tap while the hook flies -> a wind dash toward it
  windDash(toward) {
    const g = this.game;
    if (this.windN <= 0) { g.ui.toast('🌬️ No wind dashes left: land to recharge'); return; }
    this.windN--; this.windT = 0;
    const f = toward ? _f.subVectors(toward, this.eye(_c)).normalize() : this.forward(_f);
    this.hook.state = HOOK.RETRACT;
    this.vel.set(f.x * 48, Math.max(f.y * 48, 8), f.z * 48);
    this.braking = false; this.slamming = false;
    _a.copy(this.pos); _a.y += 0.8;
    for (let i = 0; i < 3; i++) { _b.copy(_a).addScaledVector(f, -i * 1.2); g.particles.burst(_b, i ? 0xe6fff8 : 0x9ff5e0, 12, 6, 0.3); }
    g.sfx.zip(); g.shake(0.15);
    if (this.has('tailwind') && !this.safe) {
      let n = 0;
      const gust = (ent) => {
        if (!ent || ent.dead || ent === this || ent.pos.distanceTo(this.pos) > 7) return;
        const dx = ent.pos.x - this.pos.x, dz = ent.pos.z - this.pos.z, l = Math.hypot(dx, dz) || 1;
        g.deliverHit(ent.id, { mode: 'bump', dmg: 12, k: 1.6, d: [dx / l, 0, dz / l], attacker: this.id, aname: g.name }); n++;
      };
      g.enemies.forEach(gust); g.remotes.forEach(gust);
      g.particles.burst(_a, 0xffffff, 30, 12, 0.3);
      if (n) g.ui.hitMarker();
    }
  }
  // FROST HOOK: click while it flies -> an ice platform right there, and you stay hooked to it
  freezeHook() {
    const h = this.hook, g = this.game;
    if (this.safe || inSafeZone(h.pos)) { g.ui.toast('❄️ No ice in the safe zone'); return; }
    const at = h.pos.clone();
    if (!g.icePlatform(this, at)) return;
    h.anchor.copy(at); h.state = HOOK.ATTACHED;
    g.sfx.thunk();
  }
  // WARP HOOK: teleport to where it landed, or swap places with whoever it hit
  warpTo(tg, point) {
    const g = this.game, h = this.hook, s = this.stats;
    if (tg && tg.kind === 'player' && inSafeZone(tg.pos)) tg = null;
    _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0x9b6bff, 22, 7, 0.22);
    if (this.has('warpblast') && !this.safe) { g.blast(_a.clone(), g.ownerOf(this), 5, 20, true, true, 1.2); g.particles.burst(_a, 0xff8a3a, 24, 10, 0.3); g.sfx.near('thunk', _a); }
    if (tg) {
      const mine = this.pos.clone();
      const theirs = tg.pos.clone();
      if (tg.T && tg.T.boss) {
        // far too heavy to move: you land right behind it instead
        _b.subVectors(tg.pos, this.pos).setY(0);
        if (_b.lengthSq() < 1e-4) _b.set(0, 0, 1);
        _b.normalize();
        theirs.addScaledVector(_b, 2 + (tg.scale || 1) * 0.8);
        const gy = g.world.groundAt(theirs.x, tg.pos.y + 3, theirs.z);
        if (gy !== null && Math.abs(gy - tg.pos.y) < 5) theirs.y = gy;
      }
      g.deliverHit(tg.id, { mode: 'tp', b: [mine.x, mine.y + 0.1, mine.z], dmg: Math.round(s.damage * 0.5), stun: 1, attacker: this.id, aname: g.name });
      this.pos.copy(theirs); this.pos.y += 0.1;
      g.ui.hitMarker(); g.ui.toast(`🌀 Swapped places with ${tg.name}!`);
    } else {
      // step back off the surface, then find footing
      _b.copy(point).addScaledVector(h.dir, -0.9);
      const gy = g.world.groundAt(_b.x, _b.y + 1.2, _b.z);
      if (gy !== null && _b.y - gy < 1.8 && _b.y - gy > -1.2) this.pos.set(_b.x, gy + 0.05, _b.z);
      else this.pos.set(_b.x, _b.y - 0.8, _b.z);
      this.climbT = 1.2;
    }
    this.braking = false; this.hist.length = 0;
    h.state = HOOK.IDLE; this.warpCd = this.has('warpblast') ? 0.5 : 1;
    _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0x5ff2ff, 26, 8, 0.25);
    g.sfx.zip(); g.sfx.cancel();
  }

  // MAGNET HOOK: curve toward the nearest enemy / player in front of you
  magnetSteer(dt) {
    const h = this.hook, g = this.game;
    const wide = this.has('polarity');
    const cone = Math.cos(wide ? 0.75 : 0.42), maxD = this.stats.range * 1.1;
    let best = null, bs = -Infinity;
    const test = (ent) => {
      if (!ent || ent.dead || ent === this || ent.ally) return;
      if (ent.kind === 'player' && inSafeZone(ent.pos)) return;
      _b.set(ent.pos.x, ent.pos.y + 0.7 * (ent.scale || 1), ent.pos.z).sub(h.pos);
      const d = _b.length();
      if (d < 0.5 || d > maxD) return;
      const c = _b.dot(h.dir) / d;
      if (c < cone) return;
      const sc = c - d / maxD * 0.3;
      if (sc > bs) { bs = sc; best = ent; }
    };
    g.enemies.forEach(test); g.remotes.forEach(test);
    if (!best) return;
    _b.set(best.pos.x, best.pos.y + 0.7 * (best.scale || 1), best.pos.z).sub(h.pos).normalize();
    h.dir.lerp(_b, Math.min(1, (wide ? 30 : 20) * dt)).normalize();
    if (Math.random() < dt * 30) g.particles.burst(h.pos, 0xff4a4a, 1, 1, 0.2);
  }
  // HARPOON HOOK: hit everyone along this step, keep flying
  harpoonPierce(step, wd) {
    const h = this.hook, g = this.game, s = this.stats;
    if (!h.hitSet) h.hitSet = new Set();
    if (!h.pierced) h.pierced = [];
    g.segmentEntities(h.pos, h.dir, Math.min(step, wd), this.id, (ent) => {
      if (h.hitSet.has(ent.id) || ent.ally) return;
      if (ent.kind === 'player' && inSafeZone(ent.pos)) return;
      h.hitSet.add(ent.id); h.pierced.push(ent.id);
      const l = Math.hypot(h.dir.x, h.dir.z) || 1;
      g.deliverHit(ent.id, { mode: 'bump', dmg: Math.round(s.damage * 1.5), k: 0.5, d: [h.dir.x / l, 0, h.dir.z / l], attacker: this.id, aname: g.name });
      if (this.has('barbed')) g.addDot(ent.id, g.ownerOf(this), 5, 6);
      if (this.has('burning')) g.addDot(ent.id, g.ownerOf(this), 8, 5);
      _a.set(ent.pos.x, ent.pos.y + 0.7 * (ent.scale || 1), ent.pos.z);
      g.particles.burst(_a, 0xdfe6ee, 12, 7, 0.2); g.particles.burst(_a, 0xe2372f, 10, 5, 0.25);
      g.sfx.hit(); g.ui.hitMarker();
      if (h.pierced.length > 1) g.ui.toast(`🔱 PIERCED ${h.pierced.length}!`);
    });
  }
  // what the MAGMA / VINE / MAGNET / DOUBLE GEM hooks do on top of the normal latch
  latchFx(kind, ent) {
    const h = this.hook, g = this.game, s = this.stats;
    const me = g.ownerOf(this);
    if (kind === 'magma') {
      const er = this.has('eruption');
      g.addDot(ent.id, me, er ? 10 : 5, 8);
      g.particles.burst(h.pos, 0xff6a1a, 26, 8, 0.3);
      if (er) { g.blast(h.pos.clone(), me, 5, 25, true, true, 1.2); g.particles.burst(h.pos, 0xffb020, 30, 13, 0.4); g.sfx.near('thunk', h.pos); g.ui.toast(`🌋 ${ent.name} ERUPTED!`); }
      else g.ui.toast(`🔥 ${ent.name} is on fire!`);
    } else if (kind === 'vine') {
      const heal = this.has('overgrowth') ? 20 : 8;
      this.hp = Math.min(s.health, this.hp + heal);
      g.particles.burst(h.pos, 0x5ad35a, 26, 7, 0.35);
      _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0x4dff88, 10, 4, 0.2);
      g.ui.toast(`🌿 ${ent.name} is ROOTED! +${heal} HP`);
    } else if (kind === 'magnet') {
      h.magnetT = 0.12; // a moment later it yanks them in by itself
      g.particles.burst(h.pos, 0xff4a4a, 16, 6, 0.2);
    } else if (kind === 'gem') {
      const [fx, label] = GEM_FX[Math.floor(Math.random() * GEM_FX.length)];
      const at = h.pos.clone();
      if (fx === 'shock') { g.deliverHit(ent.id, { mode: 'latch', dmg: 10, stun: 0.8, attacker: this.id, aname: g.name }); g.thunderChain(this, ent, 3, 0.8); }
      else if (fx === 'stun') g.deliverHit(ent.id, { mode: 'latch', dmg: 0, stun: 2, attacker: this.id, aname: g.name });
      else if (fx === 'burn') g.addDot(ent.id, me, 8, 8);
      else if (fx === 'freeze') g.deliverHit(ent.id, { mode: 'latch', dmg: 0, freeze: 3, attacker: this.id, aname: g.name });
      else if (fx === 'blast') { g.blast(at, me, 5.5, 30, true, true, 1.3); g.particles.burst(at, 0xffb020, 30, 12, 0.4); g.sfx.near('thunk', at); }
      else if (fx === 'drain') { this.hp = Math.min(s.health, this.hp + 25); g.deliverHit(ent.id, { mode: 'burn', dmg: 15, attacker: this.id, aname: g.name }); _a.copy(this.pos); _a.y += 0.8; g.particles.burst(_a, 0xb0002a, 14, 5, 0.25); }
      g.particles.burst(at, 0x4a9bff, 30, 10, 0.3); g.particles.burst(at, 0x7af0ff, 14, 6, 0.25);
      g.shake(0.3);
      g.ui.toast(`💎 ${label}!`);
      h.fx = fx;
    }
  }

  updateHook(dt) {
    const h = this.hook, g = this.game, s = this.stats;
    const kind = h.kind || 'normal';
    if (h.state === HOOK.FLYING && kind === 'boom') { this.updateBoomerang(dt); return; }
    if (h.state === HOOK.FLYING && kind === 'zip') { this.updateZipHook(dt); return; }
    if (h.state === HOOK.ATTACHED && kind === 'zip') { h.t += dt; if (h.t > 12) { h.state = HOOK.RETRACT; h.path = null; } return; }
    if (h.state === HOOK.FLYING) {
      const mul = h.snipe ? 3 : h.super ? 2 : 1;
      const spd = { grab: 1.25, light: 1.2, frost: 1.1, warp: 1.5, wind: 1.2, thunder: 1.3, magma: 1.1, vine: 1.1, magnet: 1.15, harpoon: 2, gem: 1.8, omega: 1.6 }[kind] || 1;
      const range = kind === 'grab' ? 95 : kind === 'light' ? s.range * 1.1 : kind === 'warp' ? s.range * 1.15 : kind === 'harpoon' ? s.range * 1.4 : kind === 'gem' ? s.range * 1.3 : kind === 'omega' ? s.range * 1.5 : s.range * mul * (kind === 'normal' && this.has('hookmaster') ? 1.3 : 1);
      if (kind === 'magnet' && !this.safe) this.magnetSteer(dt);
      const step = s.hookSpeed * mul * spd * dt;
      const wh = g.world.raycast(h.pos, h.dir, step);
      const wd = wh ? wh.dist : Infinity;
      if (wh) _c.copy(wh.point);
      let eh = this.safe ? null : g.hitTestEntities(h.pos, h.dir, step, this.id, false);
      if (kind === 'harpoon') { if (!this.safe) this.harpoonPierce(step, wd); eh = null; } // it goes straight through people
      // GROUND GRABBER vs the crystals on the spawn pillars (the way to the GEM MASTER)
      const cr = kind === 'grab' ? g.superBoss.rayCrystal(h.pos, h.dir, step) : null;
      if (cr && cr.dist < wd && !(eh && eh.dist < cr.dist)) {
        h.pos.copy(cr.point); h.carry = g.superBoss.takeCrystal(cr.i, h.pos); h.state = HOOK.RETRACT;
        g.shake(0.25);
      } else if (kind === 'grab' && eh && eh.dist < wd) {
        // the claw itself whacks people: stun
        const tg = eh.ent;
        h.pos.copy(tg.pos); h.pos.y += 0.7 * (tg.scale || 1);
        const l = Math.hypot(h.dir.x, h.dir.z) || 1;
        g.deliverHit(tg.id, { mode: 'bump', dmg: 15, k: 0.6, d: [h.dir.x / l, 0, h.dir.z / l], stun: 1.5, grab: 1, attacker: this.id, aname: g.name });
        g.sfx.hit(); g.ui.hitMarker(); g.ui.toast(g.grab.msg(tg, 0));
        g.particles.burst(h.pos, 0xffe14a, 14, 6, 0.2);
        h.state = HOOK.RETRACT;
      } else if (kind === 'grab' && wh) {
        h.pos.copy(_c);
        const piece = g.grab.rip(wh, h.dir, this);
        h.state = HOOK.RETRACT;
        if (piece) { h.carry = piece; g.sfx.thunk(); g.shake(0.25); }
        else { g.sfx.cancel(); g.ui.toast(this.safe || inSafeZone(h.pos) ? '🟨 Nothing can be ripped out of the safe zone' : '🟨 That won\'t come loose'); }
      } else if (kind === 'warp' && ((eh && eh.dist < wd) || wh)) {
        this.warpTo(eh && eh.dist < wd ? eh.ent : null, _c);
      } else if (h.bomb && ((eh && eh.dist < wd) || wh)) {
        const at = eh && eh.dist < wd ? eh.ent.pos.clone().setY(eh.ent.pos.y + 0.7) : _c.clone();
        h.pos.copy(at); h.state = HOOK.RETRACT; h.bomb = false;
        g.explode(at, this);
      } else if (eh && eh.dist < wd && h.swap) {
        const tg = eh.ent;
        const mine = this.pos.clone(); mine.y += 0.5;
        const theirs = tg.pos.clone(); theirs.y += 1;
        g.deliverHit(tg.id, { mode: 'swap', dmg: 15, b: mine.toArray(), attacker: this.id, aname: g.name });
        launchTo(this, this.pos, theirs, 50, 3, true);
        this.climbT = 1;
        h.state = HOOK.RETRACT; h.swap = false;
        g.sfx.hit(); g.ui.hitMarker(); g.ui.toast('🔄 SWAPPED!');
        g.particles.burst(theirs, 0xb48bff, 16, 7, 0.2);
      } else if (eh && eh.dist < wd) {
        h.state = HOOK.LATCHED;
        h.target = eh.ent.id;
        h.pos.copy(eh.ent.pos); h.pos.y += 0.7;
        const dk = h.snipe ? 2.5 : kind === 'light' ? 0.6 : kind === 'frost' ? 0.8 : kind === 'gem' ? 2 : kind === 'omega' ? 3 : kind === 'normal' && this.has('hookmaster') ? 1.5 : 1;
        const root = kind === 'vine' ? (this.has('overgrowth') ? 4 : 2) : 0;
        g.deliverHit(eh.ent.id, { mode: 'latch', dmg: Math.round(s.damage * dk), freeze: kind === 'frost' ? (this.has('permafrost') ? 5 : 2.5) : root, stun: kind === 'thunder' ? (this.has('stormcaller') ? 1.5 : 0.6) : 0, attacker: this.id, aname: g.name });
        if (kind === 'thunder') g.thunderChain(this, eh.ent, this.has('stormcaller') ? 6 : 3, this.has('stormcaller') ? 1.5 : 0.6);
        if (kind === 'frost') { g.particles.burst(h.pos, 0xbfefff, 26, 8, 0.3); g.ui.toast(`❄️ ${eh.ent.name} is frozen!`); }
        if (kind === 'magma' || kind === 'vine' || kind === 'magnet' || kind === 'gem') this.latchFx(kind, eh.ent);
        if (kind === 'omega') this.omegaBlast(h.pos);
        if (kind === 'light') { h.L = Math.max(3, eh.ent.pos.distanceTo(this.pos) + 0.5); g.ui.toast(`🪢 ${eh.ent.name} is tied to you! Click to yank`); }
        if (h.snipe) {
          // explosive snipe
          g.blast(h.pos, g.ownerOf(this), 7, 45, true, true, 1.6);
          g.particles.burst(h.pos, 0xffb020, 34, 15, 0.4); g.particles.burst(h.pos, 0xff4a1a, 22, 11, 0.35); g.particles.burst(h.pos, 0x3a3a3a, 14, 7, 0.5);
          g.ui.toast('🎯💥 SNIPED!'); g.shake(0.5); g.sfx.near('thunk', h.pos); g.sfx.near('hurt', h.pos);
        }
        if (!h.snipe && this.has('burning')) g.addDot(eh.ent.id, g.ownerOf(this), 8, 5);
        if (h.snipe) { /* already exploded */ }
        else if (this.has('explosive')) {
          g.blast(h.pos, g.ownerOf(this), 4.5, 18, true, true, 1);
          g.particles.burst(h.pos, 0xffb020, 20, 10, 0.3); g.sfx.near('thunk', h.pos);
        }
        h.snipe = false;
        g.sfx.hit(); g.ui.hitMarker();
        g.particles.burst(h.pos, 0xffffff, 10, 6, 0.15);
      } else if (wh && h.snipe) {
        // a snipe can't grab walls: it just fizzles
        h.pos.copy(_c); h.state = HOOK.RETRACT; h.snipe = false;
        g.particles.burst(h.pos, 0x8b7b6a, 6, 3, 0.15); g.sfx.cancel(); g.ui.toast('🎯 Snipe hit a wall');
      } else if (wh && h.swap && kind !== 'wind') {
        h.pos.copy(_c); h.state = HOOK.RETRACT; h.swap = false;
      } else if (wh) {
        h.pos.copy(_c); h.anchor.copy(_c);
        h.state = HOOK.ATTACHED;
        if (kind === 'light') { _a.copy(this.pos); _a.y += 0.8; h.L = Math.max(2.5, _a.distanceTo(_c)); }
        if (kind === 'omega' && !this.safe && !inSafeZone(_c)) this.omegaBlast(_c);
        if (kind === 'magma' && !this.safe && !inSafeZone(_c)) { g.blast(_c.clone(), g.ownerOf(this), 3.5, 14, true, true, 0.5); g.particles.burst(_c, 0xff6a1a, 22, 7, 0.35); g.particles.burst(_c, 0x2a1a14, 10, 4, 0.4); }
        if (kind === 'harpoon' && h.pierced && h.pierced.length && this.has('barbed')) {
          _a.copy(_c).addScaledVector(h.dir, -1.5);
          for (const id of h.pierced) g.deliverHit(id, { mode: 'pull', dmg: 0, spd: 46, a: _a.toArray(), attacker: this.id, aname: g.name });
        }
        g.sfx.thunk();
        g.particles.burst(h.pos, 0x8b7b6a, 6, 4, 0.15);
      } else {
        h.pos.addScaledVector(h.dir, step);
        h.dist += step;
        if (h.snipe) g.particles.burst(h.pos, 0xff5050, 1, 0.5, 0.25);
        if (h.dist >= range) { h.state = HOOK.RETRACT; h.snipe = false; }
      }
    } else if (h.state === HOOK.LATCHED) {
      const tg = g.getEntity(h.target);
      if (!tg || tg.dead) h.state = HOOK.RETRACT;
      else if (kind === 'magnet' && h.magnetT > 0 && (h.magnetT -= dt) <= 0) {
        this.yankTarget(tg, this.has('polarity') ? 1 : 0.5); h.state = HOOK.IDLE;
        g.ui.toast(`🧲 Pulled in ${tg.name}!`);
      } else {
        h.pos.copy(tg.pos); h.pos.y += 0.7;
        const d = h.pos.distanceTo(this.pos);
        if (kind === 'light') {
          if (d > Math.max(s.range * 2.5, h.L + 40)) { h.state = HOOK.RETRACT; g.ui.toast('🪢 The rope snapped!'); }
          else {
            g.tetherEntity(this, tg, h.L);
            if (this.has('leechrope') && !this.safe) {
              h.leechT = (h.leechT || 0) + dt;
              if (h.leechT >= 0.5) { h.leechT = 0; g.deliverHit(tg.id, { mode: 'burn', dmg: 3, attacker: this.id, aname: g.name }); this.hp = Math.min(s.health, this.hp + 3); _c.copy(tg.pos); _c.y += 1; g.particles.burst(_c, 0xb0002a, 5, 3, 0.2); }
            }
          }
        } else if (d > s.range * 1.6) h.state = HOOK.RETRACT;
      }
    } else if (h.state === HOOK.ATTACHED && kind === 'light') {
      // hanging on a loose rope: swing
      if (applyTether(this, h.anchor, h.L, 0.8) && !this.onGround) this.climbT = Math.max(this.climbT, 0.2);
    } else if (h.state === HOOK.RETRACT) {
      g.muzzleWorld(_a);
      _b.subVectors(_a, h.pos);
      const d = _b.length(), st = (h.carry ? 120 : 240) * dt;
      if (h.carry) g.grab.carryTo(h.carry, h.pos);
      if (d <= st) { h.state = HOOK.IDLE; if (h.carry) { g.grab.hold(this, h.carry); h.carry = null; } }
      else h.pos.addScaledVector(_b, st / d);
    }
  }
}
