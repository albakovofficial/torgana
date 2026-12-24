'use strict';
// 1.112.0: «Что нового» — новости Торганы в колокольчике (капсула «Торгана»): первые новости, точка «непрочитано»,
// модератор пишет, меняет и удаляет; обычный человек — нет; картинка — только своя загрузка.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, client, PNG_1PX } = require('./helpers');

let srv; let admin; let user;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  user = await registerUser(srv.base, { name: 'Пётр', email: 'petr@test.local' });
});
after(async () => { await srv.stop(); });

test('первые новости видны всем, у нового человека — непрочитанные, «прочитал» гасит точку', async () => {
  const g = await client(srv.base).get('/api/news');
  assert.equal(g.status, 200);
  assert.ok(g.data.items.length >= 6);
  assert.ok(g.data.items.some((n) => n.image.startsWith('/assets/news/')), 'есть новости с картинкой');
  assert.ok(g.data.items.some((n) => !n.image), 'и просто текстом');
  assert.equal(g.data.fresh, 0, 'у гостя точки нет');
  assert.ok((await user.get('/api/news')).data.fresh >= 6);
  assert.equal((await user.post('/api/news/seen', {})).status, 200);
  assert.equal((await user.get('/api/news')).data.fresh, 0);
  for (const n of g.data.items.filter((x) => x.image)) assert.equal((await fetch(srv.base + n.image)).status, 200, n.image);
});

test('пишет только модератор; картинка — своя загрузка; новая новость снова зажигает точку', async () => {
  assert.equal((await user.post('/api/admin/news', { title: 'Взлом', body: 'текст' })).status, 403);
  assert.equal((await admin.post('/api/admin/news', { title: 'Ок', body: '' })).status, 400, 'короткий заголовок');
  assert.equal((await admin.post('/api/admin/news', { title: 'Чужая картинка', image: 'https://evil.example/x.png' })).status, 400);
  assert.equal((await admin.post('/api/admin/news', { title: 'Чужая картинка', image: '../../etc/passwd' })).status, 400);
  const up = await admin.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}` });
  const r = await admin.post('/api/admin/news', { title: 'Колокольчик с капсулами', body: 'Новости Торганы — отдельно от ваших уведомлений.', image: up.data.url });
  assert.equal(r.status, 200);
  assert.match(r.data.image, /^\/uploads\//);
  assert.equal((await user.get('/api/news')).data.fresh, 1);
  assert.equal((await user.get('/api/news')).data.items[0].title, 'Колокольчик с капсулами');
  const e = await admin.put(`/api/admin/news/${r.data.id}`, { title: 'Колокольчик: «Мои» и «Торгана»', body: 'Текст', image: '' });
  assert.equal(e.status, 200); assert.equal(e.data.image, '');
  assert.equal((await user.del(`/api/admin/news/${r.data.id}`)).status, 403);
  assert.equal((await admin.del(`/api/admin/news/${r.data.id}`)).status, 200);
  assert.ok(!(await user.get('/api/news')).data.items.some((n) => n.id === r.data.id));
});

test('новости к выкладкам: ключи разные, поля в пределах, картинка есть; каждая — в ленте один раз', async () => {
  const feed = require('../lib/news-feed');
  assert.equal(new Set(feed.map((n) => n.key)).size, feed.length);
  const titles = (await client(srv.base).get('/api/news')).data.items.map((n) => n.title);
  for (const n of feed) {
    assert.ok(n.title.length <= 90 && n.body.length <= 1200, n.key);
    assert.doesNotMatch(`${n.title} ${n.body}`, /\b\d\.\d\b/, 'номер версии не пишем');
    if (n.image) assert.equal((await fetch(srv.base + n.image)).status, 200, n.image);
    assert.equal(titles.filter((t) => t === n.title).length, 1, n.key);
  }
});
