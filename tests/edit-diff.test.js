'use strict';
// 1.104.0: «Что изменил продавец» — вкладка «Изменения» у модератора и отметка «Изменено» в очереди.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, PNG_1PX } = require('./helpers');
const { words } = require('../lib/edit-diff');

let srv; let admin; let seller;
const up = (c) => c.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}` }).then((r) => r.data.file);
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Наталья', email: 'nat@test.ru' });
});
after(() => srv.stop());

test('разница по словам', () => {
  assert.deepEqual(words('Размер L, носили сезон.', 'Размер XL, носили сезон. Есть СДЭК.'),
    [['=', 'Размер '], ['-', 'L,'], ['+', 'XL,'], ['=', ' носили сезон.'], ['+', ' Есть СДЭК.']]);
});

test('правка после публикации: было → стало, новые фото, строка очереди; после решения — пусто', async () => {
  const a = await up(seller);
  const base = { title: 'Перчатки кожаные', description: 'Мех кролика. Размер L, носили сезон.', category: 'hobby', city: 'Москва', price: 3500, photos: [a] };
  const id = await publish(seller, admin, base);
  assert.equal((await admin.get(`/api/admin/listings/${id}`)).data.edit, null, 'не меняли — вкладки нет');
  const b = await up(seller);
  assert.equal((await seller.patch(`/api/listings/${id}`, { ...base, price: 2900, description: 'Мех кролика. Размер XL, носили сезон.', photos: [a, b] })).status, 200);
  await seller.patch(`/api/listings/${id}`, { ...base, price: 2900, title: 'Перчатки кожаные XL', description: 'Мех кролика. Размер XL, носили сезон.', photos: [a, b] });
  const e = (await admin.get(`/api/admin/listings/${id}`)).data.edit;
  assert.equal(e.times, 2, 'две правки — одной сводкой');
  const row = (k) => e.rows.find((r) => r.key === k);
  assert.deepEqual([row('price').old, row('price').new].map((x) => x.replace(/\s/g, ' ')), ['3 500 ₽', '2 900 ₽']);
  assert.deepEqual(row('title').diff, [['=', 'Перчатки кожаные'], ['+', ' XL']]);
  assert.ok(row('description').diff.some(([op, t]) => op === '+' && t === 'XL,'));
  assert.equal(e.photos.added.length, 1); assert.equal(e.photos.was.length, 1); assert.equal(e.photos.now.length, 2);
  const q = (await admin.get('/api/admin/listings?status=pending')).data.items.find((i) => i.id === id);
  assert.match(q.edited.replace(/\s/g, ' '), /^цена 3 500 ₽ → 2 900 ₽ · фото \+1 · название · описание$/);
  assert.equal((await seller.get(`/api/admin/listings/${id}`)).status, 403);
  await admin.post(`/api/admin/listings/${id}/restore`);
  assert.equal((await admin.get(`/api/admin/listings/${id}`)).data.edit, null, 'после решения — сначала');
});
