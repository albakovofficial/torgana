'use strict';

// Доверие: проверка бизнеса и письмо для галочки бренда. 1.79.0: вход через Яндекс ID и VK ID убран —
// маршрутов нет, прежние привязки удаляются при запуске, подтверждённый телефон остаётся.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, startSmtp, registerUser, client, publish } = require('./helpers');

let srv; let smtp; let admin; let anna;

before(async () => {
  smtp = await startSmtp();
  srv = await startServer({ PUBLIC_URL: 'http://torgana.test', MAIL_TICK_MS: '150' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
});
after(async () => { await srv.stop(); await smtp.close(); });

test('проверка бизнеса: контрольные суммы, заявка, решение модератора, значок у объявлений', async () => {
  assert.equal((await anna.post('/api/me/business', { name: 'ИП Смирнова А. А.', inn: '500100732258', ogrn: '304500116000157' })).status, 400, 'ИНН с ошибкой');
  assert.equal((await anna.post('/api/me/business', { name: 'ИП Смирнова А. А.', inn: '7707083893', ogrn: '304500116000157' })).status, 400, 'у ИП ИНН из 12 цифр');
  const r = await anna.post('/api/me/business', { name: 'ИП Смирнова А. А.', inn: '500100732259', ogrn: '304500116000157' });
  assert.equal(r.data.business.status, 'pending');
  assert.equal(r.data.business.kind, 'ip');
  assert.equal((await admin.get('/api/admin/stats')).data.biz, 1);
  assert.equal((await admin.get('/api/admin/users?f=biz')).data.items[0].id, anna.user.id);
  assert.equal((await admin.post(`/api/admin/users/${anna.user.id}/business`, { decision: 'reject' })).status, 400, 'отказ — с причиной');
  await admin.put('/api/admin/mail', { host: '127.0.0.1', port: smtp.port, security: 'none', user: smtp.user, pass: smtp.pass, from: 'no-reply@torgana.test' });
  assert.equal((await admin.post(`/api/admin/users/${anna.user.id}/business`, { decision: 'approve' })).status, 400, '1.108.0: без пунктов проверки — нельзя');
  assert.equal((await admin.post(`/api/admin/users/${anna.user.id}/business`, { decision: 'approve', checks: { egrul: true, name: true } })).status, 400, 'не все пункты — нельзя');
  assert.equal((await admin.post(`/api/admin/users/${anna.user.id}/business`, { decision: 'approve', checks: { egrul: true, name: true, ogrn: true } })).status, 200);
  await smtp.waitFor((m) => m.to === 'anna@test.local' && /Статус продавца подтверждён/.test(m.subject));
  const id = await publish(anna, admin, { title: 'Шкаф купе', category: 'home', city: 'Казань', price: 15000 });
  const seller = (await client(srv.base).get(`/api/listings/${id}`)).data.seller;
  assert.deepEqual(seller.badges.biz, { kind: 'ИП', name: 'ИП Смирнова А. А.' });
  assert.equal((await client(srv.base).get(`/api/users/${anna.user.id}`)).data.user.badges.biz.kind, 'ИП');
  assert.ok((await admin.get('/api/admin/log')).data.items.some((i) => i.action === 'biz-verified'));
});

describe('письмо-подтверждение для галочки', () => {
  // 1.61.0: текст письма для галочки «Проверенный бизнес» — с сервера (сайт и приложение).
  const assert = require('node:assert/strict');
  const { startServer, registerUser } = require('./helpers');

  let srv; let shop;
  before(async () => {
    srv = await startServer();
    shop = await registerUser(srv.base, { name: 'Магазин', email: 'shop@test.local' });
  });
  after(() => srv.stop());

  test('текст письма-подтверждения — с сервера, с данными ИП и кодом заявки', async () => {
    assert.equal((await shop.post('/api/me/business', { name: 'ИП Смирнова А. А.', inn: '500100732259', ogrn: '304500116000157' })).status, 200);
    const r = await shop.get('/api/me/trademark');
    assert.equal(r.status, 200);
    assert.match(r.data.code, /^TG-[0-9A-F]{6}$/);
    assert.ok(r.data.letter.includes('shop@test.local') && r.data.letter.includes('ИП Смирнова А. А.') && r.data.letter.includes('ОГРНИП 304500116000157'));
    assert.ok(r.data.letter.includes(`Код заявки: ${r.data.code}`));
    assert.ok(!r.data.letter.includes('печать'), 'у ИП — без печати');
  });
});

describe('вход через Яндекс ID и VK ID убран (1.79.0)', () => {
  let srv2; let user;
  before(async () => {
    srv2 = await startServer();
    user = await registerUser(srv2.base, { name: 'Анна', email: 'anna@test.local' });
  });
  after(() => srv2.stop());

  test('маршрутов нет; прежняя привязка удаляется, подтверждённый телефон и вход по паролю остаются', async () => {
    const guest = client(srv2.base);
    assert.equal((await guest.get('/api/config')).data.oauth, undefined, 'приложения старых версий не покажут кнопок');
    assert.equal((await guest.post('/api/auth/oauth/yandex/start', { consent: true })).status, 404);
    assert.equal((await guest.get('/api/auth/oauth/vk/callback?code=x&state=y')).status, 404);
    assert.equal((await user.get('/api/admin/oauth')).status, 404);
    const file = path.join(srv2.tmp, 'data', 'torgana.db');
    const db = new DatabaseSync(file);
    db.prepare("INSERT INTO oauth_accounts (provider, provider_id, user_id, email, created_at) VALUES ('vk', '777', ?, 'anna@test.local', 0)").run(user.user.id);
    db.prepare("UPDATE users SET phone = '+79005554433', phone_verified = 1, phone_verified_via = 'vk' WHERE id = ?").run(user.user.id);
    db.close();
    srv2 = await srv2.restart();
    const again = client(srv2.base);
    assert.equal((await again.post('/api/auth/login', { email: 'anna@test.local', password: 'Password123' })).status, 200);
    assert.equal((await again.get(`/api/users/${user.user.id}`)).data.user.badges.phone, false); // 1.150.0: значок убран у всех, поле осталось для прежних версий приложения
    const db2 = new DatabaseSync(file);
    assert.equal(db2.prepare('SELECT COUNT(*) AS n FROM oauth_accounts').get().n, 0);
    db2.close();
  });
});

test('1.108.0: выданные значки — один раз заново на проверку', () => {
  const fs = require('node:fs'); const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-'));
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, biz_status TEXT, biz_note TEXT, biz_at INTEGER, tm_status TEXT, tm_note TEXT, tm_at INTEGER); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)");
  db.setting = (k, d = null) => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k); return r ? JSON.parse(r.value) : d; };
  db.saveSetting = (k, v) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, JSON.stringify(v));
  db.prepare("INSERT INTO users VALUES (1, 'verified', '', 0, 'verified', '', 0), (2, 'rejected', 'x', 0, '', '', 0)").run();
  const h = { HttpError: Error, readJson: null, requireUser: null, requireAdmin: null, str: String, now: () => 5, rateLimit: () => {} };
  require('../lib/trust')({ route: () => {}, db, h, mailer: {}, dataDir: dir });
  assert.deepEqual(db.prepare('SELECT biz_status, tm_status FROM users ORDER BY id').all().map((r) => [r.biz_status, r.tm_status]), [['pending', 'pending'], ['rejected', '']]);
  db.prepare("UPDATE users SET biz_status = 'verified' WHERE id = 1").run();
  require('../lib/trust')({ route: () => {}, db, h, mailer: {}, dataDir: dir });
  assert.equal(db.prepare('SELECT biz_status FROM users WHERE id = 1').get().biz_status, 'verified', 'второй раз — не трогаем');
});
