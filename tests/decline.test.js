'use strict';
// 1.82.0: «Отклонить» — объявление снято насовсем: исправить, обжаловать, опубликовать снова нельзя, только удалить.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, client } = require('./helpers');

let srv; let admin; let seller;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Олег', email: 'oleg@test.local' });
});
after(() => srv.stop());
const item = { title: '', category: 'collectibles', subcategory: 'coins', city: 'Москва', price: 500, attrs: { what: 'Рубль 1924' } };

test('отклонить насовсем: без причины нельзя, автор не может исправить и обжаловать, может удалить', async () => {
  const id = await publish(seller, admin, item);
  assert.equal((await admin.post(`/api/admin/listings/${id}/reject`, { final: true, reason: '' })).status, 400);
  assert.equal((await admin.post(`/api/admin/listings/${id}/reject`, { final: true, reason: 'Запрещённый товар' })).status, 200);
  const own = (await seller.get(`/api/listings/${id}`)).data.listing;
  assert.deepEqual([own.status, own.rejectFinal, own.rejectReason], ['rejected', true, 'Запрещённый товар']);
  assert.equal((await client(srv.base).get(`/api/listings/${id}`)).status, 404, 'чужим не видно');
  const edit = await seller.patch(`/api/listings/${id}`, { ...item, title: 'Рубль' });
  assert.equal(edit.status, 400);
  assert.match(edit.data.error, /только удалить/);
  assert.equal((await seller.patch(`/api/listings/${id}`, { status: 'active' })).status, 400);
  assert.equal((await seller.post(`/api/listings/${id}/appeal`, { text: 'Это обычная монета, не запрещено' })).status, 400);
  const my = (await seller.get('/api/my/listings')).data.items.find((x) => x.id === id);
  assert.equal(my.rejectFinal, true);
  assert.ok((await seller.get('/api/notices')).data.items.some((x) => x.title === 'Отклонено'));
  assert.equal((await seller.del(`/api/listings/${id}`)).status, 200);
});

test('«На исправление» не насовсем; модератор может восстановить отклонённое', async () => {
  const id = await publish(seller, admin, item);
  await admin.post(`/api/admin/listings/${id}/reject`, { reason: 'Добавьте фото' });
  assert.equal((await seller.get(`/api/listings/${id}`)).data.listing.rejectFinal, false);
  await admin.post(`/api/admin/listings/${id}/reject`, { final: true, reason: 'Повторное объявление' });
  assert.equal((await admin.post(`/api/admin/listings/${id}/restore`)).status, 200);
  const l = (await seller.get(`/api/listings/${id}`)).data.listing;
  assert.deepEqual([l.status, l.rejectFinal], ['active', false]);
  assert.equal((await seller.patch(`/api/listings/${id}`, { status: 'sold' })).status, 200);
});

test('28.12: отклонённые — отдельным разделом; оттуда можно вернуть на исправление или опубликовать', async () => {
  const has = async (st, id) => (await admin.get(`/api/admin/listings?status=${st}`)).data.items.some((x) => x.id === id);
  const id = await publish(seller, admin, item);
  await admin.post(`/api/admin/listings/${id}/reject`, { final: true, reason: 'Повторное объявление' });
  assert.deepEqual([await has('rejected', id), await has('declined', id)], [false, true]);
  assert.ok((await admin.get('/api/admin/stats')).data.declined >= 1);
  const uid = (await seller.get('/api/me')).data.user.id;
  assert.ok((await admin.get(`/api/admin/users/${uid}`)).data.counts.declined >= 1);
  assert.equal((await admin.post(`/api/admin/listings/${id}/reject`, { reason: 'Уберите телефон с фото' })).status, 200);
  assert.deepEqual([await has('rejected', id), await has('declined', id)], [true, false]);
  assert.equal((await seller.patch(`/api/listings/${id}`, { ...item, title: 'Рубль 1924' })).status, 200, 'автор снова может исправить');
  await admin.post(`/api/admin/listings/${id}/reject`, { final: true, reason: 'Повторное объявление' });
  assert.equal((await admin.post(`/api/admin/listings/${id}/restore`)).status, 200);
  assert.equal((await seller.get(`/api/listings/${id}`)).data.listing.status, 'active');
  assert.deepEqual([await has('rejected', id), await has('declined', id)], [false, false]);
});
