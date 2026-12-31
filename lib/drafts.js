'use strict';

// 23.12 (владелец, пункт 5): черновик нового объявления — на сервере, у аккаунта. Начали на iPhone — продолжили на сайте,
// и наоборот. Правка своего объявления черновика не создаёт. 27.12 (владелец): черновиков несколько — раздел «Черновики»
// в «Моих объявлениях»; у каждого видно, сколько заполнено и что осталось.
// Формат — как тело POST /api/listings, плюс шаг подачи (step 0–4) и фото/видео с адресами:
//   { category, subcategory, attrs, condition, price, priceUnit, negotiable, city, delivery, bargain, exchange,
//     description, photos: [{ file }], video: { file, duration } | null, variants, metro, district, vin, autoRenew, step }
// Сервер хранит его как есть (до 64 КБ), фото и видео — только по имени файла; адреса проставляет сам.
// После публикации черновик удаляется (POST /api/listings с draftId → drop). Живёт 30 дней с последней правки.
//
// Приложения до 2.3 знают один черновик и номер (id) не шлют: для них «черновик» — самый свежий.
const { SUB, SUBCATS } = require('./taxonomy');
const { CATEGORIES, LISTING_RULES: RULES } = require('./constants');
const titles = require('./titles');

const MAX_BYTES = 64 * 1024;
const MAX_DRAFTS = 20;
const TTL = 30 * 24 * 3600 * 1000;
const FILE = /^[\w.-]{1,120}$/;
const STEPS = 5; // раздел, фото, характеристики, цена и описание, проверка

module.exports = function drafts({ route, db, h }) {
  const { HttpError, readJson, rateLimit, requireUser, now, photoUrl } = h;

  db.exec(`CREATE TABLE IF NOT EXISTS my_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS my_drafts_user ON my_drafts(user_id, updated_at)');
  // До 1.139.0 черновик был один на аккаунт, в таблице drafts — переносим.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'drafts'").get()) {
    db.exec('INSERT INTO my_drafts (user_id, data, source, created_at, updated_at) SELECT user_id, data, source, updated_at, updated_at FROM drafts; DELETE FROM drafts');
  }

  // Только имена файлов — чужие адреса в черновик не попадают.
  const clean = (d) => {
    const photos = (Array.isArray(d.photos) ? d.photos : []).map((p) => String((p && p.file) || p || '')).filter((f) => FILE.test(f)).slice(0, 30);
    const v = d.video && FILE.test(String(d.video.file || '')) ? { file: String(d.video.file), duration: Number(d.video.duration) || 0 } : null;
    const step = Math.max(0, Math.min(4, parseInt(d.step, 10) || 0));
    return { ...d, photos: photos.map((file) => ({ file })), video: v, step };
  };
  const parse = (row) => { try { return JSON.parse(row.data); } catch { return null; } };
  const out = (row) => {
    const d = row && now() - row.updated_at <= TTL ? parse(row) : null;
    if (!d) return null;
    return {
      ...d,
      photos: (d.photos || []).map((p) => ({ file: p.file, url: photoUrl(p.file) })),
      video: d.video ? { ...d.video, url: photoUrl(d.video.file) } : null,
      id: row.id, updatedAt: row.updated_at, source: row.source
    };
  };

  // Что уже заполнено — по самим полям, а не по шагу: на сайте шаги можно пройти в любом порядке. Те же условия, что при отправке.
  const text = (v) => String(v || '').replace(/\s+/g, ' ').trim();
  const nameOf = (d) => text((titles.TITLE_SUBS.has(d.subcategory) && titles.autoTitle(d.subcategory, d.attrs || {})) || d.title).slice(0, 120);
  function progress(d) {
    const loose = !RULES.on || RULES.loose.includes(d.category);
    const sub = SUB[d.subcategory];
    const attrs = d.attrs || {};
    const vars = !!(d.variants && (d.variants.items || []).length); // цвета и размеры — в вариантах, не в характеристиках
    const done = [
      !!sub || (!!d.category && !(SUBCATS[d.category] || []).length),
      (d.photos || []).length >= (loose ? 1 : RULES.minPhotos),
      !!sub && nameOf(d).length >= 3 && sub.fields.every((f) => !f.req || (vars && ['size', 'color'].includes(f.key)) || (attrs[f.key] !== undefined && attrs[f.key] !== ''))
        && (loose || !RULES.condCats.includes(d.category) || !!d.condition),
      (text(d.price) !== '' || !!d.negotiable || vars) && text(d.city).length >= 2 && text(d.description).length >= (RULES.on ? RULES.minDesc : 1)
    ];
    const names = ['раздел', 'фото', 'характеристики', 'цена и описание'];
    return { filled: done.filter(Boolean).length, steps: STEPS, left: names.filter((_, i) => !done[i]) };
  }

  const LIST = 'SELECT * FROM my_drafts WHERE user_id = ? AND updated_at > ? ORDER BY updated_at DESC, id DESC';
  const mine = (userId) => db.prepare(LIST).all(userId, now() - TTL);
  const find = (userId, id) => (id ? db.prepare('SELECT * FROM my_drafts WHERE id = ? AND user_id = ?').get(id, userId) : mine(userId)[0]);
  const idOf = (v) => parseInt(v, 10) || 0;

  // Раздел «Черновики»: карточки, а не сами черновики. Название — из характеристик, нет — «Без названия» и раздел.
  route('GET', '/api/my/drafts', (ctx) => {
    const u = requireUser(ctx);
    const items = mine(u.id).map((row) => {
      const d = parse(row);
      if (!d) return null;
      const sub = SUB[d.subcategory];
      const cat = CATEGORIES.find((c) => c.id === d.category);
      const file = ((d.photos || [])[0] || {}).file;
      const up = file && db.prepare('SELECT file, thumb FROM uploads WHERE file = ? AND user_id = ?').get(file, u.id);
      const n = Number(d.price);
      return {
        id: row.id, title: nameOf(d), section: sub ? sub.name : cat ? cat.name : '', photo: up ? photoUrl(up.thumb || up.file) : null,
        price: text(d.price) !== '' && Number.isFinite(n) ? n : null, priceUnit: String(d.priceUnit || ''), negotiable: !!d.negotiable,
        step: d.step || 0, ...progress(d), updatedAt: row.updated_at, expiresAt: row.updated_at + TTL, source: row.source
      };
    }).filter(Boolean);
    return { items };
  });

  route('GET', '/api/my/draft', (ctx) => {
    const u = requireUser(ctx);
    return { draft: out(find(u.id, idOf(ctx.query.get('id')))) };
  });

  // id — какой черновик пишем; new — начать ещё один; ни того ни другого (приложения до 2.3) — самый свежий.
  route('PUT', '/api/my/draft', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`draft:${u.id}`, 600, 60 * 60 * 1000);
    const b = await readJson(ctx.req, MAX_BYTES + 16 * 1024);
    if (!b || typeof b.draft !== 'object' || Array.isArray(b.draft) || !b.draft) throw new HttpError(400, 'Нет черновика');
    const body = clean(b.draft);
    for (const k of ['id', 'updatedAt', 'source']) delete body[k];
    const data = JSON.stringify(body);
    if (Buffer.byteLength(data) > MAX_BYTES) throw new HttpError(413, 'Черновик слишком большой');
    const source = ['ios', 'android'].includes(b.source) ? b.source : 'web';
    const t = now();
    const row = b.new ? null : find(u.id, idOf(b.id));
    if (b.id && !row) throw new HttpError(404, 'Черновик удалён на другом устройстве');
    if (row) { db.prepare('UPDATE my_drafts SET data = ?, source = ?, updated_at = ? WHERE id = ?').run(data, source, t, row.id); return { ok: true, id: row.id, updatedAt: t }; }
    const id = Number(db.prepare('INSERT INTO my_drafts (user_id, data, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(u.id, data, source, t, t).lastInsertRowid);
    for (const old of mine(u.id).slice(MAX_DRAFTS)) db.prepare('DELETE FROM my_drafts WHERE id = ?').run(old.id); // больше 20 не копим — уходит самый старый
    return { ok: true, id, updatedAt: t };
  });

  // id 0 — объявление подали без черновика (удалять нечего); undefined — старое приложение: его черновик — самый свежий.
  const drop = (userId, id) => {
    const row = id === 0 ? null : find(userId, id);
    if (row) db.prepare('DELETE FROM my_drafts WHERE id = ?').run(row.id);
  };
  route('DELETE', '/api/my/draft', (ctx) => { drop(requireUser(ctx).id, idOf(ctx.query.get('id')) || undefined); return { ok: true }; });

  // Файл лежит в живом черновике — уборка брошенных загрузок его не трогает (lib/uploads.js, lib/video.js).
  const uses = (file) => !!db.prepare('SELECT 1 FROM my_drafts WHERE updated_at > ? AND instr(data, ?) > 0').get(now() - TTL, file);
  const cleanup = () => db.prepare('DELETE FROM my_drafts WHERE updated_at <= ?').run(now() - TTL);

  return { drop, uses, cleanup };
};
