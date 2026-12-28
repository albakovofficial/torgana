'use strict';
// 28.12: почта → код → имя и пароль; аккаунт появляется только после кода из письма; начатая регистрация — отдельно, с одним напоминанием; гость пишет в поддержку.
const test = require('node:test');
const { before, after } = test;
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { PNG_1PX, client: rawClient, codeOf, registerUser, startServer, startSmtp } = require('./helpers');

let srv; let smtp; let admin; let ips = 0;
// У каждого браузера свой адрес: ограничение регистраций — по адресу.
const client = (base) => { const c = rawClient(base); const ip = { 'x-forwarded-for': `10.0.${ips >> 8}.${ips++ & 255}` }; return { get: (u) => c.get(u, ip), post: (u, b) => c.post(u, b, ip), put: (u, b) => c.put(u, b, ip) }; };
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const letters = (to, re = /./) => smtp.inbox.filter((x) => x.to === to && re.test(x.subject));
const reg = (c, email, o = {}) => c.post('/api/auth/register', { name: 'Анна', email, password: 'Password123', consent: true, ...o });
const codeFor = async (email, n = 1) => { for (let i = 0; i < 60 && letters(email, /код подтверждения/).length < n; i++) await pause(50); return codeOf(letters(email, /код подтверждения/)[n - 1]); };
const other = (code) => (code === '000000' ? '111111' : '000000');

before(async () => {
  smtp = await startSmtp();
  srv = await startServer({ PUBLIC_URL: 'http://torgana.test', MAIL_TICK_MS: '60', SIGNUP_TICK_MS: '100', SIGNUP_REMIND_MS: '1500', SIGNUP_ANY_HOUR: '1', TRUST_PROXY: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' }); // почта ещё не подключена
  await admin.put('/api/admin/mail', { host: '127.0.0.1', port: smtp.port, security: 'none', user: 'smtp-user', pass: 'smtp-pass', from: 'no-reply@torgana.ru', fromName: 'Торгана' });
});
after(async () => { await srv.stop(); smtp.close(); });

test('новый порядок: почта → код → имя и пароль; без кода дальше не пускает', async () => {
  const c = client(srv.base);
  assert.equal((await c.post('/api/auth/start', { email: 'не-почта' })).status, 400);
  const s = (await c.post('/api/auth/start', { email: 'NEW@test.local', src: 'yandex|зима' })).data;
  assert.equal(s.needCode, true); assert.equal(s.email, 'new@test.local'); assert.equal(s.wait, 60);
  assert.equal((await admin.get('/api/admin/signups?q=new@test')).data.items[0].stage, 'code');
  const code = await codeFor('new@test.local');
  assert.equal((await c.post('/api/auth/code', { email: 'new@test.local', code })).status, 400, 'старым адресом без имени и пароля не войти');
  assert.match((await c.post('/api/auth/start/code', { email: 'new@test.local', code: other(code) })).data.error, /Неверный код/);
  assert.equal((await client(srv.base).post('/api/auth/start/code', { email: 'new@test.local', code })).status, 400, 'код — только своей попытке');
  const { ticket } = (await c.post('/api/auth/start/code', { email: 'new@test.local', code })).data;
  assert.equal((await c.get('/api/me')).data.user, null, 'код — ещё не вход');
  assert.equal((await c.post('/api/auth/start/code', { email: 'new@test.local', code })).status, 400, 'код одноразовый');
  assert.equal((await admin.get('/api/admin/signups?q=new@test')).data.items[0].stage, 'password');
  const fin = (o) => c.post('/api/auth/finish', { ticket, name: 'Нина', password: 'Password123', consent: true, ...o });
  assert.equal((await fin({ ticket: 'a'.repeat(48) })).status, 410);
  assert.match((await fin({ password: 'слабый' })).data.error, /минимум 8/);
  assert.equal((await fin({ consent: false })).status, 400);
  assert.equal((await fin({ name: 'Торгана' })).status, 400, 'служебное имя занять нельзя');
  const ok = (await fin({})).data;
  assert.equal(ok.created, true); assert.equal(ok.user.name, 'Нина'); assert.equal(ok.user.emailVerified, true);
  assert.equal((await c.get('/api/me')).data.user.email, 'new@test.local');
  assert.equal((await fin({})).status, 410, 'ключ одноразовый');
  const n = letters('new@test.local').length;
  assert.deepEqual((await client(srv.base).post('/api/auth/start', { email: 'new@test.local' })).data, { exists: true, email: 'new@test.local' }, 'почта занята — предложим войти');
  await pause(300); assert.equal(letters('new@test.local').length, n, 'письма хозяину не шлём');
  assert.ok((await client(srv.base).post('/api/auth/login', { email: 'new@test.local', password: 'Password123' })).data.user);
});

test('чужая регистрация на мою почту не оставит в аккаунте чужой пароль', async () => {
  const thief = client(srv.base); const me = client(srv.base);
  await reg(thief, 'mine@test.local', { name: 'Чужой', password: 'Stranger123' });
  const code = await codeFor('mine@test.local');
  assert.equal((await me.post('/api/auth/code', { email: 'mine@test.local', code })).status, 400, 'код чужой попытки у меня не подходит');
  for (let i = 0; i < 100 && !letters('mine@test.local', /закончить регистрацию/).length; i++) await pause(50);
  const [m] = letters('mine@test.local', /закончить регистрацию/);
  await me.post('/api/auth/pending', { k: /\/confirm\?k=([a-f0-9]{32})/.exec(m.html)[1] });
  const t = (await me.post('/api/auth/start/code', { email: 'mine@test.local', code: /^(\d{6}) — код/.exec(m.subject)[1] })).data;
  assert.equal(t.name, 'Чужой', 'имя подставим, его можно поправить');
  assert.equal((await me.post('/api/auth/finish', { ticket: t.ticket, name: 'Настя', password: 'MyOwn12345', consent: true })).data.user.name, 'Настя');
  assert.equal((await client(srv.base).post('/api/auth/login', { email: 'mine@test.local', password: 'Stranger123' })).status, 401);
  assert.ok((await client(srv.base).post('/api/auth/login', { email: 'mine@test.local', password: 'MyOwn12345' })).data.user);
});

test('старые версии приложения: аккаунт — только после кода: до него нет ни пользователя, ни входа', async () => {
  const c = client(srv.base);
  assert.deepEqual((await reg(c, 'anna@test.local')).data, { needCode: true, email: 'anna@test.local' });
  assert.equal((await admin.get('/api/admin/users?q=anna@test.local')).data.total, 0, 'в «Людях» его нет');
  const s = (await admin.get('/api/admin/signups?q=anna')).data;
  assert.equal(s.total, 1);
  assert.equal(s.items[0].email, 'anna@test.local');
  assert.ok(!JSON.stringify(s).includes('password'), 'хеш пароля не отдаём');
  const code = await codeFor('anna@test.local');
  assert.equal((await c.post('/api/auth/code', { email: 'anna@test.local', code: other(code) })).status, 400);
  assert.equal((await c.get('/api/me')).data.user, null);
  const ok = await c.post('/api/auth/code', { email: 'anna@test.local', code });
  assert.equal(ok.data.user.emailVerified, true);
  assert.equal((await admin.get('/api/admin/users?q=anna@test.local')).data.total, 1);
  assert.equal((await admin.get('/api/admin/signups?q=anna')).data.total, 0, 'из незаконченных ушёл');
  assert.equal((await reg(client(srv.base), 'anna@test.local')).status, 409, 'подтверждённая почта занята');
});

test('та же почта ещё раз — новый код, а не «уже зарегистрирован»; пароль — последний', async () => {
  const c = client(srv.base);
  await reg(c, 'boris@test.local', { password: 'Password111' });
  const first = await codeFor('boris@test.local');
  const again = client(srv.base); // другой браузер
  assert.equal((await reg(again, 'boris@test.local', { name: 'Борис', password: 'Password222' })).data.needCode, true);
  const second = await codeFor('boris@test.local', 2);
  if (first !== second) assert.equal((await again.post('/api/auth/code', { email: 'boris@test.local', code: first })).status, 400, 'код другой попытки не подходит');
  assert.equal((await again.post('/api/auth/code', { email: 'boris@test.local', code: second })).data.user.name, 'Борис');
  assert.equal((await client(srv.base).post('/api/auth/login', { email: 'boris@test.local', password: 'Password111' })).status, 401);
  assert.ok((await client(srv.base).post('/api/auth/login', { email: 'boris@test.local', password: 'Password222' })).data.user);
});

test('вход и «Забыли пароль?» с незаконченной регистрацией ведут к коду', async () => {
  await reg(client(srv.base), 'vera@test.local');
  await codeFor('vera@test.local');
  const c = client(srv.base);
  assert.equal((await c.post('/api/auth/login', { email: 'vera@test.local', password: 'Password123' })).data.needCode, true);
  assert.equal((await c.post('/api/auth/login', { email: 'vera@test.local', password: 'Wrong12345' })).status, 401);
  await reg(client(srv.base), 'gleb@test.local');
  const f = client(srv.base);
  await f.post('/api/auth/forgot', { email: 'gleb@test.local' });
  const r = await f.post('/api/auth/forgot/code', { email: 'gleb@test.local', code: await codeFor('gleb@test.local', 2) });
  assert.equal((await f.post('/api/auth/reset', { token: r.data.token, password: 'Password999' })).data.user.emailVerified, true);
});

test('одно напоминание: код и кнопка, которая открывает ввод кода на другом устройстве', async () => {
  await reg(client(srv.base), 'dina@test.local', { name: 'Дина' });
  for (let i = 0; i < 100 && !letters('dina@test.local', /закончить регистрацию/).length; i++) await pause(50);
  const [m] = letters('dina@test.local', /закончить регистрацию/);
  const code = /^(\d{6}) — код/.exec(m.subject)[1];
  assert.match(m.html, new RegExp(`>${code}<`));
  const k = /\/confirm\?k=([a-f0-9]{32})/.exec(m.html)[1];
  const phone = client(srv.base);
  assert.equal((await phone.post('/api/auth/pending', { k: 'f'.repeat(32) })).status, 400);
  assert.equal((await phone.post('/api/auth/pending', { k })).data.email, 'dina@test.local');
  assert.equal((await phone.get('/api/me')).data.user, null, 'сама ссылка не входит — нужен код');
  await pause(600);
  assert.equal(letters('dina@test.local', /закончить регистрацию/).length, 1, 'второго напоминания нет');
  assert.ok((await admin.get('/api/admin/signups?q=dina')).data.items[0].remindedAt);
  assert.equal((await phone.post('/api/auth/code', { email: 'dina@test.local', code })).data.user.name, 'Дина');
});

test('новый порядок: напоминание — и тем, кто не ввёл код, и тем, кто не придумал пароль', async () => {
  const a = client(srv.base); await a.post('/api/auth/start', { email: 'nora@test.local' });
  const b = client(srv.base); await b.post('/api/auth/start', { email: 'olga@test.local' });
  assert.ok((await b.post('/api/auth/start/code', { email: 'olga@test.local', code: await codeFor('olga@test.local') })).data.ticket);
  const wait = async (e) => { for (let i = 0; i < 100 && !letters(e, /закончить регистрацию/).length; i++) await pause(50); return letters(e, /закончить регистрацию/)[0]; };
  const key = (m) => /\/confirm\?k=([a-f0-9]{32})/.exec(m.html)[1];
  const nora = await wait('nora@test.local'); const olga = await wait('olga@test.local');
  assert.match(nora.html, /не ввели код/); assert.match(olga.html, /Осталось указать имя и придумать пароль/); assert.match(olga.html, /Закончить регистрацию/);
  assert.equal((await client(srv.base).post('/api/auth/pending', { k: key(nora) })).data.ticket, undefined, 'код ещё нужен');
  const phone = client(srv.base); const { ticket } = (await phone.post('/api/auth/pending', { k: key(olga) })).data;
  assert.equal((await phone.post('/api/auth/finish', { ticket, name: 'Ольга', password: 'Password123', consent: true })).data.user.name, 'Ольга');
  const row = (await admin.get('/api/admin/signups?q=nora')).data.items[0]; assert.equal(row.stage, 'reminded'); assert.ok(row.remindedAt);
});

test('гость пишет в поддержку, модератор отвечает, после регистрации чат остаётся у человека', async () => {
  const c = client(srv.base);
  assert.deepEqual((await c.get('/api/guest/support')).data, { messages: [], unread: 0 });
  await reg(c, 'egor@test.local', { name: 'Егор' });
  assert.equal((await c.post('/api/guest/support', { body: 'Код не приходит', email: 'нет', name: 'Егор' })).status, 400);
  assert.equal((await c.post('/api/guest/support', { body: 'Код не приходит', email: 'egor@test.local', name: 'Егор' })).status, 200);
  assert.equal((await client(srv.base).get('/api/guest/support')).data.messages.length, 0, 'чужой браузер не видит');
  const row = (await admin.get('/api/admin/support?f=waiting')).data.items.find((x) => x.user.email === 'egor@test.local');
  assert.equal(row.guest, true);
  const t = (await admin.get(`/api/admin/support/${row.id}`)).data;
  assert.equal(t.user.signup.going, true);
  assert.equal((await admin.get('/api/admin/support?f=all&q=егор')).data.items.length, 1, 'находится поиском');
  await admin.post(`/api/admin/support/${row.id}/messages`, { body: 'Проверьте «Спам» <b>' });
  for (let i = 0; i < 60 && !letters('egor@test.local', /Ответ поддержки/).length; i++) await pause(50);
  assert.match(letters('egor@test.local', /Ответ поддержки/)[0].html, /Проверьте «Спам» &lt;b&gt;/);
  assert.equal((await c.get('/api/guest/support?peek=1')).data.unread, 1);
  assert.equal((await c.get('/api/guest/support')).data.messages.length, 2);
  assert.equal((await c.get('/api/guest/support?peek=1')).data.unread, 0);
  await c.post('/api/auth/code', { email: 'egor@test.local', code: await codeFor('egor@test.local') });
  assert.equal((await c.get('/api/support')).data.messages.length, 2, 'переписка перешла в аккаунт');
  assert.equal((await c.get('/api/guest/support')).data.messages.length, 0);
});

test('своя картинка магазина и живая обложка: видна выбранная последней', async () => {
  const c = await registerUser(srv.base, { name: 'Магазин', email: 'shop@test.local', smtp });
  const uid = c.user.id;
  assert.equal((await admin.post(`/api/admin/users/${uid}/plan`, { plan: 'shop', days: 30 })).status, 200);
  assert.equal((await c.get('/api/my/style')).data.picture, undefined);
  const file = (await c.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}` })).data.file;
  const saved = await c.put('/api/my/shop', { about: 'Чиним велосипеды', cover: file });
  assert.ok(saved.status < 300, JSON.stringify(saved.data));
  await admin.post('/api/my/style', { cover: 'space' });
  const db = new DatabaseSync(path.join(srv.tmp, 'data', fs.readdirSync(path.join(srv.tmp, 'data')).find((f) => f.endsWith('.db'))));
  db.prepare("INSERT INTO user_items (user_id, item, via, at) VALUES (?, 'cover:space', 'тест', 1)").run(uid); db.close();
  assert.equal((await c.post('/api/my/style', { cover: 'space' })).data.worn.cover, 'space');
  await admin.post(`/api/admin/users/${uid}/shop/review`, { decision: 'approve' });
  assert.equal((await c.get('/api/my/style')).data.worn.cover, '', 'новая своя картинка снимает живую');
  assert.match((await c.get('/api/my/style')).data.picture || '', /uploads/);
});

test('перенос: пустые неподтверждённые аккаунты — в незаконченные, с объявлением — остаются; переписка поддержки цела', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-mig-'));
  const one = await startServer({ DATA_DIR: dir });
  const u = await registerUser(one.base, { name: 'Пустой', email: 'empty@test.local' });
  const w = await registerUser(one.base, { name: 'С вопросом', email: 'busy@test.local' });
  await w.post('/api/support/messages', { body: 'Здравствуйте' });
  assert.ok(u.user.id);
  await one.stop();
  const db = new DatabaseSync(fs.readdirSync(dir).filter((f) => f.endsWith('.db')).map((f) => path.join(dir, f))[0]);
  // как было до 28.12: у диалога обязательно есть пользователь
  db.exec(`PRAGMA foreign_keys = OFF; DROP TABLE signups; DELETE FROM settings WHERE key = 'signups_v1';
    CREATE TABLE o (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, closed_at INTEGER);
    INSERT INTO o SELECT id, user_id, created_at, updated_at, closed_at FROM support_threads; DROP TABLE support_threads; ALTER TABLE o RENAME TO support_threads;`);
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('smtp', JSON.stringify({ host: '127.0.0.1', port: smtp.port, security: 'none', user: 'smtp-user', pass: 'smtp-pass', from: 'no-reply@torgana.ru' }));
  db.close();
  const two = await startServer({ DATA_DIR: dir });
  await two.stop();
  const d2 = new DatabaseSync(fs.readdirSync(dir).filter((f) => f.endsWith('.db')).map((f) => path.join(dir, f))[0]);
  assert.deepEqual(d2.prepare('SELECT email FROM signups').all().map((x) => x.email), ['empty@test.local']);
  assert.deepEqual(d2.prepare('SELECT email FROM users').all().map((x) => x.email), ['busy@test.local']);
  assert.equal(d2.prepare('SELECT COUNT(*) AS n FROM support_messages').get().n, 1);
  assert.equal(d2.prepare('PRAGMA foreign_key_check').all().length, 0);
  d2.close();
});
