'use strict';
// 1.75.0: защита переписки от мошенников и помощь поддержки.
// - Предупреждения под сообщением собеседника считает сервер (lib/risk.js) — сайт и приложение показывают одно и то же.
// - Двойники домена Торганы (torgana-pay.ru, t0rgana.shop) — отказ при отправке. Остальные ссылки видны сразу,
//   с предупреждением; перед переходом сайт и приложение ещё раз предупреждают (1.76.0, решение владельца 11 декабря).
// - Рассылка: одна и та же ссылка или просьба о предоплате 3+ разным людям за сутки — новые диалоги закрываются на сутки,
//   аккаунт уходит модератору. Без подтверждённого телефона — не больше 10 новых диалогов в сутки.
// - «Позвать поддержку» в чат, если не могут решить спор; модератор подключается к переписке от имени
//   «Поддержки Торганы», его сообщения видят оба участника, нарушителя можно заблокировать прямо из чата.
// Всё, что ждёт модератора, — дела (chat_cases) в разделе модерации «Чаты».
const { riskOf, foreignLinks, isLookalike } = require('./risk');

const DAY = 24 * 3600 * 1000;
const SPAM_PEOPLE = 3;
const NEW_CHATS_NO_PHONE = 10;
const HELP_REASONS = ['Похоже на обман', 'Не можем договориться', 'Грубит', 'Другое'];
const SUPPORT_NAME = 'Поддержка Торганы';
// Строки в переписке (kind сообщения → текст; у «help» — свой текст тому, кто позвал).
const SYS = { 'support-in': `${SUPPORT_NAME} подключилась`, 'support-out': `${SUPPORT_NAME} завершила разговор` };

module.exports = function safety({ route, db, h }) {
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now } = h;

  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,                 -- help | spam
      author_id INTEGER, target_id INTEGER, message_id INTEGER,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open', -- open | joined (поддержка в чате) | done
      decision TEXT NOT NULL DEFAULT '',   -- approved | dismissed | blocked | closed
      created_at INTEGER NOT NULL, joined_by INTEGER, decided_by INTEGER, decided_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_chat_cases_status ON chat_cases(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_chat_cases_conv ON chat_cases(conversation_id, status);
    CREATE TABLE IF NOT EXISTS chat_marks (
      sender_id INTEGER NOT NULL, key TEXT NOT NULL, recipient_id INTEGER NOT NULL, at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chat_marks ON chat_marks(sender_id, key, at);
    -- 1.76.0: ссылки новичков больше не скрываются, на сообщения не жалуются — их открытые дела закрыты
    DROP INDEX IF EXISTS idx_chat_cases_report;
    UPDATE chat_cases SET status = 'done', decision = 'dismissed' WHERE kind IN ('link', 'report') AND status != 'done';
  `);

  const user = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const listingTitle = (c) => { const l = db.prepare('SELECT title FROM listings WHERE id = ?').get(c.listing_id); return l ? l.title : ''; };
  const openCase = (cid, kind) => db.prepare("SELECT * FROM chat_cases WHERE conversation_id = ? AND kind = ? AND status != 'done' ORDER BY id DESC LIMIT 1").get(cid, kind);
  function addCase(c, kind, { author = null, target = null, message = null, reason = '' }) {
    const info = db.prepare('INSERT INTO chat_cases (conversation_id, kind, author_id, target_id, message_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(c.id, kind, author, target, message, reason, now());
    return Number(info.lastInsertRowid);
  }
  // Строка в переписке от имени системы или поддержки.
  function post(c, senderId, kind, body, support = 0) {
    const t = now();
    const info = db.prepare('INSERT INTO messages (conversation_id, sender_id, body, kind, support, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(c.id, senderId, body, kind, support, t);
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(t, c.id);
    return Number(info.lastInsertRowid);
  }

  // ---------- отправка сообщения ----------
  /** Проверка текста перед отправкой или правкой: ссылка на двойника Торганы — отказ. */
  function inspect(body) {
    if (foreignLinks(body).some((x) => isLookalike(x.host))) throw new HttpError(400, 'Ссылки на сайты, похожие на Торгану, запрещены — так выманивают оплату. Настоящий адрес — torgana.ru');
  }
  /** После отправки: подсчёт рассылки. */
  function afterSend(c, senderId, otherId, row) {
    const keys = [...new Set([...foreignLinks(row.body).map((x) => x.host), ...((riskOf(row.body) || {}).k === 'prepay' ? ['prepay'] : [])])];
    if (!keys.length) return;
    const t = now();
    db.prepare('DELETE FROM chat_marks WHERE at < ?').run(t - 2 * DAY);
    const ins = db.prepare('INSERT INTO chat_marks (sender_id, key, recipient_id, at) VALUES (?, ?, ?, ?)');
    for (const k of keys) ins.run(senderId, k, otherId, t);
    const hit = keys.find((k) => db.prepare('SELECT COUNT(DISTINCT recipient_id) AS n FROM chat_marks WHERE sender_id = ? AND key = ? AND at > ?').get(senderId, k, t - DAY).n >= SPAM_PEOPLE);
    const s = user(senderId);
    if (!hit || s.is_admin || (s.chat_hold_until || 0) > t) return;
    db.prepare('UPDATE users SET chat_hold_until = ? WHERE id = ?').run(t + DAY, senderId);
    addCase(c, 'spam', { target: senderId, reason: hit === 'prepay' ? 'просьба о предоплате' : hit });
    h.alerts.notifyAdmins('adm-chat-spam', { имя: s.name, что: hit === 'prepay' ? 'просьбу о предоплате' : `ссылку ${hit}`, получателей: SPAM_PEOPLE }, { url: `/admin?status=chats&c=${c.id}` });
  }
  /** Можно ли начать новый диалог: рассылка — закрыто на сутки; без телефона — 10 новых в сутки. */
  function assertCanStart(u) {
    if ((u.chat_hold_until || 0) > now()) throw new HttpError(403, 'Новые диалоги временно закрыты: похоже на рассылку, модератор проверяет аккаунт');
    if (!u.phone_verified) rateLimit(`conv-new:${u.id}`, NEW_CHATS_NO_PHONE, DAY, 'Без подтверждённого телефона — не больше 10 новых диалогов в сутки. Подтвердите телефон в профиле');
  }

  // ---------- как сообщение видит участник ----------
  const isSys = (m) => m.kind === 'help' || SYS[m.kind] !== undefined || m.kind === 'sys';
  function sysText(m, uid) {
    if (m.kind === 'help') return m.sender_id === uid ? { body: 'Вы позвали поддержку', note: `Причина: ${m.body.toLowerCase()}` } : { body: 'В чат позвали поддержку Торганы' };
    return { body: SYS[m.kind] || m.body };
  }
  /** Поля сообщения для участника uid: строка системы, поддержка, ссылки (перед переходом — предупреждение), риск. */
  function view(m, uid) {
    if (isSys(m)) return { kind: 'sys', ...sysText(m, uid), ...(m.support ? { support: true } : {}) }; // support — строка от поддержки (с галочкой)
    const links = foreignLinks(m.body).map((x) => x.link);
    const out = links.length ? { links } : {};
    if (m.support) return { ...out, support: true, author: SUPPORT_NAME };
    if (m.sender_id !== uid && !m.kind) { const r = riskOf(m.body); if (r) out.risk = r; }
    return out;
  }
  /** Текст сообщения для списка, цитаты и push: строки системы и поддержки — своим текстом. */
  function preview(m, uid) {
    if (isSys(m)) return sysText(m, uid).body;
    if (m.support) return `${SUPPORT_NAME}: ${m.body}`;
    return h.attach.preview(m);
  }
  /** Состояние чата для участника: позвана ли поддержка, закрыт ли чат (собеседник заблокирован). */
  function convState(c, otherId) {
    const help = openCase(c.id, 'help');
    const other = user(otherId);
    return {
      help: help ? (help.status === 'joined' ? 'in' : 'wait') : null,
      closed: other && other.is_blocked ? `${other.name} заблокирован модератором. Писать в этот чат больше нельзя.` : null,
      helpReasons: HELP_REASONS
    };
  }

  // ---------- участник: позвать поддержку, если не могут решить спор ----------
  route('POST', '/api/conversations/:id/help', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`help:${u.id}`, 5, DAY);
    const c = h.loadConversation(u, parseInt(ctx.params.id, 10));
    const reason = String((await readJson(ctx.req)).reason || '');
    if (!HELP_REASONS.includes(reason)) throw new HttpError(400, 'Выберите, что случилось');
    if (openCase(c.id, 'help')) throw new HttpError(409, 'Поддержка уже позвана в этот чат');
    const mid = post(c, c.me, 'help', reason);
    addCase(c, 'help', { author: u.id, target: c.buyer_id === c.me ? c.seller_id : c.buyer_id, message: mid, reason });
    h.alerts.notifyAdmins('adm-chat-help', { объявление: listingTitle(c), имя: u.name, причина: reason.toLowerCase() }, { url: `/admin?status=chats&c=${c.id}` });
    return { ok: true };
  });

  // ---------- модератор: раздел «Чаты» ----------
  const person = (id) => { const p = id && user(id); return p ? { id: p.id, name: p.name, email: p.email, createdAt: p.created_at, phone: !!p.phone_verified, blocked: !!p.is_blocked, holdUntil: p.chat_hold_until || null } : null; };
  const caseJson = (r) => ({ id: r.id, kind: r.kind, reason: r.reason, status: r.status, at: r.created_at, conversationId: r.conversation_id, author: person(r.author_id), target: person(r.target_id) });
  const ORDER = "CASE kind WHEN 'help' THEN 0 ELSE 1 END, created_at";
  const pendingCount = () => db.prepare("SELECT COUNT(*) AS n FROM chat_cases WHERE status = 'open'").get().n;

  route('GET', '/api/admin/chats', (ctx) => {
    requireAdmin(ctx);
    const rows = db.prepare(`SELECT * FROM chat_cases WHERE status != 'done' ORDER BY ${ORDER} LIMIT 200`).all();
    return { cases: rows.map((r) => ({ ...caseJson(r), listing: listingTitle(db.prepare('SELECT listing_id FROM conversations WHERE id = ?').get(r.conversation_id) || {}) })) };
  });

  const convOr404 = (id) => { const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id); if (!c) throw new HttpError(404, 'Диалог не найден'); return c; };
  route('GET', '/api/admin/chats/:id', (ctx) => {
    requireAdmin(ctx);
    const c = convOr404(parseInt(ctx.params.id, 10));
    const l = db.prepare('SELECT id, title, price FROM listings WHERE id = ?').get(c.listing_id) || { id: c.listing_id, title: '', price: null };
    const names = new Map([[c.buyer_id, 'buyer'], [c.seller_id, 'seller']]);
    const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 300').all(c.id).reverse().map((m) => ({
      id: m.id, at: m.created_at, side: isSys(m) ? 'sys' : m.support ? 'support' : names.get(m.sender_id) || 'staff', body: isSys(m) ? sysText(m, 0).body : m.body,
      photo: h.photoUrl(m.photo), risk: !m.support && !isSys(m) && !m.kind ? (riskOf(m.body) || {}).k || null : null }));
    const help = openCase(c.id, 'help');
    return { id: c.id, listing: l, buyer: person(c.buyer_id), seller: person(c.seller_id), messages, help: help ? help.status : null,
      cases: db.prepare(`SELECT * FROM chat_cases WHERE conversation_id = ? AND status != 'done' ORDER BY ${ORDER}`).all(c.id).map(caseJson) };
  });

  // Поддержка входит в чат: открытое «зовут на помощь» → «в чате»; без него — модератор подключается сам.
  route('POST', '/api/admin/chats/:id/join', (ctx) => {
    const admin = requireAdmin(ctx);
    const c = convOr404(parseInt(ctx.params.id, 10));
    const help = openCase(c.id, 'help');
    if (help && help.status === 'joined') throw new HttpError(409, 'Поддержка уже в этом чате');
    if (help) db.prepare("UPDATE chat_cases SET status = 'joined', joined_by = ? WHERE id = ?").run(admin.id, help.id);
    else db.prepare("INSERT INTO chat_cases (conversation_id, kind, reason, status, joined_by, created_at) VALUES (?, 'help', 'Модератор подключился сам', 'joined', ?, ?)").run(c.id, admin.id, now());
    post(c, admin.id, 'support-in', SYS['support-in'], 1);
    notifyBoth(c, SYS['support-in']);
    h.audit(admin, 'chat-joined', { userId: c.buyer_id }, { conversation: c.id });
    return { ok: true };
  });

  route('POST', '/api/admin/chats/:id/messages', async (ctx) => {
    const admin = requireAdmin(ctx);
    rateLimit(`sup-msg:${admin.id}`, 60, 60 * 1000);
    const c = convOr404(parseInt(ctx.params.id, 10));
    const help = openCase(c.id, 'help');
    if (!help || help.status !== 'joined') throw new HttpError(400, 'Сначала подключитесь к чату');
    const body = str((await readJson(ctx.req)).body, 2000);
    if (!body) throw new HttpError(400, 'Пустое сообщение');
    post(c, admin.id, '', body, 1);
    notifyBoth(c, body);
    return { ok: true };
  });

  route('POST', '/api/admin/chats/:id/close', (ctx) => {
    const admin = requireAdmin(ctx);
    const c = convOr404(parseInt(ctx.params.id, 10));
    const help = openCase(c.id, 'help');
    if (!help) throw new HttpError(400, 'Поддержка не в этом чате');
    decide(help, admin, 'closed');
    if (help.status === 'joined') post(c, admin.id, 'support-out', SYS['support-out'], 1);
    h.audit(admin, 'chat-closed', { userId: c.buyer_id }, { conversation: c.id });
    return { ok: true };
  });

  // Решение по рассылке: approved — снять запрет на новые диалоги, dismissed — закрыть дело, запрет истечёт сам.
  route('POST', '/api/admin/chats/cases/:id', async (ctx) => {
    const admin = requireAdmin(ctx);
    const r = db.prepare("SELECT * FROM chat_cases WHERE id = ? AND status != 'done'").get(parseInt(ctx.params.id, 10));
    if (!r || r.kind === 'help') throw new HttpError(404, 'Дело не найдено');
    const decision = (await readJson(ctx.req)).decision;
    if (!['approved', 'dismissed'].includes(decision)) throw new HttpError(400, 'Неизвестное решение');
    if (decision === 'approved') db.prepare('UPDATE users SET chat_hold_until = NULL WHERE id = ?').run(r.target_id);
    decide(r, admin, decision);
    h.audit(admin, `chat-${r.kind}-${decision}`, { userId: r.target_id }, { conversation: r.conversation_id, reason: r.reason });
    return { ok: true };
  });

  // Заблокировать участника прямо из чата: строка в переписке, его открытые дела закрыты как «заблокирован».
  route('POST', '/api/admin/chats/:id/block', async (ctx) => {
    const admin = requireAdmin(ctx);
    const c = convOr404(parseInt(ctx.params.id, 10));
    const b = await readJson(ctx.req);
    const target = user(parseInt(b.userId, 10));
    if (!target || (target.id !== c.buyer_id && target.id !== c.seller_id)) throw new HttpError(400, 'Это не участник чата');
    h.setBlocked(admin, target, true, str(b.reason, 500));
    post(c, admin.id, 'sys', `${target.name} заблокирован модератором. Писать в этот чат больше нельзя.`, 1);
    for (const r of db.prepare("SELECT * FROM chat_cases WHERE status != 'done' AND (target_id = ? OR (conversation_id = ? AND kind = 'help'))").all(target.id, c.id)) decide(r, admin, 'blocked');
    return { ok: true };
  });

  function decide(r, admin, decision) {
    db.prepare("UPDATE chat_cases SET status = 'done', decision = ?, decided_by = ?, decided_at = ? WHERE id = ?").run(decision, admin.id, now(), r.id);
  }
  function notifyBoth(c, text) {
    const title = listingTitle(c);
    for (const uid of [c.buyer_id, c.seller_id]) h.alerts.notify(uid, 'chat', { имя: SUPPORT_NAME, объявление: title, текст: text.slice(0, 180) }, { url: `/messages/${c.id}`, tag: `chat-${c.id}`, urgent: true });
  }

  return { inspect, afterSend, assertCanStart, view, preview, convState, pendingCount };
};
