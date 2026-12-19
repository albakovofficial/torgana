'use strict';

// Посещаемость: сколько людей заходит за день — заход считается по GET /api/me, один раз на человека в сутки.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, registerUser, client } = require('./helpers');

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const APP = 'TorganaApp/1.42 (iOS; native)'; // родные экраны приложения
const APP_WEB = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 TorganaApp/1.42 (iOS)'; // страницы сайта внутри него

let srv; let admin;
before(async () => {
  srv = await startServer({ TRUST_PROXY: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
});
after(() => srv.stop());

const page = (ua, ip) => ({ 'user-agent': ua, 'x-forwarded-for': ip, 'sec-fetch-site': 'same-origin' });
const native = (ip) => ({ 'user-agent': APP, 'x-forwarded-for': ip });
const report = async (days = 30) => (await admin.get(`/api/admin/audience?days=${days}`)).data;
const today = async () => (await report()).summary.today;

test('отчёт — только модерации', async () => {
  assert.equal((await client(srv.base).get('/api/admin/audience')).status, 401);
  const user = await registerUser(srv.base, { name: 'Гость отчёта', email: 'noadmin@test.local' });
  assert.equal((await user.get('/api/admin/audience')).status, 403, 'обычному пользователю — нельзя');
  const d = await report(7);
  assert.equal(d.days, 7);
  assert.equal(d.daily.length, 7);
  assert.equal((await report(90)).daily.length, 90);
  assert.equal((await report('много')).days, 30, 'неизвестный период — 30 дней');
});

test('гость считается один раз за день, сколько бы ни обновлял страницу', async () => {
  const was = await today();
  const guest = client(srv.base);
  for (let i = 0; i < 5; i++) assert.equal((await guest.get('/api/me', page(CHROME, '10.1.0.1'))).status, 200);
  let t = await today();
  assert.deepEqual([t.all - was.all, t.guests - was.guests, t.site - was.site, t.app - was.app], [1, 1, 1, 0]);

  await client(srv.base).get('/api/me', page(SAFARI, '10.1.0.1')); // другой браузер за тем же IP — другой человек
  await client(srv.base).get('/api/me', page(CHROME, '10.1.0.2')); // тот же браузер с другого IP — тоже
  t = await today();
  assert.equal(t.guests - was.guests, 3);
});

test('роботы и запросы не из браузера не считаются', async () => {
  const was = await today();
  const c = client(srv.base);
  await c.get('/api/me', page('Googlebot/2.1 (+http://www.google.com/bot.html)', '10.2.0.1'));
  await c.get('/api/me', page('Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)', '10.2.0.2'));
  await c.get('/api/me', page('curl/8.4.0', '10.2.0.3'));
  await c.get('/api/me', { 'x-forwarded-for': '10.2.0.4' }); // без User-Agent браузера
  await c.get('/api/me', { ...page(CHROME, '10.2.0.5'), 'sec-fetch-site': 'cross-site' }); // запрос с чужого сайта
  await c.get('/api/me', { ...page(CHROME, '10.2.0.6'), 'sec-fetch-site': 'none' }); // адрес открыли руками
  assert.deepEqual(await today(), was);
});

test('вошедший считается один раз — по аккаунту, с любого устройства', async () => {
  const was = await today();
  const user = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  for (let i = 0; i < 3; i++) await user.get('/api/me', page(CHROME, '10.3.0.1'));
  await user.get('/api/me', page(SAFARI, '10.3.0.2')); // тот же аккаунт с телефона
  const t = await today();
  assert.deepEqual([t.all - was.all, t.users - was.users, t.guests - was.guests, t.site - was.site], [1, 1, 0, 1]);
});

test('гость, который в тот же день вошёл, — один человек, а не два', async () => {
  const was = await today();
  const c = client(srv.base);
  await c.get('/api/me', page(CHROME, '10.4.0.1'));
  assert.equal((await today()).guests - was.guests, 1);
  assert.equal((await c.post('/api/auth/register', { name: 'Борис', email: 'boris@test.local', password: 'Password123', consent: true })).status, 200);
  await c.get('/api/me', page(CHROME, '10.4.0.1'));
  let t = await today();
  assert.deepEqual([t.all - was.all, t.users - was.users, t.guests - was.guests, t.site - was.site], [1, 1, 0, 1]);

  await c.post('/api/auth/logout'); // вышел — заново гостем не считаем
  await c.get('/api/me', page(CHROME, '10.4.0.1'));
  t = await today();
  assert.deepEqual([t.all - was.all, t.guests - was.guests], [1, 0]);
});

test('сайт и приложение считаются отдельно', async () => {
  const was = await today();
  // гость в приложении: родной экран и страница сайта внутри приложения — один человек
  await client(srv.base).get('/api/me', native('10.5.0.1'));
  await client(srv.base).get('/api/me', page(APP_WEB, '10.5.0.1'));
  let t = await today();
  assert.deepEqual([t.all - was.all, t.guests - was.guests, t.app - was.app, t.site - was.site], [1, 1, 1, 0]);

  // аккаунт и на сайте, и в приложении: человек один, а в «сайт» и «приложение» — по разу
  const user = await registerUser(srv.base, { name: 'Вера', email: 'vera@test.local' });
  await user.get('/api/me', page(CHROME, '10.5.0.2'));
  await user.get('/api/me', native('10.5.0.3'));
  await user.get('/api/me', native('10.5.0.3'));
  t = await today();
  assert.deepEqual([t.all - was.all, t.users - was.users, t.app - was.app, t.site - was.site], [2, 1, 2, 1]);
  const d = await report();
  assert.ok(d.summary.appShare > 0 && d.summary.appShare < 100, `доля приложения: ${d.summary.appShare}`);
});

test('не считаются модераторы, заблокированные и проверка непрочитанного у других аккаунтов', async () => {
  const guest = client(srv.base);
  await guest.get('/api/me', page(SAFARI, '10.6.0.1')); // модератор открыл сайт, ещё не войдя, —
  const counted = await today();
  guest.cookie = admin.cookie;
  await guest.get('/api/me', page(SAFARI, '10.6.0.1')); // — и вошёл: гостем он больше не считается
  const was = await today();
  assert.deepEqual([was.all - counted.all, was.guests - counted.guests, was.users - counted.users], [-1, -1, 0]);
  await admin.get('/api/me', page(CHROME, '10.6.0.1'));
  const user = await registerUser(srv.base, { name: 'Глеб', email: 'gleb@test.local' });
  await user.get('/api/me', { ...native('10.6.0.2'), 'x-torgana-peek': '1' }); // приложение смотрит значок другого аккаунта
  assert.deepEqual(await today(), was);
  await user.get('/api/me', native('10.6.0.2'));
  assert.equal((await today()).users - was.users, 1, 'настоящий заход считается');
});

test('сводка: регистрации, объявления, сообщения и диалоги за день', async () => {
  const before = (await report(7)).daily.at(-1);
  const seller = await registerUser(srv.base, { name: 'Дарья', email: 'darya@test.local' });
  const buyer = await registerUser(srv.base, { name: 'Егор', email: 'egor@test.local' });
  const l = await seller.post('/api/listings', { title: 'Велосипед городской', category: 'hobby', city: 'Москва', price: 18500 });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  const d = await report(7);
  const day = d.daily.at(-1);
  assert.equal(day.day, new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10), 'последний день — сегодня по Москве');
  assert.equal(day.signups - before.signups, 2);
  assert.equal(day.listings - before.listings, 1);
  assert.deepEqual(Object.keys(day).sort(), ['all', 'app', 'chats', 'day', 'guests', 'listings', 'messages', 'signups', 'site', 'users']);
  assert.equal(d.totals.signups, d.daily.reduce((s, r) => s + r.signups, 0));
  assert.equal(day.all, day.users + day.guests);
  assert.equal(d.summary.today.all, day.all);
  assert.ok(buyer.user.id);
});

// Смена суток, неделя, месяц и возвращаемость — на самом модуле с подставными часами.
test('смена суток: ключи гостей стираются, остаются числа; неделя, месяц и возвращаемость', () => {
  const { openDb } = require('../lib/db');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'torgana-aud-'));
  const db = openDb(path.join(tmp, 't.db'));
  const DAY = 24 * 3600 * 1000;
  let clock = Date.parse('2026-03-10T09:00:00+03:00');
  const aud = require('../lib/audience')({ route() {}, db, h: { requireAdmin() {}, now: () => clock } });
  const addUser = (id, created, admin = 0) => db.prepare('INSERT INTO users (id, email, name, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, `u${id}@t.local`, `U${id}`, 'x', admin, created);
  const visit = (user, ip = '10.0.0.1', ua = CHROME) => aud.seen({ req: { headers: { 'user-agent': ua } }, ip, user });
  try {
    // 10 марта: двое новых и гость
    addUser(1, clock); addUser(2, clock); addUser(3, clock, 1);
    visit({ id: 1 }, '10.0.0.1'); visit({ id: 2 }, '10.0.0.2'); visit({ id: 3, is_admin: 1 }, '10.0.0.3');
    visit({ id: 4, is_blocked: 1 }, '10.0.0.4'); visit({ id: 5, is_demo: 1 }, '10.0.0.5'); // заблокированный и пример продавца
    visit(null, '10.0.0.9'); visit(null, '10.0.0.9');
    let r = aud.report(7);
    assert.equal(r.since, '2026-03-10');
    assert.deepEqual(r.summary.today, { day: '2026-03-10', all: 3, users: 2, guests: 1, site: 3, app: 0 });
    assert.equal(r.summary.avg7, null, 'полных дней ещё не было');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audience_guests WHERE claimed = 0').get().n, 1);

    // без четверти полночь и сразу после: тот же гость на следующий день — новый заход
    clock = Date.parse('2026-03-10T23:59:00+03:00'); visit(null, '10.0.0.9');
    clock = Date.parse('2026-03-11T00:01:00+03:00'); visit(null, '10.0.0.9'); visit({ id: 1 }, '10.0.0.1');
    r = aud.report(7);
    assert.deepEqual(r.summary.today, { day: '2026-03-11', all: 2, users: 1, guests: 1, site: 2, app: 0 });
    assert.deepEqual(r.summary.yesterday, { day: '2026-03-10', all: 3, users: 2, guests: 1, site: 3, app: 0 });
    assert.equal(r.summary.avg7, 3, 'среднее — по полным дням с начала учёта');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audience_guests WHERE day < '2026-03-11'").get().n, 0, 'вчерашние ключи гостей удалены');
    assert.deepEqual({ ...db.prepare("SELECT guests_site, guests_app FROM audience_days WHERE day = '2026-03-10'").get() }, { guests_site: 1, guests_app: 0 });
    aud.cleanup(); aud.cleanup();
    assert.equal(aud.report(7).summary.yesterday.guests, 1, 'повторная уборка числа не удваивает');

    // через день: из двух новых от 10 марта на следующий день вернулся один
    clock = Date.parse('2026-03-12T10:00:00+03:00');
    r = aud.report(7);
    assert.deepEqual(r.summary.retention.d1, { cohort: 2, back: 1, pct: 50 });
    assert.deepEqual(r.summary.retention.d7, { cohort: 0, back: 0, pct: null }, 'седьмой день ещё не наступил');
    assert.equal(r.summary.wau, 2);

    // 17 марта (седьмой день) заходит второй; 18-го видно возвращаемость на седьмой день
    clock = Date.parse('2026-03-17T12:00:00+03:00'); visit({ id: 2 }, '10.0.0.2', APP);
    clock = Date.parse('2026-03-18T12:00:00+03:00');
    r = aud.report(30);
    assert.deepEqual(r.summary.retention.d7, { cohort: 2, back: 1, pct: 50 });
    assert.equal(r.summary.wau, 1, 'за 7 дней заходил только второй');
    assert.equal(r.summary.mau, 2);
    assert.equal(r.summary.avg7, 0.4, '3 захода за 7 полных дней (11–17 марта)');
    assert.equal(r.daily.find((x) => x.day === '2026-03-17').app, 1);
    assert.equal(r.daily.find((x) => x.day === '2026-03-10').signups, 2, 'модератор в регистрациях не считается');

    // заходы аккаунтов хранятся 400 дней
    clock += 399 * DAY; aud.cleanup();
    assert.ok(db.prepare('SELECT COUNT(*) AS n FROM audience_users').get().n > 0);
    clock += 10 * DAY; aud.cleanup();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audience_users').get().n, 0);
  } finally { db.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
