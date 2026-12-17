// Builds arena/index.html: the whole game in one file for IU Arena (no network, no CDN, no PeerJS, no service worker).
// Run with: npm run build:arena
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const debug = process.argv[2]; // a file name: write a readable build there instead
const read = (f) => readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');

const out = await build({
  entryPoints: [path.join(root, 'js/main.js')],
  bundle: true, write: false, format: 'iife', target: 'es2020', minify: !debug, charset: 'utf8', legalComments: 'none',
  define: { __ARENA__: 'true' },
  alias: { 'three/addons': 'three/examples/jsm' },
  absWorkingDir: root, logLevel: 'warning',
  plugins: [{
    name: 'arena-platform',
    setup(b) { b.onResolve({ filter: /^\.\/platform\.js$/ }, () => ({ path: path.join(root, 'js/platform-iu.js') })); },
  }],
});
const js = out.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const css = (await build({ stdin: { contents: read('style.css'), loader: 'css' }, write: false, minify: true, charset: 'utf8' })).outputFiles[0].text;

const once = (s, a, b) => { if (s.split(a).length !== 2) throw new Error(`index.html: expected exactly one "${a}"`); return s.replace(a, () => b); };
let html = read('index.html')
  .replace(/[ \t]*<!-- pages-only[\s\S]*?<!-- \/pages-only -->\n?/g, '')
  .replace(/<!-- arena-only\n([\s\S]*?)\s*\/arena-only -->/g, (m, a) => a.trim());
if (!html.includes('style.css')) html = once(html, '</head>', `  <style>${css}</style>\n</head>`);
else html = once(html, '<link rel="stylesheet" href="style.css" />', `<style>${css}</style>`);
html = once(html, '<script type="module" src="js/main.js"></script>', `<script>${js}</script>`);
html = once(html, '<head>', `<head>\n<!--\nSky Grapple for IU Arena. Built from the sources with "npm run build:arena": edit those, not this file.\nIncludes three.js 0.160.0 and parts of its examples:\n\n${read('licenses/three.txt').trim()}\n-->`);

// what must never be in this version
const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /RTCPeerConnection/, /sendBeacon/, /importScripts/, /serviceWorker/, /\bnew Worker\b/, /localStorage/, /sessionStorage/, /indexedDB/, /document\.cookie/, /\beval\s*\(/, /\bnew Function\b/, /\bimport\s*\(/, /document\.write/, /window\.(parent|top)\b/, /unpkg|jsdelivr|peerjs/i, /(?:src|href)\s*=\s*["'](?!data:)/i, /@import|(?<![\w$])url\((?!["']?data:)/i, /location\.reload/];
const body = html.replace(/<!--[\s\S]*?-->/g, '');
const bad = banned.filter((re) => re.test(body)).map((re) => `${re} … ${body.slice(Math.max(0, body.search(re) - 60), body.search(re) + 60)}`);
if (bad.length) { console.error('Not allowed in the Arena build:\n' + bad.join('\n')); process.exit(1); }

mkdirSync(path.join(root, 'arena'), { recursive: true });
writeFileSync(debug || path.join(root, 'arena/index.html'), html);
console.log(`${debug || 'arena/index.html'} · ${(Buffer.byteLength(html) / 1024).toFixed(0)} KiB`);
