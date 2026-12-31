'use strict';
// «Почему снимаете?» и счётчик «Продано на Торгане» (lib/sales.js): что идёт в счёт, что нет и как не накрутить.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, client, dbOf, weekOld } = require('./helpers');

let srv; let admin; let buyer; let other; let first; let seq = 0;
const H = 3600 * 1000;
before(async () => {
  srv = await startServer({ REP_LISTING_AGE_H: '48', REP_WAIT_MIN: '0', REP_NET: '0', SALES_PER_DAY: '3', SALES_PER_MONTH: '10', SALES_TICK_MS: '300' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  buyer = await registerUser(srv.base, { name: 'Мария', email: 'maria@test.local' });
  other = await registerUser(srv.base, { name: 'Ольга', email: 'olga@test.local' });
  weekOld(srv, buyer); weekOld(srv, other); // без предела новых диалогов для новичков
});
after(() => srv.stop());
const sql = (q, ...a) => { const db = dbOf(srv); try { return db.prepare(q).run(...a); } finally { db.close(); } };
const newSeller = () => registerUser(srv.base, { name: `Продавец ${++seq}`, email: `s${seq}@test.local` });
async function item(seller, title, hours = 72) {
  const id = await publish(seller, admin, { title, category: 'hobby', city: 'Казань', price: '1000' });
  sql('UPDATE listing_events SET created_at = created_at - ? WHERE listing_id = ?', hours * H, id); sql('UPDATE listings SET created_at = created_at - ? WHERE id = ?', hours * H, id);
  return id;
}
async function talk(seller, b, id, n = 3, reply = true) {
  const cid = (await b.post('/api/conversations', { listingId: id })).data.id;
  for (let i = 0; i < n; i++) { await b.post(`/api/conversations/${cid}/messages`, { body: `Здравствуйте ${i}` }); if (reply) await seller.post(`/api/conversations/${cid}/messages`, { body: `Да ${i}` }); }
  return cid;
}
const remove = (s, id, reason, extra = {}) => s.post(`/api/listings/${id}/remove`, { reason, ...extra });
const count = async (s) => (await client(srv.base).get(`/api/users/${s.user.id}`)).data.user.sales;
const status = async (s, id) => (await s.get(`/api/listings/${id}`)).data.listing.status;

test('продано на Торгане — в счёт, в другом месте и остальное — нет', async () => {
  const s = first = await newSeller(); const id = await item(s, 'Лампа'); await talk(s, buyer, id, 1);
  const r = await remove(s, id, 'here');
  assert.equal(r.status, 200); assert.equal(r.data.counted, true); assert.deepEqual(r.data.sales, { total: 1, confirmed: 0 });
  assert.equal(await status(s, id), 'sold');
  for (const [reason, st] of [['elsewhere', 'sold'], ['keep', 'archived'], ['pause', 'archived'], ['other', 'archived']]) {
    const x = await item(s, `Вещь ${reason}`); await talk(s, buyer, x, 1);
    assert.equal((await remove(s, x, reason, { text: 'переезжаю' })).data.counted, false);
    assert.equal(await status(s, x), st);
  }
  assert.deepEqual(await count(s), { total: 1, confirmed: 0 });
  assert.equal((await remove(s, id, 'here')).status, 400, 'уже снято');
});

test('чужое снять нельзя, причина и переписка — только настоящие', async () => {
  const s = first; const id = await item(s, 'Стул'); const x = await item(s, 'Стол'); const cid = await talk(s, buyer, x, 1);
  assert.equal((await remove(buyer, id, 'here')).status, 404);
  assert.equal((await buyer.get(`/api/listings/${id}/buyers`)).status, 404);
  assert.equal((await remove(s, id, 'выдумал')).status, 400);
  assert.equal((await remove(s, id, 'here', { conversationId: cid })).status, 400, 'переписка о другом объявлении');
});

test('не в счёт: висело меньше 48 часов, никто не писал, продавец не ответил, то же объявление заново', async () => {
  const s = await newSeller();
  const young = await item(s, 'Ваза', 5); await talk(s, buyer, young, 1);
  assert.match((await remove(s, young, 'here')).data.why, /48 часов/);
  assert.match((await remove(s, await item(s, 'Ковёр'), 'here')).data.why, /не переписывался/);
  const silent = await item(s, 'Полка'); await talk(s, buyer, silent, 1, false);
  assert.match((await remove(s, silent, 'here')).data.why, /не переписывался/);
  const a = await item(s, 'Чайник синий'); await talk(s, buyer, a, 1); assert.equal((await remove(s, a, 'here')).data.counted, true);
  const b = await item(s, 'чайник  СИНИЙ!'); await talk(s, other, b, 1); assert.match((await remove(s, b, 'here')).data.why, /Такое же/);
  assert.deepEqual(await count(s), { total: 1, confirmed: 0 });
});

test('без подтверждения — до трёх в день; подтверждённые — сколько угодно', async () => {
  const s = await newSeller();
  for (let i = 1; i <= 4; i++) { const id = await item(s, `Книга ${'абвг'[i - 1]}`); await talk(s, buyer, id, 1); const r = await remove(s, id, 'here'); assert.equal(r.data.counted, i <= 3); if (i === 4) assert.match(r.data.why, /до 3 продаж в день/); }
  const id = await item(s, 'Гитара'); const cid = await talk(s, other, id);
  const list = (await s.get(`/api/listings/${id}/buyers`)).data.items;
  assert.equal(list[0].name, 'Ольга'); assert.equal(list[0].ready, true);
  const r = await remove(s, id, 'here', { conversationId: cid });
  assert.equal(r.data.asked, true, 'покупателя спросили');
  assert.deepEqual(await count(s), { total: 3, confirmed: 0 });
  assert.equal((await other.post(`/api/conversations/${cid}/deal`, { answer: 'yes' })).data.deal.confirmed, true);
  assert.deepEqual(await count(s), { total: 4, confirmed: 1 });
});

test('покупатель подтвердил — та же продажа не считается дважды; ответил «нет» — снята', async () => {
  const s = await newSeller();
  const a = await item(s, 'Самокат'); const ca = await talk(s, buyer, a); await remove(s, a, 'here', { conversationId: ca });
  assert.deepEqual(await count(s), { total: 1, confirmed: 0 });
  await buyer.post(`/api/conversations/${ca}/deal`, { answer: 'yes' });
  assert.deepEqual(await count(s), { total: 1, confirmed: 1 });
  const b = await item(s, 'Коньки'); const cb = await talk(s, buyer, b); await remove(s, b, 'here', { conversationId: cb });
  assert.equal((await count(s)).total, 2);
  await buyer.post(`/api/conversations/${cb}/deal`, { answer: 'no' });
  assert.deepEqual(await count(s), { total: 1, confirmed: 1 });
});

test('опубликовал снова — продажа без подтверждения снята; круг «продал — вернул» счёт не растит', async () => {
  const s = await newSeller(); const id = await item(s, 'Мяч'); const cid = await talk(s, buyer, id);
  for (let i = 0; i < 3; i++) {
    await remove(s, id, 'here', { conversationId: cid }); assert.equal((await count(s)).total, 1);
    assert.equal((await s.patch(`/api/listings/${id}`, { status: 'active', keep: true })).status, 200); assert.equal((await count(s)).total, 0);
  }
  assert.equal((await buyer.get(`/api/conversations/${cid}`)).data.deal.other, false, 'вопрос покупателю отозван');
});

test('прежняя кнопка «Продано» (старое приложение и всё, что было раньше) в счёт не идёт, подтверждённая сделка — идёт', async () => {
  const s = await newSeller(); const x = await item(s, 'Зонт'); const c = await talk(s, buyer, x);
  await s.patch(`/api/listings/${x}`, { status: 'sold' });
  const y = await item(s, 'Часы'); sql("UPDATE listings SET status = 'sold' WHERE id = ?", y);
  assert.deepEqual(await count(s), { total: 0, confirmed: 0 });
  for (const u of [s, buyer]) await u.post(`/api/conversations/${c}/deal`, { answer: 'yes' });
  assert.deepEqual(await count(s), { total: 1, confirmed: 1 });
});

test('подозрительный продавец — модератору; «снять» оставляет только подтверждённые, «всё в порядке» — не трогает', async () => {
  const s = await newSeller();
  const ok = await item(s, 'Кресло'); const co = await talk(s, buyer, ok); await remove(s, ok, 'here', { conversationId: co }); await buyer.post(`/api/conversations/${co}/deal`, { answer: 'yes' });
  const free = await item(s, 'Рюкзак'); await talk(s, other, free, 1); await remove(s, free, 'here');
  for (const t of ['Палатка', 'Лодка']) { const id = await item(s, t); const c = await talk(s, other, id); await remove(s, id, 'here', { conversationId: c }); await other.post(`/api/conversations/${c}/deal`, { answer: 'no' }); }
  assert.deepEqual(await count(s), { total: 2, confirmed: 1 });
  const list = (await admin.get('/api/admin/trades')).data.sales; const one = list.find((x) => x.seller.id === s.user.id);
  assert.ok(one, 'карточка модератору'); assert.equal(one.why, 'denied');
  assert.ok((await admin.get('/api/admin/stats')).data.rep >= 1, 'входит в «ждут решения»');
  assert.equal((await s.post(`/api/admin/sales/${one.id}`, { decision: 'ok' })).status, 403);
  assert.equal((await admin.post(`/api/admin/sales/${one.id}`, { decision: 'drop' })).data.dropped, 1);
  assert.deepEqual(await count(s), { total: 1, confirmed: 1 });
  assert.equal((await admin.post(`/api/admin/sales/${one.id}`, { decision: 'ok' })).status, 409);
  const id = await item(s, 'Фонарь'); await talk(s, buyer, id, 1);
  assert.match((await remove(s, id, 'here')).data.why, /подтвердил покупатель/);
  assert.equal((await admin.get('/api/admin/trades')).data.sales.some((x) => x.seller.id === s.user.id), false, 'второй карточки сразу нет');
});

test('«Сниму на время» — через неделю одно напоминание, а если уже вернул — ни одного', async () => {
  const s = first; const id = await item(s, 'Лыжи'); const back = await item(s, 'Палки'); await remove(s, id, 'pause'); await remove(s, back, 'pause');
  await s.patch(`/api/listings/${back}`, { status: 'active', keep: true });
  sql('UPDATE listing_removals SET remind_at = 1 WHERE listing_id IN (?, ?) AND remind_at IS NOT NULL', id, back);
  await new Promise((r) => setTimeout(r, 1200));
  const got = (await s.get('/api/notices')).data.items.filter((x) => x.title === 'Вернуть объявление?');
  assert.equal(got.length, 1); assert.match(got[0].body, /Лыжи/);
});

test('мастер: в профиле «сделки», а не «продажи»', async () => {
  const s = first;
  assert.equal((await count(s)).word, undefined);
  sql("UPDATE listings SET category = 'services' WHERE user_id = ?", s.user.id);
  assert.equal((await count(s)).word, 'deal');
  sql("UPDATE listings SET category = 'hobby' WHERE user_id = ?", s.user.id);
});

test('статистика продаж модератору и поиск по номеру, имени и телефону', async () => {
  const d = (await admin.get('/api/admin/sales')).data;
  assert.ok(d.total >= d.confirmed && d.confirmed >= 3); assert.equal(d.weeks.length, 4); assert.ok(d.reasons.elsewhere >= 1); assert.ok(d.off.nobody >= 1); assert.equal(d.texts[0].text, 'переезжаю');
  assert.equal((await buyer.get('/api/admin/sales')).status, 403);
  assert.equal((await buyer.get('/api/admin/search?q=мария')).status, 403);
  assert.equal((await admin.get(`/api/admin/search?q=${encodeURIComponent('МАРИ')}`)).data.users[0].name, 'Мария');
  sql("UPDATE users SET phone = '+7 900 123-45-67' WHERE id = ?", buyer.user.id);
  assert.equal((await admin.get(`/api/admin/search?q=${encodeURIComponent('8 (900) 123-45-67')}`)).data.users[0].id, buyer.user.id);
  const l = (await admin.get(`/api/admin/search?q=${encodeURIComponent('самокат')}`)).data.listings[0];
  assert.equal(l.title, 'Самокат'); assert.equal((await admin.get(`/api/admin/search?q=${l.id}`)).data.listings[0].id, l.id);
  assert.deepEqual((await admin.get('/api/admin/search?q=%25')).data, { users: [], listings: [], threads: [] });
});
