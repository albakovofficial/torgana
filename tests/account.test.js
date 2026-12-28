'use strict';

// Удаление аккаунта (1.142.0, «как в Инстаграме»): скрыть на время; удалить — 30 дней, чтобы передумать, потом всё стирается;
// модератор удаляет и возвращает когда угодно, данные у него остаются.
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, client, publish } = require('./helpers');

let srv; let admin; let anna; let boris;
before(async () => {
  srv = await startServer({ ACCOUNT_TICK_MS: '100' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  boris = await registerUser(srv.base, { name: 'Борис', email: 'boris@test.local' });
});
after(() => srv.stop());

const login = async (email) => { const c = client(srv.base); const r = await c.post('/api/auth/login', { email, password: 'Password123' }); assert.equal(r.status, 200, JSON.stringify(r.data)); return c; };

const DAY = 24 * 3600 * 1000;
const dbDo = (sql, ...args) => { const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); try { return db.prepare(sql).run(...args); } finally { db.close(); } };
const card = async (id) => (await admin.get(`/api/admin/users/${id}`)).data;

test('скрыть на время: никто не видит, вход — только чтобы вернуться; объявления возвращаются сами', async () => {
  const id = await publish(anna, admin, { title: 'Велосипед', category: 'hobby', city: 'Москва', price: 5000 });
  const old = await publish(anna, admin, { title: 'Самокат', category: 'hobby', city: 'Москва', price: 3000 });
  assert.equal((await anna.patch(`/api/listings/${old}`, { status: 'archived' })).status, 200);
  const conv = (await boris.post('/api/conversations', { listingId: id })).data.id;
  assert.equal((await anna.post('/api/me/deactivate')).status, 200);
  assert.equal((await anna.get('/api/me')).data.user, null, 'вышли везде');
  const guest = client(srv.base);
  assert.equal((await guest.get(`/api/users/${anna.user.id}`)).status, 404);
  assert.equal((await guest.get(`/api/listings/${id}`)).status, 404, 'объявление скрыто');
  assert.equal((await boris.post(`/api/conversations/${conv}/messages`, { body: 'Ещё продаёте?' })).status, 400, 'писать некому');

  const a2 = await login('anna@test.local');
  const me = (await a2.get('/api/me')).data.user;
  assert.ok(me.deactivatedAt, 'после входа — экран возвращения');
  assert.deepEqual(me.off, { by: 'self', reason: '', deleteAt: null });
  const blocked = await a2.post('/api/listings', { title: 'Стол', category: 'home', city: 'Москва', price: 1 });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.deactivated, true);
  assert.deepEqual((await a2.post('/api/me/restore')).data, { ok: true, listings: 1 });
  assert.equal((await a2.get('/api/me')).data.user.off, null);
  assert.equal((await guest.get(`/api/users/${anna.user.id}`)).status, 200, 'профиль снова виден');
  const mine = (await a2.get('/api/my/listings')).data.items;
  assert.equal(mine.find((x) => x.id === id).status, 'active', 'объявление снова в продаже');
  assert.equal(mine.find((x) => x.id === old).status, 'archived', 'снятое раньше так и осталось в архиве');
  a2.user = anna.user;
  anna = a2;
});

test('удалить: пароль или слово, точная дата, письмо; вошёл до срока — всё вернулось', async () => {
  const id = await publish(anna, admin, { title: 'Комод', category: 'home', city: 'Москва', price: 3000 });
  assert.ok((await client(srv.base).get('/api/config')).data.leaveReasons.includes('Мало покупателей'));
  assert.equal((await anna.post('/api/me/erase', { confirm: 'да' })).status, 400);
  assert.equal((await anna.post('/api/me/erase', { password: 'Wrong12345' })).status, 400, 'чужой пароль не подходит');
  assert.equal((await anna.post('/api/me/erase', { password: '' })).status, 400);
  const r = await anna.post('/api/me/erase', { password: 'Password123', reason: 'Мало покупателей' });
  assert.equal(r.status, 200);
  assert.ok(Math.abs(r.data.deleteAt - Date.now() - 30 * DAY) < 60000, 'ровно 30 дней');
  assert.equal((await client(srv.base).get(`/api/users/${anna.user.id}`)).status, 404, 'скрыт сразу');

  const u = (await card(anna.user.id)).user;
  assert.equal(u.name, 'Анна', 'модератор видит всё');
  assert.deepEqual(u.off, { by: 'self', reason: 'Мало покупателей', deleteAt: r.data.deleteAt });
  assert.equal((await admin.post(`/api/admin/users/${anna.user.id}/deactivate`, {})).status, 400, 'уже удаляет сам');
  const f = (await admin.get('/api/admin/users?f=leaving')).data;
  assert.deepEqual(f.items.map((x) => x.id), [anna.user.id]);
  assert.equal(f.counts.hidden, 0);

  const a2 = await login('anna@test.local');
  assert.equal((await a2.get('/api/me')).data.user.off.deleteAt, r.data.deleteAt);
  assert.equal((await a2.post('/api/me/erase', { password: 'Password123' })).data.deleteAt, r.data.deleteAt, 'повторно — срок не сдвигается');
  const a3 = await login('anna@test.local');
  assert.equal((await a3.post('/api/me/restore')).data.listings, 2);
  assert.equal((await a3.get(`/api/listings/${id}`)).status, 200);
  assert.equal((await a3.get('/api/me')).data.user.off, null);
  a3.user = anna.user; anna = a3;
});

test('30 дней прошли: личные данные стёрты, вход невозможен, чат у собеседника остался; старое приложение — слово УДАЛИТЬ', async () => {
  const id = await publish(anna, admin, { title: 'Шкаф', category: 'home', city: 'Москва', price: 3000 });
  const bl = await publish(boris, admin, { title: 'Лампа', category: 'home', city: 'Москва', price: 900 });
  const conv = (await anna.post('/api/conversations', { listingId: bl })).data.id;
  await anna.post(`/api/conversations/${conv}/messages`, { body: 'Здравствуйте' });
  assert.equal((await anna.post('/api/me/erase', { confirm: 'удалить' })).status, 200);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await card(anna.user.id)).user.deletedAt, null, 'раньше срока не стираем');
  // Заблокированного до разбора жалоб не стираем.
  dbDo('UPDATE users SET delete_at = ?, is_blocked = 1 WHERE id = ?', Date.now() - 1000, anna.user.id);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await card(anna.user.id)).user.deletedAt, null);
  dbDo('UPDATE users SET is_blocked = 0 WHERE id = ?', anna.user.id);
  let u; for (let i = 0; i < 40; i++) { u = (await card(anna.user.id)).user; if (u.deletedAt) break; await new Promise((r) => setTimeout(r, 100)); }
  assert.ok(u.deletedAt);
  assert.equal(u.name, 'Удалённый пользователь');
  assert.equal(u.off.by, 'self');
  assert.match(u.email, /@deleted\.torgana$/);
  assert.equal(u.phone, '');
  const r = await client(srv.base).post('/api/auth/login', { email: 'anna@test.local', password: 'Password123' });
  assert.equal(r.status, 401, 'войти нельзя');
  assert.equal((await client(srv.base).get(`/api/listings/${id}`)).status, 404, 'объявления удалены');
  const chat = await boris.get(`/api/conversations/${conv}`);
  assert.equal(chat.status, 200, 'у собеседника переписка осталась');
  assert.equal(chat.data.messages[0].body, 'Здравствуйте');
  // Почта освободилась — можно зарегистрироваться заново.
  const again = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  assert.ok(again.user.id !== anna.user.id);
});

test('модератор: удалить и вернуть когда угодно, всё видно с пометкой; сам человек — только через поддержку; стереть — со словом', async () => {
  const id = await publish(boris, admin, { title: 'Диван', category: 'home', city: 'Москва', price: 9000 });
  const bid = boris.user.id;
  assert.equal((await boris.post(`/api/admin/users/${bid}/deactivate`, {})).status, 403, 'не модератору — нельзя');
  assert.equal((await admin.post(`/api/admin/users/${admin.user.id}/deactivate`, {})).status, 400);
  assert.equal((await admin.post(`/api/admin/users/${bid}/deactivate`, { reason: 'Нарушение правил площадки' })).status, 200);
  assert.equal((await client(srv.base).get(`/api/users/${bid}`)).status, 404, 'другим не виден');
  assert.equal((await admin.get(`/api/users/${bid}`)).data.user.off.by, 'moderator', 'модератору — виден, с пометкой');
  const d = await card(bid);
  assert.equal(d.user.name, 'Борис');
  assert.equal(d.user.email, 'boris@test.local');
  assert.deepEqual(d.user.off, { by: 'moderator', reason: 'Нарушение правил площадки', deleteAt: null });
  assert.ok(d.listings.some((l) => l.id === id));
  const list = (await admin.get('/api/admin/users?f=modoff')).data;
  assert.deepEqual(list.items.map((x) => [x.id, x.off.by]), [[bid, 'moderator']]);
  assert.ok((await admin.get('/api/admin/users')).data.items.some((x) => x.id === bid), 'и в общем списке');

  const b2 = await login('boris@test.local');
  assert.equal((await b2.get('/api/me')).data.user.off.reason, 'Нарушение правил площадки');
  assert.equal((await b2.post('/api/me/restore')).status, 403, 'сам не вернёт');
  assert.equal((await b2.post('/api/me/erase', { password: 'Password123' })).status, 403);
  assert.equal((await b2.post('/api/me/deactivate')).status, 403);
  assert.equal((await b2.post('/api/support/messages', { body: 'Прошу вернуть аккаунт' })).status, 200, 'в поддержку — можно');
  assert.equal((await b2.get('/api/support')).data.messages.length, 1);
  assert.equal((await b2.get('/api/my/listings')).status, 403, 'остальное закрыто');

  // Прошёл хоть год — вернуть можно.
  dbDo('UPDATE users SET deactivated_at = ? WHERE id = ?', Date.now() - 400 * DAY, bid);
  await new Promise((r) => setTimeout(r, 250));
  assert.equal((await card(bid)).user.deletedAt, null);
  assert.deepEqual((await admin.post(`/api/admin/users/${bid}/restore`)).data, { ok: true, listings: 2 });
  assert.equal((await client(srv.base).get(`/api/users/${bid}`)).status, 200);
  assert.equal((await client(srv.base).get(`/api/listings/${id}`)).status, 200, 'объявления снова в продаже');

  assert.equal((await admin.post(`/api/admin/users/${bid}/erase`, {})).status, 400, 'без слова УДАЛИТЬ — нельзя');
  assert.equal((await admin.post(`/api/admin/users/${bid}/erase`, { confirm: 'УДАЛИТЬ' })).status, 200);
  const gone1 = await card(bid);
  assert.equal(gone1.user.name, 'Удалённый пользователь');
  assert.equal(gone1.user.off.by, 'moderator');
  const log = gone1.log.map((e) => e.action);
  assert.ok(log.includes('user-erased') && log.includes('user-deactivated') && log.includes('user-restored'));
  // 1.135.0: стёртые навсегда — отдельным списком, в «Всего людей» и сводку не входят.
  const l = (await admin.get('/api/admin/users')).data;
  assert.ok(l.items.length && l.items.every((x) => !x.deletedAt));
  assert.equal(l.total, l.counts.all);
  const gone = (await admin.get('/api/admin/users?f=deleted')).data;
  assert.ok(gone.items.some((x) => x.id === bid && x.deletedAt && x.listings === 0));
  assert.equal((await admin.get('/api/admin/dashboard')).data.totals.users, l.counts.all, 'сводка и список — одно число');
  assert.equal((await admin.get('/api/admin/stats')).data.users, l.counts.all);
});

test('письма об удалении: дата, причина и что делать; имя и причина — без разметки', () => {
  const { T } = require('../lib/emails');
  const l = (event, reason = '') => T.account({ base: 'https://torgana.ru', support: 'help@torgana.ru', name: '<b>Анна</b>', event, reason, until: Date.UTC(2027, 0, 27, 9) });
  const p = l('delete-planned');
  assert.equal(p.subject, 'Аккаунт на Торгане удалится 27 января 2027');
  assert.match(p.text, /Отменить удаление/);
  assert.match(l('mod-deleted', 'Обман <img>').html, /Причина:<\/strong> Обман &lt;img&gt;/);
  assert.doesNotMatch(l('mod-deleted').html, /Причина/);
  assert.doesNotMatch(p.html, /<b>Анна/);
  assert.match(l('mod-restored').text, /вернул ваш аккаунт/);
});

describe('сессия продлевается', () => {
  // 1.59.3: активный пользователь не выходит из аккаунта — сессия продлевается, когда прошла половина срока.
  const assert = require('node:assert/strict');
  const path = require('node:path');
  const { DatabaseSync } = require('node:sqlite');
  const { startServer, registerUser } = require('./helpers');

  let srv; let anna;
  before(async () => {
    srv = await startServer();
    anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  });
  after(() => srv.stop());

  test('сессия: свежая не трогается, на исходе — продлевается на 30 дней с новой cookie', async () => {
    const fresh = await anna.get('/api/me');
    assert.equal(fresh.data.user.id, anna.user.id);
    assert.equal(fresh.headers.get('set-cookie'), null, 'свежую сессию не продлеваем на каждом запросе');

    const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db'));
    const token = anna.cookie.split('=')[1];
    const key = require('node:crypto').createHash('sha256').update(token).digest('hex'); // 1.111.0: в базе — отпечаток ключа
    const day = 24 * 3600 * 1000;
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(Date.now() + 3 * day, key);

    const r = await anna.get('/api/me');
    assert.equal(r.data.user.id, anna.user.id);
    const set = r.headers.get('set-cookie');
    assert.ok(set && set.startsWith(`tg_sid=${token};`), 'та же сессия, новый срок в cookie');
    const exp = db.prepare('SELECT expires_at FROM sessions WHERE token = ?').get(key).expires_at;
    assert.ok(exp > Date.now() + 29 * day, 'срок — снова 30 дней');

    db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(Date.now() - 1000, key);
    assert.equal((await anna.get('/api/me')).data.user, null, 'истёкшая сессия не оживает');
    db.close();
  });
});
