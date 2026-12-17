// Social features: find spawn + other players, richest-player board, drop / give coins and gems, drop hooks.
import * as THREE from 'three';
import { SPAWN, SAFE_RADIUS } from './world.js';
import { HOOKS, HOOK_DEF } from './upgrades.js';
import { makeTextSprite } from './models.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : String(n));
const MAX_GIFT = { coin: 1e8, gem: 1e5 };

// Styles ship with the code (like the gem-hook layout) so an old cached style.css can't break them.
const CSS = `
.arrows .nav { display: flex; flex-direction: column; align-items: center; padding: 4px 10px 5px; border-radius: 10px; }
.arrows .nav .ar { font-size: 22px; line-height: 22px; }
.arrows .nav .ds { font-size: 12px; font-weight: 800; white-space: nowrap; }
#spawnNav { background: rgba(0,40,90,0.5); } #spawnNav .ar { color: #7cc4ff; } #spawnNav .ds { color: #cfe8ff; }
#playerNav { background: rgba(0,70,20,0.5); } #playerNav .ar { color: #5fe07a; } #playerNav .ds { color: #c8ffd2; }
#board { margin: 6px 0 0 auto; background: rgba(0,0,0,0.4); border-radius: 9px; padding: 5px 9px; font-size: 12px; font-weight: 700; display: block; width: fit-content; text-align: left; min-width: 150px; }
#board .t { font-size: 11px; opacity: 0.75; margin-bottom: 2px; }
#board .r { display: flex; gap: 6px; justify-content: space-between; }
#board .r.me { color: #9fd0ff; }
#board .r.top { color: #ffd23a; }
#board .n { max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#bag { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(10,20,40,0.45); z-index: 10; }
#bag.hidden { display: none; }
#bag h3 { margin: 6px 0 0; font-size: 15px; opacity: 0.85; }
#bag .have { font-size: 17px; font-weight: 800; }
#bag .line { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
#bag .line input { width: 110px; }
#bag .line button { padding: 8px 11px; font-size: 14px; }
#bag .line .grow { flex: 1; min-width: 0; }
#bag .quick button { padding: 5px 9px; font-size: 12px; }
#bag .item { display: flex; gap: 8px; align-items: center; justify-content: space-between; background: rgba(255,255,255,0.06); border-radius: 9px; padding: 6px 9px; }
#bag .item button { padding: 6px 10px; font-size: 13px; }
#bag .item .btns { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
#bag .item button.sure { background: #c0392b; border-color: #ff8a7a; }
#bag .item button.on { background: #1f8f52; border-color: #7ff0b0; }
#bag .note { font-size: 12px; opacity: 0.7; }
#bag select { flex: 1; }
#btnBag { left: max(64px, calc(env(safe-area-inset-left) + 50px)); }
`;

export class Social {
  constructor(game) {
    this.g = game;
    this.beams = new Map(); // remote player id -> beam mesh
    this.track = null; // player id the green arrow follows (null = nearest)
    this.richest = null;
    this.boardT = 0;
    this.sure = null; // hook key waiting for a second "are you sure" tap
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.buildHud();
    this.buildPanel();
    this.buildSpawnMarker();
  }

  // ------------------------------------------------------------ HUD pieces
  buildHud() {
    const arrows = document.querySelector('#topCenter .arrows');
    const nav = (id) => { const w = document.createElement('div'); w.id = id; w.className = 'nav hidden'; w.innerHTML = '<div class="ar">▲</div><span class="ds"></span>'; arrows.appendChild(w); return w; };
    this.spawnNav = nav('spawnNav');
    this.playerNav = nav('playerNav');
    const board = document.createElement('div'); board.id = 'board'; board.className = 'hidden';
    $('topRight').insertBefore(board, $('feed'));
    this.board = board;
    const b = document.createElement('button'); b.id = 'btnBag'; b.className = 'tbtn small'; b.textContent = '🎒';
    $('touch').appendChild(b);
    b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); this.g.toggleBag(); }, { passive: false });
    b.addEventListener('click', () => this.g.toggleBag());
    const help = $('help');
    if (help) help.insertAdjacentHTML('beforeend', ' · <b>Enter</b> drop / give coins, gems, hooks');
  }
  setNav(w, angle, text) {
    if (angle === null) { w.classList.add('hidden'); return; }
    w.classList.remove('hidden');
    w.firstChild.style.transform = `rotate(${angle}rad)`;
    w.lastChild.textContent = text;
  }

  // a much brighter spawn beam + a floating sign you can see from far away
  buildSpawnMarker() {
    const g = this.g, top = g.world.spawnTop();
    const mat = new THREE.MeshBasicMaterial({ color: 0x8fd0ff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 900, 20, 1, true), mat);
    beam.position.set(SPAWN.x, top + 460, SPAWN.z);
    g.scene.add(beam);
    const sign = makeTextSprite('🏠 SPAWN', { bg: 'rgba(0,40,90,0.7)', color: '#cfe8ff', size: 1 });
    sign.material.depthTest = false; sign.material.fog = false;
    sign.scale.multiplyScalar(9);
    sign.position.set(SPAWN.x, top + 45, SPAWN.z);
    sign.renderOrder = 5;
    g.scene.add(sign);
    this.spawnSign = sign;
  }

  // called ~10x a second from the HUD update
  update(dt) {
    const g = this.g, p = g.player;
    const ff = Math.atan2(-Math.sin(p.yaw), -Math.cos(p.yaw));
    const dir = (x, z) => ff - Math.atan2(x - p.pos.x, z - p.pos.z);
    // spawn: arrow once you leave the safe zone, sign only when you're far enough to need it
    const sd = Math.hypot(SPAWN.x - p.pos.x, SPAWN.z - p.pos.z);
    this.setNav(this.spawnNav, sd > SAFE_RADIUS + 15 ? dir(SPAWN.x, SPAWN.z) : null, `🏠 SPAWN ${Math.round(sd)}m`);
    this.spawnSign.visible = sd > SAFE_RADIUS;

    // other players: a green beam over everyone far away, an arrow to the tracked (or nearest) one
    const players = this.players();
    if (this.track && !players.some((r) => r.id === this.track)) this.track = null;
    let tgt = null, td = Infinity;
    for (const r of players) {
      const d = r.pos.distanceTo(p.pos);
      if (this.track ? r.id === this.track : !r.dead && d < td) { tgt = r; td = d; }
      let beam = this.beams.get(r.id);
      if (!beam) {
        beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 500, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0x3dff6a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
        g.scene.add(beam); this.beams.set(r.id, beam);
      }
      beam.visible = !r.dead && d > 50;
      beam.position.set(r.pos.x, r.pos.y + 250, r.pos.z);
      beam.material.color.set(r.id === this.richest ? 0xffd23a : r.id === this.track ? 0x3dd8ff : 0x3dff6a);
    }
    for (const [id, beam] of this.beams) if (!players.some((r) => r.id === id)) { g.scene.remove(beam); beam.geometry.dispose(); beam.material.dispose(); this.beams.delete(id); }
    if (tgt && (this.track || td > 25)) this.setNav(this.playerNav, dir(tgt.pos.x, tgt.pos.z), `${this.track ? '📍' : '👤'} ${tgt.name} ${Math.round(td)}m`);
    else this.setNav(this.playerNav, null);

    this.boardT -= dt;
    if (this.boardT <= 0) { this.boardT = 0.5; this.updateBoard(players); if (!$('bag').classList.contains('hidden')) this.renderPlayers(); }
  }

  // forget everything about the last game (back to the menu in Arena)
  reset() { this.beams.clear(); this.track = null; this.richest = null; this.sure = null; this.board.classList.add('hidden'); this.setNav(this.playerNav, null); this.setNav(this.spawnNav, null); }
  players() { return [...this.g.remotes.values()].filter((r) => r.kind === 'player'); }

  // richest-player board + a crown over the richest player's name
  updateBoard(players) {
    const g = this.g;
    if (!g.net || !players.length) { this.board.classList.add('hidden'); this.setRichest(null); return; }
    const rows = [{ id: g.player.id, name: g.name, c: g.save.coins, gm: g.save.gems || 0, me: true }, ...players.map((r) => ({ id: r.id, name: r.name, c: r.coins || 0, gm: r.gems || 0 }))];
    rows.sort((a, b) => b.c - a.c || b.gm - a.gm);
    this.setRichest(rows[0].c > 0 ? rows[0].id : null);
    let html = '<div class="t">💰 RICHEST PLAYERS</div>';
    const top = rows.slice(0, 5);
    const meI = rows.findIndex((r) => r.me);
    if (meI >= 5) top.push(rows[meI]);
    for (const r of top) {
      const i = rows.indexOf(r);
      html += `<div class="r${r.me ? ' me' : ''}${i === 0 && r.c > 0 ? ' top' : ''}"><span class="n">${i === 0 && r.c > 0 ? '👑' : i + 1 + '.'} ${esc(r.me ? r.name + ' (you)' : r.name)}</span><span>🪙${fmt(r.c)} 💎${fmt(r.gm)}</span></div>`;
    }
    this.board.innerHTML = html;
    this.board.classList.remove('hidden');
  }
  setRichest(id) {
    const g = this.g;
    if (id !== this.richest && id && id === g.player.id && this.richest !== undefined) g.ui.toast('👑 You are the richest player!');
    this.richest = id;
    for (const r of this.players()) {
      const label = r.id === id ? '👑 ' + r.name : r.name;
      if (r._label !== label) { r._label = label; r.model.setName(label); }
    }
  }

  // ------------------------------------------------------------ the 🎒 panel
  buildPanel() {
    const d = document.createElement('div');
    d.id = 'bag'; d.className = 'hidden';
    d.innerHTML = `<div class="panel wide">
      <h2>🎒 Drop &amp; Give</h2>
      <div class="have" id="bagHave"></div>
      <div class="line"><span>Send to</span><select id="bagTo"></select></div>
      <div class="line">🪙 <input id="bagCoins" type="number" min="1" inputmode="numeric" placeholder="coins" />
        <span class="quick"><button data-q="coin:100">100</button><button data-q="coin:1000">1000</button><button data-q="coin:all">All</button></span>
        <button id="bagCoinGo" class="grow"></button></div>
      <div class="line">💎 <input id="bagGems" type="number" min="1" inputmode="numeric" placeholder="gems" />
        <span class="quick"><button data-q="gem:1">1</button><button data-q="gem:5">5</button><button data-q="gem:all">All</button></span>
        <button id="bagGemGo" class="grow"></button></div>
      <div class="note">Dropped coins and gems land in a bag in front of you. Anyone can pick it up, including you once you step away and come back.</div>
      <h3>👥 Players</h3><div id="bagPlayers"></div>
      <h3>🪝 Your hooks</h3><div id="bagHooks"></div>
      <div class="note">Pick a player under "Send to" to GIVE them a hook (you lose it). Dropping a hook just removes it; you can buy it again where it's sold.</div>
      <button id="bagClose" class="primary">Close (Enter)</button>
    </div>`;
    document.body.appendChild(d);
    $('bagClose').onclick = () => this.g.closeShop();
    $('bagTo').onchange = () => { this.sure = null; this.renderButtons(); this.renderHooks(); };
    for (const b of d.querySelectorAll('[data-q]')) {
      b.onclick = () => {
        const [k, v] = b.dataset.q.split(':');
        const have = k === 'coin' ? this.g.save.coins : this.g.save.gems || 0;
        $(k === 'coin' ? 'bagCoins' : 'bagGems').value = v === 'all' ? have : Math.min(have, +v);
      };
    }
    $('bagCoinGo').onclick = () => this.send('coin');
    $('bagGemGo').onclick = () => this.send('gem');
    // keep typing in the panel from triggering game keys
    for (const id of ['bagCoins', 'bagGems']) $(id).addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this.send(id === 'bagCoins' ? 'coin' : 'gem'); });
  }
  show() {
    this.sure = null;
    this.render();
    $('bag').classList.remove('hidden');
  }
  hide() { $('bag').classList.add('hidden'); }
  render() {
    const g = this.g;
    $('bagHave').textContent = `You have 🪙 ${g.save.coins} · 💎 ${g.save.gems || 0}`;
    const sel = $('bagTo'), keep = sel.value;
    const ps = this.players().filter((r) => !r.dead);
    sel.innerHTML = '<option value="">⬇️ Drop on the ground</option>' + ps.map((r) => `<option value="${esc(r.id)}">🎁 Give to ${esc(r.name)} (${Math.round(r.pos.distanceTo(g.player.pos))}m)</option>`).join('');
    sel.value = ps.some((r) => r.id === keep) ? keep : '';
    this.renderButtons();
    this.renderPlayers();
    this.renderHooks();
  }
  renderButtons() {
    const r = this.g.remotes.get($('bagTo').value);
    $('bagCoinGo').textContent = r ? `🎁 Give coins to ${r.name}` : '⬇️ Drop coins';
    $('bagGemGo').textContent = r ? `🎁 Give gems to ${r.name}` : '⬇️ Drop gems';
  }
  renderPlayers() {
    const g = this.g, box = $('bagPlayers');
    const ps = this.players();
    if (!ps.length) { box.innerHTML = `<div class="note">${g.net ? 'Nobody else is here yet.' : 'Play online to see other players.'}</div>`; return; }
    ps.sort((a, b) => a.pos.distanceTo(g.player.pos) - b.pos.distanceTo(g.player.pos));
    box.innerHTML = ps.map((r) => `<div class="item"><span>${r.id === this.richest ? '👑 ' : ''}<b>${esc(r.name)}</b> · ${Math.round(r.pos.distanceTo(g.player.pos))}m · 🪙${fmt(r.coins || 0)} 💎${fmt(r.gems || 0)}${r.dead ? ' · 💀' : ''}</span><button data-find="${esc(r.id)}" class="${this.track === r.id ? 'on' : ''}">${this.track === r.id ? '📍 Following' : '📍 Find'}</button></div>`).join('');
    for (const b of box.querySelectorAll('[data-find]')) b.onclick = () => {
      this.track = this.track === b.dataset.find ? null : b.dataset.find;
      const r = g.remotes.get(b.dataset.find);
      g.ui.toast(this.track && r ? `📍 The green arrow now points to ${r.name}` : '📍 The arrow points to the nearest player again');
      this.renderPlayers();
    };
  }
  renderHooks() {
    const g = this.g, box = $('bagHooks');
    const owned = HOOKS.filter((H) => H.key !== 'normal' && (g.save.hooks || {})[H.key]);
    if (!owned.length) { box.innerHTML = '<div class="note">You only have the starter hook.</div>'; return; }
    const to = g.remotes.get($('bagTo').value);
    const sureBtn = (act, k, label) => `<button data-${act}="${k}" class="${this.sure === act + ':' + k ? 'sure' : ''}">${this.sure === act + ':' + k ? 'Sure? Tap again' : label}</button>`;
    box.innerHTML = owned.map((H) => {
      let btns = '';
      if (to) btns += (to.hooks || []).includes(H.key) ? `<span class="note">${esc(to.name)} has it</span>` : sureBtn('give', H.key, `🎁 Give to ${esc(to.name)}`);
      btns += H.reward ? '<span class="note">Prize hook: can\'t be dropped</span>' : sureBtn('drop', H.key, '🗑️ Drop');
      return `<div class="item"><span>${H.icon} <b>${H.name}</b>${g.hookKind() === H.key ? ' · equipped' : ''}</span><span class="btns">${btns}</span></div>`;
    }).join('');
    // every give / drop needs a second tap to confirm
    for (const act of ['give', 'drop']) for (const b of box.querySelectorAll(`[data-${act}]`)) b.onclick = () => {
      const k = b.dataset[act];
      if (this.sure !== act + ':' + k) { this.sure = act + ':' + k; this.renderHooks(); return; }
      this.sure = null;
      if (act === 'give') this.giveHook(k); else this.dropHook(k);
    };
  }

  // ------------------------------------------------------------ actions
  send(kind) {
    const g = this.g, p = g.player;
    if (p.dead) return;
    const input = $(kind === 'coin' ? 'bagCoins' : 'bagGems');
    const have = kind === 'coin' ? g.save.coins : g.save.gems || 0;
    const n = Math.floor(Number(input.value));
    const what = kind === 'coin' ? 'coins' : 'gems';
    if (!(n > 0)) { g.ui.toast(`Type how many ${what}`); return; }
    if (n > have) { g.ui.toast(`You only have ${have} ${what}`); return; }
    const toId = $('bagTo').value;
    if (toId) {
      const r = g.remotes.get(toId);
      if (!r || !g.net || !g.net.ready || performance.now() - r.lastSeen > 5000) { g.ui.toast('That player isn\'t connected right now'); this.render(); return; }
      this.take(kind, n);
      g.net.send({ t: 'gift', to: toId, from: p.id, fn: g.name, tn: r.name, k: kind, n });
      g.ui.toast(`🎁 Gave ${n} ${what} to ${r.name}`);
      g.ui.feed(`🎁 You gave ${r.name} ${kind === 'coin' ? '🪙' : '💎'}${n}`, 'me');
    } else {
      // drop a bag ~2.5 m in front of you, on the ground if there is any
      const at = p.pos.clone();
      at.x -= Math.sin(p.yaw) * 2.5; at.z -= Math.cos(p.yaw) * 2.5;
      const gy = g.world.groundAt(at.x, p.pos.y + 2, at.z);
      if (gy !== null && Math.abs(gy - p.pos.y) < 4) at.y = gy; else at.copy(p.pos);
      this.take(kind, n);
      const bag = g.dropCoinBag(at, n, null, false, kind);
      bag.mine = true; // you don't instantly pick your own bag back up
      g.ui.toast(`⬇️ Dropped ${n} ${what}`);
    }
    g.sfx.buy();
    input.value = '';
    this.render();
  }
  take(kind, n) {
    const g = this.g;
    if (kind === 'coin') g.save.coins -= n; else g.save.gems = (g.save.gems || 0) - n;
    g.persist(true);
  }
  dropHook(key) {
    const g = this.g, H = HOOK_DEF[key];
    if (!H || H.reward || !g.save.hooks[key]) return;
    if (g.hookKind() === key) g.equipHook('normal', true);
    delete g.save.hooks[key];
    g.persist(true);
    g.ui.hookLabel(g.hookKind(), g.ownedHooks().length);
    g.ui.toast(`🗑️ Dropped the ${H.name}. Buy it again at any HOOK SHOP`);
    this.render();
  }
  giveHook(key) {
    const g = this.g, H = HOOK_DEF[key], toId = $('bagTo').value, r = g.remotes.get(toId);
    if (!H || key === 'normal' || !g.save.hooks[key] || g.player.dead) return;
    if (!r || !g.net || !g.net.ready || performance.now() - r.lastSeen > 5000) { g.ui.toast('That player isn\'t connected right now'); this.render(); return; }
    if ((r.hooks || []).includes(key)) { g.ui.toast(`${r.name} already has the ${H.name}`); return; }
    if (g.hookKind() === key) g.equipHook('normal', true);
    delete g.save.hooks[key];
    g.persist(true);
    g.ui.hookLabel(g.hookKind(), g.ownedHooks().length);
    g.net.send({ t: 'gift', to: toId, from: g.player.id, fn: g.name, tn: r.name, k: 'hook', h: key });
    (r.hooks = r.hooks || []).push(key);
    g.ui.toast(`🎁 Gave the ${H.icon} ${H.name} to ${r.name}`);
    g.ui.feed(`🎁 You gave ${r.name} the ${H.icon} ${H.name}`, 'me');
    g.sfx.buy();
    this.render();
  }
  onGift(m) {
    const g = this.g;
    if (m.k === 'hook') {
      const H = HOOK_DEF[String(m.h)];
      if (!H || H.key === 'normal') return;
      const from = String(m.fn || 'Someone').slice(0, 16), to = String(m.tn || 'someone').slice(0, 16);
      if (m.to === g.player.id) {
        if (g.save.hooks[H.key]) { g.ui.feed(`🎁 ${from} sent you the ${H.name}, but you already have it`, 'me'); return; }
        g.save.hooks[H.key] = true;
        g.persist(true);
        g.ui.hookLabel(g.hookKind(), g.ownedHooks().length);
        g.ui.toast(`🎁 ${from} gave you the ${H.icon} ${H.name}! ${g.ui.touch ? 'The 🪝 button' : 'Tab'} switches to it`);
        g.ui.feed(`🎁 ${from} gave you the ${H.icon} ${H.name}`, 'me');
        g.sfx.buy(); g.sfx.coin();
        if (!$('bag').classList.contains('hidden')) this.render();
      } else if (m.from !== g.player.id) g.ui.feed(`🎁 ${from} gave ${to} the ${H.icon} ${H.name}`);
      return;
    }
    const kind = m.k === 'gem' ? 'gem' : 'coin';
    const n = Math.floor(Number(m.n));
    if (!(n > 0) || n > MAX_GIFT[kind]) return;
    const from = String(m.fn || 'Someone').slice(0, 16), to = String(m.tn || 'someone').slice(0, 16);
    const icon = kind === 'coin' ? '🪙' : '💎';
    if (m.to === g.player.id) {
      if (kind === 'coin') { g.save.coins += n; g.persist(); } else g.addGems(n);
      g.ui.toast(`🎁 ${from} gave you ${n} ${kind === 'coin' ? 'coins' : 'gems'}!`);
      g.ui.feed(`🎁 ${from} gave you ${icon}${n}`, 'me');
      g.sfx.buy(); g.sfx.coin();
      if (!$('bag').classList.contains('hidden')) this.render();
    } else if (m.from !== g.player.id) g.ui.feed(`🎁 ${from} gave ${to} ${icon}${n}`);
  }
}
