'use strict';
// 29.12: поддержка — у каждого вопроса свой чат и номер; архив; тема по словам, к чему приложен; «Помогло?»; ответили и молчание — напоминание и закрытие.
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

const ask = async (u, body, more = {}) => (await u.post('/api/support/messages', { new: true, body, ...more })).data.question;
const write = (u, t, body) => u.post('/api/support/messages', { t, body });
const reply = (t, body, more = {}) => admin.post(`/api/admin/support/${t}/messages`, { body, ...more });
const one = async (u, t) => (await u.get(`/api/support?t=${t}`)).data.question;
const back = (t, ms) => { const db = dbOf(srv); db.prepare('UPDATE support_messages SET created_at = created_at - ? WHERE thread_id = ?').run(ms, t); db.prepare('UPDATE support_threads SET work_at = work_at - ?, closed_at = closed_at - ? WHERE id = ?').run(ms, ms, t); db.close(); };
const till = async (fn) => { for (let i = 0; i < 40; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 75)); } return false; };

test('у каждого вопроса свой чат и номер; закрытый — в архиве, писать в него нельзя; чужой не открыть', async () => {
  const a = await ask(anna, 'Почему отклонили?'); assert.equal((await write(anna, a.id, 'И фото не грузятся')).data.question.id, a.id);
  assert.deepEqual([a.no, a.name, a.state], [1000 + a.id, 'Вопрос', 'waiting']);
  await reply(a.id, 'Поправили'); assert.equal((await anna.post(`/api/support/${a.id}/helped`, { yes: true })).data.question.state, 'closed');
  const no = await write(anna, a.id, 'Ещё'); assert.equal(no.status, 409); assert.match(no.data.error, /Задайте новый/);
  const b = await ask(anna, 'Не приходит письмо'); assert.notEqual(b.id, a.id);
  assert.deepEqual((await anna.get(`/api/support?t=${b.id}`)).data.messages.map((m) => m.body), ['Не приходит письмо'], 'новый — с чистого листа');
  assert.deepEqual((await anna.get('/api/support/questions')).data.items.map((x) => [x.no, x.state, x.text]), [[b.no, 'waiting', 'Не приходит письмо'], [a.no, 'closed', 'Почему отклонили?']]);
  for (const q of [String(b.no), `№ ${b.no}`]) assert.deepEqual((await admin.get(`/api/admin/support?f=all&q=${encodeURIComponent(q)}`)).data.items.map((x) => [x.id, x.no, x.topic]), [[b.id, b.no, 'Вход и аккаунт']], 'модератор находит по номеру');
  for (const res of [await oleg.get(`/api/support?t=${b.id}`), await write(oleg, b.id, 'x'), await oleg.post(`/api/support/${b.id}/helped`, { yes: true })]) assert.equal(res.status, 404);
  await ask(anna, 'Второй'); await ask(anna, 'Третий'); const many = await anna.post('/api/support/messages', { new: true, body: 'Четвёртый' }); assert.equal(many.status, 409); assert.match(many.data.error, /открыты 3/);
  assert.equal((await anna.post('/api/ideas', { topics: ['Чат'], text: 'Идея' })).status, 200, 'идеи — не в счёт');
});

test('ответили и молчание: через 2 дня одно напоминание, через 3 — закрыт сам; дальше новый вопрос', async () => {
  const t = (await ask(oleg, 'Где моё объявление?')).id;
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
  const next = (await ask(oleg, 'Ещё вопрос')).id; assert.notEqual(next, t);
  assert.deepEqual((await admin.get(`/api/admin/support/${next}`)).data.user.past.map((x) => [x.id, x.state]), [[next, 'waiting'], [t, 'closed']]);
});

test('«Разбираемся» — ответ за нами: сам не закроется и стоит в «Ждут ответа»; обычный ответ снимает', async () => {
  const vera = await registerUser(srv.base, { name: 'Вера', email: 'vera@test.local' });
  const t = (await ask(vera, 'Меня обманул продавец')).id; const count = async () => (await admin.get('/api/admin/stats')).data.support;
  const n = await count();
  await reply(t, 'Разбираемся', { work: true }); back(t, 10 * 24 * H);
  assert.equal((await one(vera, t)).state, 'work'); assert.equal(await count(), n);
  const row = (await admin.get('/api/admin/support')).data.items.find((x) => x.id === t); assert.equal(row.work, true); assert.equal(row.topic, 'Обман');
  await reply(t, 'Продавца заблокировали'); assert.equal((await one(vera, t)).state, 'answered'); assert.equal(await count(), n - 1);
});

test('«Помогло?»: «Нет» возвращает вопрос модератору, «Да» закрывает; обе — оценка; «Открыть снова»', async () => {
  const ira = await registerUser(srv.base, { name: 'Ира', email: 'ira@test.local' });
  const rate = async (t, yes) => (await ira.post(`/api/support/${t}/helped`, { yes })).data; const got = async () => (await admin.get('/api/admin/support?f=closed')).data;
  const t = (await ask(ira, 'Как оставить отзыв?')).id; const was = (await got()).helped;
  assert.equal((await rate(t, true)).question.state, 'waiting', 'ещё не ответили — закрывать нечего');
  await reply(t, 'В чате с продавцом');
  const no = await rate(t, false); assert.deepEqual([no.question.state, no.message.body], ['waiting', 'Не помогло']);
  await reply(t, 'Кнопка под именем'); const q = (await rate(t, true)).question; assert.deepEqual([q.state, q.why], ['closed', 'user']);
  const d = await got(); assert.deepEqual(d.helped, { total: was.total + 1, yes: was.yes + 1 }); assert.equal(d.items.find((x) => x.id === t).helped, true);
  back(t, 5 * 24 * H);
  const th = (await admin.post(`/api/admin/support/${t}/reopen`)).data.thread; assert.equal(th.state, 'answered'); assert.ok(th.closesAt > Date.now() + 71 * H, 'три дня — заново, а не закрылся тут же');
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
  const t = (await ask(lev, 'Помогите разобраться', { about: `l${own}` })).id;
  const th = (await admin.get(`/api/admin/support/${t}`)).data.thread; assert.deepEqual([th.topic, th.about.title, th.about.adminUrl], ['Объявления', 'Самокат', `/admin/l/${own}`]);
  assert.equal((await one(lev, t)).about.url, `/l/${own}`);
  assert.equal((await ask(lev, 'Он требует предоплату, это мошенник', { about: `l${off}` })).about, null);
});

test('приложение прежних версий: пишет в открытый вопрос, где говорили последним; закрыт — заводит новый; видит всё подряд', async () => {
  const yan = await registerUser(srv.base, { name: 'Ян', email: 'yan@test.local' }); const say = async (body) => (await yan.post('/api/support/messages', { body })).data.question.id;
  const a = await say('Раз'); assert.equal(await say('Два'), a);
  await yan.post('/api/ideas', { topics: ['Чат'], text: 'Идея' }); assert.equal(await say('Три'), a, 'идея без ответа — не разговор');
  await admin.post(`/api/admin/support/${a}/close`); assert.notEqual(await say('Четыре'), a);
  assert.deepEqual((await yan.get('/api/support')).data.messages.map((m) => m.body.split('\n')[0]), ['Раз', 'Два', '💡 Идея: Чат', 'Три', 'Четыре']);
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
  const q = (await u.get('/api/support/questions')).data.items; assert.deepEqual(q.map((x) => [x.id, x.no, x.state]), [[7, 1007, 'closed']]);
  assert.equal((await u.get('/api/support')).data.messages.length, 2);
  await new Promise((r) => setTimeout(r, 350)); assert.ok(!(await u.get('/api/notices')).data.items.some((n) => n.title === 'Вопрос решён?'));
  await s.stop();
});
