'use strict';

// 25.12: «Подсказки» (lib/hints.js) — покупатель ждёт, черновик, отзыв после сделки, смотрят, но не пишут.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, publish, fakeApns } = require('./helpers');
const { zoneOf, THANKS, leftIn } = require('../lib/hints');

const H = 3600 * 1000; const D = 24 * H;
let srv; let apple; let admin; const P = {};
before(async () => {
  apple = await fakeApns();
  srv = await startServer({ APNS_TEST_URL: apple.url, HINT_TICK_MS: '100', HINT_ANY_HOUR: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  await apple.connect(admin);
  for (const [k, name] of [['seller', 'Елена'], ['buyer', 'Марат'], ['drafter', 'Пётр'], ['quiet', 'Ольга'], ['viewed', 'Иван']]) {
    P[k] = await registerUser(srv.base, { name, email: `h-${k}@test.local` });
    await apple.phone(P[k], k);
  }
});
after(async () => { await srv.stop(); apple.close(); });

const sql = (q, ...a) => { const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); db.exec('PRAGMA busy_timeout = 3000'); try { return /^SELECT/.test(q) ? db.prepare(q).all(...a) : db.prepare(q).run(...a); } finally { db.close(); } };
const pause = (ms = 450) => new Promise((r) => setTimeout(r, ms));
const hints = (who) => apple.to(who).filter((m) => /ждёт|прошла|не пишут/.test(m.title));
const wait = async (who, n) => { for (let i = 0; i < 80 && hints(who).length < n; i++) await pause(50); return hints(who); };
const nextDay = (who) => sql('UPDATE hints SET at = at - ? WHERE user_id = ?', D, P[who].user.id);

let cid; let bike;
test('покупатель ждёт ответа 3 часа — одно уведомление продавцу, в колокольчике его нет', async () => {
  bike = await publish(P.seller, admin, { title: 'Велосипед Merida', category: 'hobby', city: 'Казань', price: 9000 });
  cid = (await P.buyer.post('/api/conversations', { listingId: bike })).data.id;
  await P.buyer.post(`/api/conversations/${cid}/messages`, { body: 'Добрый день, ещё продаёте?' });
  await pause();
  assert.equal(hints('seller').length, 0, 'только что написал — рано');
  sql('UPDATE messages SET created_at = created_at - ? WHERE conversation_id = ?', 3 * H + 60000, cid);
  const got = await wait('seller', 1);
  assert.equal(got[0].title, 'Покупатель ждёт 💬');
  assert.match(got[0].body, /^Марат ждёт ответа про «Велосипед Merida» уже 3 часа/);
  assert.equal(got[0].url, `/messages/${cid}`);
  await pause();
  assert.equal(hints('seller').length, 1, 'второй раз о том же — нет');
  assert.ok(!(await P.seller.get('/api/notices')).data.items.some((n) => /ждёт/.test(n.title)));
});

test('не чаще раза в сутки: просмотры без сообщений — на следующий день', async () => {
  const sofa = await publish(P.seller, admin, { title: 'Диван', category: 'hobby', city: 'Казань', price: 5000 });
  const day = new Date(Date.now() + 3 * H).toISOString().slice(0, 10);
  sql('INSERT INTO listing_stats (listing_id, day, views) VALUES (?, ?, 48) ON CONFLICT(listing_id, day) DO UPDATE SET views = 48', sofa, day);
  sql('UPDATE listings SET created_at = created_at - ? WHERE id = ?', 8 * D, sofa);
  await pause();
  assert.equal(hints('seller').length, 1, 'сегодня уже было');
  nextDay('seller');
  const m = (await wait('seller', 2))[1];
  assert.equal(m.title, 'Смотрят, но не пишут 👀');
  assert.equal(m.body, '«Диван»: 48 просмотров за неделю. Добавьте фото');
  assert.equal(m.url, `/edit/${sofa}`);
});

test('черновик: через 2 часа, с тем, что осталось; выключенные «Подсказки» — тишина', async () => {
  const draft = { category: 'hobby', subcategory: 'bikes', title: 'Велосипед', photos: [], price: '', description: 'Почти новый', step: 1 };
  for (const k of ['drafter', 'quiet']) assert.equal((await P[k].put('/api/my/draft', { draft })).status, 200);
  assert.equal((await P.quiet.get('/api/me')).data.user.pushHints, true);
  await P.quiet.patch('/api/me', { pushHints: false });
  assert.equal((await P.quiet.get('/api/me')).data.user.pushHints, false);
  await pause();
  assert.equal(hints('drafter').length, 0, 'ещё заполняет');
  sql('UPDATE my_drafts SET updated_at = updated_at - ?', 2 * H + 60000);
  const m = (await wait('drafter', 1))[0];
  assert.equal(m.title, 'Черновик ждёт 📝');
  assert.match(m.body, /Осталось добавить фото и указать цену$/);
  assert.equal(m.url, '/new');
  await pause();
  assert.equal(hints('quiet').length, 0);
  assert.equal((await P.quiet.get('/api/notices')).data.items.length, 0, 'и в колокольчике нет');
});

test('отзыв: через сутки после сделки — покупателю, если отзыва ещё нет', async () => {
  for (const k of ['buyer', 'seller']) for (let i = 0; i < 3; i++) await P[k].post(`/api/conversations/${cid}/messages`, { body: 'Договорились' });
  for (const k of ['buyer', 'seller']) await P[k].post(`/api/conversations/${cid}/deal`, { answer: 'yes' });
  await pause();
  assert.equal(hints('buyer').length, 0);
  sql('UPDATE deals SET confirmed_at = confirmed_at - ? WHERE conversation_id = ?', D + 60000, cid);
  const m = (await wait('buyer', 1))[0];
  assert.equal(m.title, 'Как прошла сделка? ⭐');
  assert.match(m.body, /^Вы купили «Велосипед Merida»\. Оцените продавца/);
  assert.equal(m.url, `/messages/${cid}#review`);
});

test('часовой пояс города, «спасибо» и что осталось в черновике', () => {
  assert.equal(zoneOf(37.6), 3); assert.equal(zoneOf(49.1), 3); assert.equal(zoneOf(50.1), 4); assert.equal(zoneOf(60.6), 5); assert.equal(zoneOf(73.3), 6);
  assert.equal(zoneOf(82.9), 7); assert.equal(zoneOf(104.3), 8); assert.equal(zoneOf(113.5), 9); assert.equal(zoneOf(131.9), 10);
  for (const s of ['Спасибо!', 'ок', 'Хорошо.', '👍']) assert.ok(THANKS.test(s), s);
  for (const s of ['Ок, а торг есть?', 'Спасибо, когда можно забрать?']) assert.ok(!THANKS.test(s), s);
  assert.equal(leftIn({ photos: [1], price: '5', description: 'x' }), 'проверить и опубликовать');
  assert.equal(leftIn({ photos: [], negotiable: true, description: '' }), 'добавить фото и написать описание');
});
