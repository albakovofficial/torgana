'use strict';
// 1.108.0: витрина магазина — только после проверки модератором (решение владельца 17.12): описание, сайт, адрес,
// часы, доставка и обложка сначала попадают в черновик (shop_draft) со статусом «на проверке»; покупатели видят прежнюю,
// одобренную витрину. Модератор одобряет — черновик становится витриной; отклоняет — с причиной, продавец исправляет.
// Только убрать что-то (очистить поле, снять обложку) можно сразу — это не может навредить покупателям.
// Официальный аккаунт Торганы (его ведут модераторы) — без проверки.
const { REASON_MAX } = require('./constants');
const FIELDS = { about: 'shop_about', hours: 'shop_hours', address: 'shop_address', site: 'shop_site', delivery: 'shop_delivery', cover: 'shop_cover' };
const LABELS = { about: 'Описание', hours: 'Часы работы', address: 'Адрес', site: 'Сайт', delivery: 'Доставка', cover: 'Обложка' };

module.exports = function shopReview({ route, db, h, mailer }) {
  const { HttpError, readJson, requireAdmin, str, now, photoUrl } = h;
  const live = (u) => Object.fromEntries(Object.entries(FIELDS).map(([k, c]) => [k, u[c] || '']));
  const draftOf = (u) => { try { const d = JSON.parse(u.shop_draft || 'null'); return d && typeof d === 'object' ? d : null; } catch { return null; } };

  /** Продавец сохранил витрину: что можно — сразу, остальное — на проверку. Возвращает статус проверки. */
  function submit(u, next, { trusted = false } = {}) {
    const cur = live(u);
    const changed = Object.keys(FIELDS).filter((k) => (next[k] || '') !== cur[k]);
    const apply = (keys) => { if (keys.includes('cover') && next.cover) h.style.ownCover(u.id); if (keys.length) db.prepare(`UPDATE users SET ${keys.map((k) => `${FIELDS[k]} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => next[k] || ''), u.id); };
    if (trusted || !changed.length || changed.every((k) => !next[k])) {
      apply(changed);
      // всё как на витрине (или только убрали) — черновик больше не нужен
      db.prepare('UPDATE users SET shop_draft = NULL, shop_check = \'\', shop_note = \'\' WHERE id = ?').run(u.id);
    } else {
      db.prepare('UPDATE users SET shop_draft = ?, shop_check = \'pending\', shop_note = \'\', shop_draft_at = ? WHERE id = ?').run(JSON.stringify(next), now(), u.id);
      h.alerts.notifyAdmins('adm-shop', { магазин: u.biz_status === 'verified' && u.biz_name ? u.biz_name : u.name, что: changed.map((k) => LABELS[k].toLowerCase()).join(', ') }, { url: `/admin/u/${u.id}` }, u.id);
    }
    return reviewOf(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id));
  }

  /** Для продавца и модератора: статус, причина, черновик (что увидят после одобрения). */
  function reviewOf(u) {
    const d = draftOf(u);
    if (!u.shop_check || !d) return null;
    return { status: u.shop_check, note: u.shop_note || '', at: u.shop_draft_at, draft: { ...d, cover: photoUrl(d.cover) }, file: d.cover || '' };
  }
  /** Что изменится: для карточки модератора — было и стало по каждому полю. */
  function diffOf(u) {
    const d = draftOf(u); if (!d) return [];
    const cur = live(u);
    return Object.keys(FIELDS).filter((k) => (d[k] || '') !== cur[k]).map((k) => ({ key: k, label: LABELS[k], was: k === 'cover' ? photoUrl(cur[k]) : cur[k], now: k === 'cover' ? photoUrl(d[k]) : d[k] || '' }));
  }

  route('POST', '/api/admin/users/:id/shop/review', async (ctx) => {
    const admin = requireAdmin(ctx);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!u || u.shop_check !== 'pending' || !draftOf(u)) throw new HttpError(404, 'Витрины на проверке нет');
    const b = await readJson(ctx.req);
    const ok = b.decision === 'approve';
    const reason = str(b.reason, REASON_MAX);
    if (!ok && reason.length < 5) throw new HttpError(400, 'Напишите, что не так — увидит продавец');
    const diff = diffOf(u);
    if (ok) {
      const d = draftOf(u);
      db.prepare(`UPDATE users SET ${Object.values(FIELDS).map((c) => `${c} = ?`).join(', ')}, shop_draft = NULL, shop_check = '', shop_note = '' WHERE id = ?`)
        .run(...Object.keys(FIELDS).map((k) => d[k] || ''), u.id);
      if (d.cover && diff.some((x) => x.key === 'cover')) h.style.ownCover(u.id);
    } else {
      db.prepare('UPDATE users SET shop_check = \'rejected\', shop_note = ? WHERE id = ?').run(reason, u.id);
    }
    h.audit(admin, ok ? 'shop-approved' : 'shop-rejected', { userId: u.id }, { reason, fields: diff.map((x) => x.key) });
    h.alerts.notify(u.id, ok ? 'shop-ok' : 'shop-no', { причина: reason }, { url: '/profile/business/shop', tag: 'shop', icon: 'store', tone: ok ? 'ok' : 'bad' });
    if (!ok && mailer && mailer.notifyBilling) mailer.notifyBilling(u.id, 'shop-rejected', { reason });
    return { ok: true };
  });

  const pendingCount = () => db.prepare('SELECT COUNT(*) AS n FROM users WHERE shop_check = \'pending\'').get().n;
  return { submit, reviewOf, diffOf, pendingCount, FIELDS, LABELS };
};
