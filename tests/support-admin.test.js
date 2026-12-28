'use strict';
// 1.81.0: поддержка в модерации — «Ждут ответа / Все / Закрытые», поиск, «Решено», прочитано после ответа, «Кто пишет».
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, publish } = require('./helpers');

let srv; let admin; let anna; let oleg;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна Смирнова', email: 'anna@test.local' });
  oleg = await registerUser(srv.base, { name: 'Олег', email: 'oleg@test.local' });
});
after(() => srv.stop());

const list = async (q = '') => (await admin.get(`/api/admin/support${q}`)).data;

test('ждут ответа, ответ снимает непрочитанное, «Решено» и новое сообщение открывает', async () => {
  await publish(anna, admin, { title: 'Платье', category: 'personal', subcategory: 'women', city: 'Москва', price: 900, attrs: { size: 'M', what: 'Платье' } });
  await anna.post('/api/support/messages', { body: 'Не могу поменять фото' });
  await oleg.post('/api/support/messages', { body: 'Как подключить Магазин?' });
  let d = await list();
  assert.equal(d.counts.waiting, 2);
  assert.ok(d.oldest > 0);
  const a = d.items.find((x) => x.user.name === 'Анна Смирнова');
  assert.equal(a.waiting, true); assert.equal(a.unread, 1); assert.equal(a.listings, 1);

  // Ответили, не открывая диалог, — сообщение пользователя прочитано, обращение «отвечено».
  assert.equal((await admin.post(`/api/admin/support/${a.id}/messages`, { body: 'Разбираемся' })).status, 200);
  d = await list('?f=all');
  const a2 = d.items.find((x) => x.id === a.id);
  assert.deepEqual([a2.waiting, a2.unread, a2.closed, a2.lastStaff], [false, 0, false, true]);
  assert.ok(a2.closesAt > Date.now());
  assert.equal((await list()).counts.waiting, 1);

  assert.equal((await admin.post(`/api/admin/support/${a.id}/close`)).status, 200);
  d = await list('?f=closed');
  assert.deepEqual(d.items.map((x) => x.id), [a.id]);
  assert.ok(!(await list('?f=all')).items.some((x) => x.id === a.id));

  await anna.post('/api/support/messages', { body: 'Снова не получается' });
  d = await list();
  assert.ok(d.items.some((x) => x.id === a.id && x.waiting));
  assert.equal(d.counts.closed, 0);
});

test('отвечено и тишина три дня — закрыто само', async () => {
  const d0 = await list('?f=all');
  const o = d0.items.find((x) => x.user.name === 'Олег');
  await admin.post(`/api/admin/support/${o.id}/messages`, { body: 'В разделе «Для бизнеса»' });
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db'));
  db.prepare('UPDATE support_threads SET updated_at = ? WHERE id = ?').run(Date.now() - 4 * 24 * 3600 * 1000, o.id);
  db.close();
  assert.ok((await list('?f=closed')).items.some((x) => x.id === o.id));
});

test('поиск по имени, почте и тексту; «Кто пишет»', async () => {
  const ids = async (q) => (await list(`?f=all&q=${encodeURIComponent(q)}`)).items.map((x) => x.user.name);
  assert.deepEqual(await ids('смирнова'), ['Анна Смирнова']);
  assert.deepEqual(await ids('anna@'), ['Анна Смирнова']);
  assert.deepEqual(await ids('снова не'), ['Анна Смирнова']);
  assert.deepEqual(await ids('нет такого'), []);
  const a = (await list()).items.find((x) => x.user.name === 'Анна Смирнова');
  const r = (await admin.get(`/api/admin/support/${a.id}`)).data;
  assert.equal(r.user.listings.total, 1);
  assert.equal(r.user.last[0].title.length > 0, true);
  assert.equal(r.user.asks, 2, 'два обращения: до ответа и после');
  assert.equal(r.thread.waiting, true);
  assert.equal(r.user.rating, ''); // 21.12: без отзывов — пусто (оценка по отзывам вместо уровня)
  assert.equal((await anna.get(`/api/admin/support/${a.id}`)).status, 403);
});

test('28.12: модератор удаляет своё сообщение и сообщение пользователя — у пользователя они пропадают, вернуть можно', async () => {
  const vera = await registerUser(srv.base, { name: 'Вера', email: 'vera@test.local' });
  await vera.post('/api/support/messages', { body: 'Мой телефон 8 900 000-00-00' });
  const t = (await list('?f=all')).items.find((x) => x.user.name === 'Вера').id;
  await admin.post(`/api/admin/support/${t}/messages`, { body: 'Ответ не туда' });
  const all = async () => (await admin.get(`/api/admin/support/${t}`)).data;
  const [his, mine] = (await all()).messages;
  assert.equal((await vera.get('/api/me')).data.supportUnread ?? (await vera.get('/api/conversations')).data.support.unread, 1);

  assert.equal((await vera.post(`/api/admin/support/${t}/messages/${mine.id}/remove`)).status, 403, 'удаляет только модератор');
  assert.equal((await admin.post(`/api/admin/support/${t}/messages/999999/remove`)).status, 404);
  const gone = (await admin.post(`/api/admin/support/${t}/messages/${mine.id}/remove`)).data.message;
  assert.ok(gone.removed.at); assert.equal(gone.removed.readAt, null, 'не успел прочитать');
  const conv = (await vera.get('/api/conversations')).data.support;
  assert.equal(conv.unread, 0); assert.match(conv.lastBody, /Мой телефон/, 'в списке — то, что осталось');
  let d = (await vera.get('/api/support')).data;
  assert.deepEqual(d.messages.map((m) => m.id), [his.id]); assert.deepEqual(d.gone, [mine.id]);
  assert.equal((await all()).thread.waiting, true, 'ответа больше нет — снова ждёт');

  await admin.post(`/api/admin/support/${t}/messages/${his.id}/remove`);
  d = (await vera.get('/api/support')).data;
  assert.equal(d.messages.length, 0); assert.equal((await vera.get('/api/conversations')).data.support, null);
  assert.ok(!(await list()).items.some((x) => x.id === t), 'ждать нечего');
  assert.equal((await list('?f=all')).items.find((x) => x.id === t).lastBody, '');
  const m = (await all()).messages;
  assert.deepEqual(m.map((x) => [x.body, !!x.removed]), [['Мой телефон 8 900 000-00-00', true], ['Ответ не туда', true]], 'модератор видит оба с пометкой');

  await admin.post(`/api/admin/support/${t}/messages/${mine.id}/restore`);
  assert.deepEqual((await vera.get('/api/support')).data.messages.map((x) => x.body), ['Ответ не туда']);
  assert.ok((await admin.get('/api/admin/log')).data.items.some((x) => x.action === 'support-msg-remove' && x.data.whose === 'пользователя'));
});

test('28.12: модератор видит, прочитан ли ответ и в Торгане ли человек; свёрнутая вкладка не считается', async () => {
  const igor = await registerUser(srv.base, { name: 'Игорь', email: 'igor@test.local' });
  await igor.post('/api/support/messages', { body: 'Вопрос' });
  const t = (await list('?f=all')).items.find((x) => x.user.name === 'Игорь').id;
  await admin.post(`/api/admin/support/${t}/messages`, { body: 'Ответ' });
  const th = async () => (await admin.get(`/api/admin/support/${t}`)).data;
  let d = await th();
  const id = d.messages[1].id;
  assert.equal(d.thread.reply.readAt, null); assert.ok(d.readUpTo < id);
  assert.equal(d.thread.seen.online, true); assert.equal(d.thread.seen.app, false);
  await igor.get('/api/support', { 'x-torgana-bg': '1' });
  assert.equal((await th()).thread.reply.readAt, null, 'вкладка свёрнута — не прочитано');
  await igor.get('/api/support', { 'user-agent': 'TorganaApp/2.4 (iOS; native)' });
  d = await th();
  assert.ok(d.thread.reply.readAt); assert.equal(d.readUpTo, id); assert.equal(d.messages[1].read, true); assert.equal(d.thread.seen.app, true);
  assert.equal((await list('?f=all')).items.find((x) => x.id === t).lastRead, true);
  assert.equal((await admin.get(`/api/admin/users/${d.user.id}`)).data.user.seen.online, true);
  assert.ok(!('seen' in (await anna.get(`/api/users/${d.user.id}`)).data.user), 'другим людям не показываем');
});
