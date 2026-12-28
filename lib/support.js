'use strict';

// Чат поддержки: у каждого пользователя один диалог, ему отвечают модераторы.
// Сообщения в том же виде, что и в обычных чатах ({ id, mine, body, createdAt, read }), — один компонент чата на сайте.
const { IDEA_TOPICS } = require('./constants');

module.exports = function support({ route, db, mailer, h }) {
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now, audit } = h;
  // 28.12 (владелец): модератор удаляет сообщение — своё или пользователя; у пользователя оно пропадает, у модераторов
  // остаётся с пометкой, вернуть можно. support_live — то, что видит пользователь: по нему счётчики, списки и «ждёт ответа».
  if (!db.prepare('PRAGMA table_info(support_messages)').all().some((c) => c.name === 'deleted_at')) db.exec('ALTER TABLE support_messages ADD COLUMN deleted_at INTEGER; ALTER TABLE support_messages ADD COLUMN deleted_by INTEGER');
  db.exec('DROP VIEW IF EXISTS support_live; CREATE VIEW support_live AS SELECT * FROM support_messages WHERE deleted_at IS NULL');

  const threadOf = (userId) => db.prepare('SELECT * FROM support_threads WHERE user_id = ?').get(userId);
  // Диалог пользователя с поддержкой; создаётся при первом сообщении (его или модератора).
  function ensureThread(userId) {
    const t = threadOf(userId);
    if (t) return t;
    db.prepare('INSERT INTO support_threads (user_id, created_at, updated_at) VALUES (?, ?, ?)').run(userId, now(), now());
    return threadOf(userId);
  }
  const view = (m, mineIsStaff) => ({ id: m.id, mine: mineIsStaff ? m.staff_id !== null : m.staff_id === null, body: m.body, photo: m.photo ? `/uploads/${m.photo}` : null, ...h.attach.view(m), createdAt: m.created_at, read: !!m.read_at, staff: m.staff_id !== null, ...(mineIsStaff && m.deleted_at ? { removed: { at: m.deleted_at, readAt: m.staff_id === null ? null : m.read_at } } : {}) });
  const list = (threadId, after, all = false) => db.prepare(`SELECT * FROM ${all ? 'support_messages' : 'support_live'} WHERE thread_id = ? AND id > ? ORDER BY id LIMIT 500`).all(threadId, after);
  /** Удалённые модератором: открытый чат пользователя убирает их с экрана. */
  const goneIds = (threadId) => { const ids = db.prepare('SELECT id FROM support_messages WHERE thread_id = ? AND deleted_at IS NOT NULL ORDER BY id DESC LIMIT 200').all(threadId).map((r) => r.id); return ids.length ? { gone: ids } : {}; };
  // Пользователь прочитал ответы поддержки / модератор прочитал сообщения пользователя.
  const markRead = (threadId, fromStaff) => db.prepare(`UPDATE support_messages SET read_at = ? WHERE thread_id = ? AND read_at IS NULL AND deleted_at IS NULL AND staff_id IS ${fromStaff ? 'NOT ' : ''}NULL`).run(now(), threadId);

  // Текст, фото, видео, файл — те же правила, что в обычных чатах (h.chatPhoto, h.attach).
  async function input(ctx, u, max) {
    const b = await readJson(ctx.req);
    const body = str(b.body, max);
    const photo = h.chatPhoto(u, b.photo);
    const { video, file } = h.attach.take(u, b);
    if (!body && !photo && !video && !file) throw new HttpError(400, 'Пустое сообщение');
    return { body, photo, video, file };
  }
  function post(threadId, staffId, { body, photo, video = '', file = '' }) {
    const t = now();
    const info = db.prepare('INSERT INTO support_messages (thread_id, staff_id, body, photo, video, file, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(threadId, staffId, body, photo, video, file, t);
    h.attach.markUsed(file);
    db.prepare('UPDATE support_threads SET updated_at = ? WHERE id = ?').run(t, threadId);
    return db.prepare('SELECT * FROM support_messages WHERE id = ?').get(info.lastInsertRowid);
  }

  const unreadFor = (userId) => {
    const t = threadOf(userId);
    return t ? db.prepare('SELECT COUNT(*) AS n FROM support_live WHERE thread_id = ? AND staff_id IS NOT NULL AND read_at IS NULL').get(t.id).n : 0;
  };

  // Строка «Поддержка Торганы» в списке переписок (GET /api/conversations) — как обычный чат: последнее сообщение, время,
  // сколько ответов поддержки не прочитано. lastMine, как в переписках: 0 — последнее от поддержки, 1 — моё отправлено, 2 — моё прочитано.
  // null — сообщений ещё нет.
  const summaryFor = (userId) => {
    const t = threadOf(userId);
    const m = t && db.prepare('SELECT * FROM support_live WHERE thread_id = ? ORDER BY id DESC LIMIT 1').get(t.id);
    if (!m) return null;
    return { lastBody: h.attach.preview(m).slice(0, 200), updatedAt: m.created_at, lastMine: m.staff_id !== null ? 0 : m.read_at ? 2 : 1, unread: unreadFor(userId) };
  };

  // ---------- пользователь ----------
  // 1.142.0: удалённому модератором аккаунту поддержка — единственный путь назад, поэтому писать сюда можно и с ним.
  const person = (ctx) => (ctx.user && ctx.user.deactivated_at && !ctx.user.is_blocked ? ctx.user : requireUser(ctx));
  route('GET', '/api/support', (ctx) => {
    const u = person(ctx);
    const t = threadOf(u.id);
    if (!t) return { messages: [] };
    if (!h.presence.away(ctx.req)) markRead(t.id, true); // вкладка свёрнута — ещё не прочитано
    return { messages: list(t.id, parseInt(ctx.query.get('after') || '0', 10) || 0).map((m) => view(m, false)), ...goneIds(t.id) };
  });

  route('POST', '/api/support/messages', async (ctx) => {
    const u = person(ctx);
    rateLimit(`support:${u.id}`, 30, 60 * 60 * 1000);
    const m = post(ensureThread(u.id).id, null, await input(ctx, u, 2000));
    db.prepare('UPDATE support_threads SET closed_at = NULL WHERE id = ?').run(m.thread_id); // новое сообщение открывает закрытое обращение
    h.alerts.notifyAdmins('adm-support', { имя: u.name, текст: h.attach.preview(m).slice(0, 160) }, { url: `/admin?status=support&t=${m.thread_id}` }, u.id);
    return { message: view(m, false) };
  });

  // ---------- гость: аккаунта ещё нет ----------
  // 28.12 (владелец): код не пришёл — пишет в поддержку прямо с экрана, где вводят код. Диалог помнит браузер или
  // приложение (h.guest), ответ приходит туда же и на почту. Только текст: файлы без аккаунта не принимаем.
  const guestThread = (g) => (g ? db.prepare('SELECT * FROM support_threads WHERE guest = ? AND user_id IS NULL ORDER BY id DESC LIMIT 1').get(g) : null);
  route('GET', '/api/guest/support', (ctx) => {
    const t = guestThread(h.guest(ctx));
    if (!t) return { messages: [], unread: 0 };
    h.presence.seenGuest(t.id, ctx.req);
    if (ctx.query.get('peek')) return { unread: db.prepare('SELECT COUNT(*) AS n FROM support_live WHERE thread_id = ? AND staff_id IS NOT NULL AND read_at IS NULL').get(t.id).n };
    if (!h.presence.away(ctx.req)) markRead(t.id, true);
    return { messages: list(t.id, parseInt(ctx.query.get('after') || '0', 10) || 0).map((m) => view(m, false)), unread: 0, ...goneIds(t.id) };
  });
  route('POST', '/api/guest/support', async (ctx) => {
    rateLimit(`guest-support:${ctx.ip}`, 20, 60 * 60 * 1000);
    const b = await readJson(ctx.req);
    const body = str(b.body, 2000); const email = str(b.email, 120).toLowerCase(); const name = str(b.name, 60) || 'Без имени';
    if (!body) throw new HttpError(400, 'Пустое сообщение');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Укажите почту — на неё придёт ответ');
    const g = h.guest(ctx, true); const t = now();
    let th = guestThread(g);
    if (th) db.prepare('UPDATE support_threads SET email = ?, name = ?, closed_at = NULL WHERE id = ?').run(email, name, th.id); // исправил опечатку в почте — ответим на новую
    else { db.prepare('INSERT INTO support_threads (user_id, guest, name, email, created_at, updated_at) VALUES (NULL, ?, ?, ?, ?, ?)').run(g, name, email, t, t); th = guestThread(g); }
    const m = post(th.id, null, { body, photo: '' });
    h.alerts.notifyAdmins('adm-support', { имя: name, текст: body.slice(0, 160) }, { url: `/admin?status=support&t=${th.id}` });
    return { message: view(m, false) };
  });
  /** Регистрация закончена: переписка гостя становится его чатом поддержки. */
  function adopt(guests, uid) {
    for (const g of new Set(guests.filter(Boolean))) for (const t of db.prepare('SELECT id FROM support_threads WHERE guest = ? AND user_id IS NULL').all(g)) {
      const own = threadOf(uid);
      if (own) { db.prepare('UPDATE support_messages SET thread_id = ? WHERE thread_id = ?').run(own.id, t.id); db.prepare('DELETE FROM support_threads WHERE id = ?').run(t.id); }
      else db.prepare("UPDATE support_threads SET user_id = ?, guest = '' WHERE id = ?").run(uid, t.id);
    }
  }

  // 25.12 «Идеи и предложения» (меню ≡, владелец): идея приходит в тот же чат поддержки с пометкой «💡 Идея» — модератор
  // отвечает человеку там же, а все идеи находятся поиском «Идея» в обращениях.
  route('POST', '/api/ideas', async (ctx) => {
    const u = requireUser(ctx);
    const b = await readJson(ctx.req);
    const topics = IDEA_TOPICS.filter((t) => Array.isArray(b.topics) && b.topics.includes(t));
    const text = str(b.text, 1500);
    if (!text && !topics.length) throw new HttpError(400, 'Выберите тему или напишите пару слов');
    rateLimit(`idea:${u.id}`, 10, 24 * 60 * 60 * 1000);
    const body = `💡 Идея${topics.length ? `: ${topics.join(', ')}` : ''}${text ? `\n${text}` : ''}`;
    const m = post(ensureThread(u.id).id, null, { body, photo: '' });
    db.prepare('UPDATE support_threads SET closed_at = NULL WHERE id = ?').run(m.thread_id);
    h.alerts.notifyAdmins('adm-support', { имя: u.name, текст: body.slice(0, 160) }, { url: `/admin?status=support&t=${m.thread_id}` }, u.id);
    return { ok: true };
  });

  // ---------- модераторы ----------
  // 1.81.0 (холст «Торгана — поддержка в модерации»): ждут ответа / все открытые / закрытые, поиск, сколько ждут.
  // Закрыто — «Решено» модератора или отвечено и тишина 3 дня (закрывается само, без фоновых задач).
  const QUIET = 3 * 24 * 3600 * 1000;
  const STATE = `
    (SELECT MAX(id) FROM support_live m WHERE m.thread_id = t.id AND m.staff_id IS NOT NULL) AS staff_last,
    (SELECT MIN(created_at) FROM support_live m WHERE m.thread_id = t.id AND m.staff_id IS NULL
      AND m.id > COALESCE((SELECT MAX(id) FROM support_live x WHERE x.thread_id = t.id AND x.staff_id IS NOT NULL), 0)) AS wait_since`;
  const stateOf = (r, t0) => {
    const waiting = !!r.wait_since;
    const closed = !!r.closed_at || (!waiting && r.updated_at < t0 - QUIET);
    return { waiting: waiting && !r.closed_at, closed, waitSince: waiting ? r.wait_since : null, closesAt: !waiting && !closed ? r.updated_at + QUIET : null };
  };
  // 21.12: вместо уровня — оценка по отзывам: «★ 4,9 · 12 отзывов».
  const ratingName = (uid) => { try { return h.reviews ? h.reviews.ratingText(h.reviews.ratingOf(uid)) : ''; } catch { return ''; } };
  const bizName = (u) => (u.biz_status === 'verified' ? `${u.biz_kind === 'ip' ? 'ИП' : 'Компания'} проверен${u.biz_kind === 'ip' ? '' : 'а'}` : '');

  route('GET', '/api/admin/support', (ctx) => {
    requireAdmin(ctx);
    const t0 = now();
    const f = ['waiting', 'all', 'closed'].includes(ctx.query.get('f')) ? ctx.query.get('f') : 'waiting';
    const q = str(ctx.query.get('q') || '', 80).toLowerCase().replace(/ё/g, 'е');
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const rows = db.prepare(`
      SELECT t.id, t.updated_at, t.closed_at, t.seen_at, u.id AS uid, COALESCE(u.name, t.name) AS name, COALESCE(u.email, t.email) AS email, u.avatar, u.plan, u.plan_until, u.biz_status, u.biz_kind,
        (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status != 'deleted') AS listings,
        (SELECT body FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_body,
        (SELECT CASE WHEN photo != '' THEN '📷 Фото' WHEN video != '' THEN '🎬 Видео' WHEN file != '' THEN '📎 Файл' ELSE '' END FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_kind,
        (SELECT staff_id IS NOT NULL FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_staff,
        (SELECT read_at IS NOT NULL FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_read,
        (SELECT COUNT(*) FROM support_live m WHERE m.thread_id = t.id AND m.staff_id IS NULL AND m.read_at IS NULL) AS unread,
        ${STATE}
      FROM support_threads t LEFT JOIN users u ON u.id = t.user_id
      ${q ? `WHERE lower_ru(COALESCE(u.name, t.name)) LIKE ? ESCAPE '\\' OR lower_ru(COALESCE(u.email, t.email)) LIKE ? ESCAPE '\\' OR CAST(u.id AS TEXT) = ?
        OR EXISTS (SELECT 1 FROM support_live m WHERE m.thread_id = t.id AND lower_ru(m.body) LIKE ? ESCAPE '\\')` : ''}
      ORDER BY t.updated_at DESC LIMIT 500`).all(...(q ? [like, like, q, like] : []));
    const all = rows.map((r) => {
      const pro = r.plan === 'pro' && r.plan_until > t0;
      return {
        id: r.id, updatedAt: r.updated_at, user: { id: r.uid || 0, name: r.name, email: r.email, avatar: r.avatar ? `/uploads/${r.avatar}` : '' }, guest: !r.uid,
        pro, rating: r.uid ? ratingName(r.uid) : '', biz: r.uid ? bizName(r) : '', listings: r.listings,
        lastBody: r.last_body || r.last_kind || '', lastStaff: !!r.last_staff, lastRead: !!(r.last_staff && r.last_read), seen: r.uid ? h.presence.of(r.uid) : h.presence.guest(r), unread: r.unread, ...stateOf(r, t0)
      };
    });
    const waiting = all.filter((x) => x.waiting);
    const pick = f === 'waiting' ? waiting : all.filter((x) => (f === 'closed' ? x.closed : !x.closed));
    // Ждущие — сначала «Магазин Про» (1.32), потом кто ждёт дольше; остальные — по последнему сообщению.
    if (f === 'waiting') pick.sort((a, b) => (b.pro - a.pro) || (a.waitSince - b.waitSince));
    return {
      items: pick.slice(0, 200),
      counts: { waiting: waiting.length, all: all.filter((x) => !x.closed).length, closed: all.filter((x) => x.closed).length },
      oldest: waiting.length ? Math.min(...waiting.map((x) => x.waitSince)) : null
    };
  });

  const threadById = (id) => {
    const t = db.prepare(`SELECT t.*, ${STATE} FROM support_threads t WHERE t.id = ?`).get(parseInt(id, 10));
    if (!t) throw new HttpError(404, 'Диалог не найден');
    return t;
  };
  // «Кто пишет»: всё, что нужно модератору для ответа, в одной карточке.
  function whoOf(u) {
    const n = (sql, ...a) => db.prepare(sql).get(u.id, ...a).n;
    const by = h.statusCounts(u.id); delete by.deleted;
    const last = db.prepare("SELECT id, title, status, price, views, reject_reason, reject_final FROM listings WHERE user_id = ? AND status != 'deleted' ORDER BY id DESC LIMIT 3").all(u.id);
    const city = (db.prepare("SELECT city FROM listings WHERE user_id = ? ORDER BY id DESC LIMIT 1").get(u.id) || {}).city || '';
    const facts = (() => { try { return h.trades ? h.trades.factsOf(u.id) : null; } catch { return null; } })();
    const plan = h.business ? h.business.planOf(u) : null;
    const asks = db.prepare(`SELECT COUNT(*) AS n FROM (SELECT m.staff_id, LAG(m.staff_id, 1, -1) OVER (ORDER BY m.id) AS prev FROM support_live m JOIN support_threads t ON t.id = m.thread_id WHERE t.user_id = ?)
      WHERE staff_id IS NULL AND (prev IS NOT NULL)`).get(u.id).n; // обращение — сообщения пользователя после ответа поддержки или первое
    return {
      id: u.id, name: u.name, email: u.email, emailVerified: !!u.email_verified, phone: u.phone || '', phoneVerified: !!u.phone_verified,
      avatar: u.avatar ? `/uploads/${u.avatar}` : '', since: u.created_at, city, blocked: !!u.is_blocked,
      rating: ratingName(u.id), deals: facts ? facts.total : 0, plan: plan ? plan.name : '', biz: bizName(u),
      listings: { total: Object.values(by).reduce((a, b) => a + b, 0), active: by.active || 0, pending: by.pending || 0, rejected: by.rejected || 0, declined: by.declined || 0, other: Object.entries(by).filter(([k]) => !['active', 'pending', 'rejected', 'declined'].includes(k)).reduce((a, [, b]) => a + b, 0) },
      last: last.map((l) => ({ id: l.id, title: l.title, status: l.status, price: l.price, views: l.views || 0, reason: l.reject_reason || '', rejectFinal: !!l.reject_final })),
      complaints: n('SELECT COUNT(*) AS n FROM reports r JOIN listings l ON l.id = r.listing_id WHERE l.user_id = ? AND r.resolved_at IS NULL'),
      asks
    };
  }

  // Аккаунта ещё нет: вместо объявлений и оценки — что с регистрацией и с последним письмом на эту почту.
  const whoGuest = (t) => ({
    id: 0, guest: true, name: t.name, email: t.email, emailVerified: false, phone: '', phoneVerified: false, avatar: '', since: t.created_at, city: '', blocked: false, rating: '', deals: 0, plan: '', biz: '',
    listings: { total: 0, active: 0, pending: 0, rejected: 0, other: 0 }, last: [], complaints: 0, asks: 1, signup: h.signup.stateOf(t.email)
  });

  route('GET', '/api/admin/support/:id', (ctx) => {
    requireAdmin(ctx);
    const t = threadById(ctx.params.id);
    if (!h.presence.away(ctx.req)) markRead(t.id, false);
    const after = parseInt(ctx.query.get('after') || '0', 10) || 0;
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(t.user_id);
    // Последнее слово за поддержкой — прочитал ли его человек и когда.
    const last = db.prepare('SELECT * FROM support_live WHERE thread_id = ? ORDER BY id DESC LIMIT 1').get(t.id);
    const mine = db.prepare('SELECT MIN(CASE WHEN read_at IS NULL THEN id END) AS unread, MAX(id) AS top FROM support_live WHERE thread_id = ? AND staff_id IS NOT NULL').get(t.id);
    const readUpTo = mine.unread ? mine.unread - 1 : mine.top || 0;
    return {
      thread: { id: t.id, ...stateOf(t, now()), seen: u ? h.presence.of(u.id) : h.presence.guest(t), reply: last && last.staff_id !== null ? { at: last.created_at, readAt: last.read_at } : null },
      user: after ? undefined : u ? whoOf(u) : whoGuest(t), messages: list(t.id, after, true).map((m) => view(m, true)), readUpTo, ...goneIds(t.id)
    };
  });

  // Удалить у пользователя и вернуть обратно. Обращение остаётся: у модераторов сообщение видно с пометкой.
  for (const [act, gone] of [['remove', true], ['restore', false]]) {
    route('POST', `/api/admin/support/:id/messages/:mid/${act}`, (ctx) => {
      const admin = requireAdmin(ctx);
      const t = threadById(ctx.params.id);
      const m = db.prepare('SELECT * FROM support_messages WHERE id = ? AND thread_id = ?').get(parseInt(ctx.params.mid, 10), t.id);
      if (!m) throw new HttpError(404, 'Сообщение не найдено');
      if (!!m.deleted_at !== gone) {
        db.prepare('UPDATE support_messages SET deleted_at = ?, deleted_by = ? WHERE id = ?').run(gone ? now() : null, gone ? admin.id : null, m.id);
        audit(admin, `support-msg-${act}`, { userId: t.user_id }, { text: h.attach.preview(m).slice(0, 200), whose: m.staff_id === null ? 'пользователя' : 'поддержки' });
      }
      return { message: view(db.prepare('SELECT * FROM support_messages WHERE id = ?').get(m.id), true) };
    });
  }

  // «Решено» и «Открыть снова». Новое сообщение пользователя открывает обращение само.
  for (const [act, val] of [['close', 1], ['reopen', 0]]) {
    route('POST', `/api/admin/support/:id/${act}`, (ctx) => {
      const admin = requireAdmin(ctx);
      const t = threadById(ctx.params.id);
      db.prepare('UPDATE support_threads SET closed_at = ? WHERE id = ?').run(val ? now() : null, t.id);
      if (val) markRead(t.id, false);
      audit(admin, `support-${act}`, { userId: t.user_id }, {});
      return { ok: true };
    });
  }

  route('POST', '/api/admin/support/:id/messages', async (ctx) => {
    const admin = requireAdmin(ctx);
    const t = threadById(ctx.params.id);
    const msg = await input(ctx, admin, 4000);
    const m = post(t.id, admin.id, msg);
    markRead(t.id, false); // ответили — значит, прочитали (иначе у отвеченного обращения висит «1»)
    db.prepare('UPDATE support_threads SET closed_at = NULL WHERE id = ?').run(t.id);
    const text = h.attach.preview(m);
    audit(admin, 'support-reply', { userId: t.user_id }, { text: text.slice(0, 200) });
    if (!t.user_id) { mailer.notifyGuest(t, text); return { message: view(m, true) }; }
    mailer.notifySupport(t.user_id, text);
    h.alerts.notify(t.user_id, 'support', { текст: text.slice(0, 180) }, { url: '/messages/support', tag: 'support', urgent: true });
    return { message: view(m, true) };
  });

  // Модератор открывает диалог с пользователем из его карточки (даже если тот ещё не писал).
  route('POST', '/api/admin/users/:id/support', (ctx) => {
    requireAdmin(ctx);
    const uid = parseInt(ctx.params.id, 10);
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid)) throw new HttpError(404, 'Пользователь не найден');
    return { thread: ensureThread(uid).id };
  });

  return { unreadFor, summaryFor, adopt };
};
