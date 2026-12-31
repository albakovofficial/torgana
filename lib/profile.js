'use strict';
const { isReservedName, RESERVED_TEXT } = require('./names');
// Мой профиль (имя, город, телефон, фото, уведомления), значки продавца, публичная страница продавца с витриной.
const auth = require('./auth');
const { CATEGORIES } = require('./constants');

module.exports = function profile({ route, db, h, cards, secureCookies: SECURE_COOKIES }) {
  const { HttpError, requireUser, readJson, str, taxonomy, photoUrl, setAvatar, OWNER_EMAIL } = h;
  const { CARD_SELECT, cardFromRow } = cards;

  // Значки продавца: доверие (lib/h.trust.js) и «Магазин» при оплаченном тарифе.
  // 1.50.0: official — галочка «Официальный аккаунт Торганы» у имени (аккаунт владельца); значка «Магазин» у него нет.
  const badgesOf = (u) => ({ ...h.trust.badgesOf(u), shop: !!h.business.planOf(u) && !h.business.isOfficial(u), official: h.business.isOfficial(u) });

  // Переключатели уведомлений: поле API → колонка users (письма и push по видам).
  const NOTIFY_FIELDS = {
    notifyMessages: 'notify_messages', notifyModeration: 'notify_moderation', notifyDigest: 'notify_digest',
    ...Object.fromEntries(require('./push-texts').USER_GROUPS.map(([, , , col, field]) => [field, col]))
  };

  function publicUser(u) {
    return u ? {
      id: u.id, name: u.name, email: u.email, phone: u.phone, avatar: photoUrl(u.avatar), isAdmin: !!u.is_admin, isOwner: !!u.is_admin && u.email === OWNER_EMAIL,
      emailVerified: !!u.email_verified, ...Object.fromEntries(Object.entries(NOTIFY_FIELDS).map(([k, col]) => [k, !!u[col]])),
      rep: h.trades ? h.trades.briefOf(u.id) : null, sales: h.sales ? h.sales.of(u.id) : null, badges: badgesOf(u), business: h.trust.bizOf(u), status: h.sellerStatus.publicOf(u), trademark: h.trust.tmOf(u), phoneVia: '', oauth: h.oauth.linkedOf(u.id),
      plan: h.business.planOf(u), shop: h.business.shopOf(u), deactivatedAt: u.deactivated_at || null, off: h.account.offOf(u), // 1.142.0: кто удалил и когда сотрём
     
      askConsent: !u.consent_ed && !u.is_demo, // 1.156.0: согласие дано по тексту до 30.12.2026, где Apple не названа, — попросим принять новое
      joinedAt: u.created_at, style: h.style ? h.style.of(u.id) : null, followers: h.deals ? h.deals.followers(u.id) : 0 // 1.100.0: «На Торгане с …» и «подписчиков» в своей карточке
    } : null;
  }

  route('GET', '/api/me', (ctx) => {
    h.signIn.adopt(ctx); // 1.160.0: вошли раньше — устройство своё
    h.audience.seen(ctx); // посещаемость: первый за сутки запрос человека — заход
    if (ctx.user) { const e = auth.renewSession(db, ctx.token, ctx.user.expires_at); if (e) ctx.setCookie(auth.sessionCookie(ctx.token, e, SECURE_COOKIES)); }
    const unread = ctx.user ? h.unreadCount(ctx.user.id) + h.support.unreadFor(ctx.user.id) : 0;
    const popup = h.news.popupFor(ctx); // 1.158.0: до подсчёта колокольчика — прежнему приложению окно приходит туда
    const news = h.news.pending(ctx.user, popup ? popup.id : 0); // входит в notices, но не в badge — число на значке приложения прежнее
    return { user: publicUser(ctx.user), popup, unread, fresh: ctx.user ? h.alerts.freshCounts(ctx.user.id) : null, notices: ctx.user ? h.alerts.unreadNotices(ctx.user.id) + news : 0, news, badge: ctx.user ? h.badgeOf(ctx.user.id) : 0 };
  });

  route('PATCH', '/api/me', async (ctx) => {
    const u = requireUser(ctx);
    const body = await readJson(ctx.req);
    const name = body.name !== undefined ? str(body.name, 60) : u.name;
    const phone = body.phone !== undefined ? str(body.phone, 30) : u.phone;
    const flag = (v, cur) => (v === undefined ? cur : v ? 1 : 0);
    if (name.length < 2) throw new HttpError(400, 'Укажите имя');
    if (name !== u.name && !u.is_admin && isReservedName(name)) throw new HttpError(400, RESERVED_TEXT); // 1.75.0: не выдавать себя за Торгану
    // avatar: имя файла из /api/uploads — новое фото; '' — убрать фото.
    let avatar = null;
    if (body.avatar !== undefined) {
      avatar = String(body.avatar || '');
      if (avatar && avatar !== u.avatar) {
        const row = db.prepare('SELECT listing_id FROM uploads WHERE file = ? AND user_id = ?').get(avatar, u.id);
        if (!row || row.listing_id !== null) throw new HttpError(400, 'Сначала загрузите фото');
      }
    }
    const cols = Object.entries(NOTIFY_FIELDS);
    // Другой номер — уже не подтверждённый (подтверждался входом через Яндекс ID или VK ID; с 1.79.0 этого входа нет).
    const phoneVerified = phone.replace(/\D/g, '') === String(u.phone || '').replace(/\D/g, '') ? u.phone_verified : 0;
    db.prepare(`UPDATE users SET name = ?, phone = ?, phone_verified = ?, ${cols.map(([, c]) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(name, phone, phoneVerified, ...cols.map(([k, c]) => flag(body[k], u[c])), u.id);
    if (name !== u.name) h.sellerStatus.renamed(u.id); // 1.146.0: имя самозанятого сверяли со справкой
    if (avatar !== null) setAvatar(u.id, avatar);
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) };
  });

  route('GET', '/api/users/:id', (ctx) => {
    const id = parseInt(ctx.params.id, 10);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    // 28.12 (владелец): удалённый профиль модератор видит как обычно — с пометкой, кто удалил; остальным его нет.
    const off = u && ctx.user && ctx.user.is_admin && !u.deleted_at ? h.account.offOf(u) : null;
    if (!u || u.is_blocked || (u.deactivated_at && !off) || u.deleted_at) throw new HttpError(404, 'Пользователь не найден');
    const uid = ctx.user ? ctx.user.id : 0;
    // 1.49.0: объявления продавца страница грузит через /api/listings?user=… (поиск, разделы и сортировка витрины);
    // здесь — счётчики, разделы с числом объявлений и закреплённые магазином (тариф «Магазин Про»).
    const activeCount = db.prepare('SELECT COUNT(*) AS n FROM listings WHERE user_id = ? AND status = \'active\'').get(id).n;
    const sales = h.sales.of(id); // продано на Торгане (lib/sales.js); soldCount — то же число для прежних версий приложения
    const shop = h.business.shopOf(u);
    const pinned = shop && shop.pins.length ? db.prepare(`${CARD_SELECT} WHERE l.id IN (${shop.pins.map(Number).join(',')}) AND l.user_id = ? AND l.status = 'active'`).all(uid, id)
      .map((r) => ({ ...cardFromRow(r), seller: null })).sort((a, b) => shop.pins.indexOf(a.id) - shop.pins.indexOf(b.id)) : [];
    return { user: { id: u.id, name: u.name, avatar: photoUrl(u.avatar), activeCount, soldCount: sales.total, sales, off, joinedAt: u.created_at, emailVerified: !!u.email_verified, rep: h.trades.factsOf(u.id), badges: badgesOf(u), docs: h.serviceDocs.ofUser(u), status: h.sellerStatus.publicOf(u), shop, demo: !!u.is_demo, style: h.style.of(u.id), awards: h.style.shelf(u.id),
      followers: h.deals.followers(u.id), following: h.deals.isFollowing(uid, u.id), block: uid && uid !== u.id ? h.blocks.between(uid, u.id) : null },
    sections: shop ? sectionsOf(id) : [], pinned };
  });

  // 1.49.0: разделы витрины — из опубликованных объявлений магазина: подкатегория (или категория, если её нет) и число.
  function sectionsOf(userId) {
    return db.prepare(`SELECT category, subcategory, COUNT(*) AS n FROM listings WHERE user_id = ? AND status = 'active' GROUP BY category, subcategory ORDER BY n DESC LIMIT 30`).all(userId)
      .map((r) => (taxonomy.SUB[r.subcategory] ? { sub: r.subcategory, name: taxonomy.SUB[r.subcategory].name, n: r.n }
        : { category: r.category, name: (CATEGORIES.find((c) => c.id === r.category) || { name: r.category }).name, n: r.n }));
  }

  return { publicUser, badgesOf };
};
