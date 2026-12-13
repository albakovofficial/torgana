'use strict';
// 1.79.0: виды коллекционирования как у Авито; прежние «Значки», «Фигурки», «Модели» переименованы при запуске.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { SUB, cleanAttrs } = require('../lib/taxonomy');
const { startServer, registerUser, publish, client } = require('./helpers');

test('виды: полный список, частые — из него, старые названия больше не принимаются', () => {
  const f = SUB.collect.fields.find((x) => x.key === 'collectType');
  assert.equal(f.options.length, 24);
  for (const p of f.popular) assert.ok(f.options.includes(p), p);
  assert.equal(f.options.at(-1), 'Другое');
  assert.deepEqual(cleanAttrs('collect', { collectType: 'Жетоны, медали, значки', what: 'Значок ГТО' }), { collectType: 'Жетоны, медали, значки', what: 'Значок ГТО' });
  assert.throws(() => cleanAttrs('collect', { collectType: 'Значки' }));
});

let srv; let admin; let seller;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Олег', email: 'oleg@test.ru' });
});
after(() => srv.stop());

test('перенос: старые виды в базе получают новые названия и находятся фильтром', async () => {
  const item = (collectType, what) => ({ title: '', category: 'hobby', subcategory: 'collect', city: 'Москва', price: 500, attrs: { collectType, what } });
  const a = await publish(seller, admin, item('Монеты', 'Рубль 1924'));
  const b = await publish(seller, admin, item('Монеты', 'Значок БАМ'));
  const c2 = await publish(seller, admin, item('Монеты', 'Фигурка Чебурашки'));
  // Как будто объявления поданы до 1.79.0 — со старыми видами.
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db'));
  const set = db.prepare("UPDATE listings SET attrs = json_set(attrs, '$.collectType', ?) WHERE id = ?");
  set.run('Значки', b); set.run('Фигурки', c2);
  db.prepare("DELETE FROM settings WHERE key = 'collect_v179'").run();
  db.close();
  srv = await srv.restart();
  const c = client(srv.base);
  const kind = async (id) => (await c.get(`/api/listings/${id}`)).data.listing.attrs.collectType;
  assert.equal(await kind(a), 'Монеты');
  assert.equal(await kind(b), 'Жетоны, медали, значки');
  assert.equal(await kind(c2), 'Модели и фигурки');
  const r = await c.get(`/api/listings?sub=collect&a_collectType=${encodeURIComponent('Жетоны, медали, значки')}`);
  assert.deepEqual(r.data.items.map((x) => x.id), [b]);
});
