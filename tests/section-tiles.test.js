'use strict';
// Плитки подразделов на странице раздела: числа совпадают с выдачей при тех же фильтрах.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, client, registerUser } = require('./helpers');

let srv;
before(async () => { srv = await startServer({}); const a = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' }); await a.post('/api/admin/demo', { action: 'add' }); });
after(() => srv.stop());

test('число на плитке = числу в ленте подраздела, с фильтрами и без', async () => {
  const c = client(srv.base);
  for (const f of ['', '&max=30000', '&delivery=1', '&city=Москва']) {
    const t = (await c.get(`/api/sections/tiles?category=electronics${f}&sub=phones&a_brand=Apple`)).data;
    assert.equal(t.total, (await c.get(`/api/listings?category=electronics${f}&limit=1`)).data.total);
    for (const s of t.subs) assert.equal(s.n, (await c.get(`/api/listings?category=electronics&sub=${s.id}${f}&limit=1`)).data.total, s.id + f);
  }
  const all = (await c.get('/api/sections/tiles?category=electronics')).data;
  assert.ok(all.subs.find((x) => x.id === 'phones').photo.startsWith('/uploads/'));
  assert.equal(all.subs.find((x) => x.id === 'office').photo, '');
});

test('неизвестный раздел — 404', async () => { assert.equal((await client(srv.base).get('/api/sections/tiles?category=nope')).status, 404); });
