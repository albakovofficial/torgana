'use strict';
// 1.112.0: «Что нового» — новости Торганы в колокольчике, на капсуле «Торгана» (владелец 18.12: «Мои | Торгана»,
// картинки на всю ширину, новость без картинки — просто красивый текст). Новости пишет модератор (Модерация → Настройки →
// «Новости Торганы»); у человека — точка на капсуле, пока есть непрочитанные. Без push. 1.158.0: новая новость — единица на колокольчике.

const fs = require('node:fs');
const path = require('node:path');
const { DAY } = require('./util');

module.exports = function news({ route, db, h }) {
  const { HttpError, requireUser, requireAdmin, readJson, now } = h;
  const audit = (...a) => { if (h.audit) h.audit(...a); };   // журнал модерации подключается раньше или позже — берём в момент вызова
  db.exec(`CREATE TABLE IF NOT EXISTS news (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('news_seen_at')) db.exec('ALTER TABLE users ADD COLUMN news_seen_at INTEGER NOT NULL DEFAULT 0');

  // 1.158.0: окно при входе. Новость с датой popup_until в будущем открывается сама, каждому один раз: на сайте — greet.js,
  // в приложении — окном, если версия умеет (popup в User-Agent), иначе — числом на колокольчике. Кому показали — в news_shown.
  const newsCols = db.prepare('PRAGMA table_info(news)').all().map((c) => c.name);
  if (!newsCols.includes('popup_until')) db.exec("ALTER TABLE news ADD COLUMN popup_until INTEGER NOT NULL DEFAULT 0; ALTER TABLE news ADD COLUMN button TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE TABLE IF NOT EXISTS news_shown (news_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL, belled INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (news_id, user_id)) WITHOUT ROWID');

  // Первые новости — то, что уже сделано (17–18.12). Картинки — свои 3D-рендеры в /assets/news.
  if (!db.setting('news-seeded')) {
    const d = (day, hh) => Math.min(Date.UTC(2026, 11, day, hh - 3), now() - (19 - hh) * 60000);   // не в будущем
    const seed = [
      [d(17, 9), 'Метка «Цена снижена»', 'Если продавец снизил цену хотя бы на 5%, в ленте неделю видно, на сколько — без зачёркнутых цифр и уловок. Частые снижения ради метки не работают.', '/assets/news/drop.webp'],
      [d(17, 10), 'Галочку бренда выдаёт только модератор', 'Компания подтверждает документы, рабочую почту на своём домене и свой сайт. Без проверки модератором галочки нет.', ''],
      [d(17, 11), 'Витрины магазинов проверяются', 'Описание, ссылки и обложку магазина сначала смотрит модератор — покупатели не наткнутся на подозрительную ссылку.', ''],
      [d(17, 12), 'Подсказка цены при подаче', 'Шкала покажет цены похожих объявлений, чтобы было видно, хорошая ли у вас цена.', ''],
      [d(17, 13), 'Новая страница объявления', 'Фото крупно и без рамки, цена и главное о товаре видно сразу, а «Написать» всегда под рукой внизу.', '/assets/news/listing.webp'],
      [d(18, 9), 'Разделы с объёмными картинками', 'На главной — машина, дом, портфель, каска и другие. Семь главных разделов видны сразу, «Все» открывает остальные.', '/assets/news/cats.webp']
    ];
    const ins = db.prepare('INSERT INTO news (title, body, image, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
    if (!db.prepare('SELECT 1 FROM news LIMIT 1').get()) for (const [at, t, b, img] of seed) ins.run(t, b, img, at, at);
    db.saveSetting('news-seeded', true);
  }

  // Новости к выкладкам (news-feed.js) — каждая один раз: удалённая модератором не возвращается.
  const shipped = new Set(db.setting('news-shipped') || []);
  const add = db.prepare('INSERT INTO news (title, body, image, created_at, updated_at, popup_until, button) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const n of require('./news-feed')) {
    if (n.was) db.prepare('UPDATE news SET body = ?, updated_at = ? WHERE title = ? AND body = ?').run(n.body, now(), n.title, n.was);
    if (shipped.has(n.key)) continue;
    if (n.replace) {
      db.prepare('DELETE FROM news_shown WHERE news_id IN (SELECT id FROM news WHERE title = ?)').run(n.title);
      db.prepare('DELETE FROM news WHERE title = ?').run(n.title); db.prepare("DELETE FROM notices WHERE kind = 'news' AND title = ?").run(n.title);
    }
    if (!db.prepare('SELECT 1 FROM news WHERE title = ?').get(n.title)) add.run(n.title, n.body, n.image, n.at, n.at, n.popup || 0, n.button || '');
    shipped.add(n.key);
    db.saveSetting('news-shipped', [...shipped]);
  }

  const imgUrl = (v) => (!v ? '' : v.startsWith('/assets/') ? v : h.photoUrl(v));
  const view = (r) => ({ id: r.id, title: r.title, body: r.body, image: imgUrl(r.image), at: r.created_at });
  // Новость с датой в будущем ждёт своего часа: до него её видит только модератор.
  // Есть ли непрочитанные новости — точка на капсуле «Торгана».
  const freshFor = (u) => (u ? db.prepare('SELECT COUNT(*) AS n FROM news WHERE created_at > ? AND created_at <= ?').get(u.news_seen_at || 0, now()).n : 0);

  // 1.158.0 (владелец: «тут не отображается цифра»): есть новость после прошлого визита в «Торгану» — единица на колокольчике.
  // Не считаем то, что вышло до регистрации, и новость, которую человек уже видел или видит окном или в «Моих».
  const pending = (u, except = 0) => (u && db.prepare('SELECT 1 FROM news WHERE created_at > ? AND created_at <= ? AND id <> ? AND id NOT IN (SELECT news_id FROM news_shown WHERE user_id = ?) LIMIT 1').get(Math.max(u.news_seen_at || 0, u.created_at), now(), except, u.id) ? 1 : 0);

  // Окно, которое ещё не показали: самое свежее из действующих. Гостю — тоже, что он уже видел, помнит его браузер или телефон.
  const active = () => db.prepare('SELECT * FROM news WHERE popup_until > ? AND created_at <= ? ORDER BY created_at DESC, id DESC LIMIT 1').get(now(), now());
  const shownTo = (id, u) => db.prepare('SELECT belled FROM news_shown WHERE news_id = ? AND user_id = ?').get(id, u.id);
  const mark = (id, u, belled = 0) => db.prepare('INSERT INTO news_shown (news_id, user_id, at, belled) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET at = excluded.at, belled = excluded.belled WHERE belled = 1').run(id, u.id, now(), belled);
  const popupFor = (ctx) => {
    const n = active(); const u = ctx.user;
    if (!n) return null;
    const was = u && shownTo(n.id, u);
    if (was && !was.belled) return null;
    const app = /^TorganaApp\/(?!.*\bpopup\b)/.test(String(ctx.req.headers['user-agent'] || ''));
    if (app) { // прежние версии приложения окна не знают: поздравление ждёт в колокольчике, belled — «позвали, но ещё не прочитал»
      if (u && !was) { h.alerts.bell(u.id, { title: n.title, body: n.body, url: `/notices?news=${n.id}`, icon: 'star' }); mark(n.id, u, 1); }
      return null;
    }
    return { id: n.id, title: n.title, body: n.body, image: imgUrl(n.image), button: n.button || 'Понятно' };
  };
  // Прочитал в колокольчике или во вкладке «Торгана» — окно больше не нужно.
  const readAll = (u) => { const n = active(); if (n) mark(n.id, u); };
  const readBelled = (u) => db.prepare('UPDATE news_shown SET belled = 0, at = ? WHERE user_id = ? AND belled = 1').run(now(), u.id);
  route('POST', '/api/popup/seen', async (ctx) => {
    const id = parseInt((await readJson(ctx.req)).id, 10);
    if (ctx.user && db.prepare('SELECT 1 FROM news WHERE id = ? AND popup_until > 0').get(id || 0)) mark(id, ctx.user);
    return { ok: true };
  });

  route('GET', '/api/news', (ctx) => {
    const items = db.prepare('SELECT * FROM news WHERE created_at <= ? ORDER BY created_at DESC, id DESC LIMIT 50').all(now()).map(view);
    return { items, fresh: freshFor(ctx.user) };
  });
  route('POST', '/api/news/seen', (ctx) => {
    const u = requireUser(ctx);
    db.prepare('UPDATE users SET news_seen_at = ? WHERE id = ?').run(now(), u.id);
    readAll(u);
    return { ok: true, fresh: 0, notices: h.alerts.unreadNotices(u.id) };
  });

  // ——— модератор ———
  const clean = (b) => {
    const title = String(b.title || '').replace(/\s+/g, ' ').trim();
    const body = String(b.body || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (title.length < 3) throw new HttpError(400, 'Напишите заголовок новости');
    if (title.length > 90) throw new HttpError(400, 'Заголовок — до 90 знаков');
    if (body.length > 1200) throw new HttpError(400, 'Текст — до 1200 знаков');
    // Картинка — только своя загрузка (имя файла из /api/uploads) или картинка самого сайта.
    let image = String(b.image || '').trim();
    if (image.startsWith('/uploads/')) image = image.slice('/uploads/'.length);
    if (image && !/^\/assets\/news\/[a-z0-9-]+\.webp$/.test(image)) {
      if (!/^[a-z0-9]+\.(jpg|png|webp)$/.test(image) || !db.prepare('SELECT 1 FROM uploads WHERE file = ?').get(image)) throw new HttpError(400, 'Картинка не найдена — загрузите её ещё раз');
    }
    // popupDays: 0 — без окна, 1–30 — показывать столько дней; не прислали (прежнее приложение) — не меняем.
    const days = b.popupDays === undefined || b.popupDays === null ? null : Number(b.popupDays);
    if (days !== null && !(Number.isInteger(days) && days >= 0 && days <= 30)) throw new HttpError(400, 'Окно при входе — от 1 до 30 дней');
    return { title, body, image, until: days === null ? null : days ? now() + days * DAY : 0, button: String(b.button || '').replace(/\s+/g, ' ').trim().slice(0, 24) };
  };
  route('GET', '/api/admin/news', (ctx) => {
    requireAdmin(ctx);
    return { items: db.prepare('SELECT * FROM news ORDER BY created_at DESC, id DESC').all().map((r) => ({ ...view(r), popupUntil: r.popup_until, button: r.button, shown: db.prepare('SELECT COUNT(*) AS n FROM news_shown WHERE news_id = ? AND belled = 0').get(r.id).n })) };
  });
  route('POST', '/api/admin/news', async (ctx) => {
    const me = requireAdmin(ctx);
    const v = clean(await readJson(ctx.req));
    const t = now();
    const id = Number(db.prepare('INSERT INTO news (title, body, image, created_at, updated_at, popup_until, button) VALUES (?, ?, ?, ?, ?, ?, ?)').run(v.title, v.body, v.image, t, t, v.until || 0, v.button).lastInsertRowid);
    audit(me, 'news-add', {}, { title: v.title });
    return view(db.prepare('SELECT * FROM news WHERE id = ?').get(id));
  });
  route('PUT', '/api/admin/news/:id', async (ctx) => {
    const me = requireAdmin(ctx);
    const id = parseInt(ctx.params.id, 10);
    if (!db.prepare('SELECT 1 FROM news WHERE id = ?').get(id)) throw new HttpError(404, 'Новость не найдена');
    const v = clean(await readJson(ctx.req));
    db.prepare('UPDATE news SET title = ?, body = ?, image = ?, updated_at = ? WHERE id = ?').run(v.title, v.body, v.image, now(), id);
    if (v.until !== null) db.prepare('UPDATE news SET popup_until = ?, button = ? WHERE id = ?').run(v.until, v.button, id);
    audit(me, 'news-edit', {}, { title: v.title });
    return view(db.prepare('SELECT * FROM news WHERE id = ?').get(id));
  });
  route('DELETE', '/api/admin/news/:id', (ctx) => {
    const me = requireAdmin(ctx);
    const r = db.prepare('SELECT * FROM news WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!r) throw new HttpError(404, 'Новость не найдена');
    db.prepare('DELETE FROM news WHERE id = ?').run(r.id);
    db.prepare('DELETE FROM news_shown WHERE news_id = ?').run(r.id);
    audit(me, 'news-delete', {}, { title: r.title });
    return { ok: true };
  });

  // Картинка новости в карточке колокольчика — квадратик: своя маленькая (<имя>-mini.webp), если нарисована.
  const pictureOf = (url) => {
    const r = db.prepare('SELECT image FROM news WHERE id = ?').get(Number((/news=(\d+)/.exec(url) || [])[1]) || 0); if (!r) return '';
    const mini = r.image.replace(/\.webp$/, '-mini.webp');
    return imgUrl(r.image.startsWith('/assets/news/') && fs.existsSync(path.join(__dirname, '../public', mini)) ? mini : r.image);
  };

  return { freshFor, pending, popupFor, readBelled, pictureOf };
};
