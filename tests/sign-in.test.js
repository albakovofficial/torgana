'use strict';

// «Вход и безопасность» (1.160.0): активные сеансы, письмо о входе с нового устройства, смена почты двумя кодами,
// смена почты администратором по кнопке из письма.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, startSmtp, registerUser, client, dbOf } = require('./helpers');

const CHROME = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' };
const APP = { 'User-Agent': 'TorganaApp/2.4 (iOS; native; popup)', 'X-Torgana-Device': encodeURIComponent('iPhone 15 Pro<b>') };
const codeOf = (m) => /^(\d{6}) — /.exec(m.subject)[1];
let srv; let smtp; let admin; let anna; let boris;
const mail = async (to, re) => { for (let i = 0; i < 60; i += 1) { const m = smtp.inbox.filter((x) => x.to === to && re.test(x.subject)).pop(); if (m) return m; await new Promise((r) => { setTimeout(r, 50); }); } throw new Error(`нет письма ${re} на ${to}`); };
const has = (to, re) => smtp.inbox.some((x) => x.to === to && re.test(x.subject));
const dbDo = (sql, ...a) => { const db = dbOf(srv); try { return db.prepare(sql).run(...a); } finally { db.close(); } };
const one = (sql, ...a) => { const db = dbOf(srv); try { return db.prepare(sql).get(...a); } finally { db.close(); } };
const again = () => dbDo('UPDATE email_old_codes SET sent_at = 0') && dbDo('UPDATE email_new_codes SET sent_at = 0');
const login = (c, email, headers = {}, password = 'Password123') => c.req('POST', '/api/auth/login', { email, password }, headers);

before(async () => {
  smtp = await startSmtp();
  srv = await startServer({ MAIL_TICK_MS: '100' });
  admin = await registerUser(srv.base, { name: 'Владелец', email: 'admin@test.local' });
  assert.equal((await admin.put('/api/admin/mail', { host: '127.0.0.1', port: smtp.port, security: 'none', user: 'smtp-user', pass: 'smtp-pass', from: 'noreply@test.local' })).status, 200);
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local', smtp });
  boris = await registerUser(srv.base, { name: 'Борис', email: 'boris@test.local', smtp });
});
after(async () => { await srv.stop(); await smtp.close(); });

test('сеансы: устройство по запросу, текущий первым; завершить один и все другие', async () => {
  const pc = client(srv.base); const phone = client(srv.base);
  assert.equal((await login(pc, 'anna@test.local', CHROME)).status, 200);
  assert.equal((await login(phone, 'anna@test.local', APP)).status, 200);
  const d = (await anna.get('/api/me/security')).data;
  assert.equal(d.email, 'anna@test.local'); assert.equal(d.emailVerified, true); assert.equal(d.emailFixed, false);
  assert.equal(d.sessions.length, 3); assert.equal(d.sessions[0].current, true);
  const win = d.sessions.find((s) => s.device === 'Chrome, Windows'); const ios = d.sessions.find((s) => s.app);
  assert.ok(win && !win.phone); assert.equal(ios.device, 'iPhone 15 Prob', 'разметка из названия вырезана'); assert.ok(ios.phone);
  assert.ok(!JSON.stringify(d).includes(one('SELECT token FROM sessions WHERE device = ?', 'Chrome, Windows').token), 'отпечаток целиком не отдаём');
  // уведомления на телефон прекращаются вместе с сеансом
  assert.equal((await phone.post('/api/push/apns', { token: 'ab'.repeat(32) })).status, 200);
  assert.equal((await boris.del(`/api/me/sessions/${ios.id}`)).status, 404, 'чужой сеанс не завершить');
  assert.equal((await anna.del(`/api/me/sessions/${d.sessions[0].id}`)).status, 400, 'текущий — только «Выйти»');
  assert.equal((await anna.del(`/api/me/sessions/${ios.id}`)).status, 200);
  assert.equal((await phone.get('/api/me')).data.user, null);
  assert.equal(one('SELECT COUNT(*) AS n FROM apns_tokens').n, 0);
  assert.deepEqual((await anna.post('/api/me/sessions/end-others')).data, { ok: true, ended: 1 });
  assert.equal((await pc.get('/api/me')).data.user, null);
  assert.ok((await anna.get('/api/me')).data.user, 'сами остались в аккаунте');
  assert.equal((await client(srv.base).get('/api/me/security')).status, 401);
});

test('название устройства: модель iPhone по обозначению Apple, браузер и система — из запроса', () => {
  const { deviceOf } = require('../lib/device'); const app = (id, ua = 'TorganaApp/2.4 (iOS; native; popup)') => deviceOf({ headers: { 'user-agent': ua, 'x-torgana-device': id } });
  assert.deepEqual(app('iPhone16,1'), { name: 'iPhone 15 Pro', app: true, phone: true });
  assert.equal(app('iPhone99,9').name, 'iPhone', 'новая модель — просто «iPhone»'); assert.equal(app('').name, 'iPhone'); assert.equal(app('%E0%A4%A').name, 'iPhone');
  assert.equal(app('', 'TorganaApp/1.0 (Android; native; popup)').name, 'Android'); assert.equal(app('Pixel 9', 'TorganaApp/1.0 (Android; native)').name, 'Pixel 9');
  const web = (ua) => deviceOf({ headers: { 'user-agent': ua } }).name;
  assert.equal(web('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile/15E148 Safari/604.1'), 'Safari, iPhone');
  assert.equal(web('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 CriOS/140.0 Mobile/15E148 Safari/604.1'), 'Chrome, iPhone');
  assert.equal(web('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 YaBrowser/26.1 Safari/537.36'), 'Яндекс Браузер, Mac');
  assert.equal(web('curl/8'), 'Неизвестное устройство');
});

test('письмо о входе: с нового устройства — одно, со знакомого и после регистрации — нет', async () => {
  assert.ok(!has('boris@test.local', /Выполнен вход/), 'первый вход при регистрации — не новость');
  const pc = client(srv.base);
  await login(pc, 'boris@test.local', CHROME);
  const m = await mail('boris@test.local', /Выполнен вход/);
  assert.match(m.html, /Chrome, Windows/); assert.match(m.html, /profile\/settings#sp/); assert.match(m.html, /\d{1,2} \S+ \d{4}, \d{2}:\d{2}/);
  const n = smtp.inbox.length;
  await pc.post('/api/auth/logout'); await login(pc, 'boris@test.local', CHROME);
  await boris.post('/api/auth/logout'); await login(boris, 'boris@test.local');
  assert.equal((await login(client(srv.base), 'boris@test.local', CHROME, 'Wrong12345')).status, 401);
  await new Promise((r) => { setTimeout(r, 400); });
  assert.equal(smtp.inbox.length, n);
});

test('вошедшие до обновления: сеанс получает название при заходе, письма о своём устройстве нет', async () => {
  dbDo('DELETE FROM known_devices WHERE user_id = ?', boris.user.id);
  await boris.get('/api/me');
  assert.equal(one('SELECT COUNT(*) AS n FROM known_devices WHERE user_id = ?', boris.user.id).n, 1);
});

test('смена почты: текущая кодом, пароль, новая кодом; прежний адрес получает уведомление', async () => {
  const start = await anna.post('/api/me/email/start');
  assert.equal(start.status, 200); assert.equal(start.data.email, 'anna@test.local');
  assert.equal((await anna.post('/api/me/email/new', { email: 'new@test.local', password: 'Password123' })).status, 409, 'без кода с текущей — никак');
  assert.equal((await anna.post('/api/me/email/confirm', { code: '000000' })).status, 400);
  const code = codeOf(await mail('anna@test.local', /код для изменения почты/));
  assert.equal((await anna.post('/api/me/email/confirm', { code })).status, 200);
  // подтверждение — только для этого сеанса
  const other = client(srv.base); await login(other, 'anna@test.local');
  assert.equal((await other.post('/api/me/email/new', { email: 'new@test.local', password: 'Password123' })).data.restart, true);
  assert.equal((await anna.post('/api/me/email/finish', { code: '123456' })).status, 400);
  assert.match((await anna.post('/api/me/email/new', { email: 'new@test.local', password: 'Nope12345' })).data.error, /Неверный пароль/);
  assert.match((await anna.post('/api/me/email/new', { email: 'boris@test.local', password: 'Password123' })).data.error, /уже есть аккаунт/);
  assert.match((await anna.post('/api/me/email/new', { email: 'ANNA@test.local', password: 'Password123' })).data.error, /текущая почта/);
  assert.equal((await anna.post('/api/me/email/new', { email: 'мимо', password: 'Password123' })).status, 400);
  const r = await anna.post('/api/me/email/new', { email: 'New@test.local', password: 'Password123' });
  assert.equal(r.status, 200); assert.equal(r.data.email, 'new@test.local');
  again();
  assert.equal((await anna.post('/api/me/email/new', { again: true })).status, 200, 'код ещё раз — без пароля');
  assert.equal((await anna.get('/api/me')).data.user.email, 'anna@test.local', 'до второго кода почта прежняя');
  await new Promise((x) => { setTimeout(x, 300); });
  const code2 = codeOf(await mail('new@test.local', /подтверждение новой почты/));
  assert.equal((await anna.post('/api/me/email/finish', { code })).status, 400, 'код с прежней почты не подходит');
  assert.deepEqual((await anna.post('/api/me/email/finish', { code: code2 })).data, { ok: true, email: 'new@test.local' });
  assert.equal((await anna.get('/api/me')).data.user.email, 'new@test.local');
  const m = await mail('anna@test.local', /изменена/);
  assert.match(m.html, /ne•••@test\.local/); assert.ok(!m.html.includes('new@test.local'), 'новый адрес — не целиком');
  assert.equal((await login(client(srv.base), 'anna@test.local')).status, 401);
  assert.equal((await login(client(srv.base), 'new@test.local')).status, 200);
});

test('подтверждение текущей почты живёт 15 минут', async () => {
  again();
  await anna.post('/api/me/email/start');
  const code = codeOf(await mail('new@test.local', /код для изменения почты/));
  assert.equal((await anna.post('/api/me/email/confirm', { code })).status, 200);
  dbDo('UPDATE email_changes SET until = 1');
  assert.equal((await anna.post('/api/me/email/new', { email: 'x@test.local', password: 'Password123' })).status, 409);
});

test('почту модератора здесь не меняют: она в настройках сервера', async () => {
  assert.equal((await admin.get('/api/me/security')).data.emailFixed, true);
  assert.equal((await admin.post('/api/me/email/start')).status, 403);
});

test('администратор: кнопка из письма на новый адрес, предупреждение на прежний, журнал; отмена гасит ссылку', async () => {
  const url = `/api/admin/users/${boris.user.id}/email`;
  assert.equal((await anna.post(url, { email: 'b2@test.local' })).status, 403);
  assert.match((await admin.post(url, { email: 'new@test.local' })).data.error, /уже есть аккаунт/);
  assert.equal((await admin.post(url, { email: 'b2@test.local' })).status, 200);
  assert.equal((await admin.get(`/api/admin/users/${boris.user.id}`)).data.user.emailPending.email, 'b2@test.local');
  await mail('boris@test.local', /Запрошено изменение/);
  const linkOf = (m) => /email\?token=([a-f0-9]{64})/.exec(m.html)[1];
  const t1 = linkOf(await mail('b2@test.local', /Подтвердите новую почту/));
  const guest = client(srv.base);
  assert.equal((await admin.del(url)).status, 200);
  assert.equal((await guest.get(`/api/auth/email?token=${t1}`)).data.email, '');
  assert.equal((await guest.post('/api/auth/email', { token: t1 })).status, 400);
  assert.equal((await admin.post(url, { email: 'b3@test.local' })).status, 200);
  const t2 = linkOf(await mail('b3@test.local', /Подтвердите новую почту/));
  assert.equal((await guest.get(`/api/auth/email?token=${t2}`)).data.email, 'b3@test.local');
  assert.equal((await boris.get('/api/me')).data.user.email, 'boris@test.local', 'открыть ссылку мало — нужно нажать');
  assert.equal((await guest.post('/api/auth/email', { token: t2 })).status, 200);
  assert.equal((await boris.get('/api/me')).data.user.email, 'b3@test.local');
  assert.equal((await guest.post('/api/auth/email', { token: t2 })).status, 400, 'второй раз ссылка не работает');
  await mail('boris@test.local', /изменена/);
  const log = (await admin.get(`/api/admin/users/${boris.user.id}`)).data.log.map((x) => x.action);
  for (const a of ['user-email', 'user-email-cancel', 'user-email-done']) assert.ok(log.includes(a), a);
  assert.equal((await admin.post(`/api/admin/users/${admin.user.id}/email`, { email: 'z@test.local' })).status, 400);
});
