'use strict';
// 1.79.0: фото у модератора — главное, удалить, обрезать (на проверке и в опубликованных); «На исправление» — с причиной.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, PNG_1PX } = require('./helpers');

let srv; let admin; let seller; let other;
const up = (c) => c.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}` }).then((r) => r.data.file);
const photosOf = async (id) => (await admin.get(`/api/admin/listings/${id}`)).data.listing.photos.map((p) => p.split('/').pop());

before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.ru' });
  other = await registerUser(srv.base, { name: 'Борис', email: 'boris@test.ru' });
});
after(() => srv.stop());

const shoes = async (photos) => ({ title: '', category: 'personal', subcategory: 'women', city: 'Москва', price: 3500, photos, attrs: { size: 'M', what: 'Лоферы женские' } });

test('опубликованное: сделать главным, удалить; автор получает уведомление', async () => {
  const [a, b, c] = [await up(seller), await up(seller), await up(seller)];
  const id = await publish(seller, admin, await shoes([a, b, c]));
  assert.equal((await admin.post(`/api/admin/listings/${id}/photos`, { photos: [`/uploads/${b}`, a, c] })).status, 200);
  assert.deepEqual(await photosOf(id), [b, a, c]);
  assert.equal((await admin.post(`/api/admin/listings/${id}/photos`, { photos: [b, c] })).status, 200);
  assert.deepEqual(await photosOf(id), [b, c]);
  assert.equal((await seller.get(`/api/listings/${id}`)).data.listing.status, 'active', 'объявление остаётся опубликованным');
  const n = (await seller.get('/api/notices')).data.items.filter((x) => x.title === 'Модератор поправил фото');
  assert.equal(n.length, 2, 'каждая правка — уведомление автору');
  assert.match(n[0].body, /удалено: 1/);
  assert.match(n[1].body, /новое главное фото/);
  assert.equal((await seller.post(`/api/admin/listings/${id}/photos`, { photos: [c] })).status, 403, 'только модератор');
});

test('обрезка: новое фото модератора встаёт на место старого и становится фото автора', async () => {
  const [a, b] = [await up(seller), await up(seller)];
  const made = await seller.post('/api/listings', await shoes([a, b])); // на проверке
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const id = made.data.id;
  const cut = await up(admin);
  assert.equal((await admin.post(`/api/admin/listings/${id}/photos`, { photos: [a, cut] })).status, 400, 'новое фото — только как обрезка');
  const r = await admin.post(`/api/admin/listings/${id}/photos`, { photos: [a, cut], cropped: { [b]: cut } });
  assert.equal(r.status, 200);
  assert.deepEqual(await photosOf(id), [a, cut]);
  assert.equal((await seller.get(`/api/listings/${id}`)).data.listing.status, 'pending');
  // Чужая загрузка (не модератора) в объявление не попадает.
  const foreign = await up(other);
  assert.equal((await admin.post(`/api/admin/listings/${id}/photos`, { photos: [a, foreign], cropped: { [cut]: foreign } })).status, 400);
  // Обрезанное фото теперь принадлежит автору: при его правке оно остаётся в объявлении.
  const keep = await seller.patch(`/api/listings/${id}`, await shoes([cut, a]));
  assert.equal(keep.status, 200);
  assert.deepEqual(await photosOf(id), [cut, a]);
});

test('на исправление — только с причиной', async () => {
  const id = (await seller.post('/api/listings', await shoes([await up(seller)]))).data.id;
  assert.equal((await admin.post(`/api/admin/listings/${id}/reject`, { reason: '' })).status, 400);
  assert.equal((await admin.post(`/api/admin/listings/${id}/reject`, { reason: 'Контакты или QR-код на фото' })).status, 200);
  const l = (await seller.get(`/api/listings/${id}`)).data.listing;
  assert.equal(l.status, 'rejected');
  assert.equal(l.rejectReason, 'Контакты или QR-код на фото');
});
