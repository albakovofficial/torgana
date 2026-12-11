'use strict';
// 1.75.0: защита переписки — двойники Торганы, ссылки новичков на проверке, рассылка, предел диалогов без телефона,
// служебные имена, жалоба на сообщение, «Позвать поддержку» и поддержка в чате.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, phoneVerified } = require('./helpers');

let srv; let admin; let seller; let buyer;
const BOOK = (i) => ({ title: `Книга ${i}`, category: 'hobby', city: 'Казань', price: 100 + i });
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Олег', email: 'seller@test.local' });
  buyer = await registerUser(srv.base, { name: 'Мария', email: 'buyer@test.local' });
  phoneVerified(srv, seller);
});
after(() => srv.stop());

async function chat(from = buyer, owner = seller, i = 0) {
  const id = await publish(owner, admin, BOOK(i));
  return (await from.post('/api/conversations', { listingId: id })).data.id;
}
const last = async (who, conv) => (await who.get(`/api/conversations/${conv}`)).data.messages.at(-1);

test('служебные имена: «Торгана», «Поддержка» и латинские двойники — только у официального аккаунта', async () => {
  for (const name of ['Торгана', 'Поддержка Торганы', 'TORGANA', 'Т0ргана', 'Служба безопасности', 'Support']) {
    const r = await buyer.patch('/api/me', { name });
    assert.equal(r.status, 400, name);
    assert.match(r.data.error, /Так назваться нельзя/);
  }
  assert.equal((await buyer.patch('/api/me', { name: 'Радмина' })).status, 200, 'обычное имя с похожими буквами — можно');
  assert.equal((await buyer.patch('/api/me', { name: 'Мария' })).status, 200);
  await assert.rejects(registerUser(srv.base, { name: 'Модератор Торганы', email: 'fake@test.local' }), /Так назваться нельзя/);
});

test('предупреждение считает сервер: собеседник видит, автор — нет; двойник Торганы — отказ', async () => {
  const conv = await chat(buyer, seller, 1);
  assert.equal((await seller.post(`/api/conversations/${conv}/messages`, { body: 'Нужна предоплата 50%' })).status, 200);
  assert.equal((await last(buyer, conv)).risk.k, 'prepay');
  assert.equal((await last(seller, conv)).risk, undefined, 'своё сообщение — без предупреждения');
  for (const body of ['Оплата тут: torgana-pay.ru/deal', 'https://t0rgana.shop/a']) {
    const r = await seller.post(`/api/conversations/${conv}/messages`, { body });
    assert.equal(r.status, 400, body);
    assert.match(r.data.error, /похожие на Торгану/);
  }
});

test('ссылка от нового аккаунта без телефона скрыта до проверки; модератор показывает её', async () => {
  const conv = await chat(buyer, seller, 2);
  assert.equal((await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Вот фото: photos-site.ru/a1' })).status, 200);
  const theirs = await last(seller, conv);
  assert.equal(theirs.held, true);
  assert.equal(theirs.risk.k, 'held');
  assert.ok(!theirs.body.includes('photos-site.ru'), 'получатель ссылку не видит');
  const mine = await last(buyer, conv);
  assert.equal(mine.held, true);
  assert.match(mine.body, /photos-site\.ru/, 'автор видит своё сообщение целиком');
  const cases = (await admin.get('/api/admin/chats')).data.cases.filter((x) => x.conversationId === conv);
  assert.deepEqual(cases.map((x) => x.kind), ['link']);
  assert.equal((await admin.get('/api/admin/stats')).data.chats >= 1, true);
  assert.equal((await admin.post(`/api/admin/chats/cases/${cases[0].id}`, { decision: 'approved' })).status, 200);
  const shown = await last(seller, conv);
  assert.match(shown.body, /photos-site\.ru/);
  assert.equal(shown.risk.k, 'link', 'после проверки — обычное предупреждение о чужом сайте');
  assert.equal((await seller.post(`/api/conversations/${conv}/messages`, { body: 'Мой сайт: shop-oleg.ru' })).status, 200);
  assert.equal((await last(buyer, conv)).held, undefined, 'у продавца с телефоном ссылка не скрывается');
});

test('рассылка: просьба о предоплате трём людям за сутки — новые диалоги закрыты, модератор снимает запрет', async () => {
  const spammer = await registerUser(srv.base, { name: 'Пётр', email: 'spam@test.local' });
  phoneVerified(srv, spammer);
  const id = await publish(spammer, admin, BOOK(3));
  for (let i = 0; i < 3; i++) {
    const b = await registerUser(srv.base, { name: `Покупатель ${i}`, email: `b${i}@test.local` });
    const conv = (await b.post('/api/conversations', { listingId: id })).data.id;
    assert.equal((await spammer.post(`/api/conversations/${conv}/messages`, { body: 'Сначала внесите предоплату на карту' })).status, 200);
  }
  const other = await publish(seller, admin, BOOK(4));
  const r = await spammer.post('/api/conversations', { listingId: other });
  assert.equal(r.status, 403);
  assert.match(r.data.error, /временно закрыты/);
  const spam = (await admin.get('/api/admin/chats')).data.cases.find((x) => x.kind === 'spam');
  assert.equal(spam.target.name, 'Пётр');
  assert.ok(spam.target.holdUntil > Date.now());
  assert.equal((await admin.post(`/api/admin/chats/cases/${spam.id}`, { decision: 'approved' })).status, 200);
  assert.equal((await spammer.post('/api/conversations', { listingId: other })).status, 200);
});

test('без подтверждённого телефона — не больше 10 новых диалогов в сутки', async () => {
  const fresh = await registerUser(srv.base, { name: 'Ника', email: 'fresh@test.local' });
  const ids = [];
  for (let i = 0; i < 11; i++) ids.push(await publish(seller, admin, BOOK(10 + i)));
  for (let i = 0; i < 10; i++) assert.equal((await fresh.post('/api/conversations', { listingId: ids[i] })).status, 200);
  const r = await fresh.post('/api/conversations', { listingId: ids[10] });
  assert.equal(r.status, 429);
  assert.match(r.data.error, /Подтвердите телефон/);
  assert.equal((await fresh.post('/api/conversations', { listingId: ids[0] })).status, 200, 'начатый диалог открывается');
});

test('жалоба на сообщение: только на чужое, один раз, с причиной из списка', async () => {
  const conv = await chat(buyer, seller, 30);
  await seller.post(`/api/conversations/${conv}/messages`, { body: 'Пишите в телеграм' });
  const m = await last(buyer, conv);
  const url = `/api/conversations/${conv}/messages/${m.id}/report`;
  const reasons = (await buyer.get(`/api/conversations/${conv}`)).data.safety.reportReasons;
  assert.equal((await buyer.post(url, { reason: 'что-то своё' })).status, 400);
  assert.equal((await seller.post(url, { reason: reasons[0] })).status, 404, 'на своё — нельзя');
  assert.equal((await buyer.post(url, { reason: 'Зовёт в мессенджер' })).status, 200);
  assert.equal((await buyer.post(url, { reason: 'Зовёт в мессенджер' })).status, 409);
  const rep = (await admin.get('/api/admin/chats')).data.cases.find((x) => x.kind === 'report' && x.conversationId === conv);
  assert.equal(rep.message, 'Пишите в телеграм');
  assert.equal((await admin.post(`/api/admin/chats/cases/${rep.id}`, { decision: 'approved' })).status, 400, 'жалобу можно только закрыть');
  assert.equal((await admin.post(`/api/admin/chats/cases/${rep.id}`, { decision: 'dismissed' })).status, 200);
});

test('«Позвать поддержку»: модератор подключается, пишет обоим, блокирует нарушителя — чат закрыт', async () => {
  const cheat = await registerUser(srv.base, { name: 'Глеб', email: 'cheat@test.local' });
  const conv = await chat(buyer, cheat, 40);
  await cheat.post(`/api/conversations/${conv}/messages`, { body: 'Продиктуйте код из смс' });
  const url = `/api/conversations/${conv}/help`;
  assert.equal((await buyer.post(url, { reason: 'Не знаю' })).status, 400);
  assert.equal((await buyer.post(url, { reason: 'Похоже на обман' })).status, 200);
  assert.equal((await cheat.post(url, { reason: 'Грубит' })).status, 409, 'поддержка уже позвана');
  assert.deepEqual(await last(buyer, conv).then((m) => [m.kind, m.body, m.note]), ['sys', 'Вы позвали поддержку', 'Причина: похоже на обман']);
  assert.equal((await last(cheat, conv)).body, 'В чат позвали поддержку Торганы');
  assert.equal((await buyer.get(`/api/conversations/${conv}`)).data.safety.help, 'wait');

  assert.equal((await admin.post(`/api/admin/chats/${conv}/messages`, { body: 'Здравствуйте' })).status, 400, 'сначала подключиться');
  assert.equal((await admin.post(`/api/admin/chats/${conv}/join`)).status, 200);
  assert.equal((await admin.post(`/api/admin/chats/${conv}/join`)).status, 409);
  assert.equal((await cheat.get(`/api/conversations/${conv}`)).data.safety.help, 'in');
  assert.equal((await admin.post(`/api/admin/chats/${conv}/messages`, { body: 'Не сообщайте коды из смс никому' })).status, 200);
  for (const who of [buyer, cheat]) {
    const m = await last(who, conv);
    assert.equal(m.support, true);
    assert.equal(m.author, 'Поддержка Торганы');
    assert.equal(m.risk, undefined);
  }
  const view = (await admin.get(`/api/admin/chats/${conv}`)).data;
  assert.deepEqual(view.messages.map((m) => m.side), ['seller', 'sys', 'sys', 'support']);
  assert.equal(view.messages[0].risk, 'code');
  assert.equal(view.help, 'joined');

  assert.equal((await admin.post(`/api/admin/chats/${conv}/block`, { userId: admin.user.id })).status, 400, 'не участник');
  assert.equal((await admin.post(`/api/admin/chats/${conv}/block`, { userId: cheat.user.id, reason: 'Просил код из смс' })).status, 200);
  const st = (await buyer.get(`/api/conversations/${conv}`)).data;
  assert.match(st.safety.closed, /Глеб заблокирован модератором/);
  assert.equal(st.safety.help, null, 'дело закрыто');
  assert.equal(st.messages.at(-1).body, 'Глеб заблокирован модератором. Писать в этот чат больше нельзя.');
  const r = await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Спасибо' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /заблокирован модератором/);
  assert.ok(!(await admin.get('/api/admin/chats')).data.cases.some((x) => x.conversationId === conv));
});

test('модератор подключается сам и завершает разговор', async () => {
  const conv = await chat(buyer, seller, 50);
  await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Добрый день' });
  assert.equal((await admin.post(`/api/admin/chats/${conv}/close`)).status, 400, 'поддержки в чате нет');
  assert.equal((await admin.post(`/api/admin/chats/${conv}/join`)).status, 200);
  assert.equal((await admin.post(`/api/admin/chats/${conv}/close`)).status, 200);
  assert.equal((await last(buyer, conv)).body, 'Поддержка Торганы завершила разговор');
  assert.equal((await seller.get(`/api/conversations/${conv}`)).data.safety.help, null);
  assert.equal((await buyer.get(`/api/conversations/${conv}`)).status, 200);
  assert.equal((await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Спасибо' })).status, 200, 'переписка продолжается');
});
