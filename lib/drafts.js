'use strict';

// 23.12 (владелец, пункт 5): черновик нового объявления — на сервере, у аккаунта. Начали на iPhone — продолжили на сайте,
// и наоборот. Один черновик на аккаунт (новое объявление; правка своего объявления черновика не создаёт).
// Формат — как тело POST /api/listings, плюс шаг подачи (step 0–4) и фото/видео с адресами:
//   { category, subcategory, attrs, condition, price, priceUnit, negotiable, city, delivery, bargain, exchange,
//     description, photos: [{ file }], video: { file, duration } | null, variants, metro, district, vin, step }
// Сервер хранит его как есть (до 64 КБ), фото и видео — только по имени файла; адреса проставляет сам.
// После публикации объявления черновик удаляется (POST /api/listings → drop). Черновик старше 30 дней — не отдаётся.
const MAX_BYTES = 64 * 1024;
const TTL = 30 * 24 * 3600 * 1000;
const FILE = /^[\w.-]{1,120}$/;

module.exports = function drafts({ route, db, h }) {
  const { HttpError, readJson, rateLimit, requireUser, now, photoUrl } = h;

  db.exec(`CREATE TABLE IF NOT EXISTS drafts (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL
  )`);

  // Только имена файлов — чужие адреса в черновик не попадают.
  const clean = (d) => {
    const photos = (Array.isArray(d.photos) ? d.photos : []).map((p) => String((p && p.file) || p || '')).filter((f) => FILE.test(f)).slice(0, 30);
    const v = d.video && FILE.test(String(d.video.file || '')) ? { file: String(d.video.file), duration: Number(d.video.duration) || 0 } : null;
    const step = Math.max(0, Math.min(4, parseInt(d.step, 10) || 0));
    return { ...d, photos: photos.map((file) => ({ file })), video: v, step };
  };
  const out = (row) => {
    if (!row || now() - row.updated_at > TTL) return null;
    let d; try { d = JSON.parse(row.data); } catch { return null; }
    return {
      ...d,
      photos: (d.photos || []).map((p) => ({ file: p.file, url: photoUrl(p.file) })),
      video: d.video ? { ...d.video, url: photoUrl(d.video.file) } : null,
      updatedAt: row.updated_at, source: row.source
    };
  };

  route('GET', '/api/my/draft', (ctx) => {
    const u = requireUser(ctx);
    return { draft: out(db.prepare('SELECT * FROM drafts WHERE user_id = ?').get(u.id)) };
  });

  route('PUT', '/api/my/draft', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`draft:${u.id}`, 600, 60 * 60 * 1000);
    const b = await readJson(ctx.req, MAX_BYTES + 16 * 1024);
    if (!b || typeof b.draft !== 'object' || Array.isArray(b.draft) || !b.draft) throw new HttpError(400, 'Нет черновика');
    const data = JSON.stringify(clean(b.draft));
    if (Buffer.byteLength(data) > MAX_BYTES) throw new HttpError(413, 'Черновик слишком большой');
    const source = b.source === 'ios' ? 'ios' : 'web';
    db.prepare(`INSERT INTO drafts (user_id, data, source, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, source = excluded.source, updated_at = excluded.updated_at`).run(u.id, data, source, now());
    return { ok: true, updatedAt: now() };
  });

  const drop = (userId) => db.prepare('DELETE FROM drafts WHERE user_id = ?').run(userId);
  route('DELETE', '/api/my/draft', (ctx) => { drop(requireUser(ctx).id); return { ok: true }; });

  return { drop };
};
