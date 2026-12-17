// Arena-only checks with a local stand-in for IU: two real pages joined by one room.   Run with: node qa/arena.cjs
// Covers: hook start / end on the other screen, leaving and coming back, lost connection, repeated and fake messages,
// separate saves, the mouse without pointer capture, menu without reload, phone and desktop layout.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { chromium } = require('playwright')
const html = fs.readFileSync('arena/index.html', 'utf8')
const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; connect-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'"
const sleep = (n) => new Promise((r) => setTimeout(r, n))
const errors = []

function harness(initial) {
  const values = new Map(Object.entries(initial)), handlers = new Map()
  const emit = (name, packet) => { for (const fn of handlers.get(name) || []) fn(packet) }
  const qa = window.__qa = { emit, values, joins: 0, sent: [], rev: 0, blocked: '' }
  addEventListener('securitypolicyviolation', (e) => { qa.blocked = e.violatedDirective })
  window.IUArena = {
    storage: {
      getItem: (k) => values.get(String(k)) ?? null,
      setItem(k, v) { if (values.get(k) === v) return; values.set(String(k), String(v)); const rev = ++qa.rev; queueMicrotask(() => emit('saved', { rev })) },
      removeItem: (k) => values.delete(String(k)),
    },
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); return () => handlers.get(name).delete(fn) },
    join() { qa.joins++; window.__hub('join') },
    send(data) { qa.sent.push({ at: performance.now(), size: new TextEncoder().encode(JSON.stringify(data)).length, data: structuredClone(data) }); window.__hub('send', data) },
  }
}

// the room: passes messages on and tells everyone who is in
const room = new Map() // id -> client
const tell = () => Promise.all([...room].map(([self, c]) => c.emit('room', { self, players: [...room.keys()].map((id) => ({ id })) })))

async function open(browser, opt = {}) {
  const phone = !!opt.phone
  const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 720 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' })
  page.setDefaultTimeout(90000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/pointer lock|allow-pointer-lock/i.test(m.text())) errors.push(m.text()) })
  await page.context().route('**/*', (r) => { errors.push('network ' + r.request().url()); return r.abort() })
  const c = { page, id: opt.id, lag: null }
  await page.exposeBinding('__hub', async (_, kind, data) => {
    if (kind === 'join') { room.set(c.id, c); await tell() }
    else if (room.has(c.id)) for (const [id, o] of [...room]) if (id !== c.id) o.emit('message', { from: c.id, data }).catch(() => {})
  })
  const setup = `<meta http-equiv="Content-Security-Policy" content="${csp}"><script>(${harness})(${JSON.stringify(opt.saved || {}).replaceAll('<', '\\u003c')})</script>`
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100vw;height:100dvh"></iframe>')
  const [frame] = await Promise.all([
    page.waitForEvent('framenavigated', { predicate: (f) => f.url() === 'about:srcdoc' }),
    page.locator('iframe').evaluate((el, code) => { el.srcdoc = code }, html.replace(/<head\b[^>]*>/i, (h) => h + setup)),
  ])
  await frame.waitForFunction(() => !!globalThis.IUArenaTest)
  c.frame = frame
  c.call = (k) => frame.evaluate((k) => window.IUArenaTest[k](), k)
  c.emit = (name, p) => frame.evaluate(([name, p]) => window.__qa.emit(name, p), [name, p])
  c.until = (fn, arg) => frame.waitForFunction(fn, arg, { polling: 50 })
  c.shot = (n) => page.screenshot({ path: `qa/out/${n}.png`, timeout: 30000 }).catch(() => console.log('(no picture: ' + n + ')')) // only for people to look at
  c.saved = () => frame.evaluate(() => Object.fromEntries(window.__qa.values))
  c.leaveRoom = async () => { room.delete(c.id); await tell() }
  return c
}
const peer = (id) => ({ id })
const packet = (s, n, ...m) => ({ v: 1, s, n, m })
const pos = (over = {}) => ({ t: 's', e: [], p: { id: 'x', n: 'SwiftFox42', x: 0, y: 45, z: 0, vx: 0, vy: 0, vz: 0, yw: 0, pt: 0, hp: 100, mh: 100, d: 0, hs: 0, hx: 0, hy: 0, hz: 0, hk: 0, c: 0, gm: 0, ho: [], gr: 0, ...over } })

async function solo(browser) {
  const c = await open(browser)
  assert.equal(await c.call('state'), 'menu')
  const menu = await c.frame.evaluate(() => ({ online: !document.getElementById('playPublic').classList.contains('hidden'), rooms: !!document.getElementById('createRoom') || !!document.getElementById('roomInput'), install: !!document.getElementById('installBtn'), name: document.getElementById('nameInput').value, ro: document.getElementById('nameInput').readOnly }))
  assert.equal(menu.online, true); assert.equal(menu.rooms, false); assert.equal(menu.install, false); assert.equal(menu.ro, true); assert.match(menu.name, /^[A-Z][a-z]+[A-Z][a-z]+\d\d$/)
  await sleep(1500); await c.shot('menu-desktop')
  await c.frame.locator('#playSolo').click()
  await c.until(() => window.IUArenaTest.state() === 'playing')
  assert.equal(await c.frame.evaluate(() => window.__qa.joins), 0, 'solo never joins a room')
  // the mouse aims and shoots although the frame can't capture it
  await c.page.mouse.move(640, 360); await c.page.mouse.move(700, 300, { steps: 6 }); await sleep(600)
  assert.ok(await c.frame.evaluate(() => document.body.classList.contains('freelook')))
  const tip = () => c.frame.evaluate(() => document.getElementById('hookState').textContent)
  await c.page.mouse.down(); await c.page.mouse.up()
  await c.until(() => /flying|Hooked/.test(document.getElementById('hookState').textContent)).catch(async () => assert.fail('the click did not shoot: ' + await tip()))
  await c.shot('play-desktop')
  // Esc pauses, Esc again goes on; the menu comes back without a reload
  await c.page.keyboard.press('Escape'); assert.equal(await c.call('state'), 'paused')
  assert.equal(await c.frame.evaluate(() => document.getElementById('saveInfo').textContent), '✓ Progress saved')
  await c.shot('pause-desktop')
  await c.page.keyboard.press('Escape'); assert.equal(await c.call('state'), 'playing')
  await c.page.keyboard.press('Escape')
  await c.frame.evaluate(() => { window.__mark = 1 })
  await c.frame.locator('#toMenu').click(); assert.equal(await c.call('state'), 'menu')
  await c.frame.locator('#playSolo').click(); await c.until(() => window.IUArenaTest.state() === 'playing')
  assert.equal(await c.frame.evaluate(() => window.__mark), 1)
  // settings and valuables are stored apart
  const s = await c.saved()
  assert.deepEqual(Object.keys(s).sort(), ['progress.v1', 'settings.v1'])
  assert.equal(JSON.parse(s['progress.v1']).v, 1); assert.ok(!('name' in JSON.parse(s['progress.v1']))); assert.ok(!('coins' in JSON.parse(s['settings.v1'])))
  await c.page.close()
  console.log('OK · solo: menu, mouse without capture, pause, menu without reload, separate saves')
}

async function saves(browser) {
  // wrong types, unknown items and impossible numbers are dropped, a big but possible balance is kept
  const bad = { v: 1, coins: 1234567, gems: -5, up: { range: 3, speed: 99, hack: 5, pull: '4' }, abil: { dash: true, constructor: true, nope: true }, passive: 'x', hooks: { frost: true, normal: true } }
  let c = await open(browser, { saved: { 'progress.v1': JSON.stringify(bad), 'settings.v1': JSON.stringify({ v: 1, name: 'Ivan Ivanov', sens: 99, hookSel: 'frost' }) } })
  assert.equal(await c.call('progress'), 'coins 1234567 | gems 0 | up range3,speed5 | abil dash | passive - | hooks frost')
  assert.notEqual(await c.frame.evaluate(() => document.getElementById('nameInput').value), 'Ivan Ivanov')
  await c.page.close()
  // a save from a newer version must survive this one
  const newer = JSON.stringify({ v: 2, coins: 7 })
  c = await open(browser, { saved: { 'progress.v1': newer } })
  await c.frame.locator('#playSolo').click(); await c.until(() => window.IUArenaTest.state() === 'playing'); await c.call('save')
  assert.equal((await c.saved())['progress.v1'], newer)
  await c.page.close()
  console.log('OK · saves: checked fields, newer version never overwritten')
}

async function duo(browser) {
  const a = await open(browser, { id: 'a1234567', saved: { 'progress.v1': JSON.stringify({ v: 1, coins: 500, gems: 1, up: {}, abil: {}, passive: {}, hooks: {} }) } })
  // a starts alone in the room and can play at once
  await a.frame.locator('#playPublic').click()
  await a.until(() => window.IUArenaTest.state() === 'playing' && window.__qa.joins === 1)
  await a.call('join'); await a.call('join')
  assert.equal(await a.frame.evaluate(() => window.__qa.joins), 1, 'join() again must not connect again')
  const b = await open(browser, { id: 'b1234567', phone: true })
  await b.frame.locator('#playSolo').tap(); await b.call('join')
  await b.until(() => window.IUArenaTest.peers().length === 1); await a.until(() => window.IUArenaTest.peers().length === 1)
  console.log('OK · online: start alone, second player joins, one connection each')

  // hook start and end on the other screen (real mouse, sent as their own actions)
  await a.page.mouse.move(640, 360); await a.page.mouse.move(640, 520, { steps: 4 }); await sleep(400)
  const ev = () => a.frame.evaluate(() => window.__qa.sent.flatMap((p) => p.data.m).filter((m) => m.t === 'hook').map((m) => m.st))
  const n0 = (await ev()).length
  await a.page.mouse.down(); await a.page.mouse.up()
  await b.until(() => { const p = window.IUArenaTest.peers()[0]; return p && p.hook && p.rope })
  await a.page.keyboard.press('KeyQ')
  await b.until(() => { const p = window.IUArenaTest.peers()[0]; return p && !p.hook && !p.rope })
  const hooks = (await ev()).slice(n0)
  assert.equal(hooks[0] > 0, true); assert.equal(hooks.at(-1), 0)
  const r0 = await b.call('received'); await a.until(() => window.IUArenaTest.send()); await b.until((r0) => window.IUArenaTest.received() > r0, r0)
  console.log('OK · online: hook start and release, jump seen by the other player', hooks.join(','))

  // the first player leaves: player and rope vanish, then comes back once
  await a.until(() => { const t = window.IUArenaTest; return t.send() })
  await a.page.keyboard.press('Escape'); await a.frame.locator('#toMenu').click()
  await b.until(() => window.IUArenaTest.peers().length === 0)
  await a.frame.locator('#playPublic').click()
  await b.until(() => window.IUArenaTest.peers().length === 1)
  assert.equal(await a.frame.evaluate(() => window.__qa.joins), 1)
  await sleep(1000); assert.equal((await b.call('peers')).length, 1)
  // the tab is closed for good, the player returns under a new id
  await a.leaveRoom(); await b.until(() => window.IUArenaTest.peers().length === 0)
  await a.emit('offline', {})
  await a.until(() => window.IUArenaTest.peers().length === 0)
  a.id = 'a7654321'; room.set(a.id, a); await tell()
  await b.until(() => { const p = window.IUArenaTest.peers(); return p.length === 1 && p[0].id === 'a7654321' })
  await a.until(() => window.IUArenaTest.peers().length === 1)
  const r1 = await b.call('received'); await a.until(() => window.IUArenaTest.send()); await b.until((r) => window.IUArenaTest.received() > r, r1)
  console.log('OK · online: leave, return, lost connection and new id, never a second copy')

  await b.shot('phone-online')
  // saves stay separate
  assert.match(await a.call('progress'), /^coins \d+ \| gems 1 /); assert.match(await b.call('progress'), /gems 0 /)

  // traffic stays inside the room limits
  const sent = await a.frame.evaluate(() => window.__qa.sent.map((p) => [p.at, p.size]))
  let top = 0; for (let i = 0; i < sent.length; i++) { let k = i; while (k < sent.length && sent[k][0] - sent[i][0] < 1000) k++; top = Math.max(top, k - i) }
  assert.ok(top <= 20, 'packets in one second: ' + top); assert.ok(Math.max(...sent.map((s) => s[1])) <= 4096)
  for (const c of [a, b]) { assert.equal(await c.frame.evaluate(() => window.__qa.blocked), ''); await c.page.close() }
  room.clear()
  console.log(`OK · traffic: at most ${top} packets a second, biggest ${Math.max(...sent.map((s) => s[1]))} bytes`)
}

async function messages(browser) {
  const c = await open(browser, { id: 'me000001' })
  await c.frame.locator('#playSolo').click(); await c.call('join')
  const players = [peer('me000001'), peer('p2')]
  await c.emit('room', { self: 'me000001', players })
  const from = (id, data) => c.emit('message', { from: id, data })
  const coins = async () => { await c.call('save'); return +(await c.call('progress')).match(/^coins (\d+)/)[1] }
  await from('p2', packet('aaaaaa', 1, pos()))
  assert.equal((await c.call('peers')).length, 1)
  const start = await coins(), got = await c.call('received')
  const gift = packet('aaaaaa', 2, { t: 'gift', to: 'me000001', from: 'p2', k: 'coin', n: 70, fn: 'rude words', tn: 'x' })
  await from('p2', gift); await from('p2', gift); await from('p2', gift)
  assert.equal(await coins(), start + 70, 'a repeated gift counts once')
  assert.equal(await c.call('received'), got + 1)
  assert.ok(!(await c.frame.evaluate(() => document.getElementById('hud').textContent)).includes('rude words'))
  // leaving and returning does not make old packets new again
  await c.emit('room', { self: 'me000001', players: players.slice(0, 1) }); assert.equal((await c.call('peers')).length, 0)
  await c.emit('room', { self: 'me000001', players }); await from('p2', gift)
  assert.equal(await coins(), start + 70)
  // an old position arriving late must not revive a released hook
  await from('p2', packet('aaaaaa', 10, pos({ hs: 1 }))); await from('p2', packet('aaaaaa', 12, pos(), { t: 'hook', st: 0, hk: 0, x: 0, y: 0, z: 0 })); await from('p2', packet('aaaaaa', 11, pos({ hs: 1 })))
  await c.until(() => !window.IUArenaTest.peers()[0].hook)
  // a very short hook (start and end in one packet) is still shown
  await from('p2', packet('aaaaaa', 13, pos(), { t: 'hook', st: 1, hk: 0, x: 5, y: 50, z: 5 }, { t: 'hook', st: 0, hk: 0, x: 5, y: 50, z: 5 }))
  // what someone carries with the Ground Grabber appears and goes away
  await from('p2', packet('aaaaaa', 14, pos(), { t: 'hook', st: 0, hk: 1, x: 0, y: 0, z: 0, gr: [2, 2, 2, 'dirt', 7233078, 0] }))
  assert.equal((await c.call('peers'))[0].carries, true)
  await from('p2', packet('aaaaaa', 15, pos(), { t: 'hook', st: 0, hk: 1, x: 0, y: 0, z: 0, gr: 0 }))
  assert.equal((await c.call('peers'))[0].carries, false)
  // fakes: strangers, wrong shapes, someone else's things, our own id
  const before = [await coins(), await c.call('received')]
  const fakes = [null, 5, 'x', {}, { v: 1 }, packet('aaaaaa', 20), packet('aaaaaa', 21, null, 1, 'a', [], { t: '__proto__' }, { t: 'leave', id: 'me000001' }),
    packet('aaaaaa', 22, { t: 'gift', to: 'me000001', k: 'coin', n: -5 }, { t: 'gift', to: 'me000001', k: 'coin', n: 1e400 }, { t: 'gift', to: 'me000001', k: 'hook', h: 'constructor' }),
    packet('aaaaaa', 23, { t: 'hit', target: 'me000001', mode: 'bump', attacker: 'p2', dmg: 10 }, { t: 'hit', target: 'me000001', mode: 'burn', attacker: 'p9', dmg: 10 }, { t: 'hit', target: 'me000001', mode: 'toString', attacker: 'p2' }),
    packet('aaaaaa', 24, { t: 's', e: 5, p: {} }, { t: 'hook', st: 1, x: 'a' }, { t: 'kill', killer: 'me000001', vkind: 'enemy', vname: 'Nobody', reward: 1e9 }),
    packet('aaaaaa', 25, { t: 'wed', op: { o: 'crater', id: 'q', x: 0, y: 0, z: 0, r: 1e9 } }, { t: 'wed', op: { o: 'dig', id: 'q2', I: '0_0_0', x: 0, y: 40, z: 0, r: 3 } }, { t: 'throw', id: 'other-pc1', owner: 'me000001' }, { t: 'bag', id: 'zz-bag', x: 0, y: 0, z: 0, n: 5 }),
    packet('aaaaaa', 26, { t: '+', id: 1, i: 0, total: 1e9, d: 'x' }, { t: '+', id: 1, i: 0, total: 2, d: '{' }, { t: '+', id: 1, i: 1, total: 2, d: '{' })]
  for (const f of fakes) { await from('p2', f); await from('stranger', f); await from('me000001', f) }
  await from('stranger', packet('bbbbbb', 1, pos(), { t: 'gift', to: 'me000001', k: 'coin', n: 9 }))
  assert.deepEqual([await coins(), await c.call('received')], before)
  assert.equal((await c.call('peers')).length, 1)
  // a kill pays what our own table says, whatever the message claims
  await from('p2', packet('aaaaaa', 30, { t: 'kill', killer: 'me000001', vkind: 'enemy', vname: 'Grappler', reward: 999999, gems: 5 }))
  assert.equal(await coins(), before[0] + 30)
  // a message in pieces
  const text = JSON.stringify({ t: 'gift', to: 'me000001', k: 'coin', n: 4, pad: 'x'.repeat(1400) })
  await from('p2', packet('aaaaaa', 31, { t: '+', id: 7, i: 1, total: 2, d: text.slice(800) })); await from('p2', packet('aaaaaa', 32, { t: '+', id: 7, i: 0, total: 2, d: text.slice(0, 800) }))
  assert.equal(await coins(), before[0] + 34)
  await sleep(500); assert.equal(await c.frame.evaluate(() => window.__qa.blocked), '')
  await c.page.close()
  console.log('OK · messages: repeats once, late ones ignored, fakes rejected, names never taken from a message')
}

async function phone(browser) {
  const c = await open(browser, { phone: true })
  await sleep(1500); await c.shot('menu-phone')
  await c.frame.locator('#playSolo').tap(); await c.until(() => window.IUArenaTest.state() === 'playing')
  await sleep(1000)
  await c.frame.locator('#btnShoot').tap(); await sleep(700); await c.shot('play-phone')
  assert.equal(await c.frame.evaluate(() => innerWidth), 390)
  const fit = await c.frame.evaluate(() => [...document.querySelectorAll('#touch button:not(.hidden)')].map((b) => [b.id, b.getBoundingClientRect()]).filter(([, r]) => r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight).map(([id]) => id))
  assert.deepEqual(fit, [])
  assert.ok(await c.frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const over = await c.frame.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; return ['#hpBar', '#coins', '#btnMenu', '#btnBag', '#topRight'].filter((q) => hit(r(q), r('#topCenter'))) })
  assert.deepEqual(over, [])
  await c.frame.locator('#btnMenu').tap(); assert.equal(await c.call('state'), 'paused'); await c.shot('pause-phone')
  await c.page.close()
  console.log('OK · phone 390 × 844: menu, shoot button, pause, nothing off screen')
}

async function outside(browser) {
  const page = await browser.newPage(); page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setContent(html); await page.waitForFunction(() => !!window.IUArenaTest)
  assert.ok(await page.evaluate(() => document.getElementById('playPublic').classList.contains('hidden')))
  await page.click('#playSolo'); await page.waitForFunction(() => window.IUArenaTest.state() === 'playing')
  await page.close()
  console.log('OK · opened outside Arena: solo works, online is hidden')
}

;(async () => {
  fs.mkdirSync('qa/out', { recursive: true })
  setTimeout(() => { console.error('gave up after 8 minutes', errors); process.exit(1) }, 480000).unref()
  const all = { solo, saves, duo, messages, phone, outside }, only = process.argv.slice(2)
  const browser = await chromium.launch()
  try { for (const k in all) if (!only.length || only.includes(k)) { await all[k](browser); assert.deepEqual(errors, []) } console.log('OK · arena checks (local simulation, not the real site)') }
  finally { await browser.close() }
})().catch((e) => { console.error(e, errors); process.exitCode = 1 })
