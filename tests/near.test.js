'use strict';

// 25.12: «Рядом» (lib/near.js) — группы по удалённости, круг 3–100 км, соседние города, карта; геопозиция не хранится.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, client, publish } = require('./helpers');
const geo = require('../lib/geo');

let srv; let guest; const L = {};
before(async () => {
  srv = await startServer();
  const admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  const s = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  guest = client(srv.base);
  const add = async (k, city, extra = {}) => { L[k] = await publish(s, admin, { title: `Стол ${k}`, category: 'home', price: 1000, city, ...extra }); };
  await add('nazran', 'Назрань'); await add('magas', 'Магас'); await add('sunzha', 'Сунжа'); await add('vlad', 'Владикавказ', { category: 'hobby' });
  await add('selo', 'Экажево'); await add('msk', 'Москва'); await add('sokol', 'Москва', { metro: 'Сокольники' });
});
after(() => srv.stop());

const near = async (b) => { const r = await guest.post('/api/near', b); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const ids = (d, g) => ((d.groups.find((x) => x.id === g) || { items: [] }).items).map((x) => x.id);

test('города: все города России, расстояние и ближайший город', async () => {
  const { cities } = (await guest.get('/api/cities')).data;
  assert.ok(cities.length > 1000 && cities[0] === 'Москва');
  for (const c of ['Назрань', 'Магас', 'Карабулак', 'Дмитров', 'Урус-Мартан', 'Севастополь', 'Орёл']) assert.ok(cities.includes(c), c);
  assert.ok(Math.abs(geo.distance(geo.cityCenter('Москва'), geo.cityCenter('Санкт-Петербург')) - 634) < 6);
  assert.equal(geo.nearestTown({ lat: 43.17, lng: 44.81 }).name, 'Магас');
  assert.equal(geo.nearestTown({ lat: 75, lng: 100 }), null);
});

test('круг: свой город, соседние — ближние первыми, дальние не попадают', async () => {
  const d = await near({ city: 'Назрань', km: 50 });
  assert.deepEqual(ids(d, 'city'), [L.nazran]);
  assert.deepEqual(ids(d, 'towns'), [L.magas, L.vlad, L.sunzha]);
  assert.equal(d.total, 4); assert.equal(d.cities, 4);
  const [own, magas] = [d.groups[0].items[0], d.groups[1].items[0]];
  assert.equal(own.km, null, 'в своём городе без метро расстояние не выдумываем');
  assert.ok(magas.km > 5 && magas.km < 10, String(magas.km));
  assert.deepEqual(ids(await near({ city: 'Назрань', km: 10 }), 'towns'), [L.magas]);
  assert.equal((await near({ city: 'Назрань', km: 3 })).total, 1);
  assert.deepEqual(ids(await near({ city: 'Назрань', km: 50, category: 'hobby' }), 'towns'), [L.vlad]);
});

test('село без координат: свои объявления видны, соседей не выдумываем', async () => {
  const d = await near({ city: 'Экажево', km: 100 });
  assert.equal(d.place.known, false); assert.deepEqual(ids(d, 'city'), [L.selo]); assert.equal(d.total, 1); assert.deepEqual(d.radar.towns, []);
});

test('метро и геопозиция: «Можно дойти»; от центра города такой группы нет', async () => {
  assert.deepEqual((await near({ city: 'Москва', km: 25 })).groups.map((g) => g.id), ['city']);
  const m = await near({ city: 'Москва', metro: 'Сокольники', km: 25 });
  assert.equal(m.place.by, 'metro'); assert.deepEqual(ids(m, 'walk'), [L.sokol]); assert.deepEqual(ids(m, 'city'), [L.msk]);
  const g = await near({ lat: 55.79, lng: 37.68, km: 25 });
  assert.deepEqual([g.place.city, g.place.by], ['Москва', 'geo']);
  assert.ok(Math.abs(g.groups[0].items[0].km - 1.1) < 0.1);
  assert.equal((await guest.post('/api/near', { lat: 75, lng: 100 })).status, 404);
  assert.equal((await guest.post('/api/near', { lat: 'x', lng: 1 })).status, 400);
  assert.equal((await guest.post('/api/near', {})).status, 400);
});

test('«Все N»: следующие карточки группы; карта — без места человека', async () => {
  const b = { city: 'Назрань', km: 50, group: 'towns', limit: 2 };
  const [p1, p2] = [await near(b), await near({ ...b, offset: 2 })];
  assert.deepEqual([...p1.items, ...p2.items].map((x) => x.id), [L.magas, L.vlad, L.sunzha]); assert.equal(p1.total, 3);
  const m = (await guest.post('/api/near/map', { lat: 43.2, lng: 44.8, km: 50 })).data;
  assert.equal(m.total, 4); assert.ok(m.items.every((x) => x.lat && x.place)); assert.ok(!JSON.stringify(m).includes('44.8,'));
});

test('круг: подписи городов в рамке и не налезают друг на друга', async () => {
  for (const km of [10, 25, 50, 100]) {
    const { radar: r } = await near({ city: 'Назрань', km });
    r.towns.forEach((a, i) => {
      assert.ok(a.x - a.w / 2 >= 0 && a.x + a.w / 2 <= r.w && a.y > 10 && a.y < r.h - 10, JSON.stringify(a));
      r.towns.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) * 2 >= a.w + b.w || Math.abs(a.y - b.y) >= 26, `${a.name}/${b.name}`));
    });
  }
  assert.equal((await near({ city: 'Назрань', km: 50 })).radar.towns.length, 3);
});
