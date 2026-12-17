// SUPER BOSS: the GEM MASTER.
// Knock all 4 crystals off the spawn pillars with the GROUND GRABBER and throw them away (they grow back
// after a minute). Then you get hurled up onto a huge white sky arena you can't leave until you win.
// Beat the Gem Master, then the 10 Gem Monsters it bursts into: 10 000 coins + 50 gems.
// Die and it all disappears (no reward).
import * as THREE from 'three';
import { SPAWN } from './world.js';
import { Enemy } from './enemy.js';
import { HOOK } from './player.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;
export const ARENA = { x: SPAWN.x, y: SPAWN.y + 700, z: SPAWN.z, half: 55 };
const _a = new V(), _b = new V();
const CRYSTAL_BACK = 60;

export class SuperBoss {
  constructor(game) {
    this.g = game;
    this.crystals = null;
    this.state = 'idle'; // idle | launch | fight | gems | won
    this.t = 0; this.boss = null; this.gems = []; this.group = null; this.extra = [];
  }
  active() { return this.state !== 'idle'; }
  inArena(p) { return Math.abs(p.x - ARENA.x) < ARENA.half + 15 && Math.abs(p.z - ARENA.z) < ARENA.half + 15 && p.y > ARENA.y - 60 && p.y < ARENA.y + 200; }

  // ---------------- the 4 crystals on the spawn pillars
  initCrystals() {
    if (this.crystals) return this.crystals;
    const I = this.g.world.getData(0, 0).islands.find((x) => x.kind === 'spawn');
    if (!I) return null;
    this.crystals = I.deco.filter((d) => d.type === 'crystal').map((dd) => ({ dd, state: 'home', t: 0 }));
    return this.crystals;
  }
  setVisible(c, v) {
    c.dd.hidden = !v;
    if (c.dd._objs) for (const o of c.dd._objs) o.visible = v;
  }
  // does a ray hit one of the crystals? (only the Ground Grabber asks)
  rayCrystal(o, d, far) {
    const cs = this.initCrystals();
    if (!cs) return null;
    let best = null;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      if (c.state !== 'home') continue;
      const dd = c.dd, R = 1.25;
      _a.set(dd.x - o.x, dd.y - o.y, dd.z - o.z);
      const t = _a.dot(d);
      if (t < 0 || t > far + R) continue;
      const q = _a.lengthSq() - t * t;
      if (q > R * R) continue;
      const dist = Math.max(0, t - Math.sqrt(R * R - q));
      if (dist <= far && (!best || dist < best.dist)) best = { i, dist, point: o.clone().addScaledVector(d, dist) };
    }
    return best;
  }
  takeCrystal(i, at) {
    const g = this.g, c = this.crystals[i];
    c.state = 'taken';
    this.setVisible(c, false);
    const piece = { sx: 1.3, sy: 2.2, sz: 1.3, look: 'crystal', color: 0x7af0ff, surf: 0, crystal: i, mesh: null };
    piece.mesh = g.grab.makeMesh(piece, false);
    piece.mesh.position.copy(at);
    _a.set(c.dd.x, c.dd.y, c.dd.z);
    g.particles.burst(_a, 0x7af0ff, 30, 8, 0.35);
    g.sfx.near('parry', _a);
    const left = this.crystals.filter((x) => x.state === 'home').length;
    g.ui.toast(left ? `💎 Crystal ripped off! Throw it away · ${left} left` : '💎 That was the last crystal… THROW IT AWAY!');
    return piece;
  }
  crystalThrown(i) {
    const c = this.crystals && this.crystals[i];
    if (!c || c.state === 'thrown') return;
    c.state = 'thrown'; c.t = CRYSTAL_BACK;
    if (this.state === 'idle' && this.crystals.every((x) => x.state === 'thrown')) this.start();
  }

  // ---------------- the arena
  buildArena() {
    const g = this.g, A = ARENA, H = A.half;
    const grp = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xc9d2e0, roughness: 0.4, metalness: 0.1 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x8e9bb3, roughness: 0.5, metalness: 0.2 });
    const under = new THREE.MeshStandardMaterial({ color: 0xc9ced8, roughness: 0.9 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x7ad8ff, emissive: 0x1a6aff, emissiveIntensity: 1.2, roughness: 0.15 });
    const solids = [];
    const box = (x, y, z, sx, sy, sz, mat, solid = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(x, y, z); m.receiveShadow = true; m.castShadow = g.world.shadows; grp.add(m);
      if (solid) solids.push({ x, y, z, sx, sy, sz, arena: true });
      return m;
    };
    box(A.x, A.y - 3, A.z, H * 2, 6, H * 2, white);
    // rim walls + corner pillars with glowing crystals
    for (const s of [-1, 1]) {
      box(A.x + s * (H - 1), A.y + 1.5, A.z, 2, 3, H * 2, trim);
      box(A.x, A.y + 1.5, A.z + s * (H - 1), H * 2, 3, 2, trim);
    }
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      box(A.x + sx * (H - 4), A.y + 8, A.z + sz * (H - 4), 5, 16, 5, white);
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 0), blue);
      c.position.set(A.x + sx * (H - 4), A.y + 19, A.z + sz * (H - 4)); c.scale.y = 1.7; grp.add(c);
    }
    // the floor pattern
    const grid = new THREE.GridHelper(H * 2 - 4, 22, 0x2f6bff, 0x4a7ad0);
    grid.position.set(A.x, A.y + 0.03, A.z); grid.material.transparent = true; grid.material.opacity = 0.7; grp.add(grid);
    const ring = new THREE.Mesh(new THREE.RingGeometry(14, 15.2, 48), new THREE.MeshBasicMaterial({ color: 0x4a9bff, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(A.x, A.y + 0.05, A.z); grp.add(ring);
    // rock underneath
    const cone = new THREE.Mesh(new THREE.ConeGeometry(H * 1.38, 80, 4), under);
    cone.rotation.set(Math.PI, Math.PI / 4, 0); cone.position.set(A.x, A.y - 6 - 40, A.z); grp.add(cone);
    // the barrier you can't get through
    const wallMat = new THREE.MeshBasicMaterial({ color: 0x4aa8ff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    for (let k = 0; k < 4; k++) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, 70), wallMat);
      const a = (k / 4) * TAU;
      w.position.set(A.x + Math.sin(a) * H, A.y + 35, A.z + Math.cos(a) * H); w.rotation.y = a; grp.add(w);
    }
    g.scene.add(grp);
    this.group = grp;
    this.extra = solids;
    g.world.extra.push(...solids);
  }
  removeArena() {
    const g = this.g;
    if (this.group) {
      g.scene.remove(this.group);
      this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      this.group = null;
    }
    g.world.extra = g.world.extra.filter((b) => !this.extra.includes(b));
    this.extra = [];
    // blocks / cages / ice left up there
    for (const b of [...g.world.placed]) if (this.inArena(b)) g.edit({ o: 'unplace', pid: b.grp ? b.grp.id : b.id, all: b.grp ? 1 : undefined });
  }
  clearEnemies() {
    const g = this.g;
    for (const e of g.enemies) if (e.arena && !e.dead) { e.dead = true; e.dispose(); }
    g.enemies = g.enemies.filter((e) => !e.dead);
    this.boss = null; this.gems = [];
  }

  // ---------------- the fight
  start() {
    const g = this.g, p = g.player;
    if (p.dead || this.state !== 'idle') return;
    this.state = 'launch'; this.t = 0;
    this.buildArena();
    p.hook.state = HOOK.IDLE; g.grab.clearHeld(p);
    this.from = p.pos.clone();
    this.to = new V(ARENA.x, ARENA.y + 0.1, ARENA.z + ARENA.half * 0.45);
    g.ui.toast('💎 The crystals are gone… YOU ARE BEING HURLED INTO THE SKY!');
    g.ui.feed('💎 The GEM MASTER awakens', 'pk');
    g.shake(0.8); g.sfx.parry(); g.sfx.zip();
  }
  spawnBoss() {
    const g = this.g;
    const e = new Enemy(g, new V(ARENA.x, ARENA.y + 0.5, ARENA.z - ARENA.half * 0.2), 'gemmaster');
    e.arena = true; e.yaw = Math.PI; e.think = 1.2; e.specialCool = 3;
    g.enemies.push(e);
    this.boss = e;
    _a.copy(e.pos); _a.y += 4; g.particles.burst(_a, 0x7ad8ff, 60, 18, 0.5);
    g.ui.toast('💎 THE GEM MASTER! Beat it to escape the arena');
    g.shake(0.7); g.sfx.kill();
  }
  spawnGems() {
    const g = this.g, at = this.boss ? this.boss.pos.clone() : new V(ARENA.x, ARENA.y, ARENA.z);
    this.gems = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU, r = 6 + Math.random() * 5;
      let x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
      x = Math.max(ARENA.x - ARENA.half + 4, Math.min(ARENA.x + ARENA.half - 4, x));
      z = Math.max(ARENA.z - ARENA.half + 4, Math.min(ARENA.z + ARENA.half - 4, z));
      const m = new Enemy(g, new V(x, ARENA.y + 0.6, z), 'gemling');
      m.arena = true; m.vel.set(Math.cos(a) * 8, 9, Math.sin(a) * 8); m.cool = 0.8 + Math.random();
      g.enemies.push(m); this.gems.push(m);
    }
    g.particles.burst(at.setY(at.y + 3), 0x7af0ff, 80, 20, 0.5);
    g.ui.toast('💎 It shattered into 10 GEM MONSTERS! Take them all out');
    g.shake(0.6); g.sfx.near('parry', at);
  }
  confine(e) {
    const A = ARENA, L = A.half - 1.6;
    const dx = e.pos.x - A.x, dz = e.pos.z - A.z;
    if (Math.abs(dx) > L) { e.pos.x = A.x + Math.sign(dx) * L; if (e.vel.x * dx > 0) e.vel.x = 0; e.braking = false; }
    if (Math.abs(dz) > L) { e.pos.z = A.z + Math.sign(dz) * L; if (e.vel.z * dz > 0) e.vel.z = 0; e.braking = false; }
    if (e.pos.y > A.y + 70 && e.vel.y > 0) e.vel.y = 0;
    if (e.pos.y < A.y - 10) {
      // fell off somehow: back onto the arena
      e.pos.set(A.x + (Math.random() - 0.5) * 30, A.y + 1, A.z + (Math.random() - 0.5) * 30);
      e.vel.set(0, 0, 0); e.braking = false;
    }
  }
  lose() {
    const g = this.g;
    this.clearEnemies();
    this.removeArena();
    this.state = 'idle';
    g.ui.feed('💎 The GEM MASTER vanished… (no reward)', 'pk');
  }
  win() {
    const g = this.g, p = g.player;
    this.state = 'won'; this.t = 0;
    g.save.coins += 10000; g.persist();
    g.addGems(50);
    // the reward weapon: the DOUBLE GEM HOOK
    g.save.hooks = g.save.hooks || {};
    const newHook = !g.save.hooks.doublegem;
    if (newHook) { g.save.hooks.doublegem = true; g.persist(true); g.ui.hookLabel(g.hookKind(), g.ownedHooks().length); }
    g.ui.toast('👑 GEM MASTER DEFEATED! +10 000 🪙  +50 💎');
    g.ui.feed('👑 You beat the GEM MASTER: +10 000 coins, +50 gems', 'me');
    if (newHook) { g.ui.feed('💎 NEW HOOK: the DOUBLE GEM HOOK (Tab to equip it)', 'me'); setTimeout(() => g.ui.toast('💎 You won the DOUBLE GEM HOOK! Tab to equip it'), 2500); }
    _a.copy(p.pos); _a.y += 2;
    for (let i = 0; i < 4; i++) g.particles.burst(_a, i % 2 ? 0x7af0ff : 0xffd23a, 50, 14 + i * 3, 0.5);
    g.sfx.kill(); g.sfx.buy(); g.sfx.coin();
  }
  update(dt) {
    const g = this.g, p = g.player;
    // crystals grow back a minute after they were thrown away
    if (this.crystals) for (const c of this.crystals) {
      if (c.state !== 'thrown') continue;
      c.t -= dt;
      if (c.t <= 0) {
        c.state = 'home'; this.setVisible(c, true);
        _a.set(c.dd.x, c.dd.y, c.dd.z);
        if (_a.distanceTo(p.pos) < 150) g.particles.burst(_a, 0x7af0ff, 24, 6, 0.3);
      }
    }
    // clear air up in the arena (the normal haze is tuned for far-away islands)
    const fog = g.scene.fog;
    if (fog) { if (this.fog0 === undefined) this.fog0 = fog.density; fog.density = this.state === 'idle' ? this.fog0 : this.fog0 * 0.2; }
    if (this.state === 'idle') return;
    this.t += dt;
    if (this.state === 'launch') {
      // hurled up into the sky in a big arc
      const k = Math.min(1, this.t / 2.4), e = k * k * (3 - 2 * k);
      p.pos.lerpVectors(this.from, this.to, e); p.pos.y += Math.sin(Math.PI * k) * 60;
      p.vel.set(0, 0, 0); p.braking = false; p.hook.state = HOOK.IDLE;
      if (Math.random() < dt * 30) { _a.copy(p.pos); g.particles.burst(_a, 0x7af0ff, 3, 4, 0.3); }
      if (k >= 1) { this.state = 'fight'; this.t = 0; p.onGround = false; this.spawnBoss(); }
      return;
    }
    if (p.dead) { this.lose(); return; }
    for (const e of g.enemies) if (!e.arena && !e.dead && this.inArena(e.pos)) e.arena = true;
    this.confine(p);
    for (const e of g.enemies) if (e.arena && !e.dead) this.confine(e);
    if (this.state === 'fight' && (!this.boss || this.boss.dead)) { this.state = 'gems'; this.spawnGems(); }
    else if (this.state === 'gems' && this.gems.every((m) => m.dead)) this.win();
    else if (this.state === 'won' && this.t > 4) {
      // back down to the spawn island
      this.clearEnemies();
      this.removeArena();
      p.pos.set(SPAWN.x, g.world.spawnTop() + 1.5, SPAWN.z); p.vel.set(0, 0, 0); p.braking = false; p.hook.state = HOOK.IDLE;
      this.state = 'idle';
    }
  }
}
