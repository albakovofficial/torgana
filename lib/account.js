'use strict';

// Удаление аккаунта (1.39.0; порядок «как в Инстаграме» — владелец, 28.12, 1.142.0).
// Человек сам («Настройки → Аккаунт»):
// - скрыть на время: профиль и объявления не видны, вход завершается везде. Вошёл и нажал «Вернуть профиль» — всё как было;
// - удалить: скрывается сразу, а стирается через 30 дней (delete_at, tick). До этого дня можно войти и отменить.
// Модератор (карточка в «Людях»): удалить и вернуть можно когда угодно, срока нет. Данные остаются — модератор видит всё
// с пометкой «Удалён модератором»; сам человек такой аккаунт не вернёт, только через поддержку.
// Стереть навсегда (erase — по сроку или модератором): имя, почта, телефон, фото, вход через сервисы, данные бизнеса и витрины,
// объявления с фото, избранное, подписки, устройства и сессии. Обезличенная запись остаётся, чтобы не пропали платежи
// (возвраты, учёт) и переписка собеседников — у них будет «Удалённый пользователь».
// off_by: self | moderator; off_reason — причина (модератора — её видит человек); listings.off_status — каким объявление было до скрытия.
const { REASON_MAX } = require('./constants');
const crypto = require('node:crypto');

const KEEP = 30 * 24 * 3600 * 1000;
// Почему уходят — выбирает человек; список один для сайта и приложения (/api/config).
const REASONS = ['Больше не продаю и не покупаю', 'Мало покупателей', 'Завожу другой аккаунт', 'Много уведомлений и писем', 'Беспокоюсь о своих данных', 'Другая причина'];

module.exports = function account({ route, db, h, removeListing, auth, mailer }) {
  const { HttpError, readJson, rateLimit, requireAdmin, str, now, OWNER_EMAIL } = h;
  const addColumn = (table, col, def) => { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); };
  addColumn('users', 'deactivated_at', 'INTEGER');
  addColumn('users', 'deleted_at', 'INTEGER');
  addColumn('users', 'delete_at', 'INTEGER');
  addColumn('users', 'off_reason', 'TEXT NOT NULL DEFAULT \'\'');
  addColumn('listings', 'off_status', 'TEXT NOT NULL DEFAULT \'\'');
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'off_by')) {
    db.exec('ALTER TABLE users ADD COLUMN off_by TEXT NOT NULL DEFAULT \'\'');
    // Кто удалил раньше — по журналу модерации.
    db.exec(`UPDATE users SET off_by = CASE WHEN EXISTS (SELECT 1 FROM admin_log a WHERE a.user_id = users.id AND a.action IN ('user-deactivated', 'user-erased')
      AND a.created_at >= COALESCE(users.deleted_at, users.deactivated_at) - 60000) THEN 'moderator' ELSE 'self' END WHERE deactivated_at IS NOT NULL OR deleted_at IS NOT NULL`);
  }
  const has = (t) => !!db.prepare('SELECT 1 FROM sqlite_master WHERE type = \'table\' AND name = ?').get(t);
  const userRow = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

  /** Скрыть профиль и объявления и выйти везде. deleteAt — когда стереть (0 — не стирать). */
  function hide(u, { by, reason = '', deleteAt = 0 }) {
    const t = now();
    db.prepare('UPDATE listings SET off_status = status, status = \'archived\', updated_at = ? WHERE user_id = ? AND status IN (\'active\', \'scheduled\', \'pending\', \'rejected\')').run(t, u.id);
    db.prepare('UPDATE users SET deactivated_at = ?, off_by = ?, off_reason = ?, delete_at = ? WHERE id = ?').run(t, by, reason, deleteAt || null, u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  }
  /** Вернуть всё как было: профиль виден, объявления — в том же состоянии (просроченные тут же обработает listingTick). */
  function restore(u) {
    const back = db.prepare('UPDATE listings SET status = off_status, updated_at = ? WHERE user_id = ? AND off_status != \'\' AND status = \'archived\'').run(now(), u.id).changes;
    db.prepare('UPDATE listings SET off_status = \'\' WHERE user_id = ? AND off_status != \'\'').run(u.id);
    db.prepare('UPDATE users SET deactivated_at = NULL, off_by = \'\', off_reason = \'\', delete_at = NULL WHERE id = ?').run(u.id);
    return Number(back);
  }
  function erase(u, by) {
    const t = now();
    // Объявления пропадают с сайта, фото и описание стираются; название и цена остаются в переписках собеседников (1.42.0).
    for (const { id } of db.prepare('SELECT id FROM listings WHERE user_id = ?').all(u.id)) removeListing(id, { wipe: true });
    if (u.avatar) h.setAvatar(u.id, ''); // удаляет и файл фото
    h.works.dropAll(u.id); // 1.147.0: портфолио — фото и видео
    h.serviceDocs.drop(u.id); // 1.144.0: лицензии и их сканы
    if (h.trust) h.trust.clearTm(u.id); // 1.45.0: документы для галочки бренда — файлы и записи
    const wipe = [['sessions', 'user_id'], ['favorites', 'user_id'], ['follows', 'user_id'], ['follows', 'seller_id'], ['user_alerts', 'user_id'],
      ['apns_tokens', 'user_id'], ['oauth_accounts', 'user_id'], ['admin_devices', 'user_id'], ['notices', 'user_id']];
    for (const [table, col] of wipe) if (has(table)) db.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).run(u.id);
    const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    const clear = ['phone', 'avatar', 'biz_kind', 'biz_name', 'biz_inn', 'biz_ogrn', 'biz_note', 'shop_about', 'shop_cover', 'shop_hours', 'shop_address', 'shop_site', 'src', 'src_campaign', 'block_reason', 'tm_status', 'tm_number', 'tm_name', 'tm_note', 'tm_code', 'shop_draft', 'shop_check', 'shop_note', 'cv_email', 'cv_domain', 'cv_whois_org']
      .filter((c) => cols.includes(c));
    db.prepare(`UPDATE users SET name = 'Удалённый пользователь', email = ?, password_hash = ?, email_verified = 0, is_admin = 0, deactivated_at = NULL, delete_at = NULL, off_by = ?, off_reason = '', deleted_at = ?
      ${clear.map((c) => `, ${c} = ''`).join('')}${cols.includes('biz_status') ? ', biz_status = \'\'' : ''}${cols.includes('plan_until') ? ', plan_until = 0' : ''}
      WHERE id = ?`).run(`deleted-${u.id}-${crypto.randomBytes(4).toString('hex')}@deleted.torgana`, crypto.randomBytes(32).toString('hex'), by, t, u.id);
  }

  /** 30 дней прошли — стереть. Заблокированных не трогаем: сначала разбор жалоб. */
  function tick() {
    for (const u of db.prepare('SELECT * FROM users WHERE delete_at <= ? AND deleted_at IS NULL AND is_blocked = 0').all(now())) erase(u, 'self');
  }
  const run = (ms = 10 * 60 * 1000) => { setInterval(() => { try { tick(); } catch (e) { console.error('account:', e.message); } }, ms).unref(); };
  /** Что показать самому человеку и модератору: кто удалил, почему и когда сотрём. */
  const offOf = (u) => (u.deactivated_at || u.deleted_at ? { by: u.off_by || 'self', reason: u.off_reason || '', deleteAt: u.delete_at || null } : null);

  // ---------- сам пользователь ----------
  // 1.111.0 (аудит): заблокированный не может удалить или вернуть аккаунт — иначе стёр бы следы до разбора жалоб
  const self = (ctx) => {
    const u = ctx.user;
    if (!u) throw new HttpError(401, 'Нужно войти в аккаунт');
    if (u.is_blocked) throw new HttpError(403, 'Аккаунт заблокирован. Напишите в поддержку.');
    if (u.deactivated_at && u.off_by === 'moderator') throw new HttpError(403, 'Аккаунт удалён модератором. Напишите в поддержку — разберёмся.');
    return u;
  };
  const leaving = (ctx) => { const u = self(ctx); if (u.is_admin && u.email === OWNER_EMAIL) throw new HttpError(400, 'Аккаунт владельца площадки удалить нельзя'); return u; };
  route('POST', '/api/me/deactivate', (ctx) => {
    const u = leaving(ctx);
    if (!u.deactivated_at) hide(u, { by: 'self' });
    ctx.setCookie(auth.clearCookie(h.secureCookies));
    return { ok: true };
  });
  route('POST', '/api/me/restore', (ctx) => ({ ok: true, listings: restore(self(ctx)) }));
  // Подтверждение: пароль (сайт и приложение с 2.4) или слово УДАЛИТЬ — вход через Apple без пароля и старые версии.
  route('POST', '/api/me/erase', async (ctx) => {
    const u = leaving(ctx);
    const b = await readJson(ctx.req);
    if (b.password !== undefined) {
      rateLimit(`erase:${u.id}`, 10, 60 * 60 * 1000);
      if (!auth.verifyPassword(String(b.password || ''), userRow(u.id).password_hash)) throw new HttpError(400, 'Неверный пароль');
    } else if (str(b.confirm, 20).toUpperCase() !== 'УДАЛИТЬ') throw new HttpError(400, 'Напишите слово УДАЛИТЬ, чтобы подтвердить');
    const deleteAt = u.delete_at || now() + KEEP;
    if (!u.delete_at) {
      hide(u, { by: 'self', reason: REASONS.includes(b.reason) ? b.reason : '', deleteAt });
      mailer.notifyAccount(u.id, 'delete-planned', '', deleteAt);
    }
    ctx.setCookie(auth.clearCookie(h.secureCookies));
    return { ok: true, deleteAt };
  });

  // ---------- модератор ----------
  const target = (ctx, admin) => {
    const u = userRow(parseInt(ctx.params.id, 10));
    if (!u || u.deleted_at) throw new HttpError(404, 'Пользователь не найден');
    if (u.is_admin) throw new HttpError(400, 'Модератора удалить нельзя — сначала снимите права модератора');
    if (u.id === admin.id) throw new HttpError(400, 'Себя — в своих настройках');
    return u;
  };
  route('POST', '/api/admin/users/:id/deactivate', async (ctx) => {
    const admin = requireAdmin(ctx);
    const u = target(ctx, admin);
    const reason = str((await readJson(ctx.req)).reason, REASON_MAX);
    if (u.delete_at) throw new HttpError(400, 'Человек уже удаляет аккаунт сам — профиль и так скрыт');
    if (u.deactivated_at && u.off_by === 'moderator') throw new HttpError(400, 'Аккаунт уже удалён модератором');
    hide(u, { by: 'moderator', reason });
    mailer.notifyAccount(u.id, 'mod-deleted', reason);
    h.audit(admin, 'user-deactivated', { userId: u.id }, { reason });
    return { ok: true };
  });
  route('POST', '/api/admin/users/:id/restore', (ctx) => {
    const admin = requireAdmin(ctx);
    const u = target(ctx, admin);
    if (!u.deactivated_at) return { ok: true, listings: 0 };
    const back = restore(u);
    h.audit(admin, 'user-restored', { userId: u.id }, {});
    mailer.notifyAccount(u.id, 'mod-restored');
    return { ok: true, listings: back };
  });
  route('POST', '/api/admin/users/:id/erase', async (ctx) => {
    const admin = requireAdmin(ctx);
    const u = target(ctx, admin);
    const b = await readJson(ctx.req);
    if (str(b.confirm, 20).toUpperCase() !== 'УДАЛИТЬ') throw new HttpError(400, 'Напишите слово УДАЛИТЬ, чтобы подтвердить');
    const name = u.name;
    erase(u, 'moderator');
    h.audit(admin, 'user-erased', { userId: u.id }, { reason: str(b.reason, REASON_MAX), name });
    return { ok: true };
  });

  return { offOf, run, REASONS };
};
