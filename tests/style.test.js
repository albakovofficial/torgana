'use strict';

// 27.12: награды и коллекция оформления, стикеры в чате, эффект сделки, новогодняя коллекция.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, publish, client } = require('./helpers');

let srv; let admin; let seller; let buyer; let open;
before(async () => {
  open = [Date.now() - 1000, Date.now() + 3600 * 1000];
  srv = await startServer({ STYLE_SEASON: open.join(',') });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Ольга', email: 'olga@test.local' });
  buyer = await registerUser(srv.base, { name: 'Пётр', email: 'petr@test.local' });
});
after(() => srv.stop());
const style = async (c) => (await c.get('/api/my/style')).data;
const award = (s, id) => s.awards.find((a) => a.id === id);
const say = async (c, cid, n) => { for (let i = 0; i < n; i++) assert.equal((await c.post(`/api/conversations/${cid}/messages`, { body: `Сообщение ${i}` })).status, 200); };

test('новичок: наград нет, бесплатные вещи есть, чужое не надеть', async () => {
  assert.equal((await client(srv.base).get('/api/my/style')).status, 401);
  const s = await style(buyer);
  assert.equal(s.awards.length, 12);
  assert.ok(s.awards.every((a) => a.at === null && a.n === 0));
  assert.deepEqual(s.own, ['st:tag', 'fx:confetti']);
  assert.deepEqual(s.fresh, []);
  assert.equal(s.season.open, true);
  assert.equal((await buyer.post('/api/my/style', { frame: 'dragon' })).status, 403, 'платная');
  assert.equal((await buyer.post('/api/my/style', { ava: 'cat' })).status, 403, 'за награду, которой нет');
  assert.equal((await buyer.post('/api/my/style', { frame: 'net-takoi' })).status, 403);
  assert.equal((await buyer.post('/api/my/style', {})).status, 400);
  assert.equal((await client(srv.base).get(`/api/users/${buyer.user.id}`)).data.user.style, null, 'ничего не надето');
});

let lid;
test('первое объявление — награда, подарки и новогодняя тройка; надетое видят другие', async () => {
  lid = await publish(seller, admin, { title: 'Самокат', category: 'hobby', city: 'Казань', price: '1000', condition: 'used' });
  let s = await style(seller);
  assert.ok(award(s, 'start').at); assert.deepEqual(s.fresh, ['start']);
  for (const x of ['ava:cat', 'frame:start', 'frame:garland', 'wall:frost', 'icon:winter']) assert.ok(s.own.includes(x), x);
  assert.equal(s.own.includes('ava:deer'), false, 'зимний набор — платный');
  await seller.post('/api/my/style/seen');
  assert.deepEqual((await style(seller)).fresh, [], 'поздравили один раз');
  s = (await seller.post('/api/my/style', { ava: 'cat', frame: 'garland', wall: 'frost' })).data;
  assert.deepEqual([s.worn.ava, s.worn.frame, s.worn.wall, s.worn.cover], ['cat', 'garland', 'frost', '']);
  const u = (await client(srv.base).get(`/api/users/${seller.user.id}`)).data.user;
  assert.deepEqual(u.style, { ava: 'cat', frame: 'garland', cover: '', name: '' }, 'фон чата другим не отдаём');
  assert.deepEqual(u.awards, { got: ['start'], of: 12 });
  assert.equal((await client(srv.base).get(`/api/listings/${lid}`)).data.seller.style.frame, 'garland');
  assert.equal((await seller.get('/api/me')).data.user.style.ava, 'cat');
  s = (await seller.post('/api/my/style', { frame: '' })).data;
  assert.equal(s.worn.frame, ''); assert.equal(s.worn.ava, 'cat', 'остальное на месте');
});

let cid;
test('стикеры: подпись — текст сообщения, чужой набор закрыт, в счёт переписки для сделки не идут', async () => {
  cid = (await buyer.post('/api/conversations', { listingId: lid })).data.id;
  const r = await buyer.post(`/api/conversations/${cid}/messages`, { sticker: 'haggle', body: 'подмена', photo: 'x.jpg' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.message.sticker, r.data.message.body, r.data.message.photo], ['haggle', 'Торг уместен?', null]);
  assert.equal((await buyer.post(`/api/conversations/${cid}/messages`, { sticker: 'c_love' })).status, 403);
  assert.equal((await buyer.post(`/api/conversations/${cid}/messages`, { sticker: 'zzz' })).status, 400);
  assert.equal((await buyer.patch(`/api/conversations/${cid}/messages/${r.data.message.id}`, { body: 'правка' })).status, 400, 'стикер не правится');
  const c = (await seller.get('/api/conversations')).data.items[0];
  assert.equal(c.lastBody, 'Стикер «Торг уместен?»');
  assert.equal(c.other.style, undefined, 'у покупателя ничего не надето');
  assert.equal((await buyer.get('/api/conversations')).data.items[0].other.style.ava, 'cat');
  await say(buyer, cid, 2); await say(seller, cid, 3);
  assert.equal((await buyer.get(`/api/conversations/${cid}`)).data.deal.ready, false, 'стикер — не сообщение для сделки');
  await say(buyer, cid, 1);
  assert.equal((await buyer.get(`/api/conversations/${cid}`)).data.deal.ready, true);
});

test('сделка: эффект выбирает продавец, обоим — награда, остаётся навсегда', async () => {
  assert.equal((await buyer.get(`/api/conversations/${cid}`)).data.deal.fx, undefined, 'до сделки эффекта нет');
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db'));
  db.prepare("INSERT INTO user_items (user_id, item, at) VALUES (?, 'fx:salute', 1)").run(seller.user.id);
  assert.equal((await seller.post('/api/my/style', { fx: 'salute' })).status, 200, 'купленное можно надеть');
  await buyer.post(`/api/conversations/${cid}/deal`, { answer: 'yes' });
  assert.equal((await seller.post(`/api/conversations/${cid}/deal`, { answer: 'yes' })).data.deal.fx, 'salute');
  assert.equal((await buyer.get(`/api/conversations/${cid}`)).data.deal.fx, 'salute');
  const s = await style(seller);
  assert.ok(award(s, 'ribbon').at); assert.ok(s.own.includes('ava:dog'));
  assert.deepEqual([award(s, 'laurel').n, award(s, 'leaves').n, award(s, 'hearts').n, award(s, 'spark').n], [1, 1, 0, 1]);
  assert.ok(award(await style(buyer), 'ribbon').at, 'покупателю тоже');
  db.prepare('UPDATE deals SET counted = 0').run(); db.close();
  assert.ok(award(await style(seller), 'ribbon').at, 'полученное не отбираем');
  assert.equal(award(await style(seller), 'laurel').n, 0);
});

test('модератору открыта вся коллекция; удалённый профиль — без оформления', async () => {
  const s = await style(admin);
  for (const x of ['frame:dragon', 'cover:square', 'st:cat', 'fx:coins', 'icon:gold', 'ava:deer']) assert.ok(s.own.includes(x), x);
  assert.equal((await admin.post('/api/my/style', { frame: 'dragon', cover: 'ship', name: 'gold' })).status, 200);
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db'));
  db.prepare('UPDATE users SET deleted_at = 1 WHERE id = ?').run(seller.user.id); db.close();
  assert.equal((await buyer.get('/api/conversations')).data.items[0].other.style, undefined);
});
