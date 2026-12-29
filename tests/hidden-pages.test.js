'use strict';

// 1.150.0: чужое объявление, которое не опубликовано, и скрытый профиль не читаются ни в исходном коде страницы, ни
// в заголовке, ни в адресе переадресации. Номера объявлений идут подряд — иначе их можно перебрать.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish } = require('./helpers');

let srv; let admin; let anna;
before(async () => {
  srv = await startServer({ PUBLIC_URL: 'https://torgana.test' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна Скрытова', email: 'anna@test.local' });
});
after(() => srv.stop());

const page = async (p) => { const r = await fetch(`${srv.base}${p}`, { redirect: 'manual' }); return { status: r.status, text: `${r.headers.get('location') || ''}\n${await r.text()}` }; };
const item = { title: 'Секретный диван', description: 'Тайное описание дивана с ценой и всеми подробностями', category: 'home', city: 'Казань', price: 98765 };
const closed = async (id, what) => {
  const p = await page(`/l/${id}`);
  assert.equal(p.status, 200, what);
  assert.match(p.text, /<title>Объявление недоступно — Торгана<\/title>/, what);
  assert.match(p.text, /<meta name="robots" content="noindex">/, what);
  for (const secret of [/секретный/i, /sekretnyy|sekretnyi|sekretn/i, /тайное/i, /98\s?765/, /Скрытова/, /og:image" content="[^"]*uploads/]) assert.ok(!secret.test(p.text), `${what}: видно ${secret}`);
};

test('на проверке, на исправлении, отклонено, в архиве — в странице ничего нет; опубликованное читается', async () => {
  const id = (await anna.post('/api/listings', item)).data.id;
  await closed(id, 'на проверке');
  assert.equal((await admin.post(`/api/admin/listings/${id}/reject`, { reason: 'Уточните размеры дивана' })).status, 200);
  await closed(id, 'на исправлении или отклонено');
  const live = await publish(anna, admin, item);
  const open = await page(`/l/${live}`);
  assert.equal(open.status, 301);
  assert.match((await page(open.text.split('\n')[0])).text, /Секретный диван — купить в Казани за 98\s765/);
  assert.equal((await anna.patch(`/api/listings/${live}`, { status: 'archived' })).status, 200);
  await closed(live, 'в архиве');
  assert.equal((await anna.get(`/api/listings/${live}`)).data.listing.title, item.title, 'владельцу объявление видно');
});

test('профиль скрыт — ни имени на странице продавца, ни его проданных объявлений', async () => {
  const id = await publish(anna, admin, item);
  assert.equal((await anna.patch(`/api/listings/${id}`, { status: 'sold' })).status, 200);
  assert.equal((await page(`/u/${anna.user.id}`)).text.includes('Скрытова'), true);
  assert.equal((await anna.post('/api/me/deactivate', {})).status, 200);
  await closed(id, 'продано, профиль скрыт');
  const u = await page(`/u/${anna.user.id}`);
  assert.equal(u.status, 200);
  assert.ok(!u.text.includes('Скрытова')); assert.match(u.text, /<title>Профиль скрыт — Торгана<\/title>/);
});
