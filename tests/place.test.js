'use strict';

// 26.12: место объявления (lib/place.js) — точка до 100 м от продавца, метро рядом, примеры по улицам своих городов.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, client, publish } = require('./helpers');
const geo = require('../lib/geo');
const { PLACES } = require('../lib/demo-places');

let srv; let admin; let s; let guest;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  s = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  guest = client(srv.base);
});
after(() => srv.stop());
const one = async (id, who = s) => (await who.get(`/api/listings/${id}`)).data.listing;

test('точка: округляется до 100 м, встаёт на карту и в «Рядом», рядом с метро — станция сама', async () => {
  const id = await publish(s, admin, { title: 'Стол письменный', category: 'home', price: 1000, city: 'Москва', district: 'Русаковская улица', point: { lat: 55.78123456, lng: 37.68098765 } });
  const l = await one(id);
  assert.deepEqual(l.point, { lat: 55.781, lng: 37.681 }); assert.equal(l.metro.name, 'Сокольники'); assert.equal(l.district, 'Русаковская улица');
  assert.equal((await one(id, guest)).point, undefined, 'покупателю координаты в объявлении не отдаём');
  const m = (await guest.get('/api/listings/map')).data.items.find((x) => x.id === id);
  assert.deepEqual([m.lat, m.lng, m.place], [55.781, 37.681, 'Русаковская улица']);
  const near = (await guest.post('/api/near', { lat: 55.781, lng: 37.69, km: 3 })).data;
  assert.equal(near.groups[0].id, 'walk'); assert.equal(near.groups[0].items[0].id, id); assert.ok(near.groups[0].items[0].km < 0.8);
  assert.equal((await guest.post('/api/near', { lat: 55.6, lng: 37.4, km: 3 })).data.total, 0, 'дальше круга — не показываем');
});

test('правка из старого приложения не стирает метро и место; другой город — убирает', async () => {
  const id = await publish(s, admin, { title: 'Кресло мягкое', category: 'home', price: 2000, city: 'Москва', metro: 'Сокольники', district: 'Сокольники', point: { lat: 55.789, lng: 37.679 } });
  const base = { title: 'Кресло мягкое', category: 'home', price: 2100, city: 'Москва' };
  assert.equal((await s.patch(`/api/listings/${id}`, base)).status, 200);
  let l = await one(id);
  assert.deepEqual([l.metro && l.metro.name, l.district, l.point], ['Сокольники', 'Сокольники', { lat: 55.789, lng: 37.679 }]);
  assert.equal((await s.patch(`/api/listings/${id}`, { ...base, city: 'Казань' })).status, 200);
  l = await one(id);
  assert.deepEqual([l.metro, l.district, l.point], [null, '', undefined]);
});

test('точка в другом городе и мусор вместо точки — понятная ошибка', async () => {
  const b = { title: 'Шкаф большой', category: 'home', price: 10, city: 'Казань' };
  const r = await s.post('/api/listings', { ...b, point: { lat: 55.75, lng: 37.61 } });
  assert.equal(r.status, 400); assert.match(r.data.error, /далеко от города Казань/);
  for (const point of [{ lat: 'x', lng: 1 }, { lat: null, lng: null }, 'тут']) assert.equal((await s.post('/api/listings', { ...b, point })).status, 400);
});

test('примеры стоят на разных улицах своего города', async () => {
  for (const [city, list] of Object.entries(PLACES)) for (const [name, lat, lng] of list) assert.ok(geo.distance(geo.cityCenter(city), { lat, lng }) < 25, `${city}: ${name}`);
  assert.equal((await admin.post('/api/admin/demo', { action: 'add' })).status, 200);
  const items = (await guest.get('/api/listings/map')).data.items.filter((x) => x.place !== 'Русаковская улица');
  const spb = items.filter((x) => geo.nearestTown(x).name === 'Санкт-Петербург' || geo.distance(x, geo.cityCenter('Санкт-Петербург')) < 25);
  assert.equal(spb.length, 7); assert.equal(new Set(spb.map((x) => `${x.lat},${x.lng}`)).size, 7);
});
