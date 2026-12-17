'use strict';
// 1.107.0: запчасти — номер детали (ищется в любом написании) и машина из списка: марка, модель, годы.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish } = require('./helpers');
const taxonomy = require('../lib/taxonomy');

let srv; let admin; let seller; let buyer; let id;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Игорь', email: 'ig@test.ru' });
  buyer = await registerUser(srv.base, { name: 'Анна', email: 'an@test.ru' });
  id = await publish(seller, admin, { category: 'transport', subcategory: 'parts', city: 'Краснодар', price: 650, description: 'Оригинал, новый',
    attrs: { partType: 'Запчасти', what: 'Фильтр масляный', oem: '90915-ухх d3', brand: 'Toyota', model: 'camry', yearFrom: 2011, yearTo: 2006 } });
});
after(() => srv.stop());

test('номер детали — латиницей, годы по порядку, название и «Подходит» собираются сами', async () => {
  const l = (await buyer.get(`/api/listings/${id}`)).data.listing;
  assert.equal(l.title, 'Фильтр масляный\u00a0· для Toyota Camry');
  assert.deepEqual(l.attrs, { partType: 'Запчасти', what: 'Фильтр масляный', oem: '90915-YXX D3', brand: 'Toyota', model: 'Camry', yearFrom: 2006, yearTo: 2011 });
  const s = Object.fromEntries(l.specs.map((x) => [x.key, x.value]));
  assert.equal(s.oem, '90915-YXX D3');
  assert.equal(s.fits, 'Toyota Camry · 2006–2011');
  assert.equal(s.brand, undefined, 'марка, модель и годы — одной строкой «Подходит»');
});

test('поиск по номеру детали — с дефисом, с пробелом и слитно', async () => {
  for (const q of ['90915-YXXD3', '90915 yxxd3', '90915yxxd3']) {
    const r = (await buyer.get(`/api/listings?q=${encodeURIComponent(q)}`)).data.items.map((x) => x.id);
    assert.ok(r.includes(id), `«${q}» не нашёл`);
  }
});

test('годы машины — не в фильтрах; номер детали без латиницы — ошибка', () => {
  const f = Object.fromEntries(taxonomy.publicTaxonomy().transport.find((x) => x.id === 'parts').fields.map((x) => [x.key, x]));
  assert.deepEqual([f.yearFrom.nofilter, f.oem.main, f.oem.code, f.brand.title], [true, true, true, true]);
  assert.throws(() => taxonomy.cleanAttrs('parts', { partType: 'Запчасти', what: 'Фильтр', oem: 'ёё' }, { strict: true }), /Номер детали/);
});
