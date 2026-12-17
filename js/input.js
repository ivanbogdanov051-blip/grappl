// Keyboard + mouse (pointer lock) and touch (joystick, drag-look, buttons)
import { ABILITIES, abilityCode } from './upgrades.js';
import { IN_ARENA } from './platform.js';
const KEYMAP = {};
for (const A of ABILITIES) KEYMAP[abilityCode(A)] = A.key;
export class Input {
  constructor(game, canvas, isTouch) {
    this.game = game; this.canvas = canvas; this.touch = isTouch;
    this.keys = {};
    this.mx = 0; this.my = 0; this.run = false; this.stickMag = 0;
    this.jumpT = 0; this.runToggle = false; this.locked = false;
    this.stick = { x: 0, y: 0 };
    // Arena runs the game in a frame where the mouse may not be capturable. Then `free` is on: the mouse still aims,
    // and holding it near an edge keeps turning
    this.free = false; this.denied = false; this.ex = 0; this.ey = 0; this.skipMove = false;

    addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return;
      if (e.target && e.target.tagName === 'SELECT') return;
      this.keys[e.code] = true;
      if (!game.running) return;
      if (IN_ARENA && e.code === 'Escape' && !e.repeat && !this.locked) { e.preventDefault(); if (game.shopOpen) game.closeShop(); else if (game.ui.paused()) game.resume(); else game.pause(); return; }
      if (e.code === 'Space') { this.jumpT = 0.15; e.preventDefault(); }
      if (e.code === 'KeyQ') game.cancelHook();
      if (e.code === 'KeyE') game.interact();
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); game.toggleBag(); }
      if (e.code === 'KeyF') game.shootHook();
      if (e.code === 'Tab') { e.preventDefault(); game.cycleHook(); }
      const ak = KEYMAP[e.code];
      if (ak) game.useAbility(ak);
      if (e.code === 'KeyM') game.ui.toast(game.sfx.toggleMute() ? '🔇 Muted' : '🔊 Sound on');
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });

    canvas.addEventListener('click', () => {
      if (!this.touch && game.running && !game.shopOpen && !this.locked && !this.free) this.lock();
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.aiming || !game.running) return;
      if (e.button === 0) game.shootHook();
      else if (e.button === 2) game.shootHook2(); // DOUBLE GEM HOOK: hook 2 (any other hook: cancel)
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    let wheelT = 0;
    addEventListener('wheel', (e) => {
      if (!this.aiming || !game.running) return;
      const now = performance.now();
      if (now - wheelT < 250 || Math.abs(e.deltaY) < 4) return;
      wheelT = now; game.cycleHook();
    }, { passive: true });
    addEventListener('mousemove', (e) => {
      if (!this.aiming) return;
      if (this.free) {
        this.ex = (e.clientX / innerWidth) * 2 - 1; this.ey = (e.clientY / innerHeight) * 2 - 1;
        if (this.skipMove) { this.skipMove = false; return; } // coming back into the frame is not a turn
      }
      let dx = e.movementX, dy = e.movementY;
      // some browsers report a huge bogus jump right after locking: ignore it
      if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
      const s = 0.0022 * game.sens();
      game.look(dx * s, dy * s * (game.save.invertY ? -1 : 1));
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.setFree(false);
      game.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => { this.locked = false; if (IN_ARENA) this.denied = true; else game.onLockError(); });
    document.documentElement.addEventListener('mouseleave', () => { this.ex = this.ey = 0; this.skipMove = true; });
    if (isTouch) this.setupTouch();
  }

  get aiming() { return this.locked || this.free; }
  setFree(on) { this.free = on; this.ex = this.ey = 0; document.body.classList.toggle('freelook', on); }
  // let go of the mouse (shop, pause, menu)
  unlock() {
    if (this.free) this.setFree(false);
    if (document.pointerLockElement) document.exitPointerLock();
  }
  lock() {
    if (IN_ARENA) {
      if (this.touch) return;
      if (!this.locked) this.setFree(true); // playable at once; a real capture takes over if the site allows it
      if (this.denied) return;
    }
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { if (IN_ARENA) this.denied = true; });
    } catch (e) { /* ignore */ }
  }

  setupTouch() {
    const g = this.game;
    const layer = document.getElementById('touchLayer');
    const base = document.getElementById('stickBase');
    const knob = document.getElementById('stickKnob');
    let stickId = null, sx = 0, sy = 0, lookId = null, lx = 0, ly = 0;
    const MAX = 55;
    const releaseStick = () => {
      stickId = null; this.stick.x = 0; this.stick.y = 0; this.stickMag = 0;
      base.classList.remove('active');
    };
    // A finger whose touchend got lost (notification, panel popping up, OS gesture...) used to keep
    // the look slot "taken" forever, so the camera stopped turning. Drop any id that is no longer on screen.
    const reconcile = (e) => {
      const alive = new Set([...e.touches].map((t) => t.identifier));
      if (lookId !== null && !alive.has(lookId)) lookId = null;
      if (stickId !== null && !alive.has(stickId)) releaseStick();
    };
    this.resetTouch = () => { lookId = null; releaseStick(); };
    addEventListener('blur', this.resetTouch);
    document.addEventListener('visibilitychange', this.resetTouch);
    // watch every touch on the page, not just the layer, so ends that land elsewhere are still seen
    document.addEventListener('touchend', reconcile, true);
    document.addEventListener('touchcancel', reconcile, true);
    layer.addEventListener('touchstart', (e) => {
      e.preventDefault();
      reconcile(e);
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * 0.45 && stickId === null) {
          stickId = t.identifier; sx = t.clientX; sy = t.clientY;
          base.style.left = sx + 'px'; base.style.top = sy + 'px';
          base.classList.add('active');
          knob.style.transform = 'translate(-50%,-50%)';
        } else if (lookId === null) {
          lookId = t.identifier; lx = t.clientX; ly = t.clientY;
        }
      }
    }, { passive: false });
    layer.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          const dx = t.clientX - sx, dy = t.clientY - sy;
          const l = Math.hypot(dx, dy), k = l > MAX ? MAX / l : 1;
          knob.style.transform = `translate(calc(-50% + ${dx * k}px), calc(-50% + ${dy * k}px))`;
          this.stick.x = (dx * k) / MAX;
          this.stick.y = (-dy * k) / MAX;
          this.stickMag = Math.min(1, l / MAX);
        } else if (lookId === null && t.identifier !== stickId && t.clientX >= innerWidth * 0.45) {
          lookId = t.identifier; lx = t.clientX; ly = t.clientY;
        } else if (t.identifier === lookId) {
          const s = 0.0058 * g.sens();
          g.look((t.clientX - lx) * s, (t.clientY - ly) * s * (g.save.invertY ? -1 : 1));
          lx = t.clientX; ly = t.clientY;
        }
      }
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) releaseStick();
        else if (t.identifier === lookId) lookId = null;
      }
      reconcile(e);
    };
    layer.addEventListener('touchend', end);
    layer.addEventListener('touchcancel', end);

    const bind = (id, fn) => {
      const el = document.getElementById(id);
      el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('pressed'); fn(); }, { passive: false });
      const up = (e) => { e.preventDefault(); el.classList.remove('pressed'); };
      el.addEventListener('touchend', up);
      el.addEventListener('touchcancel', up);
    };
    bind('btnShoot', () => g.shootHook());
    bind('btnCancel', () => g.cancelHook());
    bind('btnHook2', () => g.shootHook2());
    bind('btnJump', () => { this.jumpT = 0.15; });
    bind('btnRun', () => {
      this.runToggle = !this.runToggle;
      document.getElementById('btnRun').classList.toggle('on', this.runToggle);
    });
    bind('btnShop', () => g.interact());
    bind('btnHook', () => g.cycleHook());
    bind('btnMenu', () => g.pause());
  }

  update(dt) {
    this.jumpT -= dt;
    const k = this.keys;
    const active = this.game.running && !this.game.shopOpen && (this.touch || this.aiming);
    if (!active) { this.mx = 0; this.my = 0; this.run = false; return; }
    if (this.touch) {
      this.mx = this.stick.x; this.my = this.stick.y; this.run = this.runToggle;
    } else {
      this.mx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
      this.my = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
      this.run = !!(k.ShiftLeft || k.ShiftRight);
      this.stickMag = 0;
      if (this.free) {
        const push = (v, from) => Math.sign(v) * Math.min(1, Math.max(0, (Math.abs(v) - from) / (0.96 - from)));
        const tx = push(this.ex, 0.72), ty = push(this.ey, 0.8);
        if (tx || ty) this.game.look(tx * 2.8 * dt, ty * 1.5 * dt * (this.game.save.invertY ? -1 : 1));
      }
    }
  }
  consumeJump() {
    if (this.jumpT > 0) { this.jumpT = 0; return true; }
    return false;
  }
}
