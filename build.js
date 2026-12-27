// Turns src/ into the three ready-to-use editions in dist/. Run: npm run build
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { buildSync } from 'esbuild';
const at = (...p) => path.join(import.meta.dirname, ...p), read = f => fs.readFileSync(at('src', f), 'utf8');
fs.rmSync(at('dist'), { recursive: true, force: true });
const desc = '<meta name="description" content="Timed writing for exams and practice, with a word minimum, a draft phase, automatic saving and Word export. Works offline.">';
const manifest = base => JSON.stringify({ name: 'Focus Writing', short_name: 'Focus Writing', description: 'Timed writing for exams and practice. Works offline.', start_url: base, scope: base, id: base, display: 'standalone', background_color: '#ffffff', theme_color: '#ffffff', icons: [192, 512].flatMap(n => [{ src: `${base}icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' }, { src: `${base}icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'maskable' }]) }, null, 2);
const icon = 'data:image/png;base64,' + fs.readFileSync(at('src/icon-192.png')).toString('base64');
function edition(dir, base, live) {
  const out = at('dist', dir); fs.mkdirSync(out, { recursive: true }); const put = (f, d) => fs.writeFileSync(path.join(out, f), d);
  const head = `${desc}\n<meta name="theme-color" content="#ffffff">\n<link rel="manifest" href="${base}manifest.webmanifest" data-sw="${base}sw.js">\n<link rel="icon" href="${base}icon-192.png">\n<link rel="apple-touch-icon" href="${base}icon-192.png">`;
  put('index.html', read('index.html').replace('<!--head-->', head).replace('<!--live-->', live ? '<script src="/yjs.js"></script>\n<script src="/live.js"></script>' : ''));
  put('manifest.webmanifest', manifest(base)); for (const n of [192, 512]) fs.copyFileSync(at(`src/icon-${n}.png`), path.join(out, `icon-${n}.png`));
  if (live) { put('live.js', read('live.js')); buildSync({ entryPoints: [at('src/yjs-entry.js')], bundle: true, minify: true, format: 'iife', globalName: 'Y', outfile: path.join(out, 'yjs.js') }); }
  const files = fs.readdirSync(out).sort(), h = crypto.createHash('sha256'); for (const f of files) h.update(f).update(fs.readFileSync(path.join(out, f)));
  put('sw.js', read('sw.js').replace('__VERSION__', h.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify([base, ...files.filter(f => f !== 'index.html').map(f => base + f)])));
}
edition('web', '/', true);                   // for the server: everything, with live sharing
edition('offline', './', false);             // for any static HTTPS host and for the desktop app: one person, no server
fs.writeFileSync(at('dist/Focus-Writing-Offline.html'), read('index.html').replace('<!--head-->', `${desc}\n<link rel="icon" href="${icon}">`).replace('<!--live-->', ''));
fs.rmSync(at('desktop/app'), { recursive: true, force: true }); fs.cpSync(at('dist/offline'), at('desktop/app'), { recursive: true });
console.log('Built dist/web, dist/offline, dist/Focus-Writing-Offline.html and desktop/app');
