'use strict';
// 29.12: вопросы в поддержку — тема, номер, состояние; отвечено и молчание — напоминание и закрытие; в закрытый не пишут.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, dbOf, client } = require('./helpers');

const H = 3600 * 1000;
let srv; let admin; let anna; let oleg;
before(async () => {
  srv = await startServer({ SUPPORT_TICK_MS: '150', SUPPORT_ANY_HOUR: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  oleg = await registerUser(srv.base, { name: 'Олег', email: 'oleg@test.local' });
});
after(() => srv.stop());

const ask = (u, topic, body, more = {}) => u.post('/api/support/messages', { topic, body, ...more });
const reply = (t, body, more = {}) => admin.post(`/api/admin/support/${t}/messages`, { body, ...more });
const one = async (u, t) => (await u.get(`/api/support?t=${t}`)).data.question;
const back = (t, ms) => { const db = dbOf(srv); db.prepare('UPDATE support_messages SET created_at = created_at - ? WHERE thread_id = ?').run(ms, t); db.prepare('UPDATE support_threads SET work_at = work_at - ?, closed_at = closed_at - ? WHERE id = ?').run(ms, ms, t); db.close(); };
const till = async (fn) => { for (let i = 0; i < 40; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 75)); } return false; };

test('каждый вопрос отдельный: тема, номер, свои сообщения; чужой не открыть; не больше трёх открытых', async () => {
  const topics = (await anna.get('/api/config')).data.supportTopics;
  assert.ok(topics.some((x) => x.k === 'ads' && x.faq.length)); assert.ok(topics.find((x) => x.k === 'pay').money, 'про оплату приложение прячет');
  assert.equal((await ask(anna, 'нет такой', 'Вопрос')).status, 400);
  const a = (await ask(anna, 'ads', 'Почему отклонили?')).data.t; const b = (await ask(anna, 'acc', 'Не приходит письмо')).data.t;
  assert.notEqual(a, b);
  const d = (await anna.get('/api/support/questions')).data;
  assert.deepEqual(d.items.map((x) => [x.topic, x.state, x.text]).sort(), [['Вход и аккаунт', 'waiting', 'Не приходит письмо'], ['Объявления', 'waiting', 'Почему отклонили?']]);
  assert.deepEqual((await anna.get(`/api/support?t=${a}`)).data.messages.map((m) => m.body), ['Почему отклонили?']);
  assert.equal((await oleg.get(`/api/support?t=${a}`)).status, 404); assert.equal((await oleg.post('/api/support/messages', { t: a, body: 'x' })).status, 404); assert.equal((await oleg.post(`/api/support/${a}/close`)).status, 404);
  assert.equal((await ask(anna, 'other', 'Третий')).status, 200);
  const r = await ask(anna, 'other', 'Четвёртый'); assert.equal(r.status, 409); assert.match(r.data.error, /уже 3/);
  assert.equal((await anna.post('/api/ideas', { topics: ['Чат'], text: 'Идея' })).status, 200, 'идеи — не в счёт');
});

test('ответили и молчание: через 2 дня одно напоминание, через 3 — закрыт сам; писать нельзя, только новый вопрос', async () => {
  const t = (await ask(oleg, 'ads', 'Где моё объявление?')).data.t;
  assert.equal((await one(oleg, t)).closesAt, null, 'ждёт ответа — сам не закроется');
  back(t, 9 * 24 * H); assert.equal((await one(oleg, t)).state, 'waiting', 'неделю без нашего ответа — всё равно открыт');
  await reply(t, 'Оно на проверке');
  let q = await one(oleg, t); assert.equal(q.state, 'answered'); assert.ok(Math.abs(q.closesAt - Date.now() - 72 * H) < 60000);
  const soon = async () => (await oleg.get('/api/notices')).data.items.filter((n) => n.title === 'Вопрос решён?');
  assert.equal((await soon()).length, 0);
  back(t, 49 * H);
  assert.ok(await till(async () => (await soon()).length)); await new Promise((r) => setTimeout(r, 400));
  const n = await soon(); assert.equal(n.length, 1, 'напоминание одно'); assert.equal(n[0].url, `/messages/support?t=${t}`); assert.match(n[0].body, /«Объявления»/);
  assert.equal((await one(oleg, t)).state, 'answered');
  back(t, 24 * H);
  q = await one(oleg, t); assert.deepEqual([q.state, q.why], ['closed', 'quiet']);
  const r = await oleg.post('/api/support/messages', { t, body: 'Ещё вопрос' }); assert.equal(r.status, 409); assert.match(r.data.error, /Задайте новый/);
  const next = (await ask(oleg, 'ads', 'Ещё вопрос', { prev: t })).data.t; assert.notEqual(next, t);
  assert.equal((await admin.get(`/api/admin/support/${next}`)).data.thread.prev, t);
  assert.deepEqual((await admin.get(`/api/admin/support/${next}`)).data.user.past.map((x) => [x.id, x.state]), [[next, 'waiting'], [t, 'closed']]);
});

test('«Разбираемся» — ответ за нами: сам не закроется и стоит в «Ждут ответа»; обычный ответ снимает', async () => {
  const vera = await registerUser(srv.base, { name: 'Вера', email: 'vera@test.local' });
  const t = (await ask(vera, 'fraud', 'Просят код')).data.t; const count = async () => (await admin.get('/api/admin/stats')).data.support;
  const n = await count();
  await reply(t, 'Разбираемся', { work: true }); back(t, 10 * 24 * H);
  assert.equal((await one(vera, t)).state, 'work'); assert.equal(await count(), n);
  const row = (await admin.get('/api/admin/support')).data.items.find((x) => x.id === t); assert.equal(row.work, true); assert.equal(row.topic, 'Подозрение на обман');
  await reply(t, 'Продавца заблокировали'); assert.equal((await one(vera, t)).state, 'answered'); assert.equal(await count(), n - 1);
});

test('«Да, решён», оценка и «Открыть снова»', async () => {
  const ira = await registerUser(srv.base, { name: 'Ира', email: 'ira@test.local' });
  const t = (await ask(ira, 'deal', 'Как оставить отзыв?')).data.t; await reply(t, 'В чате с продавцом');
  assert.equal((await ira.post(`/api/support/${t}/helped`, { yes: true })).status, 400, 'пока открыт — не оценивают');
  assert.deepEqual([(await ira.post(`/api/support/${t}/close`)).data.question.why], ['user']);
  assert.equal((await ira.post(`/api/support/${t}/helped`, { yes: true })).data.question.helped, true);
  const d = (await admin.get('/api/admin/support?f=closed')).data; assert.deepEqual(d.helped, { total: 1, yes: 1 }); assert.equal(d.items.find((x) => x.id === t).helped, true);
  back(t, 5 * 24 * H);
  const th = (await admin.post(`/api/admin/support/${t}/reopen`)).data.thread; assert.equal(th.state, 'answered'); assert.ok(th.closesAt > Date.now() + 71 * H, 'три дня — заново, а не закрылся тут же');
  assert.equal((await one(ira, t)).helped, null);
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
