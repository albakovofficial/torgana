'use strict';
// Переписка покупателя и продавца: список диалогов, сообщения с фото, видео и файлами, ответы на сообщения,
// правка в течение 48 часов, «печатает…», прочитано, скорость ответа продавца.
module.exports = function chat({ route, db, h }) {
  const { HttpError, requireUser, readJson, rateLimit, now, str, attach, photoUrl } = h;
  const DAY = 24 * 3600 * 1000;

  // 1.43.0: как быстро отвечает продавец — по его чатам за 30 дней (первое сообщение покупателя → первый ответ продавца).
  // Только при 5+ таких чатах; чат без ответа считается, когда покупатель ждёт больше суток. Пересчёт — не чаще раза в 10 минут.
  const replyCache = new Map();
  const REPLY_TTL = process.env.REPLY_CACHE_MS ? Number(process.env.REPLY_CACHE_MS) : 10 * 60 * 1000; // в тестах — 1
  function replyStats(sellerId) {
    const t = now();
    const hit = replyCache.get(sellerId);
    if (hit && hit.at > t - REPLY_TTL) return hit.v;
    // 1.77.0: по перепискам с покупателями, подтвердившими телефон; если таких меньше 5 — по всем (решение 12 декабря:
    // иначе честный продавец, чьи покупатели без телефона, не поднимется выше «Надёжного»).
    const rows = db.prepare(`SELECT c.id, b.phone_verified AS phone, (SELECT MIN(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id = c.buyer_id) AS asked
      FROM conversations c JOIN users b ON b.id = c.buyer_id
      WHERE c.seller_id = ? AND c.created_at > ? ORDER BY c.id DESC LIMIT 200`).all(sellerId, t - 30 * DAY);
    const firstReply = db.prepare("SELECT MIN(created_at) AS at FROM messages WHERE conversation_id = ? AND sender_id = ? AND created_at >= ? AND auto = 0 AND kind != 'help'"); // 1.72.0: автоответ — не ответ; 1.75.0: «позвал поддержку» — тоже
    const answered = rows.filter((r) => r.asked).map((r) => {
      const at = firstReply.get(r.id, sellerId, r.asked).at;
      return { phone: !!r.phone, delay: at ? at - r.asked : null, counts: !!at || t - r.asked > DAY };
    }).filter((r) => r.counts);
    const withPhone = answered.filter((r) => r.phone);
    const list = withPhone.length >= 5 ? withPhone : answered;
    const delays = list.filter((r) => r.delay !== null).map((r) => r.delay);
    const total = list.length;
    let v = null;
    if (total >= 5) {
      delays.sort((a, b) => a - b);
      const med = delays.length ? delays[Math.floor(delays.length / 2)] : null;
      const H = 3600 * 1000;
      v = { rate: Math.round((delays.length / total) * 10), time: med === null ? '' : med <= H ? 'hour' : med <= 3 * H ? 'hours' : med <= DAY ? 'day' : 'days' };
    }
    if (replyCache.size > 5000) replyCache.clear();
    replyCache.set(sellerId, { at: t, v });
    return v;
  }

  function unreadCount(userId) {
    const own = db.prepare(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE (c.buyer_id = ? OR c.seller_id = ?) AND m.sender_id != ? AND m.read_at IS NULL`).get(userId, userId, userId).n;
    // 1.72.0: сотрудник видит и непрочитанные в чатах магазинов, где работает
    return own + shopsOf(userId).reduce((n, s) => n + db.prepare(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE c.seller_id = ? AND m.sender_id != ? AND m.read_at IS NULL`).get(s.id, s.id).n, 0);
  }
  const shopsOf = (userId) => (h.shoptools ? h.shoptools.shopsOf(userId) : []);

  // 1.74.0: удалить чат из своего списка — только у себя; вернётся, когда придёт новое сообщение.
  db.exec(`CREATE TABLE IF NOT EXISTS conv_hidden (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    at INTEGER NOT NULL,
    PRIMARY KEY (user_id, conversation_id)
  )`);
  const hiddenOf = (uid) => new Map(db.prepare('SELECT conversation_id, at FROM conv_hidden WHERE user_id = ?').all(uid).map((r) => [r.conversation_id, r.at]));

  // 27.12: рамка, аватарка, обложка и имя собеседника; ничего не надето — поля нет.
  const styled = (id) => { const s = h.style.of(id); return s ? { style: s } : {}; };

  // Диалоги человека (uid); shop — только чаты магазина uid как продавца (для сотрудника).
  function listRows(uid, shop) {
    return db.prepare(`
      SELECT c.id, c.listing_id, c.buyer_id, c.seller_id, c.updated_at, l.title, l.price, l.price_unit, l.status,
        (SELECT COALESCE(NULLIF(p.thumb, ''), p.file) FROM uploads p WHERE p.listing_id = l.id ORDER BY p.position LIMIT 1) AS photo,
        ou.id AS other_id, ou.name AS other_name, ou.avatar AS other_avatar,
        (SELECT MAX(m.id) FROM messages m WHERE m.conversation_id = c.id) AS last_id,
        (SELECT CASE WHEN m.sender_id = ? THEN (CASE WHEN m.read_at IS NULL THEN 1 ELSE 2 END) ELSE 0 END FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_mine,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id != ? AND m.read_at IS NULL) AS unread
      FROM conversations c
      JOIN listings l ON l.id = c.listing_id
      JOIN users ou ON ou.id = CASE WHEN c.buyer_id = ? THEN c.seller_id ELSE c.buyer_id END
      WHERE ${shop ? 'c.seller_id = ?' : 'c.buyer_id = ? OR c.seller_id = ?'}
      ORDER BY c.updated_at DESC`).all(uid, uid, uid, ...(shop ? [uid] : [uid, uid]));
  }
  function listItems(uid, rows, shop) {
    const mine = new Set(h.blocks.hiddenFor(uid));
    const ids = rows.map((r) => r.last_id).filter(Boolean);
    const last = new Map(ids.length ? db.prepare(`SELECT * FROM messages WHERE id IN (${ids.join(',')})`).all().map((m) => [m.id, m]) : []);
    return rows.map((r) => ({
        id: r.id, listingId: r.listing_id, title: r.title, price: r.price, priceUnit: r.price_unit, status: r.status,
        photo: photoUrl(r.photo), other: { id: r.other_id, name: r.other_name, avatar: photoUrl(r.other_avatar), ...styled(r.other_id) }, lastBody: last.has(r.last_id) ? h.safety.preview(last.get(r.last_id), uid) : '',
        unread: r.unread, updatedAt: r.updated_at, role: r.buyer_id === uid ? 'buyer' : 'seller', blocked: mine.has(r.other_id),
        lastMine: r.last_mine || 0, // 1.55.0: последнее — моё: 1 — отправлено, 2 — прочитано
        ...(shop ? { shop } : {}) // 1.72.0: чат магазина, где я сотрудник
      }));
  }

  route('GET', '/api/conversations', (ctx) => {
    const u = requireUser(ctx);
    const items = listItems(u.id, listRows(u.id, false), null);
    for (const s of shopsOf(u.id)) items.push(...listItems(s.id, listRows(s.id, true), s));
    const hidden = hiddenOf(u.id);
    // support — закреплённая строка поддержки: последнее сообщение, время, непрочитанные (lib/support.js); null — диалога ещё нет.
    return { items: items.filter((i) => !(hidden.get(i.id) >= i.updatedAt)).sort((a, b) => b.updatedAt - a.updatedAt), support: h.support.summaryFor(u.id) };
  });

  route('POST', '/api/conversations', async (ctx) => {
    return { id: startChat(requireUser(ctx), parseInt((await readJson(ctx.req)).listingId, 10)) };
  });
  // Диалог по объявлению: прежний или новый. Нужен и портфолио — «Хочу так же» (lib/works.js).
  function startChat(u, listingId) {
    const l = h.loadListing(listingId);
    if (!l || l.status !== 'active') throw new HttpError(404, 'Объявление недоступно');
    if (l.user_id === u.id) throw new HttpError(400, 'Это ваше объявление');
    if (l.is_demo) throw new HttpError(400, 'Это пример объявления — продавца нет, написать ему нельзя'); // 1.67.0
    const existing = db.prepare('SELECT id FROM conversations WHERE listing_id = ? AND buyer_id = ?').get(listingId, u.id);
    if (existing) return existing.id;
    h.blocks.assertCanWrite(u.id, l.user_id);
    rateLimit(`conv:${u.id}`, 30, 60 * 60 * 1000); // 1.41.0: защита от рассылки — не больше 30 новых диалогов в час
    h.safety.assertCanStart(u); // 1.75.0: рассылка — диалоги закрыты на сутки; без телефона — 10 в сутки
    const t = now();
    const info = db.prepare('INSERT INTO conversations (listing_id, buyer_id, seller_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(listingId, u.id, l.user_id, t, t);
    return Number(info.lastInsertRowid);
  }

  route('DELETE', '/api/conversations/:id', (ctx) => {
    const u = requireUser(ctx);
    const c = loadConversation(u, parseInt(ctx.params.id, 10));
    db.prepare('UPDATE messages SET read_at = ? WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL').run(now(), c.id, c.me);
    db.prepare('INSERT INTO conv_hidden (user_id, conversation_id, at) VALUES (?, ?, ?) ON CONFLICT (user_id, conversation_id) DO UPDATE SET at = excluded.at')
      .run(u.id, c.id, Math.max(now(), c.updated_at));
    return { ok: true };
  });

  // Фото в сообщении: своё загруженное фото, ещё не привязанное к объявлению и не фото профиля.
  function chatPhoto(u, file) {
    if (!file) return '';
    const f = String(file);
    const row = db.prepare('SELECT listing_id FROM uploads WHERE file = ? AND user_id = ?').get(f, u.id);
    if (!row || row.listing_id !== null || db.prepare('SELECT 1 FROM users WHERE avatar = ?').get(f)) throw new HttpError(400, 'Сначала загрузите фото');
    return f;
  }

  // c.me — от чьего имени человек в этом чате: свой id или, у сотрудника, id владельца магазина (c.asStaff).
  function loadConversation(u, id) {
    const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    if (c && (c.buyer_id === u.id || c.seller_id === u.id)) return { ...c, me: u.id, asStaff: false };
    if (c && h.shoptools && h.shoptools.isStaff(u.id, c.seller_id)) return { ...c, me: c.seller_id, asStaff: true };
    throw new HttpError(404, 'Диалог не найден');
  }
  // Подписи «Ответила Анна» — только для стороны магазина.
  function staffNames(rows) {
    const ids = [...new Set(rows.map((m) => m.staff_id).filter(Boolean))];
    return new Map(ids.length ? db.prepare(`SELECT id, name FROM users WHERE id IN (${ids.join(',')})`).all().map((r) => [r.id, r.name]) : []);
  }

  // 1.54.0: цитаты для ответов на сообщения — кто написал, начало текста, было ли фото (то же из одного диалога).
  function quotesOf(convId, ids, uid) {
    const want = [...new Set(ids.filter(Boolean).map(Number))];
    if (!want.length) return new Map();
    return new Map(db.prepare(`SELECT * FROM messages WHERE conversation_id = ? AND id IN (${want.join(',')})`).all(convId)
      .map((q) => [q.id, { id: q.id, mine: q.sender_id === uid, body: (q.body ? h.safety.preview(q, uid) : '').slice(0, 160), photo: !!q.photo, ...(q.video ? { video: true } : {}), ...(q.file ? { file: true } : {}), kind: q.kind }]));
  }

  route('GET', '/api/conversations/:id', (ctx) => {
    const u = requireUser(ctx);
    const c = loadConversation(u, parseInt(ctx.params.id, 10));
    const after = parseInt(ctx.query.get('after') || '0', 10) || 0;
    // 1.55.0: прочитано — только когда переписка на экране (seen=0 — вкладка свёрнута, сообщения не отмечаем).
    const me = c.me;
    if (ctx.query.get('seen') !== '0') db.prepare('UPDATE messages SET read_at = ? WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL').run(now(), c.id, me);
    const rows = db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND id > ? ORDER BY id LIMIT 500').all(c.id, after);
    const quotes = quotesOf(c.id, rows.map((m) => m.reply_to), me);
    const names = c.seller_id === me ? staffNames(rows) : null;
    const messages = rows.map((m) => msgView(m, me, quotes, names));
    // 1.57.0: изменённые сообщения — те, что поправили после ?edits= (время сервера из прошлого ответа, поле now).
    const since = parseInt(ctx.query.get('edits') || '0', 10) || 0;
    const edited = since ? db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND edited_at > ? AND id <= ?').all(c.id, since, after)
      .map((m) => ({ id: m.id, body: m.body, ...h.safety.view(m, me), editedAt: m.edited_at })) : [];
    const l = h.loadListing(c.listing_id, { deleted: true });
    const otherId = c.buyer_id === me ? c.seller_id : c.buyer_id;
    const other = db.prepare('SELECT * FROM users WHERE id = ?').get(otherId);
    const photo = db.prepare('SELECT file FROM uploads WHERE listing_id = ? ORDER BY position LIMIT 1').get(c.listing_id);
    return {
      conversation: { id: c.id, role: c.buyer_id === me ? 'buyer' : 'seller', ...(c.asStaff ? { staff: true, shop: { id: c.seller_id, name: shopTitle(c.seller_id) } } : {}) },
      deal: c.asStaff ? null : h.trades.chatState(u.id, c), // 1.46.0: «Сделка состоялась?»; сделку подтверждает только владелец
      listing: { id: l.id, title: l.title, price: l.price, priceUnit: l.price_unit, status: l.status, bargain: !!l.bargain, delivery: !!l.delivery, city: l.city, metro: l.metro || '', photo: photoUrl(photo && photo.file) },
      // 1.27: оценка собеседника — для колонки «Объявление и продавец» справа от чата
      other: { id: other.id, name: other.name, avatar: photoUrl(other.avatar), rep: h.trades.briefOf(other.id), badges: h.badgesOf(other), ...styled(other.id) }, // 27.11: значки — для печати у имени и «Телефон подтверждён»
      block: h.blocks.between(me, other.id), // 1.48.0: 'me' — я заблокировал, 'them' — меня
      safety: h.safety.convState(c, other.id), // 1.75.0: позвана ли поддержка, закрыт ли чат, причины для «Позвать поддержку» и жалобы

      offers: h.deals.offersOf(c.id), // состояния всех предложений — обновляются при каждом опросе
      // 1.55.0: как в мессенджерах — до какого моего сообщения собеседник дочитал (✓✓) и печатает ли он сейчас
      readUpTo: db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM messages WHERE conversation_id = ? AND sender_id = ? AND read_at IS NOT NULL').get(c.id, me).n,
      typing: typingNow(c.id, otherId),
      messages,
      edited,
      now: now()
    };
  });

  // Сообщение в ответе: текст, фото, видео, файл, ответ на сообщение, когда изменено.
  // names — имена сотрудников (только для стороны магазина): подпись «Ответила Анна».
  function msgView(m, uid, quotes, names) {
    return { id: m.id, mine: m.sender_id === uid, body: m.body, photo: photoUrl(m.photo), ...attach.view(m), kind: m.kind, offerId: m.offer_id,
      reply: m.reply_to ? quotes.get(m.reply_to) || null : null, createdAt: m.created_at, read: !!m.read_at, editedAt: m.edited_at || null,
      ...(m.work_id ? { work: h.works.inChat(m.work_id) } : {}), ...(m.sticker ? { sticker: m.sticker } : {}), ...(m.auto ? { auto: true } : {}), ...(names && m.staff_id && names.has(m.staff_id) ? { by: names.get(m.staff_id) } : {}),
      ...h.safety.view(m, uid) }; // 1.75.0: предупреждение, скрытая ссылка новичка, сообщения и строки поддержки
  }
  const shopTitle = (id) => { const o = db.prepare('SELECT name, biz_name, biz_status FROM users WHERE id = ?').get(id); return o ? (o.biz_status === 'verified' && o.biz_name) || o.name : ''; };

  // 1.57.0: изменить своё сообщение — текст, в течение 48 часов; предложение цены не меняется.
  const EDIT_MS = 48 * 3600 * 1000;
  route('PATCH', '/api/conversations/:id/messages/:mid', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`msg-edit:${u.id}`, 60, 60 * 1000);
    const c = loadConversation(u, parseInt(ctx.params.id, 10));
    const m = db.prepare('SELECT * FROM messages WHERE id = ? AND conversation_id = ?').get(parseInt(ctx.params.mid, 10), c.id);
    // своё: у сотрудника — его ответ от имени магазина, у владельца — не ответ сотрудника; автоответ не правится
    if (!m || m.sender_id !== c.me || m.auto || m.support || (c.asStaff ? m.staff_id !== u.id : !!m.staff_id)) throw new HttpError(404, 'Сообщение не найдено');
    if (m.sticker) throw new HttpError(400, 'Стикер не меняется');
    if (m.kind) throw new HttpError(400, 'Предложение цены не меняется — отзовите его и предложите новое');
    if (now() - m.created_at > EDIT_MS) throw new HttpError(400, 'Изменить можно в течение 48 часов после отправки');
    const body = str((await readJson(ctx.req)).body, 2000);
    if (!body && !m.photo && !m.video && !m.file) throw new HttpError(400, 'Пустое сообщение');
    const names = c.seller_id === c.me ? staffNames([m]) : null;
    if (body === m.body) return { message: msgView(m, c.me, quotesOf(c.id, [m.reply_to], c.me), names) };
    h.safety.inspect(body);
    db.prepare('UPDATE messages SET body = ?, edited_at = ? WHERE id = ?').run(body, now(), m.id);
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(m.id);
    return { message: msgView(row, c.me, quotesOf(c.id, [row.reply_to], c.me), names) };
  });

  // 1.55.0: «печатает…» — отметка в памяти на 6 секунд; страница шлёт её не чаще раза в 3 секунды, пока человек набирает текст.
  // Отправил сообщение — отметка снимается сразу.
  const TYPING_MS = 6000;
  const typingMarks = new Map();
  const typingNow = (convId, userId) => Date.now() - (typingMarks.get(`${convId}:${userId}`) || 0) < TYPING_MS;
  route('POST', '/api/conversations/:id/typing', (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`typing:${u.id}`, 60, 60 * 1000);
    const c = loadConversation(u, parseInt(ctx.params.id, 10));
    typingMarks.set(`${c.id}:${c.me}`, Date.now()); // сотрудник печатает — «печатает» магазин
    if (typingMarks.size > 5000) for (const [k, t] of typingMarks) if (Date.now() - t > TYPING_MS) typingMarks.delete(k);
    return { ok: true };
  });

  route('POST', '/api/conversations/:id/messages', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`msg:${u.id}`, 40, 60 * 1000);
    const c = loadConversation(u, parseInt(ctx.params.id, 10));
    const input = await readJson(ctx.req);
    const sticker = h.style.sticker(u, input.sticker); // 27.12: стикер; текст сообщения — его подпись
    const body = sticker ? sticker.text : str(input.body, 2000);
    const photo = sticker ? '' : chatPhoto(u, input.photo);
    const extra = attach.take(u, sticker ? {} : input); // 1.57.0: видео и файл
    const work = h.works.forMessage(input.workId, c.seller_id); // 1.147.0: «Хочу так же» — работа из портфолио продавца
    if (!body && !photo && !extra.video && !extra.file) throw new HttpError(400, 'Пустое сообщение');
    const me = c.me;
    const otherId = c.buyer_id === me ? c.seller_id : c.buyer_id;
    const other = db.prepare('SELECT deactivated_at, deleted_at, off_by, is_blocked FROM users WHERE id = ?').get(otherId);
    if (other && (other.deactivated_at || other.deleted_at)) throw new HttpError(400, other.off_by === 'moderator' ? 'Аккаунт собеседника удалён модератором — писать в этот чат больше нельзя' : 'Собеседник удалил аккаунт — сообщения не доставляются');
    if (other && other.is_blocked) throw new HttpError(400, 'Собеседник заблокирован модератором — писать в этот чат больше нельзя');
    h.blocks.assertCanWrite(me, otherId);
    const replyId = parseInt(input.replyTo, 10) || null; // 1.54.0: ответ — только на сообщение этого же диалога
    if (replyId && !db.prepare('SELECT 1 FROM messages WHERE id = ? AND conversation_id = ?').get(replyId, c.id)) throw new HttpError(400, 'Сообщение для ответа не найдено');
    h.safety.inspect(body); // ссылка на двойника Торганы — отказ
    const t = now();
    const info = db.prepare('INSERT INTO messages (conversation_id, sender_id, staff_id, body, photo, video, file, reply_to, sticker, work_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(c.id, me, c.asStaff ? u.id : null, body, photo, extra.video, extra.file, replyId, sticker ? sticker.id : '', work, t);
    attach.markUsed(extra.file);
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(t, c.id);
    typingMarks.delete(`${c.id}:${me}`); // отправил — уже не «печатает»
    const l = h.loadListing(c.listing_id, { deleted: true });
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(info.lastInsertRowid);
    h.safety.afterSend(c, me, otherId, row);
    const push = { имя: c.asStaff ? shopTitle(me) : u.name, объявление: l.title, текст: h.safety.preview(row, otherId).slice(0, 180) };
    h.alerts.notify(otherId, 'chat', push, { url: `/messages/${c.id}`, tag: `chat-${c.id}`, urgent: true, senderId: me }); // аватар собеседника — в push (1.104.0)
    if (me === c.buyer_id && h.shoptools) {
      for (const sid of h.shoptools.staffIds(c.seller_id)) h.alerts.notify(sid, 'chat', push, { url: `/messages/${c.id}`, tag: `chat-${c.id}`, urgent: true, senderId: me });
      h.shoptools.autoReply(c); // 1.72.0: нерабочее время — автоответ магазина
    }
    return { message: msgView(row, me, quotesOf(c.id, [replyId], me), c.seller_id === me ? staffNames([row]) : null) };
  });

  return { replyStats, unreadCount, chatPhoto, loadConversation, startChat };
};
