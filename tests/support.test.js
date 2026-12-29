'use strict';

// Чат поддержки: пользователь пишет, модератор видит обращение и отвечает, непрочитанное считается.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, client, registerUser } = require('./helpers');

let srv; let admin; let anna;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
});
after(() => srv.stop());

test('без входа поддержка недоступна, до первого сообщения — пусто', async () => {
  assert.equal((await client(srv.base).get('/api/support')).status, 401);
  assert.deepEqual((await anna.get('/api/support')).data.messages, []);
});

test('пользователь пишет — модератор видит обращение «ждёт ответа»', async () => {
  assert.equal((await anna.post('/api/support/messages', { body: '  ' })).status, 400);
  const r = await anna.post('/api/support/messages', { body: 'Почему отклонили объявление?' });
  assert.equal(r.data.message.mine, true);
  assert.equal((await admin.get('/api/admin/stats')).data.support, 1);
  const list = (await admin.get('/api/admin/support')).data.items;
  assert.equal(list[0].user.name, 'Анна');
  assert.equal(list[0].waiting, true);
  assert.equal(list[0].unread, 1);
  assert.equal((await anna.get('/api/admin/support')).status, 403);
});

test('модератор отвечает — у пользователя непрочитанное, после открытия — прочитано', async () => {
  const id = (await admin.get('/api/admin/support')).data.items[0].id;
  const t = (await admin.get(`/api/admin/support/${id}`)).data;
  assert.equal(t.user.email, 'anna@test.local');
  assert.equal(t.messages[0].mine, false);
  const r = await admin.post(`/api/admin/support/${id}/messages`, { body: 'В тексте был номер телефона. Уберите его и сохраните.' });
  assert.equal(r.data.message.mine, true);
  assert.equal((await admin.get('/api/admin/stats')).data.support, 0, 'ответили — больше не ждёт');
  assert.equal((await anna.get('/api/me')).data.unread, 1);
  const msgs = (await anna.get('/api/support')).data.messages;
  assert.equal(msgs.length, 2);
  assert.equal(msgs[1].mine, false);
  assert.equal(msgs[1].staff, true);
  assert.equal((await anna.get('/api/me')).data.unread, 0);
  assert.equal((await anna.get(`/api/support?after=${msgs[0].id}`)).data.messages.length, 1);
});

// Строка поддержки в списке переписок — как обычный чат: последнее сообщение, время, число непрочитанных.
test('список переписок: строка поддержки — последнее сообщение, время, непрочитанные', async () => {
  const boris = await registerUser(srv.base, { name: 'Борис', email: 'boris@test.local' });
  const row = async () => (await boris.get('/api/conversations')).data.support;
  assert.equal(await row(), null, 'сообщений ещё нет — строки с превью нет');

  // Модератор пишет первым (из карточки пользователя) — человек видит это в списке, не заходя в поддержку.
  const thread = (await admin.post(`/api/admin/users/${boris.user.id}/support`, {})).data.thread;
  assert.equal(await row(), null, 'пустой диалог — ещё не строка');
  const t0 = Date.now();
  await admin.post(`/api/admin/support/${thread}/messages`, { body: 'Здравствуйте! Проверьте, пожалуйста, фото в объявлении.' });
  await admin.post(`/api/admin/support/${thread}/messages`, { body: 'И цену.' });
  let s = await row();
  assert.equal(s.lastBody, 'И цену.');
  assert.equal(s.unread, 2);
  assert.equal(s.lastMine, 0, 'последнее — от поддержки');
  assert.ok(s.updatedAt >= t0 && s.updatedAt <= Date.now());
  assert.equal((await boris.get('/api/me')).data.unread, 2);
  assert.equal((await boris.get('/api/conversations')).data.support.unread, 2, 'список переписок сам ничего не читает');

  // Открыл поддержку — прочитано; ответил — «отправлено», модератор открыл — «прочитано».
  await boris.get('/api/support');
  s = await row();
  assert.equal(s.unread, 0);
  assert.equal(s.lastBody, 'И цену.');
  await boris.post('/api/support/messages', { body: 'Поправил, спасибо!' });
  s = await row();
  assert.equal(s.lastBody, 'Поправил, спасибо!');
  assert.equal(s.lastMine, 1);
  assert.equal(s.unread, 0);
  await admin.get(`/api/admin/support/${thread}`);
  assert.equal((await row()).lastMine, 2);

  // Чужая поддержка в мой список не попадает.
  assert.notEqual((await anna.get('/api/conversations')).data.support.lastBody, 'Поправил, спасибо!');
  assert.equal((await client(srv.base).get('/api/conversations')).status, 401);
});

test('идея из меню: приходит в поддержку с пометкой и темами, пустую не принимаем', async () => {
  const guest = client(srv.base);
  assert.equal((await guest.post('/api/ideas', { text: 'x' })).status, 401);
  const topics = (await guest.get('/api/config')).data.ideaTopics;
  assert.ok(topics.includes('Поиск'));
  assert.equal((await anna.post('/api/ideas', { topics: ['Чужая тема'], text: ' ' })).status, 400);
  assert.equal((await anna.post('/api/ideas', { topics: ['Чат', 'Поиск', 'Чужая тема'], text: 'Поиск по району' })).status, 200);
  const msgs = (await anna.get('/api/support')).data.messages;
  assert.equal(msgs[msgs.length - 1].body, '💡 Идея: Поиск, Чат\nПоиск по району');
  const found = (await admin.get(`/api/admin/support?f=waiting&q=${encodeURIComponent('Идея')}`)).data.items;
  assert.equal(found.length, 1); assert.equal(found[0].waiting, true);
});

test('«Решено» без ответа — обращение больше не ждёт и в счётчике (1.130.0)', async () => {
  const waits = async () => (await admin.get('/api/admin/stats')).data.support;
  await anna.post('/api/support/messages', { body: 'Спасибо, вопросов больше нет' });
  const n = await waits();
  const id = (await admin.get('/api/admin/support')).data.items.find((x) => /вопросов больше нет/.test(x.lastBody)).id;
  assert.equal((await admin.post(`/api/admin/support/${id}/close`)).status, 200);
  assert.equal(await waits(), n - 1);
  await anna.post('/api/support/messages', { body: 'Ещё один вопрос' });
  assert.equal(await waits(), n, 'новое сообщение — новый вопрос, он ждёт ответа');
});
