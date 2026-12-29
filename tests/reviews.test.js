'use strict';

// 21.12 (решение владельца): отзывы о продавце вместо уровней репутации — только покупатель, только после сделки,
// текст проверяет модератор, продавец отвечает один раз, оценка видна с трёх отзывов. Все начинают с нуля.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, client } = require('./helpers');

let srv; let admin; let seller; const buyers = [];
before(async () => {
  srv = await startServer({ REPLY_CACHE_MS: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Елена', email: 'elena@test.local' });
  for (let i = 0; i < 4; i++) buyers.push(await registerUser(srv.base, { name: `Покупатель ${i + 1}`, email: `rb${i}@test.local` }));
});
after(() => srv.stop());

const say = (c, cid, n) => Promise.all(Array.from({ length: n }, () => c.post(`/api/conversations/${cid}/messages`, { body: 'Добрый день' })));
async function dealWith(b, title) {
  const id = await publish(seller, admin, { title, category: 'hobby', city: 'Казань', price: '1000' });
  const cid = (await b.post('/api/conversations', { listingId: id })).data.id;
  await say(b, cid, 3); await say(seller, cid, 3);
  return cid;
}
const confirm = async (b, cid) => { await b.post(`/api/conversations/${cid}/deal`, { answer: 'yes' }); await seller.post(`/api/conversations/${cid}/deal`, { answer: 'yes' }); };
const review = (c, cid, body) => c.post(`/api/conversations/${cid}/review`, body);
const list = async (q = '') => (await client(srv.base).get(`/api/users/${seller.user.id}/reviews${q}`)).data;
const queue = async () => (await admin.get('/api/admin/trades')).data.reviews;

let c1; let c2;
test('отзыв — только покупатель и только после сделки; звёзды 1–5, метки по оценке', async () => {
  c1 = await dealWith(buyers[0], 'Проигрыватель');
  assert.equal((await review(buyers[0], c1, { stars: 5 })).status, 400, 'до сделки — нельзя');
  await confirm(buyers[0], c1);
  assert.equal((await review(seller, c1, { stars: 5 })).status, 403, 'продавец о покупателе не пишет');
  assert.equal((await review(buyers[1], c1, { stars: 5 })).status, 404, 'чужой чат');
  assert.equal((await review(buyers[0], c1, { stars: 0 })).status, 400);
  assert.equal((await review(buyers[0], c1, { stars: 6 })).status, 400);
  assert.equal((await review(buyers[0], c1, { stars: 5, tags: ['Грубил'] })).status, 400, 'при 5 звёздах — только хорошие метки');
  assert.equal((await review(buyers[0], c1, { stars: 2, tags: ['Вежливый'] })).status, 400, 'при 2 — только «что не так»');
  assert.equal((await review(buyers[0], c1, { stars: 5, text: 'ок' })).status, 400, 'слишком коротко');
  const st = (await buyers[0].get(`/api/conversations/${c1}`)).data.deal.review;
  assert.equal(st.can, true); assert.equal(st.mine, null);
  assert.ok(st.tagsGood.includes('Всё как на фото') && st.tagsBad.includes('Просил предоплату'));
});

test('только звёзды и метки — сразу в профиле, продавцу уведомление; оценки нет, пока отзывов меньше трёх', async () => {
  const okNow = async () => (await buyers[0].get('/api/me')).data.user.publicOk; assert.equal(await okNow(), false);
  const r = await review(buyers[0], c1, { stars: 5, tags: ['Всё как на фото', 'Вежливый'], public: true });
  assert.equal(await okNow(), true, '30.12: согласие показывать имя — вместе с первым отзывом');
  assert.equal(r.status, 200);
  assert.equal(r.data.review.mine.status, 'ok');
  const d = await list();
  assert.equal(d.items.length, 1);
  assert.deepEqual(d.items[0].tags, ['Всё как на фото', 'Вежливый']);
  assert.equal(d.items[0].author.name, 'Покупатель 1');
  assert.deepEqual([d.summary.avg, d.summary.n], [null, 1]);
  assert.ok((await seller.get('/api/notices')).data.items.some((n) => n.title === 'Новый отзыв'));
  const pub = (await client(srv.base).get(`/api/users/${seller.user.id}`)).data.user.rep;
  assert.deepEqual(pub.rating, { avg: null, n: 1 });
});

test('отзыв с текстом — сначала модератору; отклонить — с причиной; исправленный — снова на проверку', async () => {
  c2 = await dealWith(buyers[1], 'Комод');
  await confirm(buyers[1], c2);
  assert.equal((await review(buyers[1], c2, { stars: 4, tags: ['Быстро отвечает'], text: 'Вежливая, но опоздала на 20 минут.' })).status, 200);
  assert.equal((await list()).items.length, 1, 'на проверке — не виден');
  let q = await queue();
  const item = q.find((x) => x.part === 'review' && x.author.id === buyers[1].user.id);
  assert.ok(item); assert.equal(item.text, 'Вежливая, но опоздала на 20 минут.');
  assert.ok((await admin.get('/api/admin/stats')).data.rep >= 1, 'счётчик модерации');
  assert.equal((await buyers[1].post(`/api/admin/reviews/${item.id}`, { decision: 'ok' })).status, 403);
  assert.equal((await admin.post(`/api/admin/reviews/${item.id}`, { decision: 'reject' })).status, 400, 'нужна причина');
  assert.equal((await admin.post(`/api/admin/reviews/${item.id}`, { decision: 'reject', reason: 'Телефон в тексте' })).status, 200);
  assert.ok((await buyers[1].get('/api/notices')).data.items.some((n) => n.title === 'Отзыв не опубликован' && n.body.startsWith('Телефон в тексте')));
  let mine = (await buyers[1].get(`/api/conversations/${c2}`)).data.deal.review.mine;
  assert.equal(mine.status, 'rejected'); assert.equal(mine.reason, 'Телефон в тексте');
  assert.equal((await review(buyers[1], c2, { stars: 4, tags: ['Быстро отвечает'], text: 'Вежливая, на встречу немного опоздала.' })).status, 200);
  q = await queue();
  assert.equal((await admin.post(`/api/admin/reviews/${q[0].id}`, { decision: 'ok' })).status, 200);
  assert.equal((await admin.post(`/api/admin/reviews/${q[0].id}`, { decision: 'ok' })).status, 409, 'уже проверен');
  mine = (await buyers[1].get(`/api/conversations/${c2}`)).data.deal.review.mine;
  assert.equal(mine.status, 'ok');
  const d = await list();
  assert.equal(d.items.length, 2);
  assert.equal(d.items[0].text, 'Вежливая, на встречу немного опоздала.');
  assert.ok((await buyers[1].get('/api/notices')).data.items.some((n) => n.title === 'Отзыв опубликован'));
});

test('ответ продавца — один раз, после проверки модератором', async () => {
  const d = await list();
  const id = d.items[0].id;
  assert.equal((await buyers[0].post(`/api/reviews/${id}/reply`, { text: 'Спасибо' })).status, 404, 'отвечает только продавец');
  assert.equal((await seller.post(`/api/reviews/${id}/reply`, { text: 'Спасибо, извините за опоздание!' })).status, 200);
  assert.equal((await seller.post(`/api/reviews/${id}/reply`, { text: 'Ещё раз' })).status, 409, 'один раз');
  assert.equal((await list()).items[0].reply, null, 'пока на проверке — не виден');
  const q = (await queue()).find((x) => x.part === 'reply');
  assert.equal(q.reply, 'Спасибо, извините за опоздание!');
  assert.equal((await admin.post(`/api/admin/reviews/${q.id}`, { decision: 'ok' })).status, 200);
  assert.equal((await list()).items[0].reply.text, 'Спасибо, извините за опоздание!');
  const my = (await seller.get('/api/my/reviews')).data;
  assert.equal(my.items[0].canReply, false);
  assert.equal(my.items[1].canReply, true);
});

test('с трёх отзывов — средняя оценка, звёзды по полоскам, частые метки, фильтры; баннер «Оцените продавца»', async () => {
  const c3 = await dealWith(buyers[2], 'Стулья');
  await confirm(buyers[2], c3);
  const ask = (await buyers[2].get('/api/my/review-ask')).data.ask;
  assert.equal(ask.conversationId, c3); assert.equal(ask.seller.name, 'Елена');
  await review(buyers[2], c3, { stars: 5, tags: ['Всё как на фото'] });
  assert.equal((await buyers[2].get('/api/my/review-ask')).data.ask, null, 'оценил — баннера нет');
  const d = await list();
  assert.deepEqual([d.summary.avg, d.summary.n], [4.7, 3]);
  assert.deepEqual(d.summary.dist, [0, 0, 0, 1, 2]);
  assert.equal(d.summary.tags[0].tag, 'Всё как на фото'); assert.equal(d.summary.tags[0].n, 2);
  assert.equal(d.summary.withText, 1); assert.equal(d.summary.low, 1);
  assert.equal((await list('?f=text')).items.length, 1);
  assert.equal((await list('?f=low')).items.length, 1);
  assert.equal((await client(srv.base).get(`/api/users/${seller.user.id}`)).data.user.rep.rating.avg, 4.7);
  assert.equal((await client(srv.base).get('/api/users/99999/reviews')).status, 404);
});

test('сброс за накрутку прячет оценку, снятие сброса — возвращает', async () => {
  assert.equal((await admin.post(`/api/admin/users/${seller.user.id}/fraud`, { note: 'Сделки со своих аккаунтов' })).status, 200);
  assert.deepEqual((await list()).summary.avg, null);
  assert.equal((await admin.post(`/api/admin/users/${seller.user.id}/fraud`, { undo: true })).status, 200);
  assert.equal((await list()).summary.avg, 4.7);
});
