import { IN_ARENA, onlineAvailable, makeName, store, reload } from './platform.js';
import { UPGRADES, COSTS, MAX_LEVEL, ABILITIES, abilityKey, PASSIVES, HOOKS, HOOK_DEF } from './upgrades.js';

const $ = (id) => document.getElementById(id);

// DOUBLE GEM HOOK button layout. It ships with the code (not style.css) so a phone that still has an
// old style.css saved can never show HOOK 2 under the RUN button.
const GEM_CSS = `
#btnHook2 { right: max(30px, env(safe-area-inset-right)); bottom: 156px; width: 84px; height: 84px; font-size: 28px; line-height: 1; background: rgba(40,110,255,0.6); border-color: #9fd8ff; display: flex; flex-direction: column; align-items: center; justify-content: center; }
#btnHook2 small { font-size: 11px; font-weight: 900; margin-top: 2px; }
#btnHook2.busy { opacity: 0.45; }
#hookBar { position: absolute; left: 50%; bottom: 84px; transform: translateX(-50%); display: flex; gap: 4px; pointer-events: none; }
#hookBar span { background: rgba(10,30,80,0.7); border: 1.5px solid #6fb8ff; color: #fff; font-weight: 800; font-size: 11px; padding: 2px 7px; border-radius: 7px; }
/* DOUBLE GEM HOOK on phones: HOOK 1 and HOOK 2 next to each other, both smaller */
#touch.twohook .tbtn.big { width: 74px; height: 74px; font-size: 13px; bottom: 34px; }
#touch.twohook #btnHook2 { right: max(106px, calc(env(safe-area-inset-right) + 80px)); bottom: 34px; width: 74px; height: 74px; font-size: 22px; }
#touch.twohook #btnHook2 small { font-size: 10px; }
#touch.twohook #btnRun { right: max(30px, calc(env(safe-area-inset-right) + 4px)); bottom: 122px; width: 56px; height: 56px; }
@media (max-height: 500px) { #touch.twohook #btnRun { bottom: 92px; width: 52px; height: 52px; } }
body.touch.twohook .ab.parry { right: max(270px, calc(env(safe-area-inset-right) + 244px)); }
#touch.twohook #btnJump { right: max(190px, calc(env(safe-area-inset-right) + 164px)); }
#touch.twohook #btnCancel { bottom: 120px; right: max(118px, calc(env(safe-area-inset-right) + 92px)); width: 54px; height: 54px; }
@media (max-height: 500px) { #touch.twohook .tbtn.big, #touch.twohook #btnHook2 { bottom: 16px; width: 66px; height: 66px; } #touch.twohook #btnHook2 { right: max(98px, calc(env(safe-area-inset-right) + 72px)); } #touch.twohook #btnJump { right: max(174px, calc(env(safe-area-inset-right) + 148px)); bottom: 12px; } #touch.twohook #btnCancel { bottom: 92px; right: max(106px, calc(env(safe-area-inset-right) + 80px)); } }
#hookBar span.busy { opacity: 0.45; }
/* the secret RARE SHOP */
#shop.rareshop .panel { border: 3px solid #ffd23a; background: linear-gradient(180deg, rgba(44,16,76,0.94), rgba(14,10,30,0.94)); box-shadow: 0 0 0 3px #24103a, 0 0 40px rgba(180,90,255,0.55); }
#shop.rareshop h2 { color: #ffd23a; text-shadow: 0 0 12px rgba(255,210,58,0.6); }
#shop.rareshop h3 { color: #e6ccff; }
.upg.rarerow { background: rgba(255,210,58,0.08); border: 1px solid rgba(255,210,58,0.25); }
.upg.rarerow .un { color: #ffe27a; }
`;
export class UI {
  constructor(game, isTouch) {
    { const st = document.createElement('style'); st.id = 'gemHookCss'; st.textContent = GEM_CSS; document.head.appendChild(st); }
    this.g = game; this.touch = isTouch;
    this._hs = -1; this.toastT = 0; this.hmT = 0;
    document.body.classList.toggle('touch', isTouch);
    $('nameInput').value = game.save.name || 'Sky' + Math.floor(Math.random() * 900 + 100);
    $('quality').value = game.quality;
    for (const id of ['sens', 'sens2']) {
      const el = $(id);
      el.value = game.sens();
      el.oninput = () => {
        game.save.sens = Math.round(parseFloat(el.value) * 10) / 10;
        this.syncSens();
        game.persistSettings();
      };
    }
    for (const id of ['musicVol', 'musicVol2']) {
      $(id).value = Math.round((game.save.musicVol ?? 0.5) * 100);
      $(id).oninput = (e) => {
        game.save.musicVol = e.target.value / 100;
        game.sfx.music.setVolume(game.save.musicVol);
        for (const o of ['musicVol', 'musicVol2']) $(o).value = e.target.value;
        for (const o of ['musicVal', 'musicVal2']) $(o).textContent = e.target.value + '%';
        game.persistSettings();
      };
    }
    for (const o of ['musicVal', 'musicVal2']) $(o).textContent = Math.round((game.save.musicVol ?? 0.5) * 100) + '%';
    for (const id of ['invertY', 'invertY2']) {
      $(id).checked = !!game.save.invertY;
      $(id).onchange = (e) => { game.save.invertY = e.target.checked; this.syncSens(); game.persistSettings(); };
    }
    this.syncSens();
    $('quality').onchange = (e) => { game.save.quality = e.target.value; game.persistSettings(); if (reload) reload(); else this.menuStatus('Graphics change the next time you open the game'); };
    $('playSolo').onclick = () => game.start('solo');
    $('playPublic').onclick = () => game.start('public');
    if (IN_ARENA) this.setupArena(); // rooms by code are only on the GitHub Pages version
    else this.setupRooms();
    $('shopClose').onclick = () => game.closeShop();
    $('resume').onclick = () => game.resume();
    $('toMenu').onclick = () => (reload ? reload() : game.leave());
    $('netInfo').onclick = () => game.copyInvite();
  }
  setupRooms() {
    const game = this.g;
    $('createRoom').onclick = () => game.start('create');
    $('joinRoom').onclick = () => {
      const code = $('roomInput').value.trim().toUpperCase();
      if (code.length < 3) { this.menuStatus('Type the room code your friend gave you'); return; }
      game.start('join', code);
    };
    if (window.SKY_NO_ONLINE) {
      for (const id of ['playPublic', 'createRoom', 'joinRoom']) $(id).closest('.row, button').classList.add('hidden');
      $('playPublic').classList.add('hidden');
      $('createRoom').classList.add('hidden');
      this.menuStatus('Online play is off in this preview. Host the game folder to play with friends.');
    }
    const qs = new URLSearchParams(location.search).get('room');
    if (qs) $('roomInput').value = qs.toUpperCase();
  }
  setupArena() {
    const game = this.g, name = $('nameInput');
    $('playPublic').textContent = '🌐 Online – up to 8 players';
    $('playPublic').classList.toggle('hidden', !onlineAvailable());
    name.value = game.save.name = makeName(game.save.name); name.readOnly = true;
    $('nameDice').onclick = () => { name.value = game.save.name = makeName(); game.persistSettings(); };
    // saving: shown in the pause window, and right away if something is wrong
    const show = () => { $('saveInfo').textContent = !onlineAvailable() ? '' : store.locked ? '⚠️ Your saved progress could not be opened. Nothing is overwritten.' : store.failed ? '⚠️ Progress could not be saved' : store.pending ? 'Saving…' : '✓ Progress saved'; };
    store.onChange = () => { show(); if (store.failed && !this.warned) { this.warned = true; this.toast('⚠️ Progress could not be saved'); } };
    show();
    if (store.locked) this.menuStatus($('saveInfo').textContent);
  }
  syncSens() {
    const v = this.g.sens();
    for (const id of ['sens', 'sens2']) $(id).value = v;
    for (const id of ['sensVal', 'sensVal2']) $(id).textContent = v.toFixed(1) + '×';
    for (const id of ['invertY', 'invertY2']) $(id).checked = !!this.g.save.invertY;
  }
  name() { return $('nameInput').value.trim(); }
  menuStatus(t) { $('menuStatus').textContent = t; }
  showMenu(v) { $('menu').classList.toggle('hidden', !v); }
  showHud(v) {
    $('hud').classList.toggle('hidden', !v);
    $('touch').classList.toggle('hidden', !(v && this.touch));
  }
  paused() { return !$('pause').classList.contains('hidden'); }
  showPause(v) {
    $('pause').classList.toggle('hidden', !v);
    if (v && this.g.input && this.g.input.resetTouch) this.g.input.resetTouch();
  }

  setHook(st, kind = 'normal', held = false, air = false, windN = 0, warpCd = false, g2 = 0) {
    const key = st + kind + held + air + windN + warpCd + '|' + g2;
    if (key === this._hs) return;
    this._hs = key;
    const b = $('btnShoot');
    const pull = st === 2 || st === 3;
    const light = kind === 'lightrope', grab = kind === 'grabber';
    const live = st === 1 && (kind === 'frost' || kind === 'boomerang' || kind === 'wind' || kind === 'warp' || kind === 'zipline'); // a second tap does something while it flies
    b.textContent = held ? 'THROW' : pull ? (st === 3 ? 'YANK' : kind === 'zipline' ? 'ZIP' : 'PULL') : live ? ({ frost: 'ICE', boomerang: 'CALL', wind: 'DASH', warp: 'WARP', zipline: 'ZIP' }[kind]) : st === 1 || st === 4 ? '• • •' : grab ? 'GRAB' : kind === 'boomerang' ? 'THROW' : kind === 'warp' ? 'WARP' : 'SHOOT';
    b.classList.toggle('pull', pull || held || live);
    b.classList.toggle('busy', !held && !live && (st === 1 || st === 4));
    $('btnCancel').classList.toggle('hidden', !(st === 1 || pull || held));
    // DOUBLE GEM HOOK: two buttons, one for each hand
    const two = kind === 'doublegem';
    if (two && st === 0) b.textContent = 'HOOK 1';
    const b2 = $('btnHook2');
    b2.classList.toggle('hidden', !two);
    $('touch').classList.toggle('twohook', two); document.body.classList.toggle('twohook', two); // HOOK 1 + HOOK 2 side by side, smaller
    b2.classList.toggle('busy', g2 !== 0);
    b2.querySelector('small').textContent = g2 > 0 ? g2 + ' s' : g2 < 0 ? '• • •' : 'HOOK 2';
    let bar = $('hookBar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'hookBar'; bar.innerHTML = '<span id="hb1"></span><span id="hb2"></span>'; $('hud').appendChild(bar); }
    bar.classList.toggle('hidden', !two || this.touch);
    if (two) {
      $('hb1').textContent = 'L-CLICK · 💎 HOOK 1'; $('hb1').classList.toggle('busy', st === 1 || st === 4);
      $('hb2').textContent = g2 > 0 ? `R-CLICK · 👥 HOOK 2 (${g2} s)` : 'R-CLICK · 👥 HOOK 2'; $('hb2').classList.toggle('busy', g2 !== 0);
    }
    const T = this.touch;
    let tip = ['', 'Hook flying…', T ? 'Hooked! Tap PULL to launch · ✕ to cancel' : 'Hooked! Click to PULL · Right-click / Q to cancel', T ? 'Got one! Tap YANK to pull them in' : 'Got one! Click to YANK them · Q to let go', ''][st] || '';
    if (light && st === 2) tip = T ? '🪢 Swinging on the rope · PULL to zoom in · ✕ lets go' : '🪢 Swing on the rope! Click to PULL yourself in · Q lets go';
    if (light && st === 3) tip = T ? '🪢 Tied up! YANK to drag them in · ✕ lets go' : '🪢 They\'re tied to you! Click to YANK · Q lets go';
    if (kind === 'wind' && st === 0) tip = `🌬️ Low gravity · shoot, then tap again while the hook flies to WIND DASH (${windN} left)`;
    if (kind === 'wind' && st === 1) tip = windN ? `🌬️ Tap now: WIND DASH toward the hook (${windN} left)` : '🌬️ No dashes left: land to recharge';
    if (kind === 'warp' && st === 1) tip = '🌀 Tap now to WARP to the hook';
    if (kind === 'warp' && st === 0 && warpCd) tip = '🌀 Warp recharging…';
    if (two && st === 0) tip = T ? '💎 HOOK 1: fast, strong, random effect · 👥 HOOK 2: summon your yellow grapplers' : '💎 Click: HOOK 1 (fast, strong, random effect) · Right-click: HOOK 2 (summons your yellow grapplers) · Q cancels';
    if (kind === 'zipline' && st === 0) tip = T ? '🎢 Shoot, then steer the hook by dragging' : '🎢 Shoot, then steer the hook with your mouse';
    if (kind === 'zipline' && st === 1) tip = T ? '🎢 Drag to steer · tap ZIP to ride the line · ✕ cancels' : '🎢 Mouse steers · click to ZIP along the line · Q cancels';
    if (kind === 'zipline' && st === 2) tip = T ? '🎢 Line ready: tap ZIP to ride it' : '🎢 Line ready: click to ZIP along it';
    if (kind === 'magnet' && st === 0) tip = '🧲 The hook curves toward whoever is in front of you';
    if (kind === 'boomerang' && st === 1) tip = T ? '🪃 Boomerang out! Tap CALL to bring it back' : '🪃 Boomerang out! Click to call it back early';
    if (kind === 'frost' && st === 1) tip = T ? '❄️ Tap ICE to freeze a platform right there' : '❄️ Click again to freeze an ICE PLATFORM right there';
    const what = held === 'struct' ? '🏗️ Holding a whole building' : '🟨 Holding a chunk';
    if (held) tip = T ? `${what} · THROW it · ✕ puts it down` : `${what} · Click to THROW (the arc shows where it lands) · Q to put it down`;
    $('hookState').textContent = tip;
    $('hookState').classList.toggle('pull', pull || held);
  }
  hookLabel(kind, owned) {
    const H = HOOK_DEF[kind] || HOOK_DEF.normal;
    const el = $('hookName');
    el.textContent = `${H.icon} ${H.name}${owned > 1 ? (this.touch ? '' : '  ·  Tab to switch') : ''}`;
    el.className = 'hk-' + kind;
    el.classList.toggle('hidden', owned < 2 && kind === 'normal');
    const b = $('btnHook');
    b.classList.toggle('hidden', owned < 2);
    b.textContent = H.icon;
  }
  hookArrow(angle, dist) {
    const w = $('hookArrowWrap');
    if (angle === null) { w.classList.add('hidden'); return; }
    w.classList.remove('hidden');
    $('hookArrow').style.transform = `rotate(${angle}rad)`;
    $('hookDist').textContent = `HOOKS ${Math.round(dist)}m`;
  }

  hud(p, g) {
    const max = g.stats.health;
    $('hpFill').style.width = Math.max(0, (p.hp / max) * 100) + '%';
    $('hpText').textContent = `${Math.max(0, Math.ceil(p.hp))} / ${max}`;
    $('coinText').textContent = g.save.coins;
    $('gemText').textContent = g.save.gems || 0;
    $('speedo').textContent = `${Math.round(p.vel.length())} m/s · alt ${Math.round(p.pos.y)}m`;
    $('safeTag').classList.toggle('hidden', !p.safe);
    $('shieldFx').style.opacity = p.shieldT > 0 ? 1 : 0;
  }
  boss(name, frac) {
    const b = $('bossBar');
    b.classList.toggle('hidden', !name);
    if (!name) return;
    $('bossName').textContent = '👑 ' + name;
    $('bossFill').style.width = Math.max(0, frac * 100) + '%';
  }
  bossArrow(angle, dist) {
    const w = $('bossArrowWrap');
    if (angle === null) { w.classList.add('hidden'); return; }
    w.classList.remove('hidden');
    $('bossArrow').style.transform = `rotate(${angle}rad)`;
    $('bossDist').textContent = `👑 BOSS ${Math.round(dist)}m`;
  }
  parry(on) { $('parryFx').style.opacity = on ? 1 : 0; }
  shopArrow(angle, dist) {
    const w = $('shopArrowWrap');
    if (angle === null) { w.classList.add('hidden'); return; }
    w.classList.remove('hidden');
    $('shopArrow').style.transform = `rotate(${angle}rad)`;
    $('shopDist').textContent = `SHOP ${Math.round(dist)}m`;
  }
  passArrow(angle, dist) {
    const w = $('passArrowWrap');
    if (angle === null) { w.classList.add('hidden'); return; }
    w.classList.remove('hidden');
    $('passArrow').style.transform = `rotate(${angle}rad)`;
    $('passDist').textContent = `PASSIVES ${Math.round(dist)}m`;
  }
  shopPrompt(v, type) {
    $('shopPrompt').classList.toggle('hidden', !v);
    const name = type === 'passive' ? 'the Passive Shop' : type === 'hook' ? 'the Hook Shop' : type === 'rare' ? 'the ✦ RARE SHOP ✦' : 'the shop';
    const btn = type === 'passive' ? '✦ PASSIVES' : type === 'hook' ? '🪝 HOOKS' : type === 'rare' ? '✦ RARE' : '🛒 SHOP';
    if (v) $('shopPrompt').innerHTML = this.touch ? `Tap ${btn} to open ${name}` : `Press <b>E</b> to open ${name}`;
    $('btnShop').textContent = btn;
    $('btnShop').classList.toggle('hidden', !v);
  }
  crosshair(cls) {
    const c = $('crosshair');
    if (c.dataset.s === cls) return;
    c.dataset.s = cls;
    c.className = cls;
  }
  hitMarker() {
    const c = $('hitmark');
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
  }
  net(text) { $('netInfo').textContent = text; $('netInfo').classList.toggle('hidden', !text); }

  toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
  }
  feed(text, cls = '') {
    const f = $('feed');
    const d = document.createElement('div');
    d.className = 'fi ' + cls;
    d.textContent = text;
    f.prepend(d);
    while (f.children.length > 6) f.lastChild.remove();
    setTimeout(() => d.classList.add('fade'), 6000);
    setTimeout(() => d.remove(), 7000);
  }
  hurt(v) { $('hurt').style.opacity = v; }
  whiteout(v) { $('whiteout').style.opacity = v; }

  showDeath(msg) {
    $('deathMsg').textContent = msg;
    $('death').classList.remove('hidden');
    this.deathCount(5);
  }
  deathCoins(n) {
    let el = $('deathCoins');
    if (!el) { el = document.createElement('div'); el.id = 'deathCoins'; $('deathMsg').after(el); }
    el.textContent = n > 0 ? `💰 You dropped ${n} coins! Follow the gold beam to grab them back before someone else does.` : '';
  }
  deathCount(n) { $('deathCount').textContent = n; }
  hideDeath() { $('death').classList.add('hidden'); }

  // the normal-ability button bar holds a limited number of buttons (10 on phones, 12 on PC; PARRY has its own spot)
  maxBar() { return this.touch ? 10 : 12; }
  onBar(A) { const s = this.g.save; return !!s.abil[A.key] && !A.rare && (A.key === 'parry' || !(s.hidden || {})[A.key]); }
  barCount() { return ABILITIES.filter((A) => A.key !== 'parry' && this.onBar(A)).length; }
  toggleBar(key) {
    const s = this.g.save; s.hidden = s.hidden || {};
    if (s.hidden[key]) {
      if (this.barCount() >= this.maxBar()) { this.toast(`Bar is full (${this.maxBar()}): take one off first`); return; }
      delete s.hidden[key];
    } else s.hidden[key] = true;
    this.g.persistSettings(); this.renderShop(); this.renderAbilities();
  }
  fx(id, on) { const el = $(id); if (el) el.style.opacity = on ? 1 : 0; }
  renderAbilities() {
    const g = this.g, bar = $('abilities'), rareBar = $('rareAbilities');
    bar.innerHTML = ''; rareBar.innerHTML = '';
    this.abBtns = {};
    let shown = 0;
    ABILITIES.forEach((A) => {
      if (!g.save.abil[A.key]) return;
      if (!A.rare && !this.onBar(A)) return;
      if (!A.rare && A.key !== 'parry' && ++shown > this.maxBar()) { g.save.hidden[A.key] = true; return; }
      const b = document.createElement('button');
      b.className = 'ab ' + A.key;
      b.innerHTML = `<span class="ai">${A.icon}</span><span class="ak">${abilityKey(A)}</span><span class="acd"></span>`;
      b.title = A.name;
      const fire = (e) => { e.preventDefault(); e.stopPropagation(); g.useAbility(A.key); };
      b.addEventListener('touchstart', fire, { passive: false });
      b.addEventListener('mousedown', fire);
      (A.rare ? rareBar : bar).appendChild(b);
      if (A.rare) b.classList.add('rare');
      if (A.super) b.classList.add('super');
      this.abBtns[A.key] = { b, cd: b.querySelector('.acd'), max: A.cd };
    });
  }
  updateAbilities(p) {
    if (!this.abBtns) return;
    for (const k in this.abBtns) {
      const o = this.abBtns[k];
      const left = Math.max(0, p.cd[k] || 0);
      o.cd.style.height = (left / o.max) * 100 + '%';
      o.cd.textContent = left > 0 ? Math.ceil(left) : '';
      o.b.classList.toggle('ready', left <= 0);
      o.b.classList.toggle('charged', (k === 'leap' && p.superShot > 0) || (k === 'boost' && p.boostT > 0) || (k === 'shield' && p.shieldT > 0) || (k === 'glide' && p.glideT > 0) || (k === 'parry' && p.parryT > 0) || (k === 'cloak' && p.cloakT > 0) || (k === 'jetpack' && p.jetT > 0) || (k === 'vampire' && p.vampT > 0) || (k === 'rage' && p.rageT > 0) || (k === 'timewarp' && this.g.warpT > 0) || (k === 'snipe' && p.snipeT > 0) || (k === 'laser' && p.laserT > 0));
    }
  }
  openShop() { this.renderShop(); $('shop').classList.remove('hidden'); }
  // the secret RARE SHOP: hooks, abilities and passives sold nowhere else (coins + gems)
  renderRareShop(list) {
    const g = this.g, gems = g.save.gems || 0, coins = g.save.coins;
    const hint = document.createElement('div');
    hint.className = 'shopHint';
    hint.textContent = '✦ You found the secret RARE SHOP! No arrow ever points here and it hardly ever appears, so remember where it is. Everything here is sold ONLY in this shop.';
    list.appendChild(hint);
    const head = (t) => { const h = document.createElement('h3'); h.textContent = t; list.appendChild(h); };
    const row = (title, desc, btn) => {
      const r = document.createElement('div');
      r.className = 'upg rarerow';
      r.innerHTML = `<div class="uinfo"><div class="un">${title}</div><div class="ud">${desc}</div></div>`;
      r.appendChild(btn); list.appendChild(r);
    };
    const price = (o) => `💎 ${o.gems} + 🪙 ${o.cost}`;
    const buyBtn = (o, owned, ownedText, onBuy) => {
      const b = document.createElement('button');
      if (owned) { b.textContent = ownedText; b.disabled = true; return b; }
      b.textContent = price(o);
      b.disabled = gems < o.gems || coins < o.cost;
      b.title = b.disabled ? `Needs ${o.gems} gems and ${o.cost} coins` : '';
      b.onclick = onBuy;
      return b;
    };
    head('🪝 Rare hooks');
    const cur = g.hookKind();
    for (const H of HOOKS) {
      if (H.shop !== 'rare') continue;
      const owned = !!(g.save.hooks || {})[H.key];
      let b;
      if (owned) { b = document.createElement('button'); b.textContent = cur === H.key ? '✓ EQUIPPED' : 'EQUIP'; b.disabled = cur === H.key; b.onclick = () => g.equipHook(H.key); }
      else b = buyBtn(H, false, '', () => g.buyHook(H.key));
      row(`${H.icon} ${H.name}`, `<i>${H.design}.</i> ${H.desc}${H.no ? `<br><span class="hkno">Doesn't work with: ${H.no}</span>` : ''}`, b);
    }
    head('⚡ Rare abilities');
    for (const A of ABILITIES) {
      if (A.shop !== 'rare') continue;
      row(`${A.icon} ${A.name} <span class="pips">key ${A.hk} · ${A.cd}s cooldown</span>`, A.desc, buyBtn(A, !!g.save.abil[A.key], '✓ OWNED', () => g.buyAbility(A.key)));
    }
    head('✦ Rare passives (always on)');
    for (const P of PASSIVES) {
      if (P.shop !== 'rare') continue;
      row(`${P.icon} ${P.name}`, P.desc, buyBtn(P, !!(g.save.passive || {})[P.key], '✓ OWNED', () => g.buyPassive(P.key)));
    }
  }
  closeShop() { $('shop').classList.add('hidden'); }
  renderShop() {
    const g = this.g;
    $('shopCoins').textContent = `🪙 ${g.save.coins} coins  ·  💎 ${g.save.gems || 0} gems`;
    const list = $('shopList');
    list.innerHTML = '';
    const passive = g.shopMode === 'passive', hookShop = g.shopMode === 'hook', rareShop = g.shopMode === 'rare';
    $('shopTitle').textContent = passive ? '✦ Passive Shop' : hookShop ? '🪝 Hook Shop' : rareShop ? '✦ RARE SHOP ✦' : '🛒 Grapple Shop';
    $('shop').classList.toggle('passive', passive);
    $('shop').classList.toggle('hookshop', hookShop);
    $('shop').classList.toggle('rareshop', rareShop);
    if (rareShop) { this.renderRareShop(list); return; }
    if (hookShop) {
      const h = document.createElement('h3');
      h.textContent = 'Grappling hooks: paid with 💎 GEMS + coins. Bosses drop 5 gems, players you take out drop 2.';
      list.appendChild(h);
      const cur = g.hookKind();
      for (const H of HOOKS) {
        if (H.shop === 'rare') continue; // only sold in the RARE SHOP
        const owned = H.key === 'normal' || !!(g.save.hooks || {})[H.key];
        const row = document.createElement('div');
        row.className = 'upg hookrow hk-' + H.key;
        const cost = H.key === 'normal' ? 'Free' : H.reward ? `<span class="hkreward">🏆 Beat the ${H.reward}</span>` : `💎 ${H.gems} + 🪙 ${H.cost}`;
        row.innerHTML = `<div class="uinfo"><div class="un">${H.icon} ${H.name} <span class="pips">${cost}</span></div><div class="ud"><i>${H.design}.</i> ${H.desc}${H.no ? `<br><span class="hkno">Doesn't work with: ${H.no}</span>` : ''}</div></div>`;
        const b = document.createElement('button');
        if (owned) {
          b.textContent = cur === H.key ? '✓ EQUIPPED' : 'EQUIP';
          b.disabled = cur === H.key;
          b.onclick = () => g.equipHook(H.key);
        } else if (H.reward) {
          b.textContent = '🔒 LOCKED'; b.disabled = true; b.title = `Beat the ${H.reward} to win it`;
        } else {
          b.textContent = 'BUY';
          b.disabled = (g.save.gems || 0) < H.gems || g.save.coins < H.cost;
          b.title = b.disabled ? `Needs ${H.gems} gems and ${H.cost} coins` : '';
          b.onclick = () => g.buyHook(H.key);
        }
        row.appendChild(b);
        list.appendChild(row);
      }
      return;
    }
    if (passive) {
      const h = document.createElement('h3');
      h.textContent = 'Passives: buy once, always active. No button needed.';
      list.appendChild(h);
      for (const P of PASSIVES) {
        if (P.shop === 'rare') continue; // only sold in the RARE SHOP
        const owned = !!(g.save.passive || {})[P.key];
        const row = document.createElement('div');
        row.className = 'upg passive';
        const HK = P.hook && HOOK_DEF[P.hook];
        row.className = 'upg passive' + (HK ? ' hookpass hk-' + P.hook : '');
        row.innerHTML = `<div class="uinfo"><div class="un">${P.icon} ${P.name}${HK ? ` <span class="pips">for ${HK.icon} ${HK.name}</span>` : ''}</div><div class="ud">${P.desc}</div></div>`;
        const b = document.createElement('button');
        b.textContent = owned ? '✓ OWNED' : `🪙 ${P.cost}`;
        b.disabled = owned || g.save.coins < P.cost;
        b.onclick = () => g.buyPassive(P.key);
        row.appendChild(b);
        list.appendChild(row);
      }
      return;
    }
    const hint = document.createElement('div');
    hint.className = 'shopHint';
    hint.textContent = '✦ Passives (like RUNNER) are sold in the rare purple PASSIVE SHOPS. 🪝 New grappling hooks (paid with 💎 gems from bosses) are sold in the even rarer black-and-yellow HOOK SHOPS. Follow the arrows at the top.';
    list.appendChild(hint);
    for (const u of UPGRADES) {
      const lv = g.save.up[u.key] || 0;
      const max = lv >= MAX_LEVEL;
      const cost = COSTS[lv];
      const row = document.createElement('div');
      row.className = 'upg';
      const fmt = (l) => `${Math.round(u.val(l) * 10) / 10}${u.unit ? ' ' + u.unit : ''}`;
      row.innerHTML = `<div class="uinfo"><div class="un">${u.icon} ${u.name} <span class="pips">${'●'.repeat(lv)}${'○'.repeat(MAX_LEVEL - lv)}</span></div>
        <div class="ud">${u.desc}: <b>${fmt(lv)}</b>${max ? '' : ` → <b class="nx">${fmt(lv + 1)}</b>`}</div></div>`;
      const b = document.createElement('button');
      b.textContent = max ? 'MAX' : `🪙 ${cost}`;
      b.disabled = max || g.save.coins < cost;
      b.onclick = () => g.buy(u.key, lv);
      row.appendChild(b);
      list.appendChild(row);
    }
    const h = document.createElement('h3');
    h.textContent = `Abilities: buy once, then use their button. Button bar: ${this.barCount()}/${this.maxBar()}${this.touch ? '' : ' (PC: every owned ability works on its key)'}`;
    list.appendChild(h);
    ABILITIES.forEach((A) => {
      if (A.rare) return;
      const owned = !!g.save.abil[A.key];
      const row = document.createElement('div');
      row.className = 'upg ability' + (A.super ? ' super' : '');
      row.innerHTML = `<div class="uinfo"><div class="un">${A.icon} ${A.name} <span class="pips">key ${abilityKey(A)} · ${A.cd}s cooldown</span></div><div class="ud">${A.desc}</div></div>`;
      const b = document.createElement('button');
      if (owned && A.key !== 'parry') {
        const on = this.onBar(A);
        b.textContent = on ? '✓ ON BAR' : '+ ADD TO BAR';
        b.className = on ? 'onbar' : 'offbar';
        b.onclick = () => this.toggleBar(A.key);
      } else {
        b.textContent = owned ? 'OWNED' : `🪙 ${A.cost}`;
        b.disabled = owned || g.save.coins < A.cost;
        b.onclick = () => g.buyAbility(A.key);
      }
      row.appendChild(b);
      list.appendChild(row);
    });
    const h2 = document.createElement('h3');
    h2.textContent = '👑 Rare abilities: only dropped by bosses';
    list.appendChild(h2);
    for (const A of ABILITIES) {
      if (!A.rare || A.shop === 'rare') continue;
      const owned = !!g.save.abil[A.key];
      const row = document.createElement('div');
      row.className = 'upg ability rare';
      row.innerHTML = `<div class="uinfo"><div class="un">${A.icon} ${A.name} <span class="pips">key ${A.hk} · ${A.cd}s cooldown</span></div><div class="ud">${A.desc}</div></div>`;
      const b = document.createElement('button');
      b.textContent = owned ? 'OWNED' : 'Drops from ' + A.rare;
      b.disabled = true;
      row.appendChild(b);
      list.appendChild(row);
    }
  }
}
