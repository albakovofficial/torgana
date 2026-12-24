'use strict';
// 1.112.0: «Что нового» — новости Торганы в колокольчике, на капсуле «Торгана» (владелец 18.12: «Мои | Торгана»,
// картинки на всю ширину, новость без картинки — просто красивый текст). Новости пишет модератор (Модерация → Настройки →
// «Новости Торганы»); у человека — точка на капсуле, пока есть непрочитанные. Ни push, ни числа на иконке — новости не торопят.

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
  const add = db.prepare('INSERT INTO news (title, body, image, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
  for (const n of require('./news-feed')) {
    if (n.was) db.prepare('UPDATE news SET body = ?, updated_at = ? WHERE title = ? AND body = ?').run(n.body, now(), n.title, n.was);
    if (shipped.has(n.key)) continue;
    const at = Math.min(n.at, now());
    if (!db.prepare('SELECT 1 FROM news WHERE title = ?').get(n.title)) add.run(n.title, n.body, n.image, at, at);
    shipped.add(n.key);
    db.saveSetting('news-shipped', [...shipped]);
  }

  const imgUrl = (v) => (!v ? '' : v.startsWith('/assets/') ? v : h.photoUrl(v));
  const view = (r) => ({ id: r.id, title: r.title, body: r.body, image: imgUrl(r.image), at: r.created_at });
  const lastAt = () => (db.prepare('SELECT MAX(created_at) AS t FROM news').get().t || 0);
  // Есть ли непрочитанные новости — точка на капсуле «Торгана».
  const freshFor = (u) => (u ? db.prepare('SELECT COUNT(*) AS n FROM news WHERE created_at > ?').get(u.news_seen_at || 0).n : 0);

  route('GET', '/api/news', (ctx) => {
    const items = db.prepare('SELECT * FROM news ORDER BY created_at DESC, id DESC LIMIT 50').all().map(view);
    return { items, fresh: freshFor(ctx.user) };
  });
  route('POST', '/api/news/seen', (ctx) => {
    const u = requireUser(ctx);
    db.prepare('UPDATE users SET news_seen_at = ? WHERE id = ?').run(Math.max(now(), lastAt()), u.id);
    return { ok: true, fresh: 0 };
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
    return { title, body, image };
  };
  route('GET', '/api/admin/news', (ctx) => {
    requireAdmin(ctx);
    return { items: db.prepare('SELECT * FROM news ORDER BY created_at DESC, id DESC').all().map(view) };
  });
  route('POST', '/api/admin/news', async (ctx) => {
    const me = requireAdmin(ctx);
    const v = clean(await readJson(ctx.req));
    const t = now();
    const id = Number(db.prepare('INSERT INTO news (title, body, image, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(v.title, v.body, v.image, t, t).lastInsertRowid);
    audit(me, 'news-add', {}, { title: v.title });
    return view(db.prepare('SELECT * FROM news WHERE id = ?').get(id));
  });
  route('PUT', '/api/admin/news/:id', async (ctx) => {
    const me = requireAdmin(ctx);
    const id = parseInt(ctx.params.id, 10);
    if (!db.prepare('SELECT 1 FROM news WHERE id = ?').get(id)) throw new HttpError(404, 'Новость не найдена');
    const v = clean(await readJson(ctx.req));
    db.prepare('UPDATE news SET title = ?, body = ?, image = ?, updated_at = ? WHERE id = ?').run(v.title, v.body, v.image, now(), id);
    audit(me, 'news-edit', {}, { title: v.title });
    return view(db.prepare('SELECT * FROM news WHERE id = ?').get(id));
  });
  route('DELETE', '/api/admin/news/:id', (ctx) => {
    const me = requireAdmin(ctx);
    const r = db.prepare('SELECT * FROM news WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!r) throw new HttpError(404, 'Новость не найдена');
    db.prepare('DELETE FROM news WHERE id = ?').run(r.id);
    audit(me, 'news-delete', {}, { title: r.title });
    return { ok: true };
  });

  return { freshFor };
};
