'use strict';

// Модерация: очередь проверки, страница объявления «от и до», решения, жалобы, история объявления.
const { checkProhibited } = require('./prohibited');
const { LIVE_USER, REASON_MAX } = require('./constants');
const variants = require('./variants');
const editDiff = require('./edit-diff');
const { dbTools } = require('./util');


const REPORT_REASONS = ['Запрещённый товар или услуга', 'Мошенничество', 'Неверная цена или описание', 'Товар уже продан',
  'Чужие фото или подделка', 'Оскорбления или спам', 'Нарушены мои права (правообладатель)'];

module.exports = function moderation({ route, db, mailer, h }) {
  const { num } = dbTools(db);
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, loadListing, cardFromRow, photoUrl, setAvatar, str, now, autoChecks } = h;

  // Запись в историю объявления. actorId — кто сделал (null — система).
  function logEvent(listingId, actorId, kind, data = {}) {
    db.prepare('INSERT INTO listing_events (listing_id, actor_id, kind, data, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(listingId, actorId || null, kind, JSON.stringify(data), now());
  }
  // Действие модератора: в журнал модерации и (если про объявление) в историю объявления.
  // on — над чем: { listingId, userId }; для объявления userId — его автор.
  function audit(admin, action, on, data = {}) {
    let { listingId = null, userId = null } = on;
    if (listingId && !userId) { const l = loadListing(listingId); userId = l ? l.user_id : null; }
    db.prepare('INSERT INTO admin_log (admin_id, action, listing_id, user_id, data, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(admin.id, action, listingId, userId, JSON.stringify(data), now());
    if (listingId) logEvent(listingId, admin.id, action, data);
  }
  const resolveReports = (listingId, adminId, resolution) => db.prepare(
    'UPDATE reports SET resolved_at = ?, resolved_by = ?, resolution = ? WHERE listing_id = ? AND resolved_at IS NULL'
  ).run(now(), adminId, resolution, listingId);

  // ---------- жалобы пользователей ----------
  route('POST', '/api/listings/:id/report', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`report:${u.id}`, 20, 60 * 60 * 1000);
    const id = parseInt(ctx.params.id, 10);
    const l = loadListing(id);
    if (!l || l.status !== 'active') throw new HttpError(404, 'Объявление недоступно');
    if (l.user_id === u.id) throw new HttpError(400, 'Это ваше объявление');
    const body = await readJson(ctx.req);
    const reason = REPORT_REASONS.includes(body.reason) ? body.reason : '';
    if (!reason) throw new HttpError(400, 'Выберите причину');
    const text = str(body.text, 1000);
    if (db.prepare('SELECT 1 FROM reports WHERE listing_id = ? AND user_id = ? AND resolved_at IS NULL').get(id, u.id)) {
      throw new HttpError(409, 'Вы уже пожаловались на это объявление — модератор его проверит');
    }
    db.prepare('INSERT INTO reports (listing_id, user_id, reason, text, created_at) VALUES (?, ?, ?, ?, ?)').run(id, u.id, reason, text, now());
    logEvent(id, u.id, 'report', { reason, text });
    h.alerts.notifyAdmins('adm-report', { жалоба: reason, объявление: l.title, текст: text ? text.slice(0, 120) : 'без комментария' }, { url: `/admin/l/${id}` }, u.id);
    return { ok: true };
  });

  // 1.104.0: что продавец изменил с последнего решения модератора — все правки с тех пор одной сводкой «было → стало».
  const DECIDED = "'approved','restored','rejected','declined','appeal-approved','appeal-denied'";
  function editOf(id, sub) {
    const evs = db.prepare(`SELECT data, created_at FROM listing_events WHERE listing_id = ? AND kind = 'edited'
      AND id > COALESCE((SELECT MAX(id) FROM listing_events WHERE listing_id = ? AND kind IN (${DECIDED})), 0) ORDER BY id`).all(id, id);
    if (!evs.length) return null;
    const changes = {}; let photos = null;
    for (const e of evs) {
      const d = JSON.parse(e.data);
      for (const [k, [a, b]] of Object.entries(d.changes || {})) changes[k] = changes[k] ? [changes[k][0], b] : [a, b];
      if (d.photos) photos = photos ? { was: photos.was, now: d.photos.now } : d.photos;
    }
    for (const k of Object.keys(changes)) if (k !== 'photos' && JSON.stringify(changes[k][0]) === JSON.stringify(changes[k][1])) delete changes[k];
    if (photos && photos.was.join() === photos.now.join()) { photos = null; delete changes.photos; }
    const r = editDiff.build({ data: { changes, photos }, created_at: evs[evs.length - 1].created_at }, photoUrl, sub);
    return r.count ? { ...r, times: evs.length } : null;
  }
  // Для строки очереди: «цена 3 500 ₽ → 2 900 ₽ · фото +2 · описание».
  const editText = (e) => [...e.rows.filter((x) => x.key === 'price').map((x) => `цена ${x.old} → ${x.new}`),
    ...(e.photos ? [e.photos.added.length ? `фото +${e.photos.added.length}` : 'фото'] : []), ...e.rows.filter((x) => x.key !== 'price').map((x) => x.label.toLowerCase())].slice(0, 4).join(' · ');

  // ---------- очередь и статистика ----------
  /** Объявления человека по статусам; отклонённые насовсем — отдельно от тех, что на исправлении. */
  h.statusCounts = (uid) => Object.fromEntries(db.prepare("SELECT CASE WHEN status = 'rejected' AND reject_final = 1 THEN 'declined' ELSE status END AS k, COUNT(*) AS n FROM listings WHERE user_id = ? GROUP BY k").all(uid).map((r) => [r.k, r.n]));
  // «Ждут решения» — одно число для пульта, меню сайта и приложения и для значка на иконке у модератора.
  function queue() {
    const q = {
      pending: num('SELECT COUNT(*) AS n FROM listings WHERE status = \'pending\''),
      appeals: num('SELECT COUNT(*) AS n FROM listings WHERE status = \'rejected\' AND appeal_at IS NOT NULL'),
      reports: num('SELECT COUNT(DISTINCT listing_id) AS n FROM reports WHERE resolved_at IS NULL'),
      support: num(`SELECT COUNT(*) AS n FROM support_threads t WHERE t.closed_at IS NULL AND (t.work_at IS NOT NULL OR (SELECT staff_id IS NULL FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1))`),
      biz: num(`SELECT COUNT(*) AS n FROM users WHERE biz_status = 'pending' OR tm_status = 'pending' OR shop_check = 'pending' OR ${h.sellerStatus.RECHECK} OR ${h.serviceDocs.WAITING}`), // 1.108.0: и витрины
      rep: (h.trades ? h.trades.pendingCount() : 0) + (h.reviews ? h.reviews.pendingCount() : 0) + (h.sales ? h.sales.pendingCount() : 0), // жалобы по сделкам, подозрительные сделки; 21.12 — отзывы и ответы на проверке; 31.12 — подозрительные продажи
      chats: h.safety ? h.safety.pendingCount() : 0 // 1.75.0: зовут на помощь и рассылки
    };
    q.inbox = Object.values(q).reduce((s, v) => s + v, 0);
    return q;
  }

  route('GET', '/api/admin/stats', (ctx) => {
    requireAdmin(ctx);
    const day = now() - 24 * 3600 * 1000;
    return {
      users: num(`SELECT COUNT(*) AS n FROM users WHERE ${LIVE_USER}`),
      usersToday: num(`SELECT COUNT(*) AS n FROM users WHERE created_at > ? AND ${LIVE_USER}`, day),
      active: num('SELECT COUNT(*) AS n FROM listings WHERE status = \'active\''),
      nodocs: num(`SELECT COUNT(*) AS n FROM listings l WHERE ${h.serviceDocs.MISSING}`), // 1.144.0: опубликованы, а документ не проверен
      listingsToday: num('SELECT COUNT(*) AS n FROM listings WHERE created_at > ?', day),
      rejected: num('SELECT COUNT(*) AS n FROM listings WHERE status = \'rejected\' AND reject_final = 0'),
      declined: num('SELECT COUNT(*) AS n FROM listings WHERE status = \'rejected\' AND reject_final = 1'),
      messagesToday: num('SELECT COUNT(*) AS n FROM messages WHERE created_at > ?', day),
      ...queue()
    };
  });

  route('GET', '/api/admin/listings', (ctx) => {
    requireAdmin(ctx);
    const status = ctx.query.get('status') || 'pending';
    const q = h.norm(ctx.query.get('q') || '');
    const where = [];
    const params = [];
    if (status === 'appeals') where.push('l.status = \'rejected\' AND l.appeal_at IS NOT NULL');
    else if (status === 'reports') where.push('open_reports > 0');
    else if (status === 'nodocs') where.push(h.serviceDocs.MISSING); // опубликованы, а документ не проверен
    else if (status === 'rejected' || status === 'declined') where.push(`l.status = 'rejected' AND l.reject_final = ${status === 'declined' ? 1 : 0}`); // 28.12 (владелец): отклонённые — отдельно от тех, что на исправлении
    else if (['pending', 'active', 'sold', 'archived'].includes(status)) { where.push('l.status = ?'); params.push(status); }
    if (q) { where.push('(l.search_text LIKE ? OR lower(u.email) LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    // Очередь проверки: сначала подозрительные, затем старые.
    const order = { appeals: 'l.appeal_at ASC', pending: '(l.flags != \'\' OR l.checks != \'\') DESC, l.updated_at ASC', reports: 'open_reports DESC, l.id DESC', rejected: 'l.updated_at DESC', declined: 'l.updated_at DESC' }[status] || 'l.created_at DESC';
    const rows = db.prepare(`
      SELECT * FROM (SELECT l.*, u.name AS user_name, u.email AS user_email, u.is_blocked,
        (SELECT file FROM uploads p WHERE p.listing_id = l.id ORDER BY p.position LIMIT 1) AS photo,
        (SELECT COUNT(*) FROM reports r WHERE r.listing_id = l.id AND r.resolved_at IS NULL) AS open_reports
      FROM listings l JOIN users u ON u.id = l.user_id) l
      ${where.length ? `WHERE ${where.join(' AND ').replace(/u\.email/g, 'l.user_email')}` : ''}
      ORDER BY ${order} LIMIT 100`).all(...params);
    return {
      items: rows.map((r) => ({
        ...cardFromRow(r), description: r.description, rejectReason: r.reject_reason, rejectFinal: !!r.reject_final, appealText: r.appeal_text, appealAt: r.appeal_at,
        appealReply: r.appeal_reply, flags: r.flags, checks: autoChecks.parse(r.checks), reports: r.open_reports, updatedAt: r.updated_at,
        edited: r.status === 'pending' ? (() => { const e = editOf(r.id, r.subcategory); return e ? editText(e) : ''; })() : '',
        user: { id: r.user_id, name: r.user_name, email: r.user_email, blocked: !!r.is_blocked }
      }))
    };
  });

  // ---------- объявление «от и до» ----------
  route('GET', '/api/admin/listings/:id', (ctx) => {
    requireAdmin(ctx);
    const id = parseInt(ctx.params.id, 10);
    const l = loadListing(id, { deleted: true }); // удалённое автором модератор тоже видит — с историей
    if (!l) throw new HttpError(404, 'Объявление не найдено');
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(l.user_id);
    const count = (where) => db.prepare(`SELECT COUNT(*) AS n FROM listings WHERE user_id = ? AND ${where}`).get(u.id).n;
    const userName = db.prepare('SELECT id, name, is_admin FROM users WHERE id = ?');
    const person = (uid) => { const p = uid && userName.get(uid); return p ? { id: p.id, name: p.name, isAdmin: !!p.is_admin } : null; };
    const next = db.prepare(`SELECT id FROM listings WHERE status = 'pending' AND id != ?
      ORDER BY (flags != '' OR checks != '') DESC, updated_at ASC LIMIT 1`).get(id);
    return {
      listing: {
        id: l.id, title: l.title, description: l.description, category: l.category, price: l.price, priceUnit: l.price_unit, city: l.city,
        condition: l.condition, delivery: !!l.delivery, status: l.status, views: l.views, createdAt: l.created_at, updatedAt: l.updated_at,
        rejectReason: l.reject_reason, rejectFinal: !!l.reject_final, appealText: l.appeal_text, appealAt: l.appeal_at, appealReply: l.appeal_reply,
        photos: db.prepare('SELECT file FROM uploads WHERE listing_id = ? ORDER BY position').all(id).map((r) => photoUrl(r.file)),
        favCount: db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE listing_id = ?').get(id).n,
        chats: db.prepare('SELECT COUNT(*) AS n FROM conversations WHERE listing_id = ?').get(id).n,
        matches: checkProhibited(l.title, l.description),
        checks: autoChecks.parse(l.checks), needDoc: h.serviceDocs.needOf(l),
        subcategory: l.subcategory, specs: h.taxonomy.describe(l.subcategory, h.attrsOf(l)), variants: variants.forListing(l.subcategory, l.variants, photoUrl), metro: l.metro, district: l.district, video: h.video.play(l.video), videoInfo: h.video.info(l.video), vin: l.vin || ''
      },
      seller: {
        id: u.id, name: u.name, email: u.email, phone: u.phone, avatar: photoUrl(u.avatar),
        emailVerified: !!u.email_verified, blocked: !!u.is_blocked, blockReason: u.block_reason, isAdmin: !!u.is_admin,
        counts: { total: count('status != \'deleted\''), active: count('status = \'active\''), pending: count('status = \'pending\''), rejected: count('status = \'rejected\' AND reject_final = 0'), declined: count('status = \'rejected\' AND reject_final = 1'), sold: count('status = \'sold\'') },
        reportsAgainst: db.prepare('SELECT COUNT(*) AS n FROM reports r JOIN listings x ON x.id = r.listing_id WHERE x.user_id = ?').get(u.id).n
      },
      edit: editOf(id, l.subcategory),
      events: db.prepare('SELECT * FROM listing_events WHERE listing_id = ? ORDER BY id').all(id)
        .map((e) => ({ id: e.id, kind: e.kind, at: e.created_at, actor: person(e.actor_id), data: JSON.parse(e.data) })),
      reports: db.prepare('SELECT * FROM reports WHERE listing_id = ? ORDER BY id DESC').all(id).map((r) => ({
        id: r.id, reason: r.reason, text: r.text, at: r.created_at, user: person(r.user_id), resolvedAt: r.resolved_at, resolution: r.resolution
      })),
      next: next ? next.id : null
    };
  });

  // ---------- решения ----------
  // В журнал пишем, откуда пришло объявление: pending — отклонено при проверке, иначе — снято с публикации.
  route('POST', '/api/admin/listings/:id/reject', async (ctx) => {
    const admin = requireAdmin(ctx);
    const id = parseInt(ctx.params.id, 10);
    const body = await readJson(ctx.req);
    const reason = str(body.reason, REASON_MAX);
    // 1.82.0: final — «Отклонить» (решение владельца 14 декабря): объявление снято насовсем, исправить и обжаловать нельзя,
    // только удалить. Без final — «На исправление» (1.79.0). Причина обязательна в обоих случаях — её увидит автор.
    const final = body.final === true;
    if (reason.length < 3) throw new HttpError(400, final ? 'Напишите причину — это увидит автор' : 'Напишите, что исправить — это увидит автор');
    const l = loadListing(id);
    if (!l) throw new HttpError(404, 'Не найдено');
    rejectOne(admin, l, reason, final);
    return { ok: true };
  });

  function rejectOne(admin, l, reason, final, extra = {}) {
    db.prepare('UPDATE listings SET status = \'rejected\', reject_reason = ?, reject_final = ?, appeal_text = \'\', appeal_at = NULL, appeal_reply = \'\', updated_at = ? WHERE id = ?').run(reason, final ? 1 : 0, now(), l.id);
    resolveReports(l.id, admin.id, final ? 'Отклонено' : 'Отправлено на исправление');
    audit(admin, final ? 'declined' : 'rejected', { listingId: l.id }, { reason, from: l.reject_final ? 'declined' : l.status, title: l.title, ...extra });
    h.alerts.moderation(l.id, final ? 'declined' : 'rejected', reason);
  }

  h.rejectListing = (admin, id, reason, extra) => rejectOne(admin, loadListing(id), reason, false, extra); // lib/service-docs.js

  // 1.106.0: пачка от одного автора (видео владельца 17.12: десяток каталожных объявлений за час) — одним решением
  // все его объявления на проверке: на исправление или отклонить. Уведомление — по каждому, как при обычном решении.
  route('POST', '/api/admin/users/:id/pending', async (ctx) => {
    const admin = requireAdmin(ctx);
    const uid = parseInt(ctx.params.id, 10);
    const body = await readJson(ctx.req);
    const reason = str(body.reason, REASON_MAX);
    const final = body.final === true;
    if (reason.length < 3) throw new HttpError(400, final ? 'Напишите причину — это увидит автор' : 'Напишите, что исправить — это увидит автор');
    const ids = db.prepare('SELECT id FROM listings WHERE user_id = ? AND status = \'pending\' ORDER BY id').all(uid).map((r) => r.id);
    for (const id of ids) rejectOne(admin, loadListing(id), reason, final, { batch: ids.length });
    return { ok: true, count: ids.length };
  });

  // 1.79.0: фото глазами модератора — порядок (главное — первое), удалить, заменить обрезанным.
  // photos — итоговый список файлов: прежние фото объявления и только что загруженные модератором (обрезка),
  // cropped — { прежний файл: обрезанный }, чтобы фото цвета указывало на новый файл. Автор получает уведомление.
  route('POST', '/api/admin/listings/:id/photos', async (ctx) => {
    const admin = requireAdmin(ctx);
    const id = parseInt(ctx.params.id, 10);
    const l = loadListing(id);
    if (!l) throw new HttpError(404, 'Не найдено');
    const body = await readJson(ctx.req);
    const name = (f) => String(f || '').split('/').pop();
    const want = [...new Set((Array.isArray(body.photos) ? body.photos : []).map(name))];
    const cur = db.prepare('SELECT file FROM uploads WHERE listing_id = ? ORDER BY position').all(id).map((r) => r.file);
    const fresh = db.prepare('SELECT 1 FROM uploads WHERE file = ? AND user_id = ? AND listing_id IS NULL');
    const added = want.filter((f) => !cur.includes(f));
    if (added.some((f) => !fresh.get(f, admin.id))) throw new HttpError(400, 'Фото не найдено — обновите страницу');
    if (want.length > Math.max(cur.length, 10)) throw new HttpError(400, 'Слишком много фото');
    const cropped = Object.fromEntries(Object.entries(body.cropped && typeof body.cropped === 'object' ? body.cropped : {})
      .map(([a, b]) => [name(a), name(b)]).filter(([a, b]) => cur.includes(a) && added.includes(b)));
    if (added.length !== Object.keys(cropped).length) throw new HttpError(400, 'Новое фото — только обрезанное из этого объявления');
    const removed = cur.filter((f) => !want.includes(f) && !cropped[f]).length;
    const main = cur[0] !== want[0] && cropped[cur[0]] !== want[0];
    const crops = Object.keys(cropped).length;
    if (!removed && !main && !crops && cur.join() === want.join()) return { ok: true, photos: want.map(photoUrl) };
    const own = db.prepare('UPDATE uploads SET user_id = ? WHERE file = ?');
    for (const f of added) own.run(l.user_id, f);
    h.attachPhotos(l.user_id, id, want);
    if (l.variants) {
      const v = variants.parse(l.variants);
      if (v) {
        const items = v.items.map((it) => ({ ...it, photos: it.photos.map((f) => cropped[f] || f) }));
        db.prepare('UPDATE listings SET variants = ? WHERE id = ?').run(JSON.stringify(variants.keepPhotos({ ...v, items }, want)), id);
      }
    }
    const what = [main && 'новое главное фото', crops && `обрезано: ${crops}`, removed && `удалено: ${removed}`].filter(Boolean).join(', ');
    audit(admin, 'photos-edited', { listingId: id }, { title: l.title, what, from: cur.length, to: want.length });
    h.alerts.moderation(id, 'photos', what);
    return { ok: true, photos: want.map(photoUrl) };
  });

  route('POST', '/api/admin/listings/:id/appeal-deny', async (ctx) => {
    const admin = requireAdmin(ctx);
    const id = parseInt(ctx.params.id, 10);
    const reason = str((await readJson(ctx.req)).reason, REASON_MAX);
    if (reason.length < 5) throw new HttpError(400, 'Объясните решение — ответ увидит автор');
    const l = loadListing(id);
    if (!l || l.status !== 'rejected' || !l.appeal_at) throw new HttpError(404, 'Апелляция не найдена');
    db.prepare('UPDATE listings SET appeal_at = NULL, appeal_reply = ?, updated_at = ? WHERE id = ?').run(reason, now(), id);
    audit(admin, 'appeal-denied', { listingId: id }, { reason, title: l.title });
    h.alerts.moderation(id, 'appeal-denied', reason);
    return { ok: true };
  });

  // Опубликовать после проверки, одобрить апелляцию или восстановить.
  route('POST', '/api/admin/listings/:id/restore', (ctx) => {
    const admin = requireAdmin(ctx);
    const id = parseInt(ctx.params.id, 10);
    const l = loadListing(id);
    if (!l) throw new HttpError(404, 'Не найдено');
    // 1.79.1: впервые прошло проверку — в ленту первым, как только что поданное (сайт, мобильная версия и приложение
    // сортируют по created_at). Раньше оставалась дата подачи, и объявление, ждавшее проверки, оказывалось глубоко в ленте.
    h.serviceDocs.assertReady(l); // 1.144.0: услуга с лицензией — сначала проверьте документ
    const first = !db.prepare("SELECT 1 FROM listing_events WHERE listing_id = ? AND kind IN ('approved', 'published', 'restored', 'appeal-approved')").get(id);
    // 1.139.0: правили снятое или проданное — это повторная публикация, дата по тем же правилам (не чаще раза в 7 дней).
    // Правка опубликованного дату не меняет.
    const edit = db.prepare(`SELECT data FROM listing_events WHERE listing_id = ? AND kind = 'edited'
      AND id > COALESCE((SELECT MAX(id) FROM listing_events WHERE listing_id = ? AND kind IN ('approved', 'published', 'restored', 'appeal-approved', 'renewed', 'status')), 0) ORDER BY id LIMIT 1`).get(id, id);
    const comeback = !!edit && ['archived', 'sold'].includes(JSON.parse(edit.data).from) && h.renewable({ ...l, status: '' });
    db.prepare('UPDATE listings SET appeal_at = NULL, appeal_reply = \'\', reject_final = 0, flags = \'\', updated_at = ? WHERE id = ?').run(now(), id);
    const event = l.status === 'pending' ? 'approved' : l.status === 'rejected' ? (l.appeal_at ? 'appeal-approved' : 'restored') : 'restored';
    audit(admin, event, { listingId: id }, { title: l.title });
    // Автор выбрал время публикации — до него объявление ждёт в статусе «Запланировано» (публикует таймер в server.js).
    if (l.publish_at && l.publish_at > now() && !l.alerted) {
      db.prepare('UPDATE listings SET status = \'scheduled\' WHERE id = ?').run(id);
      h.alerts.moderation(id, 'scheduled', new Date(l.publish_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }));
      return { ok: true, status: 'scheduled' };
    }
    h.publishListing(id, first || comeback);
    if (l.status === 'pending' || l.status === 'rejected') h.alerts.moderation(id, event);
    return { ok: true };
  });

  route('POST', '/api/admin/listings/:id/reports/dismiss', async (ctx) => {
    const admin = requireAdmin(ctx);
    const id = parseInt(ctx.params.id, 10);
    const l = loadListing(id);
    if (!l) throw new HttpError(404, 'Не найдено');
    const comment = str((await readJson(ctx.req)).reason, 300) || 'Нарушений не найдено';
    const r = resolveReports(id, admin.id, comment);
    audit(admin, 'reports-dismissed', { listingId: id }, { count: Number(r.changes), comment, title: l.title });
    return { ok: true };
  });

  // ---------- пользователи ----------
  const target = (ctx) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!u) throw new HttpError(404, 'Пользователь не найден');
    return u;
  };

  // Убрать неподходящее фото профиля (фото профиля публикуется без проверки, как имя).
  route('POST', '/api/admin/users/:id/avatar/remove', (ctx) => {
    const admin = requireAdmin(ctx);
    const u = target(ctx);
    setAvatar(u.id, '');
    audit(admin, 'avatar-removed', { userId: u.id }, { name: u.name });
    return { ok: true };
  });

  // Блокировка: причина обязательна, человек получает письмо, сессии закрываются, объявления скрываются из поиска.
  // Общая для модерации и чатов (1.75.0: модератор блокирует мошенника прямо из переписки).
  function setBlocked(admin, u, blocked, reason) {
    if (u.id === admin.id) throw new HttpError(400, 'Нельзя заблокировать себя');
    if (u.is_admin) throw new HttpError(400, 'Модератора нельзя заблокировать — сначала уберите его из ADMIN_EMAIL');
    if (blocked && reason.length < 5) throw new HttpError(400, 'Укажите причину блокировки — её увидит пользователь');
    db.prepare('UPDATE users SET is_blocked = ?, block_reason = ?, blocked_at = ? WHERE id = ?').run(blocked ? 1 : 0, blocked ? reason : '', blocked ? now() : null, u.id);
    if (blocked) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    const event = blocked ? 'author-blocked' : 'author-unblocked';
    for (const { id: lid } of db.prepare('SELECT id FROM listings WHERE user_id = ?').all(u.id)) logEvent(lid, admin.id, event, { reason });
    audit(admin, blocked ? 'user-blocked' : 'user-unblocked', { userId: u.id }, { reason, name: u.name });
    mailer.notifyAccount(u.id, blocked ? 'blocked' : 'unblocked', reason);
  }
  route('POST', '/api/admin/users/:id/block', async (ctx) => {
    const admin = requireAdmin(ctx);
    const body = await readJson(ctx.req);
    setBlocked(admin, target(ctx), !!body.blocked, str(body.reason, REASON_MAX));
    return { ok: true };
  });

  return { logEvent, audit, setBlocked, REPORT_REASONS, inboxCount: () => queue().inbox };
};
