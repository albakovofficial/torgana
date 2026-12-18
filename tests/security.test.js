'use strict';
// 1.111.0 — аудит безопасности: ключи сессий в базе только отпечатками, запросы с чужих сайтов (в т. ч. Origin: null),
// фото без координат съёмки, CSV без формул, права модератора — только с подтверждённой почтой.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, client } = require('./helpers');

let srv; let anna;
before(async () => { srv = await startServer(); anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' }); });
after(async () => { await srv.stop(); });
const dbOf = () => new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db'));

test('в базе — отпечаток ключа сессии, а не сам ключ; копия базы не даёт войти', async () => {
  const tok = anna.cookie.split('=')[1];
  const db = dbOf();
  const rows = db.prepare('SELECT token FROM sessions').all().map((r) => r.token);
  db.close();
  assert.ok(!rows.includes(tok), 'открытого ключа в базе нет');
  assert.ok(rows.includes(crypto.createHash('sha256').update(tok).digest('hex')));
  const thief = client(srv.base);
  const r = await thief.get('/api/me', { cookie: `tg_sid=${rows[0]}` });
  assert.equal(r.data.user, null, 'отпечатком из базы войти нельзя');
  assert.equal((await anna.get('/api/me')).data.user.name, 'Анна', 'сам пользователь по-прежнему вошёл');
});

test('изменяющий запрос с чужого сайта или с Origin: null — 403, а не ошибка сервера', async () => {
  for (const origin of ['https://evil.example', 'null', 'garbage']) {
    const r = await anna.patch('/api/me', { name: 'Взлом' }, { origin });
    assert.equal(r.status, 403, origin);
  }
  assert.equal((await anna.get('/api/me')).data.user.name, 'Анна');
});

test('из фото убираются координаты и комментарии, поворот остаётся', async () => {
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
  const d = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from('GPS 55.7539 37.6208')]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 0]), d]); app1.writeUInt16BE(d.length + 2, 2);
  const cm = Buffer.from('Иван!'); const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0, cm.length + 2]), cm]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1, com, Buffer.from([0xff, 0xda, 0, 2, 9, 9, 0xff, 0xd9])]);
  const r = await anna.post('/api/uploads', { data: `data:image/jpeg;base64,${jpg.toString('base64')}` });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const file = Buffer.from(await (await fetch(srv.base + r.data.url)).arrayBuffer());
  assert.ok(!file.includes(Buffer.from('GPS 55.7539')), 'координат нет');
  assert.ok(!file.includes(Buffer.from('Иван!')), 'комментария нет');
  const at = file.indexOf(Buffer.from([0x01, 0x12])); // тег поворота в новом EXIF (little-endian: 12 01)
  assert.ok(file.includes(Buffer.from('Exif')) && (file.indexOf(Buffer.from([0x12, 0x01, 0x03, 0x00])) > 0 || at > 0), 'поворот сохранён');
});

test('CSV: текст с = + - @ не становится формулой', () => {
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'lib', 'business.js'), 'utf8');
  const body = /const q = \(v\) => \{([\s\S]*?)\};/.exec(src)[0];
  const q = eval(`(${body.slice('const q = '.length, -1)})`); // eslint-disable-line no-eval
  assert.equal(q('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(q('@SUM(1)'), '"\'@SUM(1)"');
  assert.equal(q('-500'), '"-500"', 'обычное отрицательное число — как есть');
  assert.equal(q('Диван'), '"Диван"');
});

test('старые сессии (до 1.111.0) при запуске переводятся в отпечатки — никого не разлогинивает', async () => {
  const raw = crypto.randomBytes(32).toString('hex');
  let db = dbOf();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(raw, anna.user.id, Date.now(), Date.now() + 86400000);
  db.prepare("DELETE FROM settings WHERE key = 'sessions-hashed'").run();
  db.close();
  srv = await srv.restart();
  const c = client(srv.base);
  assert.equal((await c.get('/api/me', { cookie: `tg_sid=${raw}` })).data.user.name, 'Анна');
});
