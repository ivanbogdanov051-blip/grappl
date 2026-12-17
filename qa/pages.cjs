// Checks the GitHub Pages version (plain ES modules + CDN + PeerJS).   Run with: node qa/pages.cjs
// Needs internet for the CDN. It never joins the real public lobby.
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { chromium } = require('playwright')
const PORT = 8123, base = `http://localhost:${PORT}/index.html`
const sleep = (n) => new Promise((r) => setTimeout(r, n))

;(async () => {
  const server = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT }, stdio: 'ignore' })
  const browser = await chromium.launch()
  try {
    await sleep(500)
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' })
    const page = await ctx.newPage(); page.setDefaultTimeout(90000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const old = { name: 'Vanya', coins: 345, up: { range: 2 }, abil: { dash: true }, quality: 'low', gems: 3, sens: 1.4, hooks: {}, passive: {}, hidden: {} }
    await page.addInitScript((s) => { if (!localStorage.skygrapple_save_v1) localStorage.skygrapple_save_v1 = JSON.stringify(s) }, old)
    await page.goto(base)
    await page.waitForFunction(() => !!window.game)
    const menu = await page.evaluate(() => ({ peer: typeof Peer, online: !document.getElementById('playPublic').classList.contains('hidden'), room: !document.getElementById('createRoom').classList.contains('hidden'), coins: game.save.coins, range: game.save.up.range, name: document.getElementById('nameInput').value }))
    assert.deepEqual(menu, { peer: 'function', online: true, room: true, coins: 345, range: 2, name: 'Vanya' })
    await page.screenshot({ path: 'qa/out/pages-menu.png' })
    await page.click('#playSolo')
    await page.waitForFunction(() => game.running && game.player.onGround)
    // a round: fall off -> coins dropped, 5 s later back at spawn; then leave to the menu
    const round = await page.evaluate(() => {
      const p = game.player, sim = (s) => { for (let i = 0; i < s * 60; i++) { game.time += 1 / 60; game.step(1 / 60) } }
      game.renderer.setAnimationLoop(null); const rr = game.renderer.render.bind(game.renderer); game.renderer.render = () => {}
      p.pos.set(400, -400, 400); sim(0.1)
      const died = p.dead, coins = game.save.coins
      sim(5.2)
      const back = !p.dead && p.safe
      game.save.coins = 100; game.buy('speed', 0); game.buy('speed', 0) // the same purchase arriving twice
      const bought = [game.save.coins, game.save.up.speed]
      game.renderer.render = rr
      return { died, coins, back, bought, stored: JSON.parse(localStorage.skygrapple_save_v1) }
    })
    assert.equal(round.died, true); assert.equal(round.coins, 0); assert.equal(round.back, true)
    assert.deepEqual(round.bought, [80, 1])
    assert.equal(round.stored.coins, 80); assert.equal(round.stored.up.speed, 1); assert.equal(round.stored.name, 'Vanya'); assert.equal(round.stored.sens, 1.4)
    await page.evaluate(() => { document.getElementById('toMenu').click() })
    await page.waitForFunction(() => window.game && !game.running && !document.getElementById('menu').classList.contains('hidden') && game.save.coins === 80)
    assert.deepEqual(errors, [])
    console.log('OK · pages: menu, old save, start, death, respawn, purchase, back to menu')

    // two players in a private PeerJS room with a random code
    if (process.argv.includes('--online')) {
      const open = async () => { const q = await (await browser.newContext({ serviceWorkers: 'block', viewport: { width: 400, height: 300 } })).newPage(); q.setDefaultTimeout(60000); q.on('pageerror', (e) => errors.push(e.message)); await q.addInitScript(() => { if (!localStorage.skygrapple_save_v1) localStorage.skygrapple_save_v1 = '{"quality":"low"}' }); await q.goto(base); await q.waitForFunction(() => !!window.game); await q.evaluate(() => { game.renderer.render = () => {} }); return q } // no picture: two pages without a graphics card are too slow
      await page.close()
      const a = await open(); await a.click('#createRoom'); await a.waitForFunction(() => game.net.ready)
      const code = await a.evaluate(() => game.roomCode)
      const b = await open(); await b.fill('#roomInput', code); await b.click('#joinRoom')
      await b.waitForFunction(() => game.remotes.size > 0 && [...game.remotes.values()].some((r) => r.kind === 'player'))
      const hook = (v) => b.waitForFunction((v) => [...game.remotes.values()].some((r) => r.kind === 'player' && r.hookVisible === v), v)
      await a.evaluate(() => { game.player.pitch = 0.2; game.shootHook() }); await hook(true)
      await a.evaluate(() => game.cancelHook()); await hook(false)
      await a.click('#toMenu', { force: true, timeout: 1000 }).catch(() => a.evaluate(() => document.getElementById('toMenu').click()))
      await b.waitForFunction(() => ![...game.remotes.values()].some((r) => r.kind === 'player'))
      assert.deepEqual(errors, [])
      console.log('OK · pages: PeerJS private room, hook start and end, leaving')
    }

    if (process.argv.includes('--autotest')) {
      const t = await ctx.newPage(); t.setDefaultTimeout(560000)
      await t.goto(base + '?autotest')
      const txt = await (await t.waitForFunction(() => { const e = document.getElementById('autotest'); return e && e.textContent.startsWith('AUTOTEST') && e.textContent })).jsonValue()
      require('node:fs').writeFileSync('qa/out/autotest.json', txt.slice(9))
      const log = JSON.parse(txt.slice(9))
      assert.deepEqual(log.errors, [])
      console.log('OK · pages: built-in autotest, sections:', Object.keys(log).length)
    }
  } finally { await browser.close(); server.kill() }
})().catch((e) => { console.error(e); process.exitCode = 1 })
