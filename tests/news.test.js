'use strict';
// 1.112.0: «Что нового» — новости Торганы в колокольчике (капсула «Торгана»): первые новости, точка «непрочитано»,
// модератор пишет, меняет и удаляет; обычный человек — нет; картинка — только своя загрузка.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, client, dbOf, PNG_1PX } = require('./helpers');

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
    if (n.at > Date.now()) { assert.ok(!titles.includes(n.title), `${n.key}: ещё не вышла`); continue; }
    assert.ok(n.title.length <= 90 && n.body.length <= 1200, n.key);
    assert.doesNotMatch(`${n.title} ${n.body}`, /\b\d\.\d\b/, 'номер версии не пишем');
    if (n.image) assert.equal((await fetch(srv.base + n.image)).status, 200, n.image);
    assert.equal(titles.filter((t) => t === n.title).length, 1, n.key);
  }
});

// 1.158.0: новость окном при входе — каждому один раз; прежнему приложению — число на колокольчике.
test('окно: гостю и вошедшему, один раз; прочитал новости — больше не показываем; срок вышел — нет', async () => {
  const g = client(srv.base);
  const r = await admin.post('/api/admin/news', { title: 'Окно на пробу', body: 'Первая строка\n\nвторая', image: '/assets/news/newyear.webp', popupDays: 3, button: 'Спасибо!' });
  assert.equal(r.status, 200);
  const p = (await g.get('/api/me')).data.popup;
  assert.deepEqual(p, { id: r.data.id, title: 'Окно на пробу', body: 'Первая строка\n\nвторая', image: '/assets/news/newyear.webp', button: 'Спасибо!' });
  assert.equal((await g.post('/api/popup/seen', { id: p.id })).status, 200, 'гостя помнит его браузер');
  assert.equal((await user.get('/api/me')).data.popup.id, p.id);
  assert.equal((await user.get('/api/me')).data.notices, 0, 'на сайте — окном, а не в колокольчик');
  await user.post('/api/popup/seen', { id: p.id });
  assert.equal((await user.get('/api/me')).data.popup, null);
  const row = async () => (await admin.get('/api/admin/news')).data.items.find((n) => n.id === p.id);
  assert.equal((await row()).shown, 1); assert.ok((await row()).popupUntil > Date.now());
  const vera = await registerUser(srv.base, { name: 'Вера', email: 'vera@test.local' });
  await vera.post('/api/news/seen', {}); assert.equal((await vera.get('/api/me')).data.popup, null, 'прочитала в «Торгане»');
  assert.equal((await admin.put(`/api/admin/news/${p.id}`, { title: 'Окно на пробу', body: 'Текст', image: '' })).status, 200);
  assert.ok((await row()).popupUntil > Date.now(), 'прежнее приложение правит текст, срок окна не трогает');
  assert.equal((await admin.put(`/api/admin/news/${p.id}`, { title: 'Окно на пробу', body: 'Текст', image: '', popupDays: 0 })).status, 200);
  assert.notEqual(((await g.get('/api/me')).data.popup || {}).id, p.id);
  assert.equal((await admin.post('/api/admin/news', { title: 'Окно навсегда', body: '', popupDays: 400 })).status, 400);
  assert.equal((await user.post('/api/admin/news', { title: 'Чужое окно', popupDays: 3 })).status, 403);
  await admin.del(`/api/admin/news/${p.id}`);
});

test('прежнее приложение окна не знает: одно уведомление в колокольчик с картинкой; новое приложение — окно', async () => {
  const r = await admin.post('/api/admin/news', { title: 'С праздником!', body: 'Спасибо,\n\nчто вы с нами', image: '/assets/news/newyear.webp', popupDays: 1 });
  const ivan = await registerUser(srv.base, { name: 'Иван', email: 'ivan@test.local' });
  const as = async (ua) => (await fetch(`${srv.base}/api/me`, { headers: { cookie: ivan.cookie, 'user-agent': ua } })).json();
  for (let i = 0; i < 3; i += 1) { const d = await as('TorganaApp/2.3 (iOS; native)'); assert.equal(d.popup, null); assert.equal(d.notices, 1, 'один раз, а не на каждый запрос'); }
  const n = (await ivan.get('/api/notices')).data.items[0];
  assert.deepEqual([n.title, n.body, n.photo, n.url], ['С праздником!', 'Спасибо, что вы с нами', '/assets/news/newyear-mini.webp', `/notices?news=${r.data.id}`]);
  assert.equal((await as('TorganaApp/2.4 (iOS; native; popup)')).popup.id, r.data.id, 'число видел, но не прочитал — окно покажем');
  await ivan.post('/api/notices/read', {});
  assert.equal((await as('TorganaApp/2.4 (iOS; native; popup)')).popup, null, 'прочитал в колокольчике');
  assert.equal((await as('TorganaApp/2.3 (iOS; native)')).notices, 0);
  await admin.del(`/api/admin/news/${r.data.id}`);
});

test('любая новая новость — единица на колокольчике; прочитал — гаснет; старые новости новичку не считаем', async () => {
  const eva = await registerUser(srv.base, { name: 'Ева', email: 'eva@test.local' }); const n = async () => (await eva.get('/api/me')).data.notices;
  assert.equal(await n(), 0, 'вышли до регистрации');
  const a = await admin.post('/api/admin/news', { title: 'Просто новость', body: '' }); await admin.post('/api/admin/news', { title: 'И ещё одна', body: '' });
  assert.equal(await n(), 1, 'одна цифра, а не по числу новостей');
  assert.equal((await eva.post('/api/notices/read', {})).data.unread, 1, 'открыла «Мои» — новость ещё ждёт');
  assert.deepEqual((await eva.post('/api/news/seen', {})).data, { ok: true, fresh: 0, notices: 0 }); assert.equal(await n(), 0);
  assert.equal((await client(srv.base).get('/api/me')).data.notices, 0); await admin.del(`/api/admin/news/${a.data.id}`);
});

// 1.158.1: поздравление выходит само в 00:00.
test('новость с датой в будущем: до срока её нет нигде, кроме модерации; настал срок — окно и цифра', async () => {
  const id = (await admin.post('/api/admin/news', { title: 'Полночь', body: 'Бом', popupDays: 3 })).data.id; const db = dbOf(srv);
  db.prepare('UPDATE news SET created_at = ? WHERE id = ?').run(Date.now() + 3600e3, id);
  const oleg = await registerUser(srv.base, { name: 'Олег', email: 'oleg@test.local' }); const me = async () => (await oleg.get('/api/me')).data;
  await oleg.post('/api/news/seen', {}); assert.notEqual(((await me()).popup || {}).title, 'Полночь'); assert.equal((await me()).notices, 0);
  assert.ok(!(await oleg.get('/api/news')).data.items.some((n) => n.id === id)); assert.ok((await admin.get('/api/admin/news')).data.items.some((n) => n.id === id));
  db.prepare('UPDATE news SET created_at = ? WHERE id = ?').run(Date.now(), id); db.close();
  assert.equal((await me()).popup.id, id); assert.equal((await oleg.get('/api/news')).data.items[0].id, id);
  await admin.del(`/api/admin/news/${id}`);
});
