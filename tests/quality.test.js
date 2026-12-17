'use strict';
// 1.106.0: требования к объявлению (решение владельца 17.12) и подсказка модератору «похоже на фото из интернета».
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, PNG_1PX } = require('./helpers');

let srv; let admin; let seller;
const up = (meta = {}) => seller.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}`, ...meta }).then((r) => r.data.file);
const DESC = 'Состояние хорошее, полный комплект, продаю из-за переезда.';
before(async () => {
  srv = await startServer({ LISTING_RULES: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Дмитрий', email: 'dm@test.ru' });
});
after(() => srv.stop());

test('правила видны сайту и приложению', async () => {
  const c = (await seller.get('/api/config')).data.listingRules;
  assert.deepEqual([c.on, c.minDesc, c.minPhotos, c.maxActive, c.loose], [true, 30, 3, 10, ['jobs', 'services']]);
});

test('без цены, с коротким описанием и меньше 3 фото — нельзя; в «Работе» и «Услугах» — можно без цены и фото', async () => {
  const photos = [await up(), await up(), await up()];
  const base = { title: 'Оверлок промышленный', category: 'business', city: 'Краснодар', description: DESC, photos, price: 45000 };
  const err = async (b) => { const r = await seller.post('/api/listings', b); assert.equal(r.status, 400); return r.data.error; };
  assert.match(await err({ ...base, price: '' }), /^Укажите цену/);
  assert.match(await err({ ...base, description: 'Продам срочно' }), /хотя бы 30 символов/);
  assert.match(await err({ ...base, photos: photos.slice(0, 2) }), /хотя бы 3 фото/);
  assert.equal((await seller.post('/api/listings', { ...base, price: 0 })).status, 200, '«Даром» — цена 0 ₽');
  assert.equal((await seller.post('/api/listings', { ...base, title: 'Ремонт квартир под ключ', category: 'services', price: '', photos: [] })).status, 200);
});

test('фото без данных камеры на белом фоне — подсказка модератору; с камеры — нет', async () => {
  const web = [await up({ cam: 0, white: 0.8 }), await up({ cam: 0, white: 0.7 }), await up({ cam: 1, white: 0.9 })];
  const a = (await seller.post('/api/listings', { title: 'Мешкозашивочная машина Newlong', category: 'business', city: 'Краснодар', description: DESC, photos: web, price: 30000 })).data;
  const own = [await up({ cam: 1, white: 0.1 }), await up({ cam: 1, white: 0.2 }), await up({ cam: 0, white: 0.1 })];
  const b = (await seller.post('/api/listings', { title: 'Швейная машина Janome', category: 'business', city: 'Краснодар', description: DESC, photos: own, price: 12000 })).data;
  const checks = async (id) => (await admin.get(`/api/admin/listings/${id}`)).data.listing.checks;
  const ca = await checks(a.id);
  assert.ok(ca.some((c) => c.kind === 'web' && /^Похоже на фото из интернета: 2 из 3 без данных камеры, на белом фоне$/.test(c.text)), JSON.stringify(ca));
  assert.ok(!(await checks(b.id)).some((c) => c.kind === 'web'));
});

test('лимит частных продавцов: до 10 одновременно; пачка автора — одним решением; снятое не считается', async () => {
  const many = await registerUser(srv.base, { name: 'Каталог', email: 'cat@test.ru' });
  const up3 = async () => Promise.all([0, 1, 2].map(() => many.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}` }).then((r) => r.data.file)));
  const add = async (i) => many.post('/api/listings', { title: `Машина швейная № ${i}`, category: 'business', city: 'Краснодар', description: DESC, photos: await up3(), price: 1000 + i });
  for (let i = 0; i < 10; i++) assert.equal((await add(i)).status, 200);
  const r = await add(10);
  assert.equal(r.status, 400); assert.match(r.data.error, /^Частным продавцам — до 10 объявлений одновременно/);
  const q = (await admin.get('/api/admin/listings?status=pending')).data.items.filter((i) => i.user.id === many.user.id);
  assert.equal(q.length, 10);
  assert.equal((await admin.post(`/api/admin/users/${many.user.id}/pending`, { reason: 'У', final: false })).status, 400, 'без причины — нельзя');
  const b = await admin.post(`/api/admin/users/${many.user.id}/pending`, { reason: 'Укажите свои фото товара', final: false });
  assert.deepEqual([b.status, b.data.count], [200, 10]);
  const left = (await admin.get('/api/admin/listings?status=pending')).data.items.filter((i) => i.user.id === many.user.id);
  assert.equal(left.length, 0);
  assert.equal((await add(11)).status, 200, 'отправленные на исправление — не в лимите');
  assert.equal((await add(11)).status, 200, 'отклонённые и на исправлении в лимит не входят');
  assert.equal((await many.post(`/api/admin/users/${many.user.id}/pending`, { reason: 'Укажите' })).status, 403);
});
