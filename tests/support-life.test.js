'use strict';
// 29.12: вопросы в поддержку — одно поле, тему узнаёт сервер; к чему приложен; состояния; отвечено и молчание — напоминание и закрытие; в закрытый не пишут.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, dbOf, client } = require('./helpers');

const H = 3600 * 1000;
let srv; let admin; let anna; let oleg;
before(async () => {
  srv = await startServer({ SUPPORT_TICK_MS: '150', SUPPORT_ANY_HOUR: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  oleg = await registerUser(srv.base, { name: 'Олег', email: 'oleg@test.local' });
});
after(() => srv.stop());

const ask = (u, body, more = {}) => u.post('/api/support/messages', { new: true, body, ...more });
const reply = (t, body, more = {}) => admin.post(`/api/admin/support/${t}/messages`, { body, ...more });
const one = async (u, t) => (await u.get(`/api/support?t=${t}`)).data.question;
const back = (t, ms) => { const db = dbOf(srv); db.prepare('UPDATE support_messages SET created_at = created_at - ? WHERE thread_id = ?').run(ms, t); db.prepare('UPDATE support_threads SET work_at = work_at - ?, closed_at = closed_at - ? WHERE id = ?').run(ms, ms, t); db.close(); };
const till = async (fn) => { for (let i = 0; i < 40; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 75)); } return false; };

test('каждый вопрос отдельный: свои сообщения, тема по словам; чужой не открыть; не больше трёх открытых', async () => {
  const a = (await ask(anna, 'Почему отклонили?')).data.t; const b = (await ask(anna, 'Не приходит письмо')).data.t;
  assert.notEqual(a, b);
  const d = (await anna.get('/api/support/questions')).data;
  assert.deepEqual(d.items.map((x) => [x.topic, x.state, x.text]).sort(), [['Вход и аккаунт', 'waiting', 'Не приходит письмо'], ['Объявления', 'waiting', 'Почему отклонили?']]);
  assert.deepEqual((await anna.get(`/api/support?t=${a}`)).data.messages.map((m) => m.body), ['Почему отклонили?']);
  const no = (t) => d.items.find((x) => x.id === t).no; assert.deepEqual([no(a), no(b)], [1000 + a, 1000 + b], 'номер — свой у каждого и один и тот же у человека и модератора');
  for (const q of [String(no(a)), `№ ${no(a)}`]) assert.deepEqual((await admin.get(`/api/admin/support?f=all&q=${encodeURIComponent(q)}`)).data.items.map((x) => [x.id, x.no]), [[a, no(a)]], 'модератор находит по номеру');
  assert.equal((await oleg.get(`/api/support?t=${a}`)).status, 404); assert.equal((await oleg.post('/api/support/messages', { t: a, body: 'x' })).status, 404); assert.equal((await oleg.post(`/api/support/${a}/close`)).status, 404);
  assert.equal((await ask(anna, 'Третий')).status, 200);
  const r = await ask(anna, 'Четвёртый'); assert.equal(r.status, 409); assert.match(r.data.error, /уже 3/);
  assert.equal((await anna.post('/api/ideas', { topics: ['Чат'], text: 'Идея' })).status, 200, 'идеи — не в счёт');
});

test('ответили и молчание: через 2 дня одно напоминание, через 3 — закрыт сам; писать нельзя, только новый вопрос', async () => {
  const t = (await ask(oleg, 'Где моё объявление?')).data.t;
  assert.equal((await one(oleg, t)).closesAt, null, 'ждёт ответа — сам не закроется');
  back(t, 9 * 24 * H); assert.equal((await one(oleg, t)).state, 'waiting', 'неделю без нашего ответа — всё равно открыт');
  await reply(t, 'Оно на проверке');
  let q = await one(oleg, t); assert.equal(q.state, 'answered'); assert.ok(Math.abs(q.closesAt - Date.now() - 72 * H) < 60000);
  const soon = async () => (await oleg.get('/api/notices')).data.items.filter((n) => n.title === 'Вопрос решён?');
  assert.equal((await soon()).length, 0);
  back(t, 49 * H);
  assert.ok(await till(async () => (await soon()).length)); await new Promise((r) => setTimeout(r, 400));
  const n = await soon(); assert.equal(n.length, 1, 'напоминание одно'); assert.equal(n[0].url, `/messages/support?t=${t}`); assert.ok(n[0].body.includes(`№ ${1000 + t}`), 'в напоминании — номер вопроса');
  assert.equal((await one(oleg, t)).state, 'answered');
  back(t, 24 * H);
  q = await one(oleg, t); assert.deepEqual([q.state, q.why], ['closed', 'quiet']);
  const r = await oleg.post('/api/support/messages', { t, body: 'Ещё вопрос' }); assert.equal(r.status, 409); assert.match(r.data.error, /Задайте новый/);
  const next = (await ask(oleg, 'Ещё вопрос', { prev: t })).data.t; assert.notEqual(next, t);
  const th = (await admin.get(`/api/admin/support/${next}`)).data.thread; assert.deepEqual([th.prev, th.topic], [t, 'Объявления'], 'продолжение — с темой прошлого');
  assert.deepEqual((await admin.get(`/api/admin/support/${next}`)).data.user.past.map((x) => [x.id, x.state]), [[next, 'waiting'], [t, 'closed']]);
});

test('«Разбираемся» — ответ за нами: сам не закроется и стоит в «Ждут ответа»; обычный ответ снимает', async () => {
  const vera = await registerUser(srv.base, { name: 'Вера', email: 'vera@test.local' });
  const t = (await ask(vera, 'Меня обманул продавец')).data.t; const count = async () => (await admin.get('/api/admin/stats')).data.support;
  const n = await count();
  await reply(t, 'Разбираемся', { work: true }); back(t, 10 * 24 * H);
  assert.equal((await one(vera, t)).state, 'work'); assert.equal(await count(), n);
  const row = (await admin.get('/api/admin/support')).data.items.find((x) => x.id === t); assert.equal(row.work, true); assert.equal(row.topic, 'Подозрение на обман');
  await reply(t, 'Продавца заблокировали'); assert.equal((await one(vera, t)).state, 'answered'); assert.equal(await count(), n - 1);
});

test('«Помогло? Да» закрывает и считается оценкой; закрыл модератор — спросим; «Открыть снова»', async () => {
  const ira = await registerUser(srv.base, { name: 'Ира', email: 'ira@test.local' });
  const t = (await ask(ira, 'Как оставить отзыв?')).data.t; await reply(t, 'В чате с продавцом');
  assert.equal((await ira.post(`/api/support/${t}/helped`, { yes: true })).status, 400, 'пока открыт — не оценивают');
  const q = (await ira.post(`/api/support/${t}/close`)).data.question; assert.deepEqual([q.why, q.helped, q.others], ['user', true, undefined]);
  const d = (await admin.get('/api/admin/support?f=closed')).data; assert.deepEqual(d.helped, { total: 1, yes: 1 }); assert.equal(d.items.find((x) => x.id === t).helped, true);
  back(t, 5 * 24 * H);
  const th = (await admin.post(`/api/admin/support/${t}/reopen`)).data.thread; assert.equal(th.state, 'answered'); assert.ok(th.closesAt > Date.now() + 71 * H, 'три дня — заново, а не закрылся тут же');
  assert.equal((await one(ira, t)).helped, null);
});

test('тема по словам и готовый ответ, пока человек пишет', async () => {
  const hint = async (q) => (await anna.get(`/api/support/hint?q=${encodeURIComponent(q)}`)).data; const first = async (q) => ((await hint(q)).faq[0] || [''])[0];
  for (const [q, topic] of [['Покупатель прислал странную ссылку на оплату', 'fraud'], ['Не приходит код на почту', 'acc'], ['Списали деньги за тариф два раза', 'pay'], ['Почему отклонили моё объявление', 'ads'], ['Продавец не пришёл на встречу', 'deal'], ['Привет', 'other']]) assert.equal((await hint(q)).topic, topic, q);
  assert.match(await first('почему отклонили объявление?'), /отклонили/); assert.match(await first('не приходит письмо с кодом'), /письмо/); assert.match(await first('хочу удалить аккаунт'), /удалить/); assert.match(await first('объявление пропало, какой срок'), /висит/);
  assert.deepEqual((await hint('здравствуйте')).faq, []); assert.equal((await client(srv.base).get('/api/support/hint?q=x')).status, 401);
});

test('вопрос приложен к объявлению, продавцу или платежу; чужое снятое и чужой платёж — нет', async () => {
  const lev = await registerUser(srv.base, { name: 'Лев', email: 'lev@test.local' });
  const own = await publish(lev, admin, { title: 'Самокат', category: 'hobby', city: 'Казань', price: 7000 }); const off = await publish(anna, admin, { title: 'Скрытое', category: 'home', city: 'Казань', price: 500 });
  await anna.patch(`/api/listings/${off}`, { status: 'archived' });
  const pay = (uid) => { const id = require('node:crypto').randomUUID(); const db = dbOf(srv); db.prepare("INSERT INTO payments (id, user_id, kind, title, amount, created_at) VALUES (?, ?, 'plan', 'Тариф «Магазин»', 490, ?)").run(id, uid, Date.now()); db.close(); return `p${id}`; };
  const mine = pay(lev.user.id); const card = async (r) => (await lev.get(`/api/support/hint?about=${r}`)).data.about;
  assert.deepEqual([(await card(`l${own}`)).title, (await card(`u${anna.user.id}`)).title, (await card(mine)).title], ['Самокат', 'Анна', 'Тариф «Магазин»']);
  for (const r of [`l${off}`, pay(anna.user.id), `u${lev.user.id}`, 'l999999', 'что-то']) assert.equal(await card(r), null, r);
  const t = (await ask(lev, 'Помогите разобраться', { about: `l${own}` })).data.t;
  const th = (await admin.get(`/api/admin/support/${t}`)).data.thread; assert.deepEqual([th.topic, th.about.title, th.about.adminUrl], ['Объявления', 'Самокат', `/admin/l/${own}`]);
  assert.equal((await one(lev, t)).about.url, `/l/${own}`); assert.equal((await one(lev, t)).others, 0);
  const t2 = (await ask(lev, 'Он требует предоплату, это мошенник', { about: `l${off}` })).data.t; assert.equal((await one(lev, t2)).about, null); assert.equal((await one(lev, t2)).others, 1);
});

test('приложение прежних версий: без темы пишет в открытый вопрос, закрыт — заводит новый; видит всё подряд', async () => {
  const yan = await registerUser(srv.base, { name: 'Ян', email: 'yan@test.local' });
  await yan.post('/api/support/messages', { body: 'Раз' }); await yan.post('/api/support/messages', { body: 'Два' });
  const q = (await yan.get('/api/support/questions')).data.items; assert.equal(q.length, 1);
  await admin.post(`/api/admin/support/${q[0].id}/close`); await yan.post('/api/support/messages', { body: 'Три' });
  assert.equal((await yan.get('/api/support/questions')).data.items.length, 2);
  assert.deepEqual((await yan.get('/api/support')).data.messages.map((m) => m.body), ['Раз', 'Два', 'Три']);
});

test('база прежней версии: переписка остаётся, старые тихие диалоги закрыты без напоминаний', async () => {
  let s = await startServer({ SUPPORT_TICK_MS: '100', SUPPORT_ANY_HOUR: '1' });
  const a = await registerUser(s.base, { name: 'Анна', email: 'a@test.local' }); await registerUser(s.base, { name: 'Модератор', email: 'admin@test.local' });
  const db = dbOf(s); const t0 = Date.now() - 20 * 24 * H;
  db.exec(`PRAGMA foreign_keys = OFF; DROP VIEW support_live; DROP TABLE support_threads; CREATE TABLE support_threads (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, closed_at INTEGER, guest TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', seen_at INTEGER)`);
  db.prepare('INSERT INTO support_threads (id, user_id, created_at, updated_at) VALUES (7, ?, ?, ?)').run(a.user.id, t0, t0);
  const add = db.prepare('INSERT INTO support_messages (thread_id, staff_id, body, created_at) VALUES (7, ?, ?, ?)'); add.run(null, 'Старый вопрос', t0); add.run(a.user.id + 1, 'Старый ответ', t0 + H); db.close();
  s = await s.restart();
  const u = client(s.base); await u.post('/api/auth/login', { email: 'a@test.local', password: 'Password123' });
  const q = (await u.get('/api/support/questions')).data.items; assert.deepEqual(q.map((x) => [x.id, x.topic, x.state]), [[7, 'Прежняя переписка', 'closed']]);
  assert.equal((await u.get('/api/support')).data.messages.length, 2);
  await new Promise((r) => setTimeout(r, 350)); assert.ok(!(await u.get('/api/notices')).data.items.some((n) => n.title === 'Вопрос решён?'));
  await s.stop();
});
