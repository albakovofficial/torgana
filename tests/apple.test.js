'use strict';
// 1.56.0: приложение для iPhone — push через Apple (APNs), Universal Links. 1.154.0: в Apple — общая фраза без имён и текста; вход через Apple закрыт.
const test = require('node:test');
const assert = require('node:assert/strict');
const http2 = require('node:http2');
const crypto = require('node:crypto');
const path = require('node:path');
const { startServer, registerUser, client, dbOf } = require('./helpers');

const apnsKey = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const TOKEN_OK = 'a'.repeat(64); const TOKEN_GONE = 'b'.repeat(64); const TOKEN_BADKEY = 'c'.repeat(64);
const got = [];
let apnsSrv; let srv; let admin; let anna; let boris;

const devices = (id) => { const db = dbOf(srv); const n = db.prepare('SELECT COUNT(*) AS n FROM apns_tokens WHERE user_id = ?').get(id).n; db.close(); return n; };

test.before(async () => {
  apnsSrv = http2.createServer();
  apnsSrv.on('stream', (stream, headers) => {
    let body = '';
    stream.on('data', (d) => { body += d; });
    stream.on('end', () => {
      got.push({ path: headers[':path'], headers, body: JSON.parse(body) });
      const gone = headers[':path'].endsWith(TOKEN_GONE); const badKey = headers[':path'].endsWith(TOKEN_BADKEY);
      stream.respond({ ':status': gone ? 410 : badKey ? 403 : 200 });
      stream.end(gone ? JSON.stringify({ reason: 'Unregistered' }) : badKey ? JSON.stringify({ reason: 'InvalidProviderToken' }) : '');
    });
  });
  await new Promise((r) => apnsSrv.listen(0, '127.0.0.1', r));
  srv = await startServer({ ADMIN_EMAIL: 'admin@test.local', APNS_TEST_URL: `http://127.0.0.1:${apnsSrv.address().port}` });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  boris = await registerUser(srv.base, { name: 'Борис', email: 'boris@test.local' });
});
test.after(async () => { await srv.stop(); apnsSrv.close(); });

test('ключ Apple: проверка полей, ключ наружу не отдаётся; файл ссылок — после ключа', async () => {
  assert.equal((await client(srv.base).get('/.well-known/apple-app-site-association')).status, 404, 'до ключа — нет');
  assert.equal((await anna.put('/api/admin/apns', {})).status, 403);
  let r = await admin.put('/api/admin/apns', { teamId: 'ABCDE12345', keyId: 'KEY1234567', key: 'не ключ' });
  assert.equal(r.status, 400); assert.match(r.data.error, /\.p8/);
  r = await admin.put('/api/admin/apns', { teamId: 'abc', keyId: 'KEY1234567', key: apnsKey.privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  assert.match(r.data.error, /Team ID/);
  r = await admin.put('/api/admin/apns', { teamId: 'abcde12345', keyId: 'KEY1234567', key: apnsKey.privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const g = (await admin.get('/api/admin/apns')).data;
  assert.deepEqual([g.ready, g.teamId, g.keyId, g.hasKey, g.topic, 'key' in g], [true, 'ABCDE12345', 'KEY1234567', true, 'ru.torgana.app', false]);
  const a = await client(srv.base).get('/.well-known/apple-app-site-association');
  assert.equal(a.status, 200);
  assert.deepEqual(a.data.applinks.details[0].appIDs, ['ABCDE12345.ru.torgana.app']);
  assert.deepEqual(a.data.webcredentials.apps, ['ABCDE12345.ru.torgana.app']);
});

test('push в приложение: адрес устройства, подписанный запрос Apple, число на значке, мёртвый адрес удаляется', async () => {
  assert.equal((await anna.post('/api/push/apns', { token: 'xyz' })).status, 400);
  assert.equal((await anna.post('/api/push/apns', { token: TOKEN_OK.toUpperCase(), env: 'production' })).status, 200);
  assert.equal((await anna.post('/api/push/apns', { token: TOKEN_GONE })).status, 200);
  assert.equal(devices(anna.user.id), 2, 'два iPhone');
  const lid = (await anna.post('/api/listings', { title: 'Велосипед', category: 'hobby', city: 'Казань', price: '1000' })).data.id;
  await admin.post(`/api/admin/listings/${lid}/restore`);
  const cid = (await boris.post('/api/conversations', { listingId: lid })).data.id;
  await boris.post(`/api/conversations/${cid}/messages`, { body: 'Ещё продаётся?' });
  let m;
  for (let i = 0; i < 60 && !(m = got.find((x) => x.path === `/3/device/${TOKEN_OK}` && x.body.aps.alert.title === 'Новое сообщение')); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(m, `push не дошёл: ${JSON.stringify(got.map((x) => x.body.aps.alert))}`);
  assert.equal(m.headers['apns-topic'], 'ru.torgana.app');
  assert.equal(m.headers['apns-push-type'], 'alert');
  const [h, p, s] = m.headers.authorization.replace('bearer ', '').split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'KEY1234567' });
  assert.equal(JSON.parse(Buffer.from(p, 'base64url')).iss, 'ABCDE12345');
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: apnsKey.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'подпись ключом .p8');
  assert.ok(m.body.aps.badge >= 1, 'число на значке');
  assert.equal(m.body.aps.sound, 'default');
  assert.match(m.body.url, /^\/messages\//);
  assert.equal(m.body.aps['mutable-content'], 1, 'приложение подставит настоящий текст');
  // Apple: ни имени, ни текста, ни названия объявления, ни картинок — только общая фраза и одноразовый ключ
  assert.deepEqual(m.body.aps.alert, { title: 'Новое сообщение', body: 'Откройте Торгану, чтобы прочитать' });
  assert.doesNotMatch(JSON.stringify(m.body), /Борис|Велосипед|продаётся|uploads|avatar/i);
  assert.deepEqual(Object.keys(m.body).sort(), ['aps', 'full', 'url']);
  // Телефон берёт текст у нас: один раз, у каждого устройства свой ключ
  const guest = client(srv.base); const at = (g) => new URL(g.body.full).pathname;
  const full = await guest.get(at(m));
  assert.equal(full.status, 200);
  assert.deepEqual([full.data.title, full.data.body, full.data.sender.name, full.data.sender.id, full.data.image], ['Борис', '«Велосипед»: Ещё продаётся?', 'Борис', String(boris.user.id), undefined]);
  assert.equal((await guest.get(at(m))).status, 404, 'второй раз — нет');
  assert.equal((await guest.get(`/api/push/body/${'x'.repeat(32)}`)).status, 404, 'чужой ключ — нет');
  const db = dbOf(srv);
  const rows = db.prepare('SELECT key_hash, expires_at FROM push_bodies').all();
  assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.key_hash)), 'в базе только отпечаток ключа');
  assert.ok(rows.every((r) => r.expires_at <= Date.now() + 24 * 3600 * 1000), 'не дольше суток');
  const other = got.find((x) => x.path.endsWith(TOKEN_GONE) && x.body.full);
  db.prepare('UPDATE push_bodies SET expires_at = 1').run(); db.close();
  assert.equal((await guest.get(at(other))).status, 404, 'устаревший — нет');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(devices(anna.user.id), 1, 'Unregistered — адрес удалён');
  // выключить на устройстве
  await anna.post('/api/push/apns/off', { token: TOKEN_OK });
  assert.equal(devices(anna.user.id), 0);
});

test('число на значке у модератора: «Ждут решения» в push и в /api/me — одно и то же, не 0', async () => {
  assert.equal((await admin.post('/api/push/apns', { token: 'd'.repeat(64), env: 'production' })).status, 200);
  const before = got.length;
  await anna.post('/api/listings', { title: 'Перчатки кожаные', category: 'hobby', city: 'Казань', price: '900' }); // на проверку → push модератору
  let m;
  for (let i = 0; i < 60 && !(m = got.slice(before).find((x) => x.path.endsWith('d'.repeat(64)))); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(m, 'push модератору не дошёл');
  assert.ok(m.body.aps.badge >= 1, `push модератору с числом ${m.body.aps.badge}`);
  const me = (await admin.get('/api/me')).data;
  assert.equal(me.badge, m.body.aps.badge, 'приложение ставит то же число, что пришло с push');
  const st = (await admin.get('/api/admin/stats')).data;
  assert.ok(st.inbox >= 1 && me.badge >= st.inbox, 'в числе — «Ждут решения»');
  assert.equal((await anna.get('/api/me')).data.badge >= 0, true);
  await admin.post('/api/push/apns/off', { token: 'd'.repeat(64) });
});

test('в общих фразах для Apple нет ни подстановок, ни данных человека', () => {
  const { CATALOG } = require('../lib/push-texts');
  const t = require('../lib/push-texts')({ db: { setting: () => JSON.stringify({ chat: { title: '{имя} пишет', body: '{текст}' } }) } });
  const values = Object.values(t.SAMPLES).map(String).filter((v) => v.length > 3);
  for (const c of CATALOG) {
    const g = t.general(c.key); const s = `${g.title} ${g.body}`;
    assert.ok(g.title && g.body, c.key);
    assert.doesNotMatch(s, /[{}]|undefined/, c.key);
    assert.ok(!values.some((v) => s.includes(v)), `${c.key}: ${s}`);
  }
  assert.equal(t.general('chat').title, 'Новое сообщение', 'свой текст модератора в Apple не уходит');
});

test('вход через Apple закрыт: новый аккаунт не создаётся, старое приложение объясняет, как войти', async () => {
  const guest = client(srv.base);
  const { status, data } = await guest.post('/api/auth/apple/nonce', { next: '/profile' });
  assert.deepEqual([status, typeof data.nonce], [200, 'string'], 'иначе приложение 2.2 напишет «Нет связи»');
  const r = await guest.post('/api/auth/apple', { identityToken: 'a.b.c', nonce: data.nonce, consent: true });
  assert.equal(r.status, 400); assert.match(r.data.error, /больше не работает.*Забыли пароль/);
  assert.equal((await guest.get('/api/me')).data.user, null);
  assert.equal((await boris.post('/api/auth/apple/nonce', { link: true })).status, 400, 'привязать — тоже нельзя');
  // прежняя привязка видна, и её можно убрать
  const db = dbOf(srv); db.prepare("INSERT INTO oauth_accounts (provider, provider_id, user_id, created_at) VALUES ('apple', 'old', ?, 0)").run(boris.user.id); db.close();
  assert.deepEqual((await boris.get('/api/me')).data.user.oauth, ['apple']);
  assert.deepEqual((await boris.post('/api/auth/oauth/apple/unlink')).data.linked, []);
});

test('пауза: в Apple не уходит ничего, человек видит причину; снять может только модератор', async () => {
  const T2 = 'e'.repeat(64);
  await boris.post('/api/push/apns', { token: T2 });
  assert.equal((await boris.post('/api/admin/apns/pause', { on: true })).status, 403);
  assert.equal((await admin.post('/api/admin/apns/pause', { on: true })).status, 200);
  assert.ok((await admin.get('/api/admin/apns')).data.pausedAt);
  assert.equal((await admin.get('/api/admin/push/texts')).data.paused, true);
  assert.equal((await client(srv.base).get('/api/config')).data.appleMaps, false, 'карта Apple в приложении — на той же паузе');
  assert.match((await client(srv.base).get('/api/config')).data.consentAsk.note, /^Временно уведомления на iPhone не придут/);
  const n = got.length;
  assert.match((await boris.post('/api/push/test')).data.error, /на паузе/);
  assert.match((await admin.post('/api/admin/apns/test')).data.error, /на паузе/);
  assert.equal(got.length, n, 'Apple ничего не получил');
  await admin.post('/api/admin/apns/pause', { on: false });
  assert.equal((await client(srv.base).get('/api/config')).data.appleMaps, true);
  assert.equal((await boris.post('/api/push/test')).data.ok, true);
  assert.equal(got.length, n + 1);
  await boris.post('/api/push/apns/off', { token: T2 });
});

test('старое согласие: окно с новым, до ответа в Apple по человеку ничего не уходит', async () => {
  const T3 = '9'.repeat(64);
  const dina = await registerUser(srv.base, { name: 'Дина', email: 'dina@test.local' });
  assert.equal((await dina.get('/api/me')).data.user.askConsent, false, 'новая регистрация — уже по новому тексту');
  const db = dbOf(srv); db.prepare("UPDATE users SET consent_ed = '' WHERE id = ?").run(dina.user.id); db.close(); // как до 1.153.0
  assert.equal((await dina.get('/api/me')).data.user.askConsent, true);
  assert.match((await client(srv.base).get('/api/config')).data.consentAsk.text, /Apple \(США\)/, 'коротко, но прямо: кто и где');
  await dina.post('/api/push/apns', { token: T3 });
  const n = got.length;
  assert.match((await dina.post('/api/push/test')).data.error, /новое согласие/);
  assert.equal(got.length, n, 'до согласия — ничего');
  assert.equal((await client(srv.base).post('/api/me/consent', { consent: true })).status, 401);
  assert.equal((await dina.post('/api/me/consent', {})).status, 400);
  const r = await dina.post('/api/me/consent', { consent: true });
  assert.equal(r.data.user.askConsent, false);
  const db2 = dbOf(srv); const row = db2.prepare('SELECT consent_ed, consent_at FROM users WHERE id = ?').get(dina.user.id); db2.close();
  assert.equal(row.consent_ed, require('../lib/legal').EDITION); assert.ok(Date.now() - row.consent_at < 10000);
  assert.equal((await dina.post('/api/push/test')).data.ok, true);
  await dina.post('/api/push/apns/off', { token: T3 });
});

test('на сайте без тестового адреса Apple пауза стоит сразу и переживает перезапуск', async () => {
  let s = await startServer({ ADMIN_EMAIL: 'admin@test.local' });
  const adm = await registerUser(s.base, { name: 'Модератор', email: 'admin@test.local' });
  assert.ok((await adm.get('/api/admin/apns')).data.pausedAt, 'после обновления — на паузе');
  await adm.post('/api/admin/apns/pause', { on: false });
  s = await s.restart();
  const again = client(s.base);
  await again.post('/api/auth/login', { email: 'admin@test.local', password: 'Password123' });
  assert.equal((await again.get('/api/admin/apns')).data.pausedAt, null, 'сняли — сама не вернётся');
  await s.stop();
});

test('«Проверить»: понятная причина, если уведомление не дошло', async () => {
  const carl = await registerUser(srv.base, { name: 'Карл', email: 'carl@test.local' });
  let r = await carl.post('/api/push/test');
  assert.deepEqual([r.data.ok, /не подключено/.test(r.data.error)], [false, true], JSON.stringify(r.data));
  await carl.post('/api/push/apns', { token: TOKEN_BADKEY });
  r = await carl.post('/api/push/test');
  assert.equal(r.data.ok, false);
  assert.match(r.data.error, /ключ APNs/, 'Apple не принял ключ — так и говорим');
  const g = (await admin.get('/api/admin/apns')).data;
  assert.equal(g.lastError.reason, 'InvalidProviderToken');
  assert.equal(devices(carl.user.id), 1, 'из-за ключа адрес устройства не удаляем');
  await carl.post('/api/push/test');
  assert.equal(new Set(got.map((x) => x.headers.authorization)).size, 1, 'вход Apple не обновляем на каждый ответ 403 — иначе TooManyProviderTokenUpdates');
});
