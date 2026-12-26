'use strict';
// 1.67.0: примеры объявлений (lib/demo.js) — 50 объявлений от 25 продавцов с фото; пометка «Пример»,
// написать нельзя, не для поисковиков и не в сводке; удаляются одной кнопкой вместе с фото и продавцами.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, registerUser, client } = require('./helpers');

let srv; let admin; let buyer;
test.before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { email: 'admin@test.local', name: 'Модератор' });
  buyer = await registerUser(srv.base, { email: 'buyer@test.ru', name: 'Покупатель' });
});
test.after(() => srv.stop());

const files = () => fs.readdirSync(path.join(srv.tmp, 'uploads')).length;

test('примеры: добавить, увидеть с пометкой, нельзя написать, нет в поисковиках, удалить', async () => {
  assert.equal((await buyer.get('/api/admin/demo')).status, 403, 'только модератору');
  const before = (await admin.get('/api/admin/demo')).data;
  assert.deepEqual(before, { sellers: 0, listings: 0, available: { sellers: 25, listings: 50 } });
  const active0 = (await admin.get('/api/admin/dashboard')).data.totals.active;

  const r = await admin.post('/api/admin/demo', { action: 'add' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual([r.data.sellers, r.data.listings], [25, 50]);
  assert.equal((await admin.post('/api/admin/demo', { action: 'add' })).status, 400, 'второй раз — нет');
  assert.ok(files() >= 200, 'фото и миниатюры на диске');
  const people = (await admin.get('/api/admin/users')).data; // 1.135.0: продавцы-примеры — отдельным списком
  assert.equal(people.counts.demo, 25);
  assert.ok(people.items.every((x) => !x.email.endsWith('.invalid')));

  // В ленте — все 50, у каждой карточки пометка и фото; от одного продавца — от 1 до 3.
  const feed = (await client(srv.base).get('/api/listings?limit=60')).data;
  assert.equal(feed.total, 50);
  assert.ok(feed.items.every((x) => x.demo && x.photo));
  const per = {}; for (const x of feed.items) per[x.seller.id] = (per[x.seller.id] || 0) + 1;
  assert.equal(Object.keys(per).length, 25);
  assert.ok(Object.values(per).every((n) => n >= 1 && n <= 3));

  // Страница объявления: пометка, 2–4 фото, продавец-пример; написать нельзя.
  const id = feed.items[0].id;
  const d = (await client(srv.base).get(`/api/listings/${id}`)).data;
  assert.equal(d.listing.demo, true);
  assert.equal(d.seller.demo, true);
  assert.ok(d.listing.photos.length >= 2 && d.listing.photos.length <= 4);
  assert.equal((await client(srv.base).get(`/api/users/${d.seller.id}`)).data.user.demo, true);
  const w = await buyer.post('/api/conversations', { listingId: id });
  assert.equal(w.status, 400);
  assert.match(w.data.error, /пример/);

  // Поисковикам — нет: не в карте сайта, страница закрыта от индекса.
  const sm = await (await fetch(`${srv.base}/sitemap.xml`)).text();
  assert.ok(!/<loc>[^<]*\/(l|u)\/\d/.test(sm), 'ни объявлений, ни продавцов-примеров в карте сайта');
  const page = await (await fetch(`${srv.base}/l/${id}`)).text();
  assert.match(page, /<meta name="robots" content="noindex/);

  // Сводка модерации их не считает.
  assert.equal((await admin.get('/api/admin/dashboard')).data.totals.active, active0);

  // Удалить — всё разом: объявления, продавцы, файлы.
  const del = await admin.post('/api/admin/demo', { action: 'remove' });
  assert.equal(del.status, 200);
  assert.deepEqual([del.data.sellers, del.data.listings], [25, 50]);
  assert.deepEqual((await admin.get('/api/admin/demo')).data.listings, 0);
  assert.equal((await client(srv.base).get('/api/listings')).data.total, 0);
  assert.equal((await client(srv.base).get(`/api/users/${d.seller.id}`)).status, 404);
  await new Promise((res) => setTimeout(res, 200));
  assert.equal(files(), 0, 'фото удалены с диска');
});

test('на боевом сайте (https) примеры добавляются сами — один раз; удалённые не возвращаются', async () => {
  const s = await startServer({ PUBLIC_URL: 'https://torgana.test' });
  const a = await registerUser(s.base, { email: 'admin@test.local', name: 'Модератор' });
  assert.equal((await a.get('/api/admin/demo')).data.listings, 50);
  assert.equal((await a.post('/api/admin/demo', { action: 'remove' })).status, 200);
  const again = await s.restart();
  const a2 = client(again.base);
  await a2.post('/api/auth/login', { email: 'admin@test.local', password: 'Password123' });
  assert.equal((await a2.get('/api/admin/demo')).data.listings, 0, 'после удаления сами не вернулись');
  await again.stop();
});
