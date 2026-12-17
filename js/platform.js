// Where the game runs. This file is the GitHub Pages version (PeerJS + localStorage + installable app).
// The IU Arena build swaps it for platform-iu.js (see tools/build-arena.mjs), so neither version carries the other's code.
export { Net } from './net.js';

export const IN_ARENA = false;
export const onlineAvailable = () => typeof window.Peer !== 'undefined';
export const makeName = null; // players type their own name here
export const installArenaTest = null;
export const reload = () => location.reload();

const SAVE_KEY = 'skygrapple_save_v1';
export const store = {
  load(def) {
    try { return { ...def, ...JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') }; } catch (e) { return def; }
  },
  // one key holds everything here, so settings and valuables are written together
  saveSettings(save) { this.saveProgress(save); },
  saveProgress(save) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } },
};

// installable app (not inside the Claude preview)
export function setupInstall() {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http') || window.SKY_NO_ONLINE) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let deferred = null;
  const btn = document.getElementById('installBtn');
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; btn.classList.remove('hidden'); });
  btn.onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice.catch(() => {}); deferred = null; btn.classList.add('hidden'); };
  addEventListener('appinstalled', () => btn.classList.add('hidden'));
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone;
  if (ios) document.getElementById('iosHint').classList.remove('hidden');
}
