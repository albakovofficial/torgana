// Картинки разделов и подразделов (public/assets/pics/*.webp), плоские: npm i three@0.170 playwright, затем FLAT=1 node render.mjs [id …] → flat/<id>.png
// (без FLAT — объёмные, в out/). Модели — m1.js, m2.js, m3.js, models.js; детали и свет — kit.js. Готовое: обрезать по контуру, 360×270, webp.
// cat-<раздел>.webp — копии: cars, houses, vacancies, repair, laptops, men, furniture, bikes, coins, dogs, commercial.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const D = path.dirname(new URL(import.meta.url).pathname); const OUT = D + (process.env.FLAT ? '/flat' : '/out'); const html = `<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><script type="module">import{render,cfg}from'/kit.js';import{M}from'/models.js';cfg.flat=location.search==='?flat';window.go=(id)=>render(M[id]);window.ids=Object.keys(M);</script>`;
const s = http.createServer((q, a) => { const f = path.join(D, q.url.split('?')[0]); if (q.url.split('?')[0] === '/') { a.setHeader('content-type', 'text/html'); a.end(html); } else if (fs.existsSync(f)) { a.setHeader('content-type', 'text/javascript'); a.end(fs.readFileSync(f)); } else { a.statusCode = 404; a.end(); } }).listen(8099);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const p = await b.newPage(); p.on('pageerror', (e) => console.log(e.message)); p.on('console', (m) => m.type() === 'error' && console.log(m.text()));
await p.goto('http://localhost:8099/' + (process.env.FLAT ? '?flat' : '')); await p.waitForFunction(() => window.ids);
fs.mkdirSync(OUT, { recursive: true }); const only = process.argv.slice(2); for (const id of (await p.evaluate(() => window.ids)).filter((x) => !only.length || only.includes(x))) { fs.writeFileSync(`${OUT}/${id}.png`, Buffer.from((await p.evaluate((i) => window.go(i), id)).split(',')[1], 'base64')); }
await b.close(); s.close();
