'use strict';

// Поддержка: вопросы пользователей, отвечают модераторы. 29.12 — у человека сколько угодно вопросов, у каждого тема, номер и
// состояние (lib/support-life.js); закрытый не открывается сообщением — задают новый.
// Сообщения в том же виде, что и в обычных чатах ({ id, mine, body, createdAt, read }), — один компонент чата на сайте.
const { IDEA_TOPICS } = require('./constants');
const supportLife = require('./support-life');
const { MAX_OPEN, numberOf } = supportLife;
const { topicName, guess, hints, aboutOf } = require('./support-topics');

module.exports = function support({ route, db, mailer, h }) {
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now, audit } = h;
  // 28.12 (владелец): модератор удаляет сообщение — своё или пользователя; у пользователя оно пропадает, у модераторов
  // остаётся с пометкой, вернуть можно. support_live — то, что видит пользователь: по нему счётчики, списки и «ждёт ответа».
  if (!db.prepare('PRAGMA table_info(support_messages)').all().some((c) => c.name === 'deleted_at')) db.exec('ALTER TABLE support_messages ADD COLUMN deleted_at INTEGER; ALTER TABLE support_messages ADD COLUMN deleted_by INTEGER');
  const { STATE, stateOf, sweep, run } = supportLife({ db, now, notify: (...a) => h.alerts.notify(...a), mail: (...a) => mailer.notifySupport(...a) });
  db.exec('DROP VIEW IF EXISTS support_live; CREATE VIEW support_live AS SELECT * FROM support_messages WHERE deleted_at IS NULL');

  const threadGet = (id) => db.prepare(`SELECT t.*, ${STATE} FROM support_threads t WHERE t.id = ?`).get(id);
  /** Последний незакрытый вопрос: туда пишут модератор из карточки человека и приложение прежних версий. */
  const openOf = (userId) => { sweep(); return db.prepare("SELECT * FROM support_threads WHERE user_id = ? AND closed_at IS NULL AND topic != 'idea' ORDER BY id DESC LIMIT 1").get(userId); };
  function newThread(userId, topic, prev = null, about = '') {
    const { lastInsertRowid: id } = db.prepare('INSERT INTO support_threads (user_id, topic, prev_id, about, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(userId, topic, prev, about, now(), now());
    return threadGet(id);
  }
  const view = (m, mineIsStaff) => ({ id: m.id, mine: mineIsStaff ? m.staff_id !== null : m.staff_id === null, body: m.body, photo: m.photo ? `/uploads/${m.photo}` : null, ...h.attach.view(m), createdAt: m.created_at, read: !!m.read_at, staff: m.staff_id !== null, ...(mineIsStaff && m.deleted_at ? { removed: { at: m.deleted_at, readAt: m.staff_id === null ? null : m.read_at } } : {}) });
  const list = (threadId, after, all = false) => db.prepare(`SELECT * FROM ${all ? 'support_messages' : 'support_live'} WHERE thread_id = ? AND id > ? ORDER BY id LIMIT 500`).all(threadId, after);
  const idsOf = (userId) => db.prepare('SELECT id FROM support_threads WHERE user_id = ? ORDER BY id').all(userId).map((t) => t.id);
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
    return { body, photo, video, file, t: parseInt(b.t, 10) || 0, prev: parseInt(b.prev, 10) || 0, about: str(b.about, 60), fresh: !!b.new, work: !!b.work };
  }
  function post(threadId, staffId, { body, photo, video = '', file = '' }) {
    const t = now();
    const info = db.prepare('INSERT INTO support_messages (thread_id, staff_id, body, photo, video, file, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(threadId, staffId, body, photo, video, file, t);
    h.attach.markUsed(file);
    db.prepare('UPDATE support_threads SET updated_at = ? WHERE id = ?').run(t, threadId);
    return db.prepare('SELECT * FROM support_messages WHERE id = ?').get(info.lastInsertRowid);
  }

  const MINE = 'thread_id IN (SELECT id FROM support_threads WHERE user_id = ?)';
  const unreadFor = (userId) => db.prepare(`SELECT COUNT(*) AS n FROM support_live WHERE ${MINE} AND staff_id IS NOT NULL AND read_at IS NULL`).get(userId).n;

  // Строка «Поддержка Торганы» в списке переписок (GET /api/conversations) — как обычный чат: последнее сообщение, время,
  // сколько ответов поддержки не прочитано. lastMine, как в переписках: 0 — последнее от поддержки, 1 — моё отправлено, 2 — моё прочитано.
  // null — сообщений ещё нет.
  const summaryFor = (userId) => {
    const m = db.prepare(`SELECT * FROM support_live WHERE ${MINE} ORDER BY id DESC LIMIT 1`).get(userId);
    if (!m) return null;
    return { lastBody: h.attach.preview(m).slice(0, 200), updatedAt: m.created_at, lastMine: m.staff_id !== null ? 0 : m.read_at ? 2 : 1, unread: unreadFor(userId) };
  };

  // ---------- пользователь ----------
  // 1.142.0: удалённому модератором аккаунту поддержка — единственный путь назад, поэтому писать сюда можно и с ним.
  const person = (ctx) => (ctx.user && ctx.user.deactivated_at && !ctx.user.is_blocked ? ctx.user : requireUser(ctx));
  /** Вопрос для человека: состояние, первое сообщение (по нему узнают вопрос в списке) и к чему он приложен. */
  const question = (t) => {
    const first = db.prepare('SELECT * FROM support_live WHERE thread_id = ? ORDER BY id LIMIT 1').get(t.id);
    const last = db.prepare('SELECT * FROM support_live WHERE thread_id = ? ORDER BY id DESC LIMIT 1').get(t.id);
    const { state, closesAt, closedAt, why } = stateOf(t);
    return { id: t.id, no: numberOf(t.id), topic: topicName(t.topic), topicKey: t.topic, state, closesAt, closedAt, why, helped: t.helped === null ? null : !!t.helped, about: aboutOf(db, t.about), text: first ? h.attach.preview(first).slice(0, 160) : '',
      at: last ? last.created_at : t.updated_at, unread: db.prepare('SELECT COUNT(*) AS n FROM support_live WHERE thread_id = ? AND staff_id IS NOT NULL AND read_at IS NULL').get(t.id).n };
  };
  const mineOr404 = (u, id) => { sweep(); const t = threadGet(id); if (!t || t.user_id !== u.id) throw new HttpError(404, 'Вопрос не найден'); return t; };

  route('GET', '/api/support/questions', (ctx) => {
    const u = person(ctx); sweep();
    const items = db.prepare(`SELECT t.*, ${STATE} FROM support_threads t WHERE t.user_id = ? AND EXISTS (SELECT 1 FROM support_live m WHERE m.thread_id = t.id) ORDER BY t.updated_at DESC LIMIT 100`).all(u.id).map(question);
    return { items: items.sort((a, b) => (a.state === 'closed') - (b.state === 'closed') || b.at - a.at), open: items.filter((x) => x.state !== 'closed' && x.topicKey !== 'idea').length, max: MAX_OPEN };
  });
  const countOf = (uid) => db.prepare('SELECT COUNT(*) AS n FROM support_threads t WHERE t.user_id = ? AND EXISTS (SELECT 1 FROM support_live m WHERE m.thread_id = t.id)').get(uid).n;
  // Пока человек пишет: готовые ответы по словам. about — карточка того, к чему приложат вопрос.
  route('GET', '/api/support/hint', (ctx) => {
    const u = person(ctx); const q = str(ctx.query.get('q') || '', 500); const about = ctx.query.get('about');
    return { faq: hints(q), topic: guess(q), ...(about ? { about: aboutOf(db, about, u) } : {}) };
  });
  // ?t= — один вопрос. Без него — все сообщения подряд: так поддержку показывает приложение прежних версий.
  route('GET', '/api/support', (ctx) => {
    const u = person(ctx);
    const one = parseInt(ctx.query.get('t') || '0', 10) || 0;
    const ids = one ? [mineOr404(u, one).id] : idsOf(u.id);
    if (!h.presence.away(ctx.req)) ids.forEach((id) => markRead(id, true)); // вкладка свёрнута — ещё не прочитано
    const after = parseInt(ctx.query.get('after') || '0', 10) || 0;
    const gone = ids.flatMap((id) => goneIds(id).gone || []);
    return { messages: ids.flatMap((id) => list(id, after)).sort((a, b) => a.id - b.id).slice(-500).map((m) => view(m, false)), ...(gone.length ? { gone } : {}), ...(one ? { question: { ...question(threadGet(one)), others: countOf(u.id) - 1 } } : {}) };
  });

  // t — написать в открытый вопрос; new — задать новый (prev — продолжение закрытого, about — к чему он). Ни того ни другого не
  // прислало приложение прежних версий: пишет в открытый вопрос, а если такого нет — заводит новый. Тему узнаём по словам.
  route('POST', '/api/support/messages', async (ctx) => {
    const u = person(ctx);
    rateLimit(`support:${u.id}`, 30, 60 * 60 * 1000);
    const msg = await input(ctx, u, 2000);
    let t;
    if (msg.t) {
      t = mineOr404(u, msg.t);
      if (t.closed_at) throw new HttpError(409, 'Этот вопрос закрыт. Задайте новый');
    } else if (!msg.fresh) t = openOf(u.id) || newThread(u.id, u.deactivated_at ? 'desk' : guess(msg.body));
    else {
      sweep();
      const open = db.prepare("SELECT COUNT(*) AS n FROM support_threads t WHERE t.user_id = ? AND t.closed_at IS NULL AND t.topic != 'idea' AND EXISTS (SELECT 1 FROM support_live m WHERE m.thread_id = t.id)").get(u.id).n;
      if (open >= MAX_OPEN) throw new HttpError(409, `Открыто уже ${MAX_OPEN} вопроса. Закройте решённый или допишите в нём`);
      const old = msg.prev && threadGet(msg.prev); const prev = old && old.user_id === u.id ? old : null;
      const about = aboutOf(db, msg.about || (prev && prev.about), u); const said = guess(msg.body);
      // Слова важнее: «меня обманули» про своё объявление — всё равно обман. Не узнали по словам — тема того, к чему приложен.
      t = newThread(u.id, said !== 'other' && !prev ? said : about ? about.topic : prev && prev.topic ? prev.topic : said, prev && prev.id, about ? about.ref : '');
    }
    const m = post(t.id, null, msg);
    h.alerts.notifyAdmins('adm-support', { имя: u.name, текст: h.attach.preview(m).slice(0, 160) }, { url: `/admin?status=support&t=${m.thread_id}` }, u.id);
    return { message: view(m, false), t: t.id };
  });
  // «Помогло? Да» закрывает и сразу считается оценкой; после закрытия самого или модератором — «Помогли?».
  route('POST', '/api/support/:id/close', (ctx) => {
    const t = mineOr404(person(ctx), parseInt(ctx.params.id, 10));
    if (!t.closed_at) db.prepare("UPDATE support_threads SET closed_at = ?, closed_why = 'user', helped = CASE WHEN ? THEN 1 END WHERE id = ?").run(now(), t.answered_at ? 1 : 0, t.id);
    return { question: question(threadGet(t.id)) };
  });
  route('POST', '/api/support/:id/helped', async (ctx) => {
    const t = mineOr404(person(ctx), parseInt(ctx.params.id, 10));
    if (!t.closed_at || !t.answered_at) throw new HttpError(400, 'Оценить можно закрытый вопрос');
    db.prepare('UPDATE support_threads SET helped = ? WHERE id = ?').run((await readJson(ctx.req)).yes ? 1 : 0, t.id);
    return { question: question(threadGet(t.id)) };
  });

  // ---------- гость: аккаунта ещё нет ----------
  // 28.12 (владелец): код не пришёл — пишет в поддержку прямо с экрана, где вводят код. Диалог помнит браузер или
  // приложение (h.guest), ответ приходит туда же и на почту. Только текст: файлы без аккаунта не принимаем.
  // Закрытый вопрос гостя не открывается: следующее сообщение — новый вопрос.
  const guestThread = (g) => { sweep(); return g ? db.prepare('SELECT * FROM support_threads WHERE guest = ? AND user_id IS NULL ORDER BY id DESC LIMIT 1').get(g) : null; };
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
    if (th && !th.closed_at) db.prepare('UPDATE support_threads SET email = ?, name = ? WHERE id = ?').run(email, name, th.id); // исправил опечатку в почте — ответим на новую
    else { db.prepare("INSERT INTO support_threads (user_id, guest, name, email, topic, created_at, updated_at) VALUES (NULL, ?, ?, ?, 'acc', ?, ?)").run(g, name, email, t, t); th = guestThread(g); }
    const m = post(th.id, null, { body, photo: '' });
    h.alerts.notifyAdmins('adm-support', { имя: name, текст: body.slice(0, 160) }, { url: `/admin?status=support&t=${th.id}` });
    return { message: view(m, false) };
  });
  /** Регистрация закончена: вопросы гостя становятся его вопросами. */
  function adopt(guests, uid) {
    for (const g of new Set(guests.filter(Boolean))) db.prepare("UPDATE support_threads SET user_id = ?, guest = '' WHERE guest = ? AND user_id IS NULL").run(uid, g);
  }

  // 25.12 «Идеи и предложения» (меню ≡, владелец): идея приходит в поддержку отдельным вопросом с пометкой «💡 Идея» — модератор
  // отвечает человеку там же, а все идеи находятся поиском «Идея» в обращениях.
  route('POST', '/api/ideas', async (ctx) => {
    const u = requireUser(ctx);
    const b = await readJson(ctx.req);
    const topics = IDEA_TOPICS.filter((t) => Array.isArray(b.topics) && b.topics.includes(t));
    const text = str(b.text, 1500);
    if (!text && !topics.length) throw new HttpError(400, 'Выберите тему или напишите пару слов');
    rateLimit(`idea:${u.id}`, 10, 24 * 60 * 60 * 1000);
    const body = `💡 Идея${topics.length ? `: ${topics.join(', ')}` : ''}${text ? `\n${text}` : ''}`;
    const m = post(newThread(u.id, 'idea').id, null, { body, photo: '' });
    h.alerts.notifyAdmins('adm-support', { имя: u.name, текст: body.slice(0, 160) }, { url: `/admin?status=support&t=${m.thread_id}` }, u.id);
    return { ok: true };
  });

  // ---------- модераторы ----------
  // 1.81.0 (холст «Торгана — поддержка в модерации»): ждут ответа / все открытые / закрытые, поиск, сколько ждут.
  // «Ждут ответа» — и те, где модератор ещё разбирается (work): ответ за нами.
  // 21.12: вместо уровня — оценка по отзывам: «★ 4,9 · 12 отзывов».
  const ratingName = (uid) => { try { return h.reviews ? h.reviews.ratingText(h.reviews.ratingOf(uid)) : ''; } catch { return ''; } };
  const bizName = (u) => (u.biz_status === 'verified' ? `${u.biz_kind === 'ip' ? 'ИП' : 'Компания'} проверен${u.biz_kind === 'ip' ? '' : 'а'}` : '');

  route('GET', '/api/admin/support', (ctx) => {
    requireAdmin(ctx); sweep();
    const t0 = now();
    const f = ['waiting', 'all', 'closed'].includes(ctx.query.get('f')) ? ctx.query.get('f') : 'waiting';
    const q = str(ctx.query.get('q') || '', 80).toLowerCase().replace(/ё/g, 'е');
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const rows = db.prepare(`
      SELECT t.id, t.updated_at, t.closed_at, t.closed_why, t.work_at, t.reopened_at, t.topic, t.helped, t.seen_at, u.id AS uid, COALESCE(u.name, t.name) AS name, COALESCE(u.email, t.email) AS email, u.avatar, u.plan, u.plan_until, u.biz_status, u.biz_kind,
        (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status != 'deleted') AS listings,
        (SELECT body FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_body,
        (SELECT CASE WHEN photo != '' THEN '📷 Фото' WHEN video != '' THEN '🎬 Видео' WHEN file != '' THEN '📎 Файл' ELSE '' END FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_kind,
        (SELECT staff_id IS NOT NULL FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_staff,
        (SELECT read_at IS NOT NULL FROM support_live m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_read,
        (SELECT COUNT(*) FROM support_live m WHERE m.thread_id = t.id AND m.staff_id IS NULL AND m.read_at IS NULL) AS unread,
        ${STATE}
      FROM support_threads t LEFT JOIN users u ON u.id = t.user_id
      ${q ? `WHERE lower_ru(COALESCE(u.name, t.name)) LIKE ? ESCAPE '\\' OR lower_ru(COALESCE(u.email, t.email)) LIKE ? ESCAPE '\\' OR CAST(u.id AS TEXT) = ? OR CAST(t.id + 1000 AS TEXT) = ?
        OR EXISTS (SELECT 1 FROM support_live m WHERE m.thread_id = t.id AND lower_ru(m.body) LIKE ? ESCAPE '\\')` : ''}
      ORDER BY t.updated_at DESC LIMIT 500`).all(...(q ? [like, like, q, q.replace(/^№\s*/, ''), like] : []));
    const all = rows.map((r) => {
      const pro = r.plan === 'pro' && r.plan_until > t0;
      return {
        id: r.id, updatedAt: r.updated_at, user: { id: r.uid || 0, name: r.name, email: r.email, avatar: r.avatar ? `/uploads/${r.avatar}` : '' }, guest: !r.uid,
        pro, rating: r.uid ? ratingName(r.uid) : '', biz: r.uid ? bizName(r) : '', listings: r.listings,
        lastBody: r.last_body || r.last_kind || '', lastStaff: !!r.last_staff, lastRead: !!(r.last_staff && r.last_read), seen: r.uid ? h.presence.of(r.uid) : h.presence.guest(r), unread: r.unread, no: numberOf(r.id), topic: topicName(r.topic), helped: r.helped === null ? null : !!r.helped, ...stateOf(r)
      };
    });
    const waiting = all.filter((x) => x.waiting || x.work);
    const pick = f === 'waiting' ? waiting : all.filter((x) => (f === 'closed' ? x.closed : !x.closed));
    // Ждущие — сначала «Магазин Про» (1.32), потом кто ждёт дольше; остальные — по последнему сообщению.
    if (f === 'waiting') pick.sort((a, b) => (a.work - b.work) || (b.pro - a.pro) || (a.waitSince - b.waitSince));
    return {
      items: pick.slice(0, 200),
      counts: { waiting: waiting.length, all: all.filter((x) => !x.closed).length, closed: all.filter((x) => x.closed).length },
      oldest: waiting.length ? Math.min(...waiting.map((x) => x.waitSince)) : null,
      work: waiting.filter((x) => x.work).length,
      helped: db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(helped), 0) AS yes FROM support_threads WHERE helped IS NOT NULL AND closed_at > ?').get(t0 - 90 * 24 * 3600 * 1000)
    };
  });

  const threadById = (id) => {
    sweep();
    const t = threadGet(parseInt(id, 10));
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
    const past = db.prepare(`SELECT t.*, ${STATE} FROM support_threads t WHERE t.user_id = ? AND EXISTS (SELECT 1 FROM support_live m WHERE m.thread_id = t.id) ORDER BY t.id DESC LIMIT 50`).all(u.id);
    return {
      id: u.id, name: u.name, email: u.email, emailVerified: !!u.email_verified, phone: u.phone || '', phoneVerified: !!u.phone_verified,
      avatar: u.avatar ? `/uploads/${u.avatar}` : '', since: u.created_at, city, blocked: !!u.is_blocked,
      rating: ratingName(u.id), deals: facts ? facts.total : 0, plan: plan ? plan.name : '', biz: bizName(u),
      listings: { total: Object.values(by).reduce((a, b) => a + b, 0), active: by.active || 0, pending: by.pending || 0, rejected: by.rejected || 0, declined: by.declined || 0, other: Object.entries(by).filter(([k]) => !['active', 'pending', 'rejected', 'declined'].includes(k)).reduce((a, [, b]) => a + b, 0) },
      last: last.map((l) => ({ id: l.id, title: l.title, status: l.status, price: l.price, views: l.views || 0, reason: l.reject_reason || '', rejectFinal: !!l.reject_final })),
      complaints: n('SELECT COUNT(*) AS n FROM reports r JOIN listings l ON l.id = r.listing_id WHERE l.user_id = ? AND r.resolved_at IS NULL'),
      asks: past.length, past: past.slice(0, 8).map((t) => ({ id: t.id, no: numberOf(t.id), topic: topicName(t.topic), at: t.updated_at, state: stateOf(t).state, helped: t.helped === null ? null : !!t.helped }))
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
      thread: { id: t.id, no: numberOf(t.id), topic: topicName(t.topic), about: aboutOf(db, t.about), prev: t.prev_id, prevNo: t.prev_id ? numberOf(t.prev_id) : 0, helped: t.helped === null ? null : !!t.helped, ...stateOf(t), seen: u ? h.presence.of(u.id) : h.presence.guest(t), reply: last && last.staff_id !== null ? { at: last.created_at, readAt: last.read_at } : null },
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

  // «Решено», «Открыть снова» и «Разбираемся» (ответ за нами — сам не закроется).
  const ACTS = { close: "closed_at = ?, closed_why = 'staff', work_at = NULL", reopen: "closed_at = NULL, closed_why = '', helped = NULL, warned_at = NULL, reopened_at = ?", work: 'work_at = ?' };
  for (const [act, set] of Object.entries(ACTS)) {
    route('POST', `/api/admin/support/:id/${act}`, (ctx) => {
      const admin = requireAdmin(ctx);
      const t = threadById(ctx.params.id);
      db.prepare(`UPDATE support_threads SET ${set} WHERE id = ?`).run(now(), t.id);
      if (act === 'close') markRead(t.id, false);
      audit(admin, `support-${act}`, { userId: t.user_id }, {});
      return { thread: stateOf(threadGet(t.id)) };
    });
  }

  route('POST', '/api/admin/support/:id/messages', async (ctx) => {
    const admin = requireAdmin(ctx);
    const t = threadById(ctx.params.id);
    const msg = await input(ctx, admin, 4000);
    const m = post(t.id, admin.id, msg);
    markRead(t.id, false); // ответили — значит, прочитали (иначе у отвеченного обращения висит «1»)
    // Ответили в закрытый — он снова открыт. work — «ещё разбираемся»: слово остаётся за нами.
    db.prepare("UPDATE support_threads SET closed_at = NULL, closed_why = '', warned_at = NULL, work_at = ? WHERE id = ?").run(msg.work ? now() : null, t.id);
    const text = h.attach.preview(m);
    audit(admin, 'support-reply', { userId: t.user_id }, { text: text.slice(0, 200) });
    if (!t.user_id) { mailer.notifyGuest(t, text); return { message: view(m, true) }; }
    mailer.notifySupport(t.user_id, text, t.id);
    h.alerts.notify(t.user_id, 'support', { текст: text.slice(0, 180) }, { url: `/messages/support?t=${t.id}`, tag: 'support', urgent: true });
    return { message: view(m, true) };
  });

  // Модератор открывает диалог с пользователем из его карточки (даже если тот ещё не писал).
  route('POST', '/api/admin/users/:id/support', (ctx) => {
    requireAdmin(ctx);
    const uid = parseInt(ctx.params.id, 10);
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid)) throw new HttpError(404, 'Пользователь не найден');
    return { thread: (openOf(uid) || newThread(uid, 'mod')).id };
  });

  run();
  return { unreadFor, summaryFor, adopt };
};
