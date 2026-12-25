'use strict';
// 1.67.0: примеры объявлений — 25 продавцов и 50 объявлений с объёмными фото (demo/data.json, demo/photos).
// Решение владельца 5 декабря: видны всем с пометкой «Пример», написать продавцу нельзя, в поисковики не попадают
// (lib/seo.js, lib/indexnow.js), в сводку и «Итоги дня» не входят, письма на их адреса (.invalid) не уходят.
// Модерация → Настройки → «Примеры объявлений»: добавить все разом или удалить все разом (с фото и продавцами).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spread } = require('./demo-places');

module.exports = function demo({ route, db, h, listings, uploads, dir: DEMO_DIR, auto = false }) {
  const { HttpError, requireAdmin, readJson, now } = h;
  const DAY = 24 * 3600 * 1000;
  const data = () => JSON.parse(fs.readFileSync(path.join(DEMO_DIR, 'data.json'), 'utf8'));
  const counts = () => ({
    sellers: db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_demo = 1').get().n,
    listings: db.prepare('SELECT COUNT(*) AS n FROM listings WHERE is_demo = 1 AND status != \'deleted\'').get().n
  });

  // Все разом, в одной транзакции: если что-то не так — не остаётся половины примеров.
  function add() {
    if (counts().sellers) throw new HttpError(400, 'Примеры уже добавлены — сначала удалите их');
    const { sellers, listings: items } = data();
    const t = now();
    const made = { sellers: 0, listings: 0 };
    const written = [];
    db.exec('BEGIN');
    try {
      const ids = sellers.map((s, i) => {
        // Войти в такой профиль нельзя: пароля нет, адрес — .invalid (письма на него не уходят).
        const info = db.prepare(`INSERT INTO users (email, name, password_hash, is_admin, email_verified, is_demo, created_at, consent_at)
          VALUES (?, ?, ?, 0, 1, 1, ?, ?)`).run(`demo-${i + 1}-${crypto.randomBytes(3).toString('hex')}@primer.torgana.invalid`, s.name, `!demo:${crypto.randomBytes(16).toString('hex')}`, t - s.days * DAY, t - s.days * DAY);
        made.sellers += 1;
        return Number(info.lastInsertRowid);
      });
      items.forEach((it, i) => {
        const uid = ids[it.seller - 1];
        const u = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
        const photos = it.photos.map((f) => {
          const file = uploads.saveImage(uid, fs.readFileSync(path.join(DEMO_DIR, 'photos', `${f}.jpg`)), '', fs.readFileSync(path.join(DEMO_DIR, 'photos', `${f}-t.jpg`)));
          written.push(db.prepare('SELECT file, thumb FROM uploads WHERE file = ?').get(file));
          return file;
        });
        const v = listings.validateListing({ ...it, city: sellers[it.seller - 1].city, photos });
        // Разместили в последние две недели — лента выглядит живой, а не «всё за одну минуту».
        listings.createListing(u, v, { at: t - Math.round((((i * 17) % items.length) / items.length) * 14 * DAY) - (i % 7) * 3600 * 1000, views: it.views }); // 17 и 50 взаимно просты — продавцы в ленте вперемешку
        made.listings += 1;
      });
      spread(db);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      uploads.removeUploadFiles(written); // файлы фото, записанные до ошибки: строк в базе уже нет — убираем с диска
      throw e;
    }
    return made;
  }

  // Удалить все примеры: файлы фото с диска, затем продавцов — их объявления, фото, избранное и переписки уходят вместе с ними.
  function remove() {
    const files = db.prepare('SELECT p.file, p.thumb FROM uploads p JOIN users u ON u.id = p.user_id WHERE u.is_demo = 1').all();
    const n = counts();
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM conversations WHERE listing_id IN (SELECT id FROM listings WHERE is_demo = 1)').run();
      db.prepare('DELETE FROM listings WHERE is_demo = 1').run();
      db.prepare('DELETE FROM users WHERE is_demo = 1').run();
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    uploads.removeUploadFiles(files);
    return n;
  }

  route('GET', '/api/admin/demo', (ctx) => { requireAdmin(ctx); const { sellers, listings: items } = data(); return { ...counts(), available: { sellers: sellers.length, listings: items.length } }; });
  route('POST', '/api/admin/demo', async (ctx) => {
    const a = requireAdmin(ctx);
    const { action } = await readJson(ctx.req);
    if (action === 'add') { const r = add(); h.audit(a, 'demo-add', {}, r); return { ok: true, ...r }; }
    if (action === 'remove') { const r = remove(); h.audit(a, 'demo-remove', {}, r); return { ok: true, ...r }; }
    throw new HttpError(400, 'Неизвестное действие');
  });

  // Владелец 5 декабря: «на Торгане выложи» — на боевом сайте примеры появляются сами при первом запуске 1.67.0.
  // Один раз: если их потом удалить в Модерации, сами больше не вернутся.
  if (auto && !db.setting('demo_auto')) {
    db.saveSetting('demo_auto', now());
    try { if (!counts().sellers) console.log('Примеры объявлений:', JSON.stringify(add())); } catch (e) { console.error('Примеры объявлений:', e.message); }
  }

  spread(db); // примеры, добавленные раньше, — тоже по улицам, а не в одной точке

  return { counts };
};
