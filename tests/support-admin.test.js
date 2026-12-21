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
