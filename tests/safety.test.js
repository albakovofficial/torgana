'use strict';
// 1.75.0: защита переписки — двойники Торганы, ссылки с предупреждением, рассылка, предел диалогов без телефона,
// служебные имена, «Позвать поддержку» и поддержка в чате.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, weekOld } = require('./helpers');

let srv; let admin; let seller; let buyer;
const BOOK = (i) => ({ title: `Книга ${i}`, category: 'hobby', city: 'Казань', price: 100 + i });
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Олег', email: 'seller@test.local' });
  buyer = await registerUser(srv.base, { name: 'Мария', email: 'buyer@test.local' });
  weekOld(srv, seller);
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

test('ссылки видны сразу: у собеседника — предупреждение, у обоих — список ссылок для предупреждения перед переходом', async () => {
  const conv = await chat(buyer, seller, 2);
  assert.equal((await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Вот фото: photos-site.ru/a1. И ещё https://disk.example.com/x' })).status, 200);
  const theirs = await last(seller, conv);
  assert.equal(theirs.body, 'Вот фото: photos-site.ru/a1. И ещё https://disk.example.com/x');
  assert.deepEqual(theirs.links, ['photos-site.ru/a1', 'https://disk.example.com/x'], 'точка в конце — не часть ссылки');
  assert.equal(theirs.risk.k, 'link');
  const mine = await last(buyer, conv);
  assert.deepEqual(mine.links, theirs.links);
  assert.equal(mine.risk, undefined);
  await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Объявление: https://torgana.ru/l/5' });
  assert.equal((await last(seller, conv)).links, undefined, 'ссылки на Торгану — без предупреждения');
  assert.ok(!(await admin.get('/api/admin/chats')).data.cases.some((x) => x.conversationId === conv), 'модератору — ничего');
});

test('рассылка: просьба о предоплате трём людям за сутки — новые диалоги закрыты, модератор снимает запрет', async () => {
  const spammer = await registerUser(srv.base, { name: 'Пётр', email: 'spam@test.local' });
  weekOld(srv, spammer);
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

test('первую неделю — не больше 10 новых диалогов в сутки, потом без ограничения (1.79.0)', async () => {
  const fresh = await registerUser(srv.base, { name: 'Ника', email: 'fresh@test.local' });
  const ids = [];
  for (let i = 0; i < 11; i++) ids.push(await publish(seller, admin, BOOK(10 + i)));
  for (let i = 0; i < 10; i++) assert.equal((await fresh.post('/api/conversations', { listingId: ids[i] })).status, 200);
  const r = await fresh.post('/api/conversations', { listingId: ids[10] });
  assert.equal(r.status, 429);
  assert.match(r.data.error, /Первую неделю/);
  assert.equal((await fresh.post('/api/conversations', { listingId: ids[0] })).status, 200, 'начатый диалог открывается');
  // Аккаунту больше недели — ограничения нет, даже без подтверждённого телефона.
  const { DatabaseSync } = require('node:sqlite');
  const xdb = new DatabaseSync(require('node:path').join(srv.tmp, 'data', 'torgana.db'));
  xdb.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(Date.now() - 8 * 24 * 3600 * 1000, fresh.user.id);
  xdb.close();
  const old = await publish(seller, admin, BOOK(40));
  assert.equal((await fresh.post('/api/conversations', { listingId: old })).status, 200);
});

test('«Позвать поддержку»: модератор подключается, пишет обоим, блокирует нарушителя — чат закрыт', async () => {
  const cheat = await registerUser(srv.base, { name: 'Глеб', email: 'cheat@test.local' });
  const conv = await chat(buyer, cheat, 40);
  await cheat.post(`/api/conversations/${conv}/messages`, { body: 'Продиктуйте код из смс' });
  const url = `/api/conversations/${conv}/help`;
  assert.equal((await buyer.post(url, {})).status, 200, 'без выбора причины (12 декабря)');
  assert.equal((await cheat.post(url, { reason: 'Грубит' })).status, 409, 'поддержка уже позвана; старые приложения с причиной — тоже принимаются');
  assert.deepEqual(await last(buyer, conv).then((m) => [m.kind, m.body, m.note]), ['sys', 'Вы позвали поддержку', undefined]);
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
