'use strict';
// 27.12: быстрый вход — модули одним разом, сжатая оболочка, ранние ответы, HTTP/2 в nginx (deploy/http2.sh).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { startServer } = require('./helpers');

const JS = path.join(__dirname, '..', 'public/assets/js');
let srv;
before(async () => { srv = await startServer(); });
after(() => srv.stop());

const raw = (url, headers = {}) => new Promise((ok, bad) => {
  http.get(srv.base + url, { headers }, (r) => { const b = []; r.on('data', (d) => b.push(d)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(b) })); }).on('error', bad);
});

test('страница сразу называет все модули входа, модерация — по требованию', async () => {
  assert.ok(!(await raw('/')).body.toString().includes('modulepreload'), 'по HTTP/1.1 — как раньше: иначе десятки соединений');
  const page = (await raw('/', { priority: 'u=0, i' })).body.toString();   // так браузер спрашивает по HTTP/2
  const listed = [...page.matchAll(/<link rel="modulepreload" href="\/assets\/js\/([\w-]+\.js)\?v=[a-f0-9]{10}">/g)].map((m) => m[1]);
  assert.equal(new Set(listed).size, listed.length, 'каждый — один раз');
  // тот же обход, что делает браузер: main.js и всё, что он подключает по цепочке
  const need = new Set(); const walk = (f) => { if (need.has(f)) return; need.add(f); for (const m of fs.readFileSync(path.join(JS, f), 'utf8').matchAll(/\b(?:from|import)\s*'\.\/([\w-]+\.js)'/g)) walk(m[1]); };
  walk('main.js'); need.delete('main.js');
  assert.deepEqual([...listed].sort(), [...need].sort());
  assert.ok(!listed.includes('admin.js'));
  assert.ok(page.indexOf('modulepreload') < page.indexOf('<script type="module"'));
});

test('стили и модули — сжатыми, без сжатия — целиком, с тем же содержимым', async () => {
  const v = /app\.css\?v=([a-f0-9]{10})/.exec((await raw('/')).body.toString())[1];
  for (const f of ['/assets/app.css', '/assets/js/main.js']) {
    const plain = await raw(`${f}?v=${v}`);
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.match(plain.headers['cache-control'], /immutable/);
    let z; for (let i = 0; i < 100; i++) { z = await raw(`${f}?v=${v}`, { 'accept-encoding': 'gzip, br' }); if (z.headers['content-encoding']) break; await new Promise((r) => setTimeout(r, 100)); }
    assert.equal(z.headers['content-encoding'], 'br'); assert.equal(z.headers.vary, 'Accept-Encoding');
    assert.ok(z.body.length < plain.body.length / 2);
    assert.deepEqual(zlib.brotliDecompressSync(z.body), plain.body);
    assert.equal((await raw(`${f}?v=${v}`, { 'if-none-match': z.headers.etag })).status, 304);
  }
  assert.match((await raw('/assets/js/main.js')).headers['cache-control'], /no-cache/);
  assert.equal((await raw('/assets/js/net-takogo.js')).status, 404);
});

test('ранние ответы забирает api() — один раз, не дошли — спрашивает снова', async () => {
  const calls = []; const answer = (n) => ({ ok: true, json: async () => ({ n }) });
  global.window = { tgEarly: { '/api/me': Promise.resolve(answer('рано')), '/api/config': Promise.resolve(null) } };
  global.navigator ??= { userAgent: '' }; global.localStorage = { getItem: () => null }; global.document = { querySelector: () => null, getElementById: () => null, documentElement: {} }; global.location = { search: '', pathname: '/' };
  global.fetch = async (u) => { calls.push(u); return answer('сейчас'); };
  const { api } = await import(path.join(JS, 'core.js'));
  assert.equal((await api('GET', '/api/me')).n, 'рано');
  assert.equal((await api('GET', '/api/me')).n, 'сейчас');
  assert.equal((await api('GET', '/api/config')).n, 'сейчас');
  assert.deepEqual(calls, ['/api/me', '/api/config']);
});

test('/api/config не скачивается заново, пока не изменился', async () => {
  const a = await raw('/api/config'); const { etag } = a.headers;
  assert.equal(a.status, 200); assert.ok(etag); assert.match(a.headers['cache-control'], /no-cache/); assert.ok(JSON.parse(a.body).categories);
  const b = await raw('/api/config', { 'If-None-Match': etag });
  assert.equal(b.status, 304); assert.equal(b.body.length, 0);
  assert.equal((await raw('/api/config', { 'If-None-Match': '"old"' })).status, 200);
});

test('deploy/http2.sh: включает, повторно не портит, возвращает; ошибка nginx — прежний файл', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h2-')); const site = path.join(dir, 'site'); const tls = path.join(dir, 'tls'); const ok = path.join(dir, 'ok'); const bad = path.join(dir, 'bad');
  const was = 'server {\n    listen [::]:443 ssl ipv6only=on; # managed by Certbot\n    listen 443 ssl; # managed by Certbot\n}\nserver {\n    listen 80;\n}\n';
  fs.writeFileSync(site, was); fs.writeFileSync(tls, 'ssl_protocols TLSv1.2 TLSv1.3;\nssl_prefer_server_ciphers off;\n');
  fs.writeFileSync(ok, '#!/bin/sh\nexit 0\n', { mode: 0o755 }); fs.writeFileSync(bad, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const run = (nginx, ...a) => spawnSync('bash', [path.join(__dirname, '..', 'deploy/http2.sh'), ...a], { env: { PATH: process.env.PATH, NGINX_SITE: site, NGINX_TLS: tls, NGINX: nginx }, encoding: 'utf8' });
  assert.equal(run(bad).status, 1); assert.equal(fs.readFileSync(site, 'utf8'), was);
  for (let i = 0; i < 2; i++) assert.match(run(ok).stdout, /Готово\. HTTP\/2 включён/);
  assert.equal(fs.readFileSync(site, 'utf8'), was.replaceAll('443 ssl', '443 ssl http2'));
  run(ok, 'off'); assert.equal(fs.readFileSync(site, 'utf8'), was);
  run(ok, 'tls12'); assert.match(fs.readFileSync(tls, 'utf8'), /^ssl_protocols TLSv1\.2;/);
  run(ok, 'tls13'); assert.match(fs.readFileSync(tls, 'utf8'), /^ssl_protocols TLSv1\.2 TLSv1\.3;/);
  fs.rmSync(dir, { recursive: true });
});
