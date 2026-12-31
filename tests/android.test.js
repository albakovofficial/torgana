'use strict';
// 1.157.0: приложение для Android — push через RuStore и Google без имён и текста, согласие, паузы, App Links.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { startServer, registerUser, client, dbOf } = require('./helpers');
const { EDITION } = require('../lib/legal');

const sa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = JSON.stringify({ type: 'service_account', project_id: 'torgana-app', client_email: 'push@torgana-app.iam', private_key: sa.privateKey.export({ type: 'pkcs8', format: 'pem' }) });
const APP = (pkg = 'ru.torgana.app') => JSON.stringify({ project_info: { project_id: 'torgana-app', project_number: '4242' }, client: [{ client_info: { mobilesdk_app_id: '1:4242:android:abc', android_client_info: { package_name: pkg } }, api_key: [{ current_key: 'AIzaDemo' }] }] });
const R1 = 'r'.repeat(40); const DEAD = 'd'.repeat(40); const G1 = `g${'g'.repeat(40)}:APA91b`;
const got = []; let logins = 0; let hub; let srv; let admin; let anna; let boris;
const rows = (id) => { const db = dbOf(srv); const n = db.prepare('SELECT token, via FROM android_tokens WHERE user_id = ? ORDER BY id').all(id); db.close(); return n; };
const until = async (fn) => { for (let i = 0; i < 100; i += 1) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } };

test.before(async () => {
  hub = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
      const out = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url === '/token') { logins += 1; const jwt = new URLSearchParams(body).get('assertion').split('.'); assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${jwt[0]}.${jwt[1]}`), sa.publicKey, Buffer.from(jwt[2], 'base64url'))); out(200, { access_token: 'google-token', expires_in: 3600 }); return; }
      const m = JSON.parse(body).message; got.push({ url: req.url, auth: req.headers.authorization, m, raw: body });
      if (m.token === DEAD) out(404, { error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } }); else out(200, {});
    });
  });
  await new Promise((r) => hub.listen(0, '127.0.0.1', r)); const at = `http://127.0.0.1:${hub.address().port}`;
  srv = await startServer({ ADMIN_EMAIL: 'admin@test.local', RUSTORE_PUSH_URL: `${at}/ru`, FCM_URL: `${at}/g`, FCM_OAUTH_URL: `${at}/token` });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  boris = await registerUser(srv.base, { name: 'Борис Секретов', email: 'boris@test.local' });
});
test.after(async () => { await srv.stop(); hub.close(); });

test('ключи: проверка, наружу не отдаются; до включения приложению нечего знать', async () => {
  assert.equal((await anna.put('/api/admin/android-push', {})).status, 403);
  assert.deepEqual((await anna.get('/api/push/android')).data, {});
  const bad = async (body, re) => { const r = await admin.put('/api/admin/android-push', body); assert.equal(r.status, 400, JSON.stringify(r.data)); assert.match(r.data.error, re); };
  await bad({ rustore: { projectId: 'proj-123456', token: '' } }, /токен/); await bad({ google: { app: '{', key: '' } }, /целиком/); await bad({ google: { app: APP('ru.other'), key: '' } }, /ru\.torgana\.app/); await bad({ google: { app: APP(), key: '{"type":"x"}' } }, /сервисного/);
  assert.equal((await admin.post('/api/admin/android-push/pause', { via: 'rustore', on: false })).status, 400, 'без ключа не включить');
  assert.equal((await admin.put('/api/admin/android-push', { rustore: { projectId: 'proj-123456', token: 'service-token' } })).status, 200);
  assert.equal((await admin.put('/api/admin/android-push', { google: { app: APP(), key: KEY } })).status, 200);
  const d = (await admin.get('/api/admin/android-push')); assert.deepEqual([d.data.rustore, d.data.google], [{ ready: true, paused: true, projectId: 'proj-123456', hasToken: true }, { ready: true, paused: true, projectId: 'torgana-app', hasKey: true }]);
  assert.ok(!JSON.stringify(d.data).includes('service-token') && !JSON.stringify(d.data).includes('PRIVATE'));
  assert.deepEqual((await anna.get('/api/push/android')).data, {}, 'на паузе — пусто');
  assert.equal((await admin.put('/api/admin/android-push', { rustore: { projectId: 'proj-123456', token: '' } })).status, 200, 'пустой токен — прежний');
});

test('согласие: по прежней редакции адрес не принимаем и ничего не шлём; окно только когда push включены', async () => {
  const set = (ed) => { const db = dbOf(srv); db.prepare('UPDATE users SET consent_ed = ? WHERE id = ?').run(ed, anna.user.id); db.close(); };
  set('30 декабря 2026 года');
  assert.equal((await anna.get('/api/me')).data.user.askConsentAndroid, false, 'push ещё не включены — не беспокоим');
  assert.equal((await admin.post('/api/admin/android-push/pause', { via: 'rustore', on: false })).status, 200);
  let me = (await anna.get('/api/me')).data.user; assert.equal(me.askConsentAndroid, true); assert.equal(me.askConsent, false, 'на iPhone заново не спрашиваем');
  assert.deepEqual((await anna.get('/api/push/android')).data, {}); assert.equal((await anna.post('/api/push/android', { token: R1, via: 'rustore' })).status, 400);
  await anna.post('/api/me/consent', { consent: true }); me = (await anna.get('/api/me')).data.user; assert.equal(me.askConsentAndroid, false);
  assert.deepEqual((await anna.get('/api/push/android')).data, { rustore: 'proj-123456' }, 'Google ещё на паузе');
  const db = dbOf(srv); assert.equal(db.prepare('SELECT consent_ed FROM users WHERE id = ?').get(anna.user.id).consent_ed, EDITION); db.close();
});

test('RuStore: в сообщении общая фраза и ключ, настоящий текст — у нас и один раз; мёртвый адрес удаляется', async () => {
  assert.equal((await anna.post('/api/push/android', { token: 'коротко', via: 'rustore' })).status, 400); assert.equal((await anna.post('/api/push/android', { token: R1, via: 'apple' })).status, 400);
  await anna.post('/api/push/android', { token: R1, via: 'rustore' }); await anna.post('/api/push/android', { token: DEAD, via: 'rustore' }); assert.equal(rows(anna.user.id).length, 2);
  const lid = (await anna.post('/api/listings', { title: 'Редкий велосипед', category: 'hobby', city: 'Казань', price: '1000' })).data.id; await admin.post(`/api/admin/listings/${lid}/restore`);
  await until(() => got.length >= 2); got.length = 0;
  const cid = (await boris.post('/api/conversations', { listingId: lid })).data.id; assert.equal((await boris.post(`/api/conversations/${cid}/messages`, { body: 'Тайное слово' })).status, 200);
  await until(() => got.length); const x = got[0];
  assert.equal(x.url, '/ru/v1/projects/proj-123456/messages:send'); assert.equal(x.auth, 'Bearer service-token'); assert.equal(x.m.token, R1);
  assert.ok(!/Секретов|Тайное|велосипед/.test(x.raw), 'ни имени, ни текста, ни названия'); assert.ok(Object.values(x.m.data).every((v) => typeof v === 'string')); assert.match(x.m.data.url, /^\/messages\/\d+/);
  const p = x.m.data.full.replace(/^https?:\/\/[^/]+/, ''); const full = await client(srv.base).get(p); assert.equal(full.data.title, 'Борис Секретов'); assert.match(full.data.body, /Тайное слово/); assert.equal((await client(srv.base).get(p)).status, 404, 'ключ одноразовый');
  assert.deepEqual(rows(anna.user.id).map((r) => r.token), [R1], 'мёртвый адрес убран');
});

test('Google: вход по ключу один на час, свой адрес; пауза останавливает только его', async () => {
  await admin.post('/api/admin/android-push/pause', { via: 'google', on: false });
  assert.deepEqual((await boris.get('/api/push/android')).data.google, { projectId: 'torgana-app', appId: '1:4242:android:abc', apiKey: 'AIzaDemo', senderId: '4242' });
  await boris.post('/api/push/android', { token: G1, via: 'google' }); got.length = 0;
  assert.equal((await boris.post('/api/push/test')).data.ok, true); assert.equal((await boris.post('/api/push/test')).data.ok, true);
  assert.equal(got.length, 2); assert.equal(got[0].url, '/g/v1/projects/torgana-app/messages:send'); assert.equal(got[0].auth, 'Bearer google-token'); assert.equal(got[0].m.android.priority, 'high'); assert.equal(logins, 1);
  await admin.post('/api/admin/android-push/pause', { via: 'google', on: true }); got.length = 0;
  const r = (await boris.post('/api/push/test')).data; assert.equal(r.ok, false); assert.equal(got.length, 0);
  assert.equal((await anna.post('/api/push/test')).data.ok, true, 'RuStore работает');
});

test('сменили аккаунт — адрес переходит; выключили — удаляется; пробное модератору — и на Android', async () => {
  await admin.post('/api/push/android', { token: R1, via: 'rustore' }); assert.equal(rows(anna.user.id).length, 0); got.length = 0;
  const t = (await admin.get('/api/admin/push/texts')).data; assert.deepEqual([t.devices, t.androidDevices, t.android, t.androidPaused], [0, 1, true, false]);
  assert.equal((await admin.post('/api/admin/push/test', { key: t.items.find((x) => x.admin).key })).status, 200); assert.equal((await admin.post('/api/admin/android-push/test')).status, 200); assert.equal(got.length, 2);
  await admin.post('/api/push/android/off', { token: R1 }); assert.equal(rows(admin.user.id).length, 0); assert.match((await admin.post('/api/admin/android-push/test')).data.error, /Откройте приложение/);
});

test('App Links: файл — после отпечатка; черновик помнит Android; экран обновления можно выключить', async () => {
  assert.equal((await client(srv.base).get('/.well-known/assetlinks.json')).status, 404);
  assert.equal((await admin.put('/api/admin/android-push', { prints: 'AB:CD' })).status, 400); const print = Array(32).fill('ab').join(':');
  assert.equal((await admin.put('/api/admin/android-push', { prints: `${print}\n` })).status, 200); const a = (await client(srv.base).get('/.well-known/assetlinks.json')).data;
  assert.deepEqual(a[0].target, { namespace: 'android_app', package_name: 'ru.torgana.app', sha256_cert_fingerprints: [print.toUpperCase()] });
  await anna.put('/api/my/draft', { draft: { title: 'Стол' }, source: 'android', new: true }); assert.equal((await anna.get('/api/my/draft')).data.draft.source, 'android');
  assert.equal((await client(srv.base).get('/api/config')).data.androidUpdateWall, true);
});
