'use strict';
// Поиск на пульте модерации: одна строка — люди (имя, почта, телефон, №), объявления (название, №) и вопросы в поддержку (№ от 1001).
module.exports = function adminSearch({ route, db, h }) {
  const { requireAdmin, str, photoUrl } = h;
  const esc = (s) => `%${s.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  route('GET', '/api/admin/search', (ctx) => {
    requireAdmin(ctx);
    const q = str(ctx.query.get('q') || '', 80).toLowerCase().replace(/ё/g, 'е').replace(/^№\s*/, '');
    if (q.length < 2 && !/^\d$/.test(q)) return { users: [], listings: [], threads: [] };
    const id = /^\d{1,9}$/.test(q) ? Number(q) : 0;
    // Телефон ищем по цифрам: «8 900…», «+7 900…» и «900…» — один и тот же.
    const digits = q.replace(/\D/g, '').replace(/^[78](?=\d{10}$)/, ''); const phone = digits.length >= 5 && /^[\d\s()+-]+$/.test(q) ? `%${digits}%` : '';
    const users = db.prepare(`SELECT id, name, avatar, email, is_blocked, (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status = 'active') AS active FROM users u
      WHERE u.deleted_at IS NULL AND u.is_demo = 0 AND (u.id = ? OR lower_ru(u.name) LIKE ? ESCAPE '\\' OR lower_ru(u.email) LIKE ? ESCAPE '\\' OR (? != '' AND replace(replace(replace(replace(u.phone, ' ', ''), '-', ''), '(', ''), ')', '') LIKE ?))
      ORDER BY u.id = ? DESC, u.id DESC LIMIT 5`).all(id, esc(q), esc(q), phone, phone, id);
    const listings = db.prepare(`SELECT l.id, l.title, l.price, l.price_unit, l.status, l.reject_final, u.name AS seller, (SELECT file FROM uploads p WHERE p.listing_id = l.id ORDER BY p.position LIMIT 1) AS photo
      FROM listings l JOIN users u ON u.id = l.user_id WHERE l.is_demo = 0 AND (l.id = ? OR (l.status != 'deleted' AND lower_ru(l.title) LIKE ? ESCAPE '\\')) ORDER BY l.id = ? DESC, l.status = 'active' DESC, l.id DESC LIMIT 5`).all(id, esc(q), id);
    const threads = id > 1000 ? db.prepare('SELECT t.id, COALESCE(u.name, t.name) AS name FROM support_threads t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = ?').all(id - 1000) : [];
    return {
      users: users.map((u) => ({ id: u.id, name: u.name, avatar: photoUrl(u.avatar), email: u.email, blocked: !!u.is_blocked, active: u.active })),
      listings: listings.map((l) => ({ id: l.id, title: l.title, price: l.price, priceUnit: l.price_unit, status: l.status, rejectFinal: !!l.reject_final, seller: l.seller, photo: l.photo ? photoUrl(l.photo) : '' })),
      threads: threads.map((t) => ({ id: t.id, no: t.id + 1000, name: t.name }))
    };
  });
};
