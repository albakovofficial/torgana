'use strict';

// 23.12 (пункт 5): черновик нового объявления на сервере — начали на одном устройстве, продолжили на другом.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, client, publish, PNG_1PX } = require('./helpers');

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

// 27.12 (владелец): раздел «Черновики» — их несколько, видно, сколько заполнено и что осталось.
test('несколько черновиков: список, продолжить нужный, публикация убирает только свой', async () => {
  const a = (await seller.put('/api/my/draft', { new: true, draft: { category: 'hobby', subcategory: 'bikes', price: '4500', city: 'Казань', description: 'Велосипед в хорошем состоянии, без ремонта', step: 3 } })).data.id;
  const b = (await seller.put('/api/my/draft', { new: true, draft: { category: 'home', step: 0 } })).data.id;
  assert.ok(a && b && a !== b);
  const items = (await seller.get('/api/my/drafts')).data.items;
  assert.deepEqual(items.map((i) => i.id), [b, a], 'свежий — первым');
  const bike = items[1];
  assert.deepEqual([bike.section, bike.price, bike.filled, bike.steps, bike.left], ['Велосипеды', 4500, 2, 5, ['фото', 'характеристики']]);
  assert.ok(bike.expiresAt - bike.updatedAt === 30 * 24 * 3600 * 1000);
  assert.equal(items[0].filled, 0, 'раздел выбран не до конца');
  assert.equal((await seller.put('/api/my/draft', { id: a, draft: { category: 'hobby', subcategory: 'bikes', price: '4000', step: 3 } })).data.id, a);
  assert.equal((await seller.get(`/api/my/draft?id=${a}`)).data.draft.price, '4000');
  assert.equal((await other.get(`/api/my/draft?id=${a}`)).data.draft, null, 'чужой черновик не отдаём');
  assert.equal((await other.put('/api/my/draft', { id: a, draft: { category: 'hobby' } })).status, 404);
  await other.del(`/api/my/draft?id=${a}`);
  await publish(seller, admin, { title: 'Стол', category: 'home', city: 'Казань', price: '900', draftId: b });
  assert.deepEqual((await seller.get('/api/my/drafts')).data.items.map((i) => i.id), [a], 'второй на месте');
  await publish(seller, admin, { title: 'Стул', category: 'home', city: 'Казань', price: '900', draftId: 0 });
  assert.equal((await seller.get('/api/my/drafts')).data.items.length, 1, 'подали без черновика — чужой не трогаем');
  // Приложение до 2.3 номера не знает: правит и удаляет самый свежий.
  assert.equal((await seller.put('/api/my/draft', { draft: { category: 'hobby', price: '3900' }, source: 'ios' })).data.id, a);
  await seller.del('/api/my/draft');
  assert.equal((await seller.get('/api/my/drafts')).data.items.length, 0);
});

test('фото черновика не удаляются через сутки вместе с брошенными загрузками', async () => {
  const load = async () => (await seller.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}` })).data.file;
  const [kept, lost] = [await load(), await load()];
  await seller.put('/api/my/draft', { new: true, draft: { category: 'hobby', photos: [{ file: kept }] } });
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); db.exec('PRAGMA busy_timeout = 3000');
  db.prepare('UPDATE uploads SET created_at = created_at - ?').run(25 * 3600 * 1000);
  const h = { HttpError: Error, now: () => Date.now(), photoUrl: (f) => f };
  h.drafts = require('../lib/drafts')({ route: () => {}, db, h });
  const dir = path.join(srv.tmp, 'data', 'uploads');
  require('../lib/uploads')({ route: () => {}, db, h, dir }).cleanup();
  const left = db.prepare('SELECT file FROM uploads WHERE file IN (?, ?)').all(kept, lost).map((r) => r.file);
  db.close();
  assert.deepEqual(left, [kept]);
});
