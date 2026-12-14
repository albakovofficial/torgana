'use strict';
// 1.81.0: «Коллекционирование» — отдельная категория (22 раздела с 1.82.0) (как виды у Авито); прежние объявления раздела
// «Хобби и отдых → Коллекционирование» переезжают по своему виду при запуске.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { SUB, SUBCATS } = require('../lib/taxonomy');
const { CATEGORIES } = require('../lib/constants');
const { autoTitle } = require('../lib/titles');
const { startServer, registerUser, publish, client } = require('./helpers');

test('категория и 22 раздела (без военных вещей и макетов оружия); в «Хобби и отдых» коллекционирования больше нет', () => {
  assert.ok(CATEGORIES.some((c) => c.id === 'collectibles'));
  assert.equal(SUBCATS.collectibles.length, 22);
  assert.ok(!SUB.militaria && !SUB.replicas);
  assert.ok(!SUBCATS.hobby.some((x) => x.id === 'collect'));
  assert.equal(SUB.collect.category, 'collectibles', '«Другое» сохранило прежний id');
  assert.equal(autoTitle('coins', { what: 'Рубль 1924' }), 'Рубль 1924');
});

let srv; let admin; let seller;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Олег', email: 'oleg@test.local' });
});
after(() => srv.stop());

test('перенос: объявления прежнего раздела — в раздел по виду, без вида — в «Другое»', async () => {
  const item = (sub, what) => ({ title: '', category: 'collectibles', subcategory: sub, city: 'Москва', price: 500, attrs: { what } });
  const a = await publish(seller, admin, item('coins', 'Рубль 1924'));
  const b = await publish(seller, admin, item('coins', 'Значок БАМ'));
  const c = await publish(seller, admin, item('coins', 'Что-то редкое'));
  // Как будто поданы до 1.81.0 — в «Хобби и отдых», с видом в характеристиках.
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db'));
  const set = db.prepare("UPDATE listings SET category = 'hobby', subcategory = 'collect', attrs = json_set(attrs, '$.collectType', ?) WHERE id = ?");
  set.run('Монеты', a); set.run('Значки', b);
  db.prepare("UPDATE listings SET category = 'hobby', subcategory = 'collect' WHERE id = ?").run(c);
  db.prepare("DELETE FROM settings WHERE key = 'collect_v181'").run();
  db.close();
  srv = await srv.restart();
  const g = client(srv.base);
  const l = async (id) => (await g.get(`/api/listings/${id}`)).data.listing;
  assert.deepEqual([(await l(a)).category, (await l(a)).subcategory], ['collectibles', 'coins']);
  assert.equal((await l(b)).subcategory, 'badges');
  assert.equal((await l(c)).subcategory, 'collect');
  assert.equal((await l(b)).attrs.collectType, undefined);
  const r = await g.get('/api/listings?category=collectibles&sub=badges');
  assert.deepEqual(r.data.items.map((x) => x.id), [b]);
});
