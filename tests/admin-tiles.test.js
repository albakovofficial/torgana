'use strict';
// «Живые плитки» модерации: сводка только модератору, числа настоящие, чего нет — так и сказано.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, dbOf } = require('./helpers');

let srv; let admin; let user;
const DAY = 24 * 3600 * 1000;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  user = await registerUser(srv.base, { name: 'Пётр', email: 'petr@test.local' });
});
after(async () => { await srv.stop(); });
const tiles = async () => (await admin.get('/api/admin/tiles')).data;

test('сводка — только модератору', async () => {
  assert.equal((await user.get('/api/admin/tiles')).status, 403);
  assert.equal((await admin.get('/api/admin/tiles')).status, 200);
});

test('пока ничего не подключено — так и сказано, а не нулями', async () => {
  const d = await tiles();
  assert.equal(d.push.iphone, 'none');
  assert.equal(d.money.on, false);
  assert.equal(d.backup.at, null);
  assert.equal(d.checks.length, 6);
  assert.ok(d.checks.filter((c) => !c.ok).every((c) => c.text), 'у каждой неполадки есть слова');
  assert.equal(d.site.version, require('../package.json').version);
  assert.equal(d.checks.find((c) => c.key === 'site').ok, true);
});

test('объявления, люди, журнал и письма считаются по дням', async () => {
  const was = await tiles();
  await publish(user, admin, { title: 'Велосипед горный', category: 'hobby', city: 'Москва', price: '2500' });
  const db = dbOf(srv);
  const add = db.prepare("INSERT INTO mail_queue (kind, to_email, subject, html, text, status, next_at, created_at, sent_at) VALUES ('code', 'a@b.ru', 'x', '', '', 'sent', 0, ?, ?)");
  for (const back of [0, 0, 2, 20]) add.run(Date.now() - back * DAY, Date.now() - back * DAY);
  db.close();
  const d = await tiles();
  assert.equal(d.listings.active, was.listings.active + 1);
  assert.equal(d.listings.week[6], was.listings.week[6] + 1, 'сегодня — последний столбик');
  assert.equal(d.users.total, 2);
  assert.equal(d.mail.month, was.mail.month + 4);
  assert.equal(d.mail.week[6], was.mail.week[6] + 2);
  assert.equal(d.mail.week[4], was.mail.week[4] + 1);
  assert.ok(d.log.today >= 1);
  assert.equal(d.log.who[0].name, 'Модератор');
});

test('новость с датой в будущем — «следующая», вышедшая — «последняя»', async () => {
  const db = dbOf(srv);
  // Через 5 минут: раньше любой новости, запланированной заранее (поздравление в 00:00).
  db.prepare('INSERT INTO news (title, created_at, updated_at) VALUES (?, ?, ?)').run('Скоро', Date.now() + 5 * 60 * 1000, Date.now());
  db.close();
  const d = await tiles();
  assert.equal(d.news.next.title, 'Скоро');
  assert.ok(d.news.last && d.news.last.at <= Date.now());
});
