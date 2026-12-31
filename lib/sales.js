'use strict';
// Почему сняли объявление и сколько продано на Торгане (решение владельца 31 декабря: «счётчик идёт только где продано на Торгане»,
// «обязательно придумай схему от накруток»). Счётчик — из двух частей:
//   подтверждённые — сделка, где «Сделка состоялась» нажали обе стороны (lib/trades.js, проверки — lib/trade-check.js);
//   без подтверждения — продавец выбрал «Продано на Торгане», а покупатель не ответил или его нет в списке. Верим, но проверяем:
//     young  — объявление висело меньше 48 часов (как у сделок);
//     nobody — по объявлению не было живой переписки: телефон покупателям не показываем, договариваются только в чате;
//     again  — такое же объявление этого продавца уже продано за 30 дней (завёл заново, чтобы «продать» ещё раз);
//     net    — названный покупатель заходил из той же сети, что и продавец;
//     limit  — не больше 3 в сутки и 10 за 30 дней: у кого продаж больше, тому нужны подтверждения;
//     denied — покупатель ответил «Нет»; held — модератор снял продажи за накрутку, полгода считаем только подтверждённые.
//   Одно объявление — одна продажа; опубликовал снова — продажа без подтверждения снимается.
// Подозрительных продавцов модератор видит в «Ждут решения» (suspect). Прежние «Продано» (до этой версии) остаются в счёте.
const { NO_SALE, alive, env } = require('./trade-check');
const { dbTools, MSK, dayOf } = require('./util');

const DAY = 24 * 3600 * 1000;
const LISTING_AGE = env('REP_LISTING_AGE_H', 48) * 3600 * 1000;
const PER_DAY = env('SALES_PER_DAY', 3);
const PER_MONTH = env('SALES_PER_MONTH', 10);
const HELD_DAYS = 180;
const PAUSE_DAYS = 7;
const REASONS = ['here', 'elsewhere', 'keep', 'pause', 'other'];
// Почему продажа не в счёте — одни слова продавцу на сайте и в приложении.
const WHY = {
  young: 'Объявление висело меньше 48 часов', nobody: 'По объявлению никто не переписывался с вами в чате',
  again: 'Такое же объявление вы уже продали за последние 30 дней', net: 'Покупатель заходил из той же сети, что и вы',
  limit: `Без подтверждения засчитываем до ${PER_DAY} продаж в день и ${PER_MONTH} в месяц`,
  denied: 'Покупатель ответил, что сделки не было', held: 'Пока засчитываем только продажи, которые подтвердил покупатель', dropped: 'Модератор не засчитал продажу'
};
const SUSPECT = {
  denied: 'Покупатели отвечают, что сделки не было', silent: 'Много продаж, и ни одну не подтвердили', tries: 'Часто отмечает продажи, которые не проходят проверку'
};

module.exports = function sales({ route, db, h }) {
  const { num } = dbTools(db);
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now, photoUrl } = h;
  db.exec(`
    CREATE TABLE IF NOT EXISTS listing_removals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL, seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
      src TEXT NOT NULL DEFAULT '', -- '' — шторка, deal — сделка в чате, old — прежнее приложение, before — до этой версии
      conversation_id INTEGER, buyer_id INTEGER, days INTEGER,
      counted INTEGER NOT NULL DEFAULT 0, flag TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL, undone_at INTEGER, remind_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_removals_seller ON listing_removals(seller_id, reason, counted);
    CREATE INDEX IF NOT EXISTS idx_removals_listing ON listing_removals(listing_id);
    CREATE INDEX IF NOT EXISTS idx_removals_at ON listing_removals(created_at);
    CREATE TABLE IF NOT EXISTS sales_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      why TEXT NOT NULL, created_at INTEGER NOT NULL, decision TEXT NOT NULL DEFAULT '', decided_at INTEGER, decided_by INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sales_checks ON sales_checks(decision, seller_id);
  `);
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'sales_held_until')) db.exec('ALTER TABLE users ADD COLUMN sales_held_until INTEGER NOT NULL DEFAULT 0');
  if (!db.setting('sales-imported')) {
    db.exec("INSERT INTO listing_removals (listing_id, seller_id, title, reason, src, counted, created_at) SELECT id, user_id, title, 'here', 'before', 1, updated_at FROM listings WHERE status = 'sold'");
    db.saveSetting('sales-imported', { at: now() });
  }

  const LIVE = "undone_at IS NULL AND reason = 'here'";
  const SURE = `EXISTS (SELECT 1 FROM deals d JOIN users b ON b.id = d.buyer_id WHERE d.listing_id = r.listing_id AND d.counted = 1 AND ${alive('b')})`;
  /** Продано на Торгане: всего и сколько подтвердили покупатели. */
  function of(uid) {
    const u = db.prepare('SELECT sales_held_until, fraud_until FROM users WHERE id = ?').get(uid);
    if (!u) return { total: 0, confirmed: 0 };
    const confirmed = num(`SELECT COUNT(*) AS n FROM deals d JOIN users b ON b.id = d.buyer_id WHERE d.seller_id = ? AND d.counted = 1 AND ${alive('b')}`, uid);
    const held = Math.max(u.sales_held_until, u.fraud_until || 0) > now();
    const open = held ? 0 : num(`SELECT COUNT(DISTINCT r.listing_id) AS n FROM listing_removals r WHERE r.seller_id = ? AND ${LIVE} AND r.counted = 1 AND NOT ${SURE}`, uid);
    const total = confirmed + open;
    // Мастер, работодатель, сдаёт жильё — в профиле «сделки», а не «продажи» (по большинству).
    const deals = total ? num(`SELECT COUNT(*) AS n FROM deals d JOIN users b ON b.id = d.buyer_id JOIN listings l ON l.id = d.listing_id WHERE d.seller_id = ? AND d.counted = 1 AND ${alive('b')} AND ${NO_SALE}`, uid)
      + (open ? num(`SELECT COUNT(DISTINCT r.listing_id) AS n FROM listing_removals r JOIN listings l ON l.id = r.listing_id WHERE r.seller_id = ? AND ${LIVE} AND r.counted = 1 AND NOT ${SURE} AND ${NO_SALE}`, uid) : 0) : 0;
    return { total, confirmed, ...(deals * 2 > total ? { word: 'deal' } : {}) };
  }

  const bornAt = (l) => db.prepare("SELECT MIN(created_at) AS t FROM listing_events WHERE listing_id = ? AND kind IN ('created', 'published')").get(l.id).t || l.created_at;
  const plain = (t) => String(t).toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();
  // Живая переписка: написали и покупатель, и продавец (автоответ не в счёт).
  const talks = (id) => db.prepare(`SELECT c.id, c.buyer_id, SUM(m.sender_id = c.buyer_id) AS nb, SUM(m.sender_id = c.seller_id AND m.auto = 0) AS ns, MAX(m.created_at) AS at
    FROM conversations c JOIN messages m ON m.conversation_id = c.id JOIN users b ON b.id = c.buyer_id
    WHERE c.listing_id = ? AND ${alive('b')} AND m.kind != 'help' GROUP BY c.id HAVING nb > 0 ORDER BY at DESC LIMIT 30`).all(id);

  /** Засчитать ли продажу без подтверждения: '' — да, иначе почему нет. */
  function judge(l, buyerId) {
    const t = now();
    const u = db.prepare('SELECT sales_held_until, fraud_until FROM users WHERE id = ?').get(l.user_id);
    if (Math.max(u.sales_held_until, u.fraud_until || 0) > t) return 'held';
    if (t - bornAt(l) < LISTING_AGE) return 'young';
    if (!talks(l.id).some((c) => c.ns > 0)) return 'nobody';
    if (buyerId && h.trades.sameNetwork(l.user_id, buyerId)) return 'net';
    const recent = db.prepare(`SELECT listing_id, title, created_at FROM listing_removals r WHERE seller_id = ? AND ${LIVE} AND counted = 1 AND src NOT IN ('before', 'deal') AND created_at > ? AND listing_id != ? AND NOT ${SURE}`).all(l.user_id, t - 30 * DAY, l.id);
    if (recent.some((r) => plain(r.title) === plain(l.title))) return 'again';
    if (recent.length >= PER_MONTH || recent.filter((r) => r.created_at > t - DAY).length >= PER_DAY) return 'limit';
    return '';
  }

  // Подозрительный продавец — одна карточка модератору, не чаще раза в 90 дней после «всё в порядке».
  function suspect(uid) {
    const t = now();
    if (db.prepare("SELECT 1 FROM sales_checks WHERE seller_id = ? AND (decision = '' OR decided_at > ?)").get(uid, t - 90 * DAY)) return;
    const of30 = (w) => num(`SELECT COUNT(*) AS n FROM listing_removals WHERE seller_id = ? AND reason = 'here' AND src NOT IN ('before', 'deal') AND created_at > ? AND ${w}`, uid, t - 30 * DAY);
    const why = of30("flag = 'denied'") >= 2 ? 'denied' : of30("flag IN ('nobody', 'again', 'net', 'limit')") >= 5 ? 'tries' : of30('counted = 1') >= 8 && !of(uid).confirmed ? 'silent' : '';
    if (!why) return;
    db.prepare('INSERT INTO sales_checks (seller_id, why, created_at) VALUES (?, ?, ?)').run(uid, why, t);
    const u = db.prepare('SELECT name FROM users WHERE id = ?').get(uid);
    h.alerts.notifyAdmins('adm-sales', { имя: u.name, почему: SUSPECT[why].toLowerCase() }, { url: '/admin?status=tasks&f=deals' });
  }

  function record(l, { reason, text = '', src = '', conv = null }) {
    const t = now(); const here = reason === 'here';
    const flag = here && src !== 'deal' ? judge(l, conv && conv.buyer_id) : '';
    db.prepare('INSERT INTO listing_removals (listing_id, seller_id, title, reason, text, src, conversation_id, buyer_id, days, counted, flag, created_at, remind_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(l.id, l.user_id, l.title, reason, text, src, conv && conv.id, conv && conv.buyer_id, Math.max(0, Math.round((t - bornAt(l)) / DAY)), here && !flag ? 1 : 0, flag, t, reason === 'pause' ? t + PAUSE_DAYS * DAY : null);
    if (here) suspect(l.user_id);
    return flag;
  }
  /** Опубликовал снова или «Вернуть»: снятие больше не считается, вопрос покупателю отозван. Подтверждённая сделка остаётся. */
  function undo(l) {
    const rows = db.prepare('SELECT conversation_id FROM listing_removals WHERE listing_id = ? AND undone_at IS NULL').all(l.id);
    if (!rows.length) return;
    db.prepare('UPDATE listing_removals SET undone_at = ? WHERE listing_id = ? AND undone_at IS NULL').run(now(), l.id);
    for (const r of rows) if (r.conversation_id) db.prepare('UPDATE deals SET seller_at = NULL WHERE conversation_id = ? AND confirmed_at IS NULL').run(r.conversation_id);
  }
  /** Покупатель ответил «Нет» на «Сделка состоялась?» — продажа не в счёт. */
  function denied(c) {
    const r = db.prepare(`UPDATE listing_removals SET counted = 0, flag = 'denied' WHERE conversation_id = ? AND ${LIVE} AND src != 'deal'`).run(c.id);
    if (r.changes) suspect(c.seller_id);
  }
  /** Покупатель подтвердил сделку, названную при снятии: прежний отказ снят, дальше решает проверка сделки. */
  const confirmed = (c) => db.prepare("UPDATE listing_removals SET flag = '' WHERE conversation_id = ? AND flag = 'denied'").run(c.id);
  // Снятие без причины: прежние версии приложения (кнопки «Продано» и «Снять»).
  const old = (l, status) => record(l, { reason: status === 'sold' ? 'here' : '', src: 'old' });

  // ---------- продавцу ----------
  function mine(ctx) {
    const u = requireUser(ctx);
    const l = db.prepare("SELECT * FROM listings WHERE id = ? AND status != 'deleted'").get(parseInt(ctx.params.id, 10) || 0);
    if (!l || l.user_id !== u.id) throw new HttpError(404, 'Объявление не найдено');
    return { u, l };
  }
  // «Кому продали?» — кто писал по объявлению. ready — переписки хватает, чтобы покупатель подтвердил сделку.
  route('GET', '/api/listings/:id/buyers', (ctx) => {
    const { l } = mine(ctx);
    return { items: talks(l.id).map((c) => {
      const b = db.prepare('SELECT id, name, avatar FROM users WHERE id = ?').get(c.buyer_id); const m = db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND sender_id = ? ORDER BY id DESC LIMIT 1').get(c.id, c.buyer_id) || {};
      return { conversationId: c.id, id: b.id, name: b.name, avatar: photoUrl(b.avatar), text: m.kind || m.sticker ? '' : String(m.body || '').slice(0, 80), at: c.at, ready: h.trades.canConfirm({ id: c.id, buyer_id: c.buyer_id, seller_id: l.user_id }) };
    }) };
  });
  route('POST', '/api/listings/:id/remove', async (ctx) => {
    const { u, l } = mine(ctx);
    rateLimit(`remove:${u.id}`, 120, 3600 * 1000);
    if (l.status !== 'active') throw new HttpError(400, 'Объявление уже снято');
    const b = await readJson(ctx.req);
    if (!REASONS.includes(b.reason)) throw new HttpError(400, 'Выберите, почему снимаете');
    const here = b.reason === 'here'; let conv = null; let asked = false;
    if (here && b.conversationId) {
      conv = db.prepare('SELECT * FROM conversations WHERE id = ? AND listing_id = ? AND seller_id = ?').get(parseInt(b.conversationId, 10) || 0, l.id, u.id);
      if (!conv) throw new HttpError(400, 'Такой переписки по объявлению нет');
    }
    // Обе стороны уже согласны — сделка подтвердится здесь же и сама снимет объявление (trade-check.js markSold → byDeal).
    if (conv && h.trades.canConfirm(conv)) { const d = h.trades.say(u, conv, true); asked = !d.confirmed_at; }
    if (db.prepare('SELECT status FROM listings WHERE id = ?').get(l.id).status === 'active') {
      const status = here || b.reason === 'elsewhere' ? 'sold' : 'archived';
      db.prepare('UPDATE listings SET status = ?, publish_at = NULL, updated_at = ? WHERE id = ?').run(status, now(), l.id);
      h.logEvent(l.id, u.id, 'status', { status, reason: b.reason });
      record(l, { reason: b.reason, text: b.reason === 'other' ? str(b.text, 300) : '', conv });
    }
    const flag = here ? (db.prepare('SELECT flag FROM listing_removals WHERE listing_id = ? ORDER BY id DESC LIMIT 1').get(l.id) || { flag: '' }).flag : '';
    return { ok: true, status: db.prepare('SELECT status FROM listings WHERE id = ?').get(l.id).status, sales: of(u.id), counted: here && !flag, why: WHY[flag] || '', asked };
  });

  // «Сниму на время» — через неделю один раз напомнить.
  function tick() {
    const rows = db.prepare("SELECT r.id, r.seller_id, r.listing_id, r.title, l.status FROM listing_removals r LEFT JOIN listings l ON l.id = r.listing_id WHERE r.remind_at IS NOT NULL AND r.remind_at < ? AND r.undone_at IS NULL LIMIT 200").all(now());
    for (const r of rows) {
      db.prepare('UPDATE listing_removals SET remind_at = NULL WHERE id = ?').run(r.id);
      if (r.status === 'archived') h.alerts.notify(r.seller_id, 'pause-back', { объявление: r.title }, { url: `/l/${r.listing_id}`, tag: `pause-${r.listing_id}`, icon: 'refresh', tone: 'wait' });
    }
    return rows.length;
  }
  setInterval(() => { try { tick(); } catch (e) { console.error('sales:', e.message); } }, env('SALES_TICK_MS', 30 * 60 * 1000)).unref();

  // ---------- модерация ----------
  const suspects = () => db.prepare("SELECT * FROM sales_checks WHERE decision = '' ORDER BY id LIMIT 100").all().map((c) => {
    const u = db.prepare('SELECT id, name, avatar FROM users WHERE id = ?').get(c.seller_id);
    return { id: c.id, at: c.created_at, why: c.why, whyText: SUSPECT[c.why] || c.why, seller: { id: u.id, name: u.name, avatar: photoUrl(u.avatar) }, ...of(u.id),
      month: num("SELECT COUNT(*) AS n FROM listing_removals WHERE seller_id = ? AND reason = 'here' AND src NOT IN ('before', 'deal') AND created_at > ?", u.id, now() - 30 * DAY) };
  });
  const pendingCount = () => num("SELECT COUNT(*) AS n FROM sales_checks WHERE decision = ''");
  route('POST', '/api/admin/sales/:id', async (ctx) => {
    const admin = requireAdmin(ctx);
    const c = db.prepare('SELECT * FROM sales_checks WHERE id = ?').get(parseInt(ctx.params.id, 10) || 0);
    if (!c) throw new HttpError(404, 'Проверка не найдена');
    if (c.decision) throw new HttpError(409, 'Уже решено');
    const b = await readJson(ctx.req); const drop = b.decision === 'drop';
    if (!drop && b.decision !== 'ok') throw new HttpError(400, 'Неизвестное решение');
    db.prepare('UPDATE sales_checks SET decision = ?, decided_at = ?, decided_by = ? WHERE id = ?').run(b.decision, now(), admin.id, c.id);
    let n = 0;
    if (drop) {
      n = db.prepare(`UPDATE listing_removals SET counted = 0, flag = 'dropped' WHERE id IN (SELECT r.id FROM listing_removals r WHERE r.seller_id = ? AND ${LIVE} AND r.counted = 1 AND r.src != 'before' AND NOT ${SURE})`).run(c.seller_id).changes;
      db.prepare('UPDATE users SET sales_held_until = ? WHERE id = ?').run(now() + HELD_DAYS * DAY, c.seller_id);
      h.alerts.notify(c.seller_id, 'sales-off', {}, { url: '/profile/reviews', tag: 'sales-off', icon: 'warn', tone: 'bad' });
    }
    h.audit(admin, drop ? 'sales-dropped' : 'sales-ok', { userId: c.seller_id }, { why: c.why, dropped: n });
    return { ok: true, dropped: n };
  });

  // Продажи за 30 дней: на Торгане и сколько подтвердили, почему снимают (известная причина: шторка и сделки).
  function month() {
    const since = now() - 30 * DAY;
    const by = Object.fromEntries(db.prepare("SELECT reason, COUNT(*) AS n FROM listing_removals WHERE created_at > ? AND undone_at IS NULL AND src IN ('', 'deal') GROUP BY reason").all(since).map((r) => [r.reason, r.n]));
    const sure = num(`SELECT COUNT(*) AS n FROM deals d JOIN users b ON b.id = d.buyer_id WHERE d.counted = 1 AND d.confirmed_at > ? AND ${alive('b')}`, since);
    const open = num(`SELECT COUNT(DISTINCT r.listing_id) AS n FROM listing_removals r JOIN users s ON s.id = r.seller_id WHERE r.created_at > ? AND ${LIVE} AND r.counted = 1 AND s.sales_held_until < ? AND NOT ${SURE}`, since, now());
    return { total: sure + open, confirmed: sure, reasons: { ...Object.fromEntries(REASONS.map((k) => [k, by[k] || 0])), here: sure + open } };
  }
  route('GET', '/api/admin/sales', (ctx) => {
    requireAdmin(ctx);
    const t = now(); const start = new Date(dayOf(t)).getTime() - MSK - 27 * DAY; const weeks = [0, 0, 0, 0];
    for (const r of db.prepare(`SELECT MIN(r.created_at) AS t FROM listing_removals r WHERE r.created_at >= ? AND ${LIVE} AND (r.counted = 1 OR ${SURE}) GROUP BY r.listing_id`).all(start)) weeks[Math.min(3, Math.floor((r.t - start) / (7 * DAY)))] += 1;
    const days = db.prepare(`SELECT r.days FROM listing_removals r WHERE r.created_at > ? AND ${LIVE} AND r.days IS NOT NULL AND (r.counted = 1 OR ${SURE}) ORDER BY r.days`).all(t - 30 * DAY).map((r) => r.days);
    return { ...month(), weeks: weeks.map((n, i) => ({ n, from: start + i * 7 * DAY })), median: days.length ? days[Math.floor(days.length / 2)] : null,
      off: Object.fromEntries(db.prepare("SELECT flag, COUNT(*) AS n FROM listing_removals WHERE created_at > ? AND flag != '' GROUP BY flag ORDER BY n DESC").all(t - 30 * DAY).map((r) => [r.flag, r.n])), suspects: suspects(),
      texts: db.prepare("SELECT text, title, created_at AS at FROM listing_removals WHERE reason = 'other' AND text != '' ORDER BY id DESC LIMIT 10").all() };
  });

  return { of, record, undo, denied, confirmed, old, tick, suspects, pendingCount, month };
};
