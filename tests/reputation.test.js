'use strict';

// 1.46.0: сделка подтверждается обеими сторонами, жалобы через модератора, защита от накрутки.
// 21.12: уровни убраны — вместо них отзывы о продавце (tests/reviews.test.js); фильтр «Рейтинг от 4,5».
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, client } = require('./helpers');

let srv; let admin; let seller; const buyers = [];
before(async () => {
  srv = await startServer({ REPLY_CACHE_MS: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Ольга', email: 'olga@test.local' });
  for (let i = 0; i < 6; i++) buyers.push(await registerUser(srv.base, { name: `Покупатель ${i + 1}`, email: `b${i}@test.local` }));
});
after(() => srv.stop());

const say = (c, cid, n, body = 'Добрый день') => Promise.all(Array.from({ length: n }, () => c.post(`/api/conversations/${cid}/messages`, { body })));
async function chat(buyer, title) {
  const id = await publish(seller, admin, { title, category: 'hobby', city: 'Казань', price: '1000' });
  const cid = (await buyer.post('/api/conversations', { listingId: id })).data.id;
  return { id, cid };
}
const deal = (c, cid, answer = 'yes') => c.post(`/api/conversations/${cid}/deal`, { answer });
const rep = async (c) => (await client(srv.base).get(`/api/users/${c.user.id}`)).data.user.rep;

let first;
test('сделка: только после переписки (по 3 сообщения), засчитывается, когда подтвердили обе стороны', async () => {
  const b = buyers[0];
  first = await chat(b, 'Самокат детский');
  await say(b, first.cid, 1);
  await say(seller, first.cid, 1);
  let st = (await b.get(`/api/conversations/${first.cid}`)).data.deal;
  assert.equal(st.ready, false);
  assert.equal(st.canIssue, true, 'пожаловаться можно уже после переписки');
  assert.equal((await deal(b, first.cid)).status, 400, 'мало сообщений');
  await say(b, first.cid, 2); await say(seller, first.cid, 2);
  assert.equal((await b.get(`/api/conversations/${first.cid}`)).data.deal.ready, true);
  assert.equal((await deal(b, first.cid)).status, 200);
  st = (await seller.get(`/api/conversations/${first.cid}`)).data.deal;
  assert.equal(st.other, true, 'продавец видит, что покупатель подтвердил');
  assert.equal(st.confirmed, false);
  assert.equal((await buyers[1].post(`/api/conversations/${first.cid}/deal`, { answer: 'yes' })).status, 404, 'чужой чат');
  assert.equal((await deal(seller, first.cid)).status, 200);
  st = (await b.get(`/api/conversations/${first.cid}`)).data.deal;
  assert.equal(st.confirmed, true);
  assert.equal((await deal(seller, first.cid)).status, 409, 'второй раз — нет');
  const r = await rep(seller);
  assert.equal(r.deals, 1); assert.equal(r.newbie, true); assert.equal(r.level, 0); assert.deepEqual(r.marks, []);
  assert.deepEqual(r.rating, { avg: null, n: 0 }, '21.12: оценка по отзывам, пока отзывов нет');
  assert.equal(st.review.can, true, 'покупателю — «Оцените продавца»');
  assert.equal((await seller.get(`/api/conversations/${first.cid}`)).data.deal.review, null, 'продавцу — нет');
});

// Старые «комплименты» — только для приложения 1.3 и раньше: принимаются, но в профиле больше не показываются.
test('комплименты (старые приложения): после сделки, до трёх из списка, один раз', async () => {
  const b = buyers[0];
  assert.equal((await b.post(`/api/conversations/${first.cid}/praise`, { tags: ['Просто класс'] })).status, 400);
  assert.equal((await b.post(`/api/conversations/${first.cid}/praise`, { tags: ['Всё как на фото', 'Вежливый', 'Честный торг', 'Быстро отвечает'] })).status, 400);
  assert.equal((await b.post(`/api/conversations/${first.cid}/praise`, { tags: ['Всё как на фото', 'Вежливый'] })).status, 200);
  assert.ok((await seller.get('/api/notices')).data.items.some((n) => n.title === 'Отметки о сделке' && /: Всё как на фото · Вежливый$/.test(n.body)), '1.47.2: продавцу — уведомление о комплиментах');
  assert.equal((await b.post(`/api/conversations/${first.cid}/praise`, { tags: ['Честный торг'] })).status, 409);
  assert.equal((await seller.post(`/api/conversations/${first.cid}/praise`, { tags: ['Всё как на фото'] })).status, 400, 'покупателю — свои метки');
  assert.equal((await seller.post(`/api/conversations/${first.cid}/praise`, { tags: ['Пришёл вовремя'] })).status, 200);
  const r = await rep(seller);
  assert.deepEqual(r.tags, [], '21.12: все начинают с нуля — комплименты не показываем, метки — только из отзывов');
});

test('1.77.0: повторная покупка у того же продавца засчитывается; встречная сделка — на проверку модератору', async () => {
  const b = buyers[0];
  const again = await chat(b, 'Самокат второй');
  await say(b, again.cid, 3); await say(seller, again.cid, 3);
  await deal(b, again.cid); await deal(seller, again.cid);
  const r2 = await rep(seller);
  assert.equal(r2.deals, 2, 'повторная покупка — в счёт');
  assert.equal(r2.regulars, 1, 'постоянный покупатель');
  // Встречная: покупатель продаёт продавцу.
  const id = await publish(b, admin, { title: 'Гитара', category: 'hobby', city: 'Казань', price: '5000' });
  const cid = (await seller.post('/api/conversations', { listingId: id })).data.id;
  await say(seller, cid, 3); await say(b, cid, 3);
  await deal(seller, cid); await deal(b, cid);
  assert.equal((await rep(b)).deals, 0);
  const q = (await admin.get('/api/admin/reputation')).data;
  const sus = q.deals.find((d) => d.title === 'Гитара');
  assert.ok(sus); assert.equal(sus.flag, 'ring');
  assert.ok((await admin.get('/api/admin/stats')).data.rep >= 1);
  assert.equal((await b.post(`/api/admin/deals/${sus.id}`, { decision: 'count' })).status, 403);
  assert.equal((await admin.post(`/api/admin/deals/${sus.id}`, { decision: 'drop' })).status, 200);
  assert.equal((await rep(b)).deals, 0);
});

test('21.12: уровней нет; фильтр «Рейтинг от 4,5» — по отзывам; подтверждённая жалоба видна в профиле', async () => {
  for (const b of buyers.slice(1, 5)) {
    const x = await chat(b, `Товар для ${b.user.name}`);
    await say(b, x.cid, 3); await say(seller, x.cid, 3);
    await deal(b, x.cid); await deal(seller, x.cid);
    assert.equal((await b.post(`/api/conversations/${x.cid}/review`, { stars: 5, tags: ['Вежливый'] })).status, 200);
  }
  const shelf = await publish(seller, admin, { title: 'Ролики', category: 'hobby', city: 'Казань', price: '2000' }); // проданные снялись сами — нужна одна активная
  assert.ok(shelf && await publish(buyers[5], admin, { title: 'Коньки', category: 'hobby', city: 'Казань', price: '1500' }), 'и чужое — у продавца без отзывов');
  let r = await rep(seller);
  assert.equal(r.deals, 6); assert.equal(r.level, 0); assert.equal(r.levelName, null); assert.equal(r.why, null);
  assert.deepEqual(r.rating, { avg: 5, n: 4 });
  assert.equal((await seller.get('/api/my/reputation')).data.next, null, 'заданий уровня больше нет');
  const all = (await client(srv.base).get('/api/listings?city=Казань')).data.total;
  const good = (await client(srv.base).get('/api/listings?city=Казань&trusted=1')).data;
  assert.ok(good.total > 0 && good.total < all, 'только продавцы с оценкой от 4,5');
  assert.ok(good.items.every((i) => i.seller.id === seller.user.id && i.seller.rating.avg === 5));
  // Жалоба: видит модератор, вторая сторона объясняется один раз, подтверждённая — в профиле.
  const b = buyers[5];
  const x = await chat(b, 'Велосипед');
  await say(b, x.cid, 1); await say(seller, x.cid, 1);
  assert.equal((await b.post(`/api/conversations/${x.cid}/issue`, { reason: 'Непонятно' })).status, 400);
  assert.equal((await b.post(`/api/conversations/${x.cid}/issue`, { reason: 'Не пришёл на встречу', text: 'Ждал час' })).status, 200);
  assert.equal((await b.post(`/api/conversations/${x.cid}/issue`, { reason: 'Грубость' })).status, 409);
  const mine = (await seller.get('/api/my/reputation')).data;
  const iss = mine.against[0];
  assert.equal(iss.canReply, true); assert.equal(iss.text, '', 'текст жалобы второй стороне не показываем');
  assert.equal((await seller.post(`/api/issues/${iss.id}/reply`, { text: 'Я был на месте, писал в чат' })).status, 200);
  assert.equal((await seller.post(`/api/issues/${iss.id}/reply`, { text: 'Ещё раз' })).status, 409);
  const q = (await admin.get('/api/admin/reputation')).data.issues.find((i) => i.id === iss.id);
  assert.equal(q.reply, 'Я был на месте, писал в чат'); assert.equal(q.text, 'Ждал час');
  assert.equal((await admin.post(`/api/admin/issues/${iss.id}`, { decision: 'confirm' })).status, 400, 'нужно пояснение');
  assert.equal((await admin.post(`/api/admin/issues/${iss.id}`, { decision: 'confirm', reason: 'Подтверждено перепиской' })).status, 200);
  r = await rep(seller);
  assert.equal(r.complaints, 1);
  assert.ok((await seller.get('/api/notices')).data.items.some((n) => n.title === 'Жалоба на вас принята'));
});
