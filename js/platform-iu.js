// IU Arena version of platform.js: rooms and saves go through the IUArena object that the site puts on the page.
import { cleanProgress, cleanSettings, progressLine } from './save.js';
import { iu } from './net-iu.js';
import { randomName, isCallsign } from './callsign.js';

export { IuNet as Net } from './net-iu.js';
export { installArenaTest } from './arenatest.js';

export const IN_ARENA = true;
export const onlineAvailable = () => !!iu;
export const makeName = (old) => (isCallsign(old) ? old : randomName());
export const reload = null; // a page inside Arena must not reload itself: the game resets in place
export function setupInstall() { /* not an installable app inside Arena */ }

const PROGRESS = 'progress.v1', SETTINGS = 'settings.v1';

export const store = {
  line: '',        // the last checkpoint as a short text (what IUArenaTest.progress() reports)
  locked: false,   // the stored progress couldn't be read or is newer than this build: never overwrite it
  pending: false,  // written, but not confirmed by a 'saved' event yet
  failed: false,
  onChange: null,
  last: {},

  load(def) {
    const read = (key) => {
      if (!iu) return null;
      const raw = iu.storage.getItem(key);
      if (raw === null || raw === undefined) return null;
      this.last[key] = raw;
      let v = null;
      try { v = JSON.parse(raw); } catch (e) { /* damaged: handled below */ }
      return { raw, v: v && typeof v === 'object' ? v : null };
    };
    let settings = {}, progress = cleanProgress({});
    try { const r = read(SETTINGS); if (r && r.v) settings = cleanSettings(r.v); } catch (e) { console.warn('[save] settings', e); }
    try {
      const r = read(PROGRESS);
      if (r && r.v && Number(r.v.v) > 1) this.locked = true;
      else if (r && r.v) progress = cleanProgress(r.v);
      else if (r) iu.storage.setItem('progress.v1.damaged', r.raw.slice(0, 60000)); // keep the unreadable text for a look later
    } catch (e) { console.warn('[save] progress', e); this.locked = true; }
    this.line = progressLine(progress);
    if (iu) iu.on('saved', () => { this.pending = false; if (this.onChange) this.onChange(); });
    return { ...def, ...settings, ...progress };
  },
  write(key, obj) {
    if (!iu) return true; // opened outside Arena: play without saving
    const text = JSON.stringify(obj);
    if (this.last[key] === text) return true;
    try {
      iu.storage.setItem(key, text);
      this.last[key] = text; this.pending = true; this.failed = false;
    } catch (e) { console.warn('[save]', e); this.failed = true; }
    if (this.onChange) this.onChange();
    return !this.failed;
  },
  saveSettings(save) { this.write(SETTINGS, { v: 1, ...cleanSettings(save) }); },
  saveProgress(save) {
    if (this.locked) return;
    const p = cleanProgress(save);
    if (this.write(PROGRESS, { v: 1, ...p })) this.line = progressLine(p);
  },
};
