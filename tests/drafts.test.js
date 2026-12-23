'use strict';

// 23.12 (пункт 5): черновик нового объявления на сервере — начали на одном устройстве, продолжили на другом.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, client, publish } = require('./helpers');

let srv; let admin; let seller; let other;
before(async () => {
  srv = await startServer({});
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Ольга', email: 'olga@test.local' });
  other = await registerUser(srv.base, { name: 'Пётр', email: 'petr@test.local' });
});
after(() => srv.stop());

test('черновик: сохранили на iPhone — открыли на сайте; чужие адреса фото не проходят; у каждого свой', async () => {
  assert.equal((await client(srv.base).get('/api/my/draft')).status, 401, 'только своему аккаунту');
  assert.equal((await seller.get('/api/my/draft')).data.draft, null);
  const draft = { category: 'electronics', subcategory: 'phones', attrs: { brand: 'Apple' }, price: '89990', city: 'Москва', description: 'Как новый',
    photos: [{ file: 'abc123.jpg', url: 'https://evil.example/x.jpg' }, { file: '../etc/passwd' }, 'def456.webp'], step: 9 };
  const r = await seller.put('/api/my/draft', { draft, source: 'ios' });
  assert.equal(r.status, 200);
  // «другое устройство» — новый вход тем же аккаунтом
  const web = client(srv.base);
  assert.equal((await web.post('/api/auth/login', { email: 'olga@test.local', password: 'Password123' })).status, 200);
  const d = (await web.get('/api/my/draft')).data.draft;
  assert.equal(d.subcategory, 'phones');
  assert.equal(d.price, '89990');
  assert.equal(d.source, 'ios');
  assert.equal(d.step, 4, 'шаг — в пределах 0–4');
  assert.deepEqual(d.photos.map((p) => p.file), ['abc123.jpg', 'def456.webp'], 'только имена файлов');
  assert.ok(d.photos.every((p) => p.url.startsWith('/uploads/')), 'адреса ставит сервер');
  assert.equal((await other.get('/api/my/draft')).data.draft, null, 'у другого человека — своего нет');
  assert.equal((await seller.put('/api/my/draft', { draft: { description: 'x'.repeat(70 * 1024) } })).status, 413);
  assert.equal((await seller.put('/api/my/draft', { draft: [] })).status, 400);
});

test('черновик удаляется после публикации и по кнопке «Сбросить»', async () => {
  await seller.put('/api/my/draft', { draft: { category: 'hobby', description: 'Гитара' } });
  await publish(seller, admin, { title: 'Гитара Yamaha', category: 'hobby', city: 'Казань', price: '9000' });
  assert.equal((await seller.get('/api/my/draft')).data.draft, null, 'опубликовали — черновика нет');
  await other.put('/api/my/draft', { draft: { category: 'hobby' } });
  assert.equal((await other.del('/api/my/draft')).status, 200);
  assert.equal((await other.get('/api/my/draft')).data.draft, null);
});
