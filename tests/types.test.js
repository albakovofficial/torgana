'use strict';
// 1.111.0: поля «да/нет» в ответе объявления — только true/false. Приложение для iPhone читает их как Bool,
// и одно число 0 вместо false (rejectFinal у вошедшего покупателя) роняло всю страницу «Не удалось прочитать ответ сервера».
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, weekOld, client } = require('./helpers');

const BOOL = /^(rejectFinal|isOwner|isFav|demo|delivery|bargain|exchange|following|official|shop|phone|newbie|buyer|done|trial|hasVideo|goodPrice|xl|frame)$/;
const nonBool = (o, p = '', out = []) => {
  if (Array.isArray(o)) o.forEach((x, i) => nonBool(x, `${p}[${i}]`, out));
  else if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (BOOL.test(k) && o[k] !== null && typeof o[k] !== 'boolean' && typeof o[k] !== 'object') out.push(`${p}.${k}=${JSON.stringify(o[k])}`); nonBool(o[k], `${p}.${k}`, out); }
  return out;
};

let srv; let admin; let seller; let buyer; let id;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Ольга', email: 'olga@test.local' });
  buyer = await registerUser(srv.base, { name: 'Пётр', email: 'petr@test.local' });
  weekOld(srv, seller);
  id = await publish(seller, admin, { title: 'Детская коляска Cybex', category: 'personal', price: '12 500', city: 'Казань', condition: 'used', description: 'Отличное состояние, в комплекте дождевик.', photos: [] });
});
after(async () => { await srv.stop(); });

test('объявление: «да/нет» — true/false для гостя, покупателя, автора и модератора', async () => {
  for (const [who, c] of [['гость', client(srv.base)], ['покупатель', buyer], ['автор', seller], ['модератор', admin]]) {
    const r = await c.get(`/api/listings/${id}`);
    assert.equal(r.status, 200);
    assert.deepEqual(nonBool(r.data), [], who);
  }
});

test('1.136.0: вопрос продавцу «Что продаёте?» покупатель видит как «Тип»', () => {
  const t = require('../lib/taxonomy');
  let seen = 0;
  for (const s of Object.values(t.SUB)) for (const f of s.fields || []) if (/^Что (продаёте|делаете)/.test(f.label) && f.options) {
    const row = t.describe(s.id, { [f.key]: f.options[0] }).find((r) => r.key === f.key);
    if (row) { seen += 1; assert.equal(row.label, 'Тип'); }
  }
  assert.ok(seen > 5);
});
