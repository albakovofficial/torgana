'use strict';

// Сделки в чате (1.46.0) — основа отзывов о продавце (lib/reviews.js, 21.12):
// - Сделка: в чате по объявлению обе стороны нажимают «Сделка состоялась». Кнопка появляется только после
//   настоящей переписки — от MIN_MSGS сообщений с каждой стороны. После сделки покупатель может оценить продавца.
// - Правила зачёта и защита от накрутки — lib/trade-check.js (1.77.0: объявление висело 48 часов, товар продан,
//   2 часа от первого сообщения, одна сеть и встречные сделки — модератору); повторные покупки засчитываются;
//   сделка выпадает, пока вторая сторона удалена или заблокирована; продавцу — какие сделки не засчитаны и почему
//   (/api/my/deals). В оценку идут отзывы только по засчитанным сделкам.
// - «Что-то пошло не так» — жалоба по сделке видна только модератору; вторая сторона может объясниться.
//   Подтверждённая жалоба видна в профиле год.
// - Накрутка: модератор скрывает оценку продавца на 6 месяцев (users.fraud_*), причину видит только продавец.
// 21.12 (владелец: «удали весь код, связанный с репутацией»): уровни, задания, медали, комплименты и «надёжный
// покупатель» удалены вместе с таблицей deal_praise и колонками users.rep_level, rep_buyer; остальные колонки
// переименованы (rep_deals → deals_n, rep_reset_* → fraud_*, rep_checked_at → deals_checked_at).
const { REASON_MAX } = require('./constants');
const DAY = 24 * 3600 * 1000;
const MIN_MSGS = 3;
const FRAUD_DAYS = 180; // накрутка — оценка скрыта полгода
const ISSUE_REASONS = ['Товар не как на фото', 'Не пришёл на встречу', 'Просил предоплату или похоже на обман', 'Грубость', 'Другое'];
const tradeCheck = require('./trade-check');
const { dbTools } = require('./util');
const { alive } = tradeCheck;

module.exports = function trades({ route, db, h, replyStats }) {
  const { convOf, userBrief, userRow } = dbTools(db);
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now } = h;
  const check = tradeCheck({ db, h });
  const { FLAGS } = check;

  db.exec(`
    CREATE TABLE IF NOT EXISTS deals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE CASCADE,
      listing_id INTEGER, listing_title TEXT NOT NULL DEFAULT '',
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      seller_at INTEGER, buyer_at INTEGER, seller_no INTEGER, buyer_no INTEGER,
      confirmed_at INTEGER, counted INTEGER NOT NULL DEFAULT 0,
      flag TEXT NOT NULL DEFAULT '', review TEXT NOT NULL DEFAULT '', -- review: '' | pending | ok | dropped
      asked_at INTEGER, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_deals_seller ON deals(seller_id, counted, confirmed_at);
    CREATE INDEX IF NOT EXISTS idx_deals_buyer ON deals(buyer_id, counted, confirmed_at);
    CREATE INDEX IF NOT EXISTS idx_deals_review ON deals(review);
    CREATE TABLE IF NOT EXISTS deal_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      listing_title TEXT NOT NULL DEFAULT '',
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_role TEXT NOT NULL, reason TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open', reply TEXT NOT NULL DEFAULT '', reply_at INTEGER, note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL, decided_at INTEGER, decided_by INTEGER,
      UNIQUE (conversation_id, author_id)
    );
    CREATE INDEX IF NOT EXISTS idx_issues_target ON deal_issues(target_id, status, decided_at);
    CREATE INDEX IF NOT EXISTS idx_issues_status ON deal_issues(status);
  `);
  // 21.12: репутации больше нет — таблица комплиментов, уровень и «надёжный покупатель» удалены, колонки переименованы.
  db.exec('DROP TABLE IF EXISTS deal_praise; DROP INDEX IF EXISTS idx_users_rep');
  const colsOf = () => db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  for (const c of ['rep_level', 'rep_buyer']) require('./db').dropColumn(db, 'users', c);
  for (const [from, to] of [['rep_deals', 'deals_n'], ['rep_reset_until', 'fraud_until'], ['rep_reset_note', 'fraud_note'], ['rep_reset_n', 'fraud_dropped'], ['rep_checked_at', 'deals_checked_at']]) {
    const cols = colsOf();
    if (cols.includes(from) && !cols.includes(to)) db.exec(`ALTER TABLE users RENAME COLUMN ${from} TO ${to}`);
  }
  // Сколько засчитанных сделок за год (для строки в чате), накрутка: до когда скрыта оценка, за что, сколько сделок снято;
  // «продавца уже проверили» (few).
  for (const [c, d] of [['deals_n', 'INTEGER NOT NULL DEFAULT 0'], ['fraud_until', 'INTEGER NOT NULL DEFAULT 0'], ['fraud_note', "TEXT NOT NULL DEFAULT ''"],
    ['fraud_dropped', 'INTEGER NOT NULL DEFAULT 0'], ['deals_checked_at', 'INTEGER NOT NULL DEFAULT 0']]) {
    if (!colsOf().includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${d}`);
  }
  db.exec("UPDATE admin_log SET action = 'fraud-hide' WHERE action = 'rep-reset'; UPDATE admin_log SET action = 'fraud-undo' WHERE action = 'rep-reset-undo'");
  // 1.77.0: какой вариант (цвет и размер) продавец отметил проданным — минус штука после сделки.
  if (!db.prepare('PRAGMA table_info(deals)').all().some((c) => c.name === 'sold_variant')) db.exec("ALTER TABLE deals ADD COLUMN sold_variant TEXT NOT NULL DEFAULT ''");
  // 1.77.0: правила «та же пара за 30 дней» и «новый аккаунт без телефона» отменены — такие сделки засчитываются.
  db.exec("UPDATE deals SET counted = 1, flag = '' WHERE confirmed_at IS NOT NULL AND flag IN ('pair', 'fresh')");

  // Обычные сообщения (не предложения цены) — их считаем для «настоящей переписки».
  const written = (cid, uid) => db.prepare('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND sender_id = ? AND kind = \'\' AND sticker = \'\'').get(cid, uid).n;

  // ---------- цифры продавца ----------
  const complaints = (uid, days) => db.prepare("SELECT COUNT(*) AS n FROM deal_issues WHERE target_id = ? AND status = 'confirmed' AND decided_at > ?").get(uid, now() - days * DAY).n;
  // Засчитанные сделки продавца за 12 месяцев — в users.deals_n (строка «N сделок» без лишних запросов).
  function compute(uid) {
    const u = userRow(uid);
    if (!u) return null;
    const deals = db.prepare(`SELECT COUNT(*) AS n FROM deals d JOIN users b ON b.id = d.buyer_id WHERE d.seller_id = ? AND d.counted = 1 AND d.confirmed_at > ? AND ${alive('b')}`).get(uid, now() - 365 * DAY).n;
    if (u.deals_n !== deals) db.prepare('UPDATE users SET deals_n = ? WHERE id = ?').run(deals, uid);
    return { u, deals };
  }
  // Для страниц продавца: сделки, всего сделок, скорость ответа, постоянные покупатели, жалобы, оценка и частые метки
  // из отзывов (lib/reviews.js). Ключ в ответах API — по-прежнему «rep» (его читают приложения).
  function factsOf(uid) {
    const c = compute(uid);
    if (!c) return null;
    // 1.49.0: всего подтверждённых сделок за всё время — продажи и покупки.
    const total = db.prepare(`SELECT COUNT(*) AS n FROM deals d JOIN users x ON x.id = CASE WHEN d.seller_id = ? THEN d.buyer_id ELSE d.seller_id END
      WHERE (d.seller_id = ? OR d.buyer_id = ?) AND d.counted = 1 AND ${alive('x')}`).get(uid, uid, uid).n;
    // 1.77.0: постоянные покупатели — сколько людей купили у продавца больше одного раза за 12 месяцев.
    const regulars = db.prepare(`SELECT COUNT(*) AS n FROM (SELECT d.buyer_id FROM deals d JOIN users b ON b.id = d.buyer_id
      WHERE d.seller_id = ? AND d.counted = 1 AND d.confirmed_at > ? AND ${alive('b')} GROUP BY d.buyer_id HAVING COUNT(*) >= 2)`).get(uid, now() - 365 * DAY).n;
    return {
      deals: c.deals, total, regulars, complaints: complaints(uid, 365), reply: replyStats(uid),
      rating: h.reviews ? h.reviews.ratingOf(uid) : null, tags: h.reviews ? h.reviews.summary(uid).tags : []
    };
  }
  // Коротко — для чата, карточек людей в модерации: сделки и оценка.
  const briefOf = (uid) => { const u = userRow(uid); return u ? { deals: u.deals_n, rating: h.reviews ? h.reviews.rating(u) : null } : null; };

  // Сделки, ждущие двух часов от первого сообщения, — засчитать, как только пройдёт время.
  function waitTick() { const ids = check.waitTick(); for (const id of ids) compute(id); return ids.length; }

  // ---------- сделка в чате ----------
  const dealRow = (cid) => db.prepare('SELECT * FROM deals WHERE conversation_id = ?').get(cid);
  function ensureDeal(c) {
    let d = dealRow(c.id);
    if (!d) {
      const l = db.prepare('SELECT title FROM listings WHERE id = ?').get(c.listing_id);
      db.prepare('INSERT OR IGNORE INTO deals (conversation_id, listing_id, listing_title, seller_id, buyer_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(c.id, c.listing_id, l ? l.title : '', c.seller_id, c.buyer_id, now());
      d = dealRow(c.id);
    }
    return d;
  }
  // Что показать в чате этому участнику.
  function chatState(uid, c) {
    const role = c.buyer_id === uid ? 'buyer' : 'seller';
    const other = role === 'buyer' ? 'seller' : 'buyer';
    const d = dealRow(c.id);
    const mine = d && (d[`${role}_at`] ? 'yes' : d[`${role}_no`] ? 'no' : '');
    const need = Math.max(0, MIN_MSGS - written(c.id, uid)) + Math.max(0, MIN_MSGS - written(c.id, role === 'buyer' ? c.seller_id : c.buyer_id));
    const issue = db.prepare('SELECT id, status FROM deal_issues WHERE conversation_id = ? AND author_id = ?').get(c.id, uid);
    // 1.77.0: продавец отмечает, какой вариант продал (минус штука после сделки) — если у объявления есть остатки.
    const stock = role === 'seller' && !(d && d.confirmed_at) ? check.stockChoices(c.listing_id) : [];
    return {
      role, mine: mine || '', other: !!(d && d[`${other}_at`]), confirmed: !!(d && d.confirmed_at), ready: need === 0, ...(d && d.confirmed_at ? { fx: h.style.dealFx(c), doneAt: d.confirmed_at } : {}), ...(stock.length ? { stock } : {}),
      reasons: ISSUE_REASONS,
      review: h.reviews ? h.reviews.state(uid, c, d) : null, // 21.12: покупателю — «Оцените продавца»
      issue: issue ? { status: issue.status } : null, canIssue: !issue && written(c.id, c.buyer_id) > 0 && written(c.id, c.seller_id) > 0
    };
  }

  const canConfirm = (c) => written(c.id, c.buyer_id) >= MIN_MSGS && written(c.id, c.seller_id) >= MIN_MSGS;
  /** «Сделка состоялась» или «Нет» от одной из сторон — в чате и в шторке «Кому продали?» (lib/sales.js). Вернёт строку сделки. */
  function say(u, c, yes, variant = null) {
    const role = c.buyer_id === u.id ? 'buyer' : 'seller';
    let d = ensureDeal(c);
    if (d.confirmed_at) return d;
    db.prepare(`UPDATE deals SET ${role}_at = ?, ${role}_no = ? WHERE id = ?`).run(yes ? now() : null, yes ? null : now(), d.id);
    const pick = yes && role === 'seller' && variant && check.stockChoices(c.listing_id).find((x) => x.color === String(variant.color || '') && x.size === String(variant.size));
    if (pick) db.prepare('UPDATE deals SET sold_variant = ? WHERE id = ?').run(JSON.stringify({ color: pick.color, size: pick.size }), d.id);
    if (!yes && role === 'buyer') h.sales.denied(c);
    d = dealRow(c.id);
    const otherId = role === 'buyer' ? c.seller_id : c.buyer_id;
    if (yes && d.seller_at && d.buyer_at) {
      const j = check.judge(d);
      db.prepare('UPDATE deals SET confirmed_at = ?, counted = ?, flag = ?, review = ? WHERE id = ?').run(now(), j.counted, j.flag, j.review, d.id);
      h.sales.confirmed(c);
      check.markSold(d); // товар продан: «Продано» или минус штука
      compute(c.seller_id); compute(c.buyer_id);
      if (h.reviews) h.reviews.recalc(c.seller_id);
      if (j.review === 'pending') h.alerts.notifyAdmins('adm-deal', { объявление: d.listing_title }, { url: '/admin?status=rep' });
      h.alerts.notify(otherId, 'deal-done', { объявление: d.listing_title }, { url: `/messages/${c.id}`, tag: `deal-${d.id}`, icon: 'check', tone: 'ok' });
    } else if (yes) {
      h.alerts.notify(otherId, 'deal-confirm', { имя: u.name, объявление: d.listing_title }, { url: `/messages/${c.id}`, tag: `deal-${d.id}`, icon: 'check', tone: 'wait' });
    }
    return dealRow(c.id);
  }
  route('POST', '/api/conversations/:id/deal', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`deal:${u.id}`, 60, 3600 * 1000);
    const c = convOf(u, parseInt(ctx.params.id, 10));
    const body = await readJson(ctx.req);
    const yes = body.answer === 'yes';
    if (yes && !canConfirm(c)) throw new HttpError(400, 'Подтвердить сделку можно после переписки — хотя бы по 3 сообщения с каждой стороны');
    if (ensureDeal(c).confirmed_at) throw new HttpError(409, 'Сделка уже подтверждена');
    say(u, c, yes, body.variant);
    return { deal: chatState(u.id, c) };
  });

  // «Что-то пошло не так» — видит только модератор; вторую сторону просим объясниться.
  route('POST', '/api/conversations/:id/issue', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`issue:${u.id}`, 10, 24 * 3600 * 1000);
    const c = convOf(u, parseInt(ctx.params.id, 10));
    const st = chatState(u.id, c);
    if (st.issue) throw new HttpError(409, 'Вы уже сообщили о проблеме в этой переписке');
    if (!st.canIssue) throw new HttpError(400, 'Сообщить о проблеме можно после переписки');
    const b = await readJson(ctx.req);
    if (!ISSUE_REASONS.includes(b.reason)) throw new HttpError(400, 'Выберите, что случилось');
    const text = str(b.text, 500);
    const target = c.buyer_id === u.id ? c.seller_id : c.buyer_id;
    const l = db.prepare('SELECT title FROM listings WHERE id = ?').get(c.listing_id);
    db.prepare('INSERT INTO deal_issues (conversation_id, listing_title, author_id, target_id, target_role, reason, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(c.id, l ? l.title : '', u.id, target, c.buyer_id === u.id ? 'seller' : 'buyer', b.reason, text, now());
    h.alerts.notifyAdmins('adm-deal-issue', { жалоба: b.reason, объявление: l ? l.title : '', имя: u.name }, { url: '/admin?status=rep' }, u.id);
    h.alerts.notify(target, 'issue-you', {}, { url: '/profile/reviews', tag: `issue-${c.id}`, icon: 'warn', tone: 'wait' });
    return { deal: chatState(u.id, c) };
  });

  const issueJson = (r, who) => ({
    id: r.id, conversationId: who === 'admin' ? r.conversation_id : undefined, title: r.listing_title, reason: r.reason, text: who === 'target' ? '' : r.text,
    status: r.status, reply: r.reply, replyAt: r.reply_at, note: r.note, at: r.created_at, decidedAt: r.decided_at, canReply: who === 'target' && r.status === 'open' && !r.reply_at
  });
  // Объяснение второй стороны — один раз, пока жалоба открыта.
  route('POST', '/api/issues/:id/reply', async (ctx) => {
    const u = requireUser(ctx);
    const r = db.prepare('SELECT * FROM deal_issues WHERE id = ? AND target_id = ?').get(parseInt(ctx.params.id, 10), u.id);
    if (!r) throw new HttpError(404, 'Жалоба не найдена');
    if (r.status !== 'open' || r.reply_at) throw new HttpError(409, 'Ответить можно один раз, пока жалоба на рассмотрении');
    const text = str((await readJson(ctx.req)).text, 1000);
    if (text.length < 5) throw new HttpError(400, 'Напишите, что произошло');
    db.prepare('UPDATE deal_issues SET reply = ?, reply_at = ? WHERE id = ?').run(text, now(), r.id);
    return { ok: true };
  });

  // Свой раздел «Отзывы и сделки»: мои цифры, скрыта ли оценка за накрутку (видит только сам продавец), жалобы
  // на меня (с возможностью ответить) и мои. Старый адрес /api/my/reputation — для приложения 1.3.
  const myTrades = (ctx) => {
    const u = requireUser(ctx);
    waitTick(); // открыл раздел — сделки, дождавшиеся двух часов, засчитываются сразу
    const me = userRow(u.id);
    return {
      rep: factsOf(u.id),
      reset: me.fraud_until > now() ? { until: me.fraud_until, note: me.fraud_note, dropped: me.fraud_dropped } : null,
      against: db.prepare('SELECT * FROM deal_issues WHERE target_id = ? ORDER BY id DESC LIMIT 30').all(u.id).map((r) => issueJson(r, 'target')),
      mine: db.prepare('SELECT * FROM deal_issues WHERE author_id = ? ORDER BY id DESC LIMIT 30').all(u.id).map((r) => issueJson(r, 'author'))
    };
  };
  route('GET', '/api/my/trades', myTrades);
  route('GET', '/api/my/reputation', myTrades);

  // 1.77.0: продавцу — его сделки за 12 месяцев: засчитана, ждёт, на проверке, не засчитана, снята — и почему.
  route('GET', '/api/my/deals', (ctx) => {
    const u = requireUser(ctx);
    waitTick();
    const rows = db.prepare(`SELECT d.*, b.name AS buyer_name, b.created_at AS buyer_since, b.is_blocked, b.deleted_at, b.deactivated_at
      FROM deals d JOIN users b ON b.id = d.buyer_id WHERE d.seller_id = ? AND d.confirmed_at > ? ORDER BY d.confirmed_at DESC LIMIT 300`).all(u.id, now() - 365 * DAY);
    const before = new Map(); // покупатель → сколько засчитанных сделок было до этой (повторная покупка)
    const items = rows.slice().reverse().map((d) => {
      const st = check.statusOf(d, { is_blocked: d.is_blocked, deleted_at: d.deleted_at, deactivated_at: d.deactivated_at });
      const prev = before.get(d.buyer_id) || 0;
      if (d.counted) before.set(d.buyer_id, prev + 1);
      return { id: d.id, conversationId: d.conversation_id, title: d.listing_title, at: d.confirmed_at, buyer: { id: d.buyer_id, name: d.buyer_name },
        ...st, repeat: !!(d.counted && prev), newBuyer: !!(d.counted && d.confirmed_at - d.buyer_since < 30 * DAY) };
    }).reverse();
    const n = (s) => items.filter((x) => x.status === s).length;
    return { items, counts: { all: items.length, counted: n('counted'), off: n('off') + n('removed'), review: n('review') + n('wait') } };
  });

  // ---------- модерация ----------
  // «Сделки и отзывы» в модерации. Старый адрес /api/admin/reputation — для приложения 1.3.
  const adminTrades = (ctx) => {
    requireAdmin(ctx);
    return {
      issues: db.prepare('SELECT * FROM deal_issues WHERE status = \'open\' ORDER BY id LIMIT 100').all()
        .map((r) => ({ ...issueJson(r, 'admin'), author: userBrief(r.author_id), target: userBrief(r.target_id), targetRole: r.target_role })),
      deals: db.prepare('SELECT * FROM deals WHERE review = \'pending\' ORDER BY id LIMIT 100').all()
        .map((d) => ({ id: d.id, conversationId: d.conversation_id, title: d.listing_title, flag: d.flag, flagText: FLAGS[d.flag] || d.flag, at: d.confirmed_at, seller: userBrief(d.seller_id), buyer: userBrief(d.buyer_id) })),
      flags: FLAGS, sales: h.sales.suspects(),
      reviews: h.reviews ? h.reviews.queue() : [] // 21.12: отзывы и ответы продавцов на проверке
    };
  };
  route('GET', '/api/admin/trades', adminTrades);
  route('GET', '/api/admin/reputation', adminTrades);
  route('POST', '/api/admin/issues/:id', async (ctx) => {
    const admin = requireAdmin(ctx);
    const r = db.prepare('SELECT * FROM deal_issues WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!r) throw new HttpError(404, 'Жалоба не найдена');
    if (r.status !== 'open') throw new HttpError(409, 'Жалоба уже рассмотрена');
    const b = await readJson(ctx.req);
    const ok = b.decision === 'confirm';
    const note = str(b.note || b.reason, REASON_MAX);
    if (ok && note.length < 5) throw new HttpError(400, 'Напишите коротко, что подтвердилось, — увидят обе стороны');
    db.prepare('UPDATE deal_issues SET status = ?, note = ?, decided_at = ?, decided_by = ? WHERE id = ?').run(ok ? 'confirmed' : 'dismissed', note, now(), admin.id, r.id);
    compute(r.target_id);
    h.audit(admin, ok ? 'issue-confirmed' : 'issue-dismissed', { userId: r.target_id }, { reason: r.reason, note, title: r.listing_title });
    h.alerts.notify(r.author_id, ok ? 'issue-ok' : 'issue-no', { объявление: r.listing_title, причина: note || 'без комментария модератора' }, { url: '/profile/reviews', tag: `issue-${r.id}`, icon: 'warn', tone: ok ? 'ok' : 'wait' });
    h.alerts.notify(r.target_id, ok ? 'issue-you-ok' : 'issue-you-no', { объявление: r.listing_title, причина: note }, { url: '/profile/reviews', tag: `issue-${r.id}`, icon: 'warn', tone: ok ? 'bad' : 'ok' });
    return { ok: true };
  });
  route('POST', '/api/admin/deals/:id', async (ctx) => {
    const admin = requireAdmin(ctx);
    const d = db.prepare('SELECT * FROM deals WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!d || d.review !== 'pending') throw new HttpError(404, 'Сделка не ждёт проверки');
    const ok = (await readJson(ctx.req)).decision === 'count';
    db.prepare('UPDATE deals SET review = ?, counted = ? WHERE id = ?').run(ok ? 'ok' : 'dropped', ok ? 1 : 0, d.id);
    if (d.flag === 'few') db.prepare('UPDATE users SET deals_checked_at = ? WHERE id = ?').run(now(), d.seller_id); // продавца проверили — 90 дней не спрашиваем
    compute(d.seller_id); compute(d.buyer_id);
    if (h.reviews) h.reviews.recalc(d.seller_id); // отзыв по сделке идёт в оценку, только если сделка засчитана
    h.audit(admin, ok ? 'deal-counted' : 'deal-dropped', { userId: d.seller_id }, { title: d.listing_title, flag: d.flag, buyer: d.buyer_id });
    return { ok: true };
  });
  // 1.77.0: накрутка — оценка по отзывам скрыта на 6 месяцев; сделки, которые модератор не засчитал, считаются в пометке.
  // undo — вернуть оценку (ошибка модератора). Старый адрес …/rep-reset — для приложения 1.3.
  const fraud = async (ctx) => {
    const admin = requireAdmin(ctx);
    const t = userRow(parseInt(ctx.params.id, 10));
    if (!t) throw new HttpError(404, 'Пользователь не найден');
    const b = await readJson(ctx.req);
    if (b.undo) {
      db.prepare("UPDATE users SET fraud_until = 0, fraud_note = '', fraud_dropped = 0 WHERE id = ?").run(t.id);
      h.audit(admin, 'fraud-undo', { userId: t.id }, {});
    } else {
      const note = str(b.note || b.reason, 300);
      if (note.length < 5) throw new HttpError(400, 'Напишите, что нашли, — продавец увидит это у себя');
      const n = db.prepare("SELECT COUNT(*) AS n FROM deals WHERE seller_id = ? AND review = 'dropped' AND confirmed_at > ?").get(t.id, now() - 365 * DAY).n;
      db.prepare('UPDATE users SET fraud_until = ?, fraud_note = ?, fraud_dropped = ? WHERE id = ?').run(now() + FRAUD_DAYS * DAY, note, n, t.id);
      h.audit(admin, 'fraud-hide', { userId: t.id }, { note, dropped: n });
      h.alerts.notify(t.id, 'fraud-hide', { причина: note }, { url: '/profile/reviews', icon: 'warn', tone: 'bad', tag: 'fraud-hide' });
    }
    if (h.reviews) h.reviews.recalc(t.id);
    db.exec('UPDATE listings_gen SET n = n + 1'); // фильтр «Рейтинг от 4,5» пересчитывается
    return { ok: true };
  };
  route('POST', '/api/admin/users/:id/fraud', fraud);
  route('POST', '/api/admin/users/:id/rep-reset', fraud);
  const pendingCount = () => db.prepare('SELECT (SELECT COUNT(*) FROM deal_issues WHERE status = \'open\') + (SELECT COUNT(*) FROM deals WHERE review = \'pending\') AS n').get().n;

  // ---------- напоминание «Сделка состоялась?» и пересчёт ----------
  // Через сутки после переписки (по 3+ сообщения с каждой стороны, последнее — от суток до недели назад) — одно
  // уведомление обоим, если никто ещё не ответил.
  function remindTick() {
    const t = now();
    const rows = db.prepare(`SELECT c.id, c.buyer_id, c.seller_id, c.listing_id, MAX(m.created_at) AS last,
        SUM(m.sender_id = c.buyer_id AND m.kind = '') AS nb, SUM(m.sender_id = c.seller_id AND m.kind = '') AS ns
      FROM conversations c JOIN messages m ON m.conversation_id = c.id
      LEFT JOIN deals d ON d.conversation_id = c.id
      WHERE c.updated_at > ? AND (d.id IS NULL OR (d.asked_at IS NULL AND d.seller_at IS NULL AND d.buyer_at IS NULL AND d.seller_no IS NULL AND d.buyer_no IS NULL))
      GROUP BY c.id HAVING nb >= ? AND ns >= ? AND last < ? AND last > ? LIMIT 200`).all(t - 8 * DAY, MIN_MSGS, MIN_MSGS, t - DAY, t - 7 * DAY);
    for (const r of rows) {
      const d = ensureDeal({ id: r.id, listing_id: r.listing_id, seller_id: r.seller_id, buyer_id: r.buyer_id });
      db.prepare('UPDATE deals SET asked_at = ? WHERE id = ?').run(t, d.id);
      for (const uid of [r.buyer_id, r.seller_id]) h.alerts.notify(uid, 'deal-remind', { объявление: d.listing_title }, { url: `/messages/${r.id}`, tag: `deal-${d.id}`, icon: 'check', tone: 'wait' });
    }
    return rows.length;
  }
  // Окно в 12 месяцев сдвигается — раз в 6 часов пересчитываем тех, у кого есть сделки.
  function refreshTick() {
    const ids = db.prepare('SELECT DISTINCT seller_id AS id FROM deals WHERE confirmed_at > ? UNION SELECT DISTINCT buyer_id FROM deals WHERE confirmed_at > ?')
      .all(now() - 400 * DAY, now() - 400 * DAY);
    for (const r of ids) compute(r.id);
    return ids.length;
  }
  setInterval(() => { try { remindTick(); } catch (e) { console.error('deal remind:', e.message); } }, 30 * 60 * 1000).unref();
  setInterval(() => { try { refreshTick(); } catch (e) { console.error('deals refresh:', e.message); } }, 6 * 3600 * 1000).unref();
  setInterval(() => { try { waitTick(); } catch (e) { console.error('deals wait:', e.message); } }, 10 * 60 * 1000).unref();

  return { say, canConfirm, sameNetwork: check.sameNetwork, chatState, factsOf, briefOf, compute, pendingCount, remindTick, refreshTick, waitTick, seen: check.seen };
};
