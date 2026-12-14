// 1.95.0: скидки магазинов — только с тарифом, цена со скидкой в карточках, на странице, в сортировке и фильтре;
// снимаются сами, когда вышел срок или закончился тариф; пуш «Цена снижена» тем, у кого в избранном.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, publish, fakeApns } = require('./helpers');
const sale = require('../lib/sale');

let srv; let apple; let admin; let shop; let boris; let phone; let cheap;
const sql = (q, ...a) => { const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); try { return db.prepare(q).run(...a); } finally { db.close(); } };
const day = (n) => new Date(Date.now() + n * 86400000 + 3 * 3600000).toISOString().slice(0, 10);

before(async () => {
  apple = await fakeApns();
  srv = await startServer({ APNS_TEST_URL: apple.url, MAIL_TICK_MS: '150' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  shop = await registerUser(srv.base, { name: 'Магазин', email: 'shop@test.local' });
  boris = await registerUser(srv.base, { name: 'Борис', email: 'boris@test.local' });
  phone = await publish(shop, admin, { title: 'Телефон Pixel', description: 'Новый', category: 'electronics', city: 'Москва', price: 78900, bargain: true });
  cheap = await publish(shop, admin, { title: 'Телефон кнопочный', description: 'Новый', category: 'electronics', city: 'Москва', price: 70000 });
  assert.equal((await apple.connect(admin)).status, 200);
  assert.equal((await boris.post('/api/push/apns', { token: apple.token('boris'), env: 'production' })).status, 200);
});
after(async () => { await srv.stop(); apple.close(); });

test('цена со скидкой и срок: расчёт и проверка дня', () => {
  assert.equal(sale.salePrice(78900, 20), 63120);
  assert.equal(sale.untilOf(day(0)) > Date.now(), true);
  assert.equal(sale.untilOf('2020-01-01'), null);
  assert.equal(sale.untilOf(day(120)), null, 'дальше 90 дней нельзя');
  assert.equal(sale.saleOf({ sale_pct: 20, sale_until: Date.now() + 1000, price: 100 }, 'shop', Date.now() + 1000).price, 80);
  assert.equal(sale.saleOf({ sale_pct: 20, sale_until: Date.now() + 1000, price: 100 }, '', 0), null, 'без тарифа — нет');
});

test('без тарифа скидку не поставить; чужое — нельзя; проценты и день проверяются', async () => {
  assert.equal((await shop.put(`/api/listings/${phone}/sale`, { pct: 20, until: day(10) })).status, 403);
  sql('UPDATE users SET plan = \'shop\', plan_until = ? WHERE id = ?', Date.now() + 30 * 86400000, shop.user.id);
  assert.equal((await boris.put(`/api/listings/${phone}/sale`, { pct: 20, until: day(10) })).status, 404);
  assert.equal((await shop.put(`/api/listings/${phone}/sale`, { pct: 0, until: day(10) })).status, 400);
  assert.equal((await shop.put(`/api/listings/${phone}/sale`, { pct: 95, until: day(10) })).status, 400);
  assert.equal((await shop.put(`/api/listings/${phone}/sale`, { pct: 20, until: '2020-01-01' })).status, 400);
});

test('скидка: карточка, страница, сортировка «Дешевле», фильтр цены, пуш в избранном', async () => {
  await boris.post(`/api/favorites/${phone}`, {}, { origin: srv.base });
  const r = await shop.put(`/api/listings/${phone}/sale`, { pct: 20, until: day(10) });
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.sale.pct, r.data.sale.price], [20, 63120]);
  const one = (await boris.get(`/api/listings/${phone}`)).data.listing;
  assert.equal(one.price, 78900, 'цена в объявлении — прежняя (для правки)');
  assert.deepEqual([one.sale.pct, one.sale.price], [20, 63120]);
  const card = (await boris.get('/api/listings?q=телефон')).data.items.find((i) => i.id === phone);
  assert.equal(card.sale.price, 63120);
  const cheapFirst = (await boris.get('/api/listings?q=телефон&sort=cheap')).data.items.map((i) => i.id);
  assert.deepEqual(cheapFirst.slice(0, 2), [phone, cheap], 'со скидкой 63 120 дешевле 70 000');
  const upTo = (await boris.get('/api/listings?q=телефон&max=65000')).data.items.map((i) => i.id);
  assert.deepEqual(upTo, [phone]);
  for (let t = 0; t < 4000 && !apple.to('boris').some((x) => x.title === 'Цена снижена'); t += 50) await new Promise((res) => setTimeout(res, 50));

  assert.match(apple.to('boris').find((x) => x.title === 'Цена снижена').body, /63\s120 ₽ вместо 78\s900 ₽/);
  // Предложить цену можно только меньше цены со скидкой.
  const conv = (await boris.post('/api/conversations', { listingId: phone })).data.id;
  const o = await boris.post(`/api/conversations/${conv}/offer`, { price: 70000 });
  assert.equal(o.status, 400);
  assert.match(o.data.error, /63\s120/);
});

test('новая цена — скидка пересчитывается; «Снять» и конец тарифа снимают скидку', async () => {
  sql('UPDATE listings SET price = 50000 WHERE id = ?', phone);
  assert.equal((await boris.get(`/api/listings/${phone}`)).data.listing.sale.price, 40000);
  const sorted = (await boris.get('/api/listings?q=телефон&max=45000')).data.items.map((i) => i.id);
  assert.deepEqual(sorted, [phone], 'фильтр — по пересчитанной цене');
  assert.equal((await shop.del(`/api/listings/${phone}/sale`)).status, 200);
  assert.equal((await boris.get(`/api/listings/${phone}`)).data.listing.sale, null);
  await shop.put(`/api/listings/${cheap}/sale`, { pct: 10, until: day(5) });
  sql('UPDATE users SET plan_until = ? WHERE id = ?', Date.now() - 1000, shop.user.id);
  assert.equal((await boris.get(`/api/listings/${cheap}`)).data.listing.sale, null, 'тариф кончился — скидки не видно сразу');
  const mine = (await shop.get('/api/my/listings')).data.items.find((i) => i.id === cheap);
  assert.equal(mine.sale, null);
});
