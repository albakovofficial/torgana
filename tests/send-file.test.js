'use strict';
// Отдача файлов (lib/send-file.js): прерванная загрузка закрывает файл; файл, который заменили или удалили во время отдачи, доходит целиком.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { sendFile } = require('../lib/send-file');

const SIZE = 12 * 1024 * 1024;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
let dir; let file; let srv; let port;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-')); file = path.join(dir, 'a.mp4');
  srv = http.createServer((req, res) => sendFile(res, path.join(dir, req.url.slice(1)), (st) => ({ headers: { 'Content-Length': st.size } })));
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); port = srv.address().port;
});
after(() => { srv.closeAllConnections(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
// Прочитать начало ответа и вернуть соединение — дальше решает проверка.
const begin = (name) => new Promise((ok, no) => {
  const s = net.connect(port, '127.0.0.1', () => s.write(`GET /${name} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
  s.once('error', no); s.once('data', (d) => { s.pause(); ok({ s, first: d }); });
});

test('человек закрыл страницу посреди загрузки — файл на сервере закрыт', { skip: process.platform !== 'linux' }, async () => {
  fs.writeFileSync(file, Buffer.alloc(SIZE, 1));
  const open = () => fs.readdirSync('/proc/self/fd').filter((f) => { try { return fs.readlinkSync(`/proc/self/fd/${f}`) === file; } catch { return false; } }).length;
  for (let i = 0; i < 20; i++) (await begin('a.mp4')).s.destroy();
  for (let i = 0; i < 60 && open(); i++) await pause(50);
  assert.equal(open(), 0);
});

test('файл заменили другим, а потом удалили во время отдачи — человек получает прежний целиком', async () => {
  fs.writeFileSync(file, Buffer.alloc(SIZE, 1));
  const { s, first } = await begin('a.mp4');
  fs.writeFileSync(path.join(dir, 'b'), Buffer.alloc(1000, 2)); fs.renameSync(path.join(dir, 'b'), file); fs.rmSync(file);
  const parts = [first]; s.on('data', (d) => parts.push(d)); await new Promise((ok, no) => { s.on('end', ok); s.on('error', no); s.resume(); });
  const all = Buffer.concat(parts); const body = all.subarray(all.indexOf('\r\n\r\n') + 4);
  assert.equal(body.length, SIZE);
  assert.ok(body.every((x) => x === 1));
});

test('файла нет или это папка — 404; пустой файл отдаётся', async () => {
  fs.mkdirSync(path.join(dir, 'folder')); fs.writeFileSync(path.join(dir, 'empty'), '');
  for (const [name, status] of [['none', 404], ['folder', 404], ['empty', 200]]) assert.equal((await fetch(`http://127.0.0.1:${port}/${name}`)).status, status, name);
});
