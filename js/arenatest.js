// IUArenaTest: lets the Arena check drive the real game. Every answer is read from the running game, nothing is made up.
import { store } from './platform.js';

export function installArenaTest(game) {
  const online = () => !!(game.net && game.net.ready);
  globalThis.IUArenaTest = {
    state() {
      if (!game.running) return 'menu';
      if (game.shopOpen) return 'shop';
      if (game.ui.paused()) return 'paused';
      return game.player.dead ? 'respawning' : 'playing';
    },
    // a real checkpoint: the same write a purchase makes
    save() { game.persist(true); return !store.failed && !store.locked; },
    progress() { return store.line; },
    // goes online from wherever you are (the menu or a solo game). Calling it again changes nothing
    join() {
      if (game.net) return true;
      if (!game.running) game.start('public'); else game.goOnline('public');
      return !!game.net;
    },
    // one real move that the others can see: a jump, or the hook when your feet are off the ground
    send() {
      const p = game.player;
      if (!online() || !game.running || p.dead || p.stunT > 0) return false;
      if (p.onGround) { p.jump(); return true; }
      const before = p.hook.state;
      if (before === 0) p.shoot(); else p.cancel();
      game.syncHook();
      return p.hook.state !== before;
    },
    received() { return game.net ? game.net.received : 0; },
    // read-only look at the other players, as they are drawn right now
    peers() {
      return [...game.remotes.values()].filter((r) => r.kind === 'player').map((r) => ({ id: r.id, name: r.name, hook: r.hookVisible, rope: r.rope.mesh.visible, carries: !!r.held, height: r.pos.y }));
    },
  };
}
