'use strict';

// 21.12 (решение владельца): отзывы о продавце вместо уровней репутации. Только о продавце, не о товаре.
// - Оставить может покупатель после сделки, подтверждённой в чате обеими сторонами (lib/reputation.js), — в течение
//   30 дней. Один отзыв на сделку; исправить можно те же 30 дней.
// - Оценка 1–5 обязательна; метки (при 4–5 — что понравилось, при 1–3 — что было не так) и текст — по желанию.
// - Отзыв с текстом публикуется после проверки модератором; только звёзды и метки — сразу.
// - Продавец отвечает один раз, ответ тоже проверяет модератор.
// - Средняя оценка видна с трёх отзывов. В оценку идут опубликованные отзывы по засчитанным сделкам, от живых
//   аккаунтов. Сброс за накрутку (users.rep_reset_until) прячет оценку на срок сброса.
// - Старые «комплименты» не переносятся — все начинают с нуля.
const DAY = 24 * 3600 * 1000;
const WINDOW_DAYS = 30;
const MIN_SHOWN = 3;
const TAGS_GOOD = ['Всё как на фото', 'Быстро отвечает', 'Честный торг', 'Пришёл вовремя', 'Хорошо упаковал', 'Вежливый'];
const TAGS_BAD = ['Не как на фото', 'Долго отвечал', 'Опоздал или не пришёл', 'Грубил', 'Просил предоплату'];
const STAR_WORDS = ['', 'Плохо', 'Так себе', 'Нормально', 'Хорошо', 'Отлично'];
const { alive } = require('./rep-check');
const plural = (n, one, few, many) => { const a = n % 10; const b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };

module.exports = function reviews({ route, db, h }) {
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now, photoUrl } = h;

  db.exec(`
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deal_id INTEGER NOT NULL UNIQUE REFERENCES deals(id) ON DELETE CASCADE,
      conversation_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      stars INTEGER NOT NULL, tags TEXT NOT NULL DEFAULT '[]', text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', -- pending | ok | rejected
      reject_reason TEXT NOT NULL DEFAULT '',
      reply TEXT NOT NULL DEFAULT '', reply_status TEXT NOT NULL DEFAULT '', reply_reason TEXT NOT NULL DEFAULT '', reply_at INTEGER,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, decided_at INTEGER, decided_by INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_reviews_seller ON reviews(seller_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_reviews_status ON reviews(status);
    CREATE INDEX IF NOT EXISTS idx_reviews_reply ON reviews(reply_status);
  `);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  for (const c of ['rv_n', 'rv_sum']) if (!cols.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_users_rating ON users(rv_n, rv_sum)');

  // Что идёт в оценку: опубликован, сделка засчитана, автор не удалён и не заблокирован.
  const COUNTED = `r.status = 'ok' AND d.counted = 1 AND ${alive('a')}`;
  const FROM = 'FROM reviews r JOIN deals d ON d.id = r.deal_id JOIN users a ON a.id = r.author_id';

  function recalc(sellerId) {
    const x = db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(r.stars), 0) AS s ${FROM} WHERE r.seller_id = ? AND ${COUNTED}`).get(sellerId);
    const u = db.prepare('SELECT rv_n, rv_sum FROM users WHERE id = ?').get(sellerId);
    if (u && (u.rv_n !== x.n || u.rv_sum !== x.s)) {
      db.prepare('UPDATE users SET rv_n = ?, rv_sum = ? WHERE id = ?').run(x.n, x.s, sellerId);
      db.exec('UPDATE listings_gen SET n = n + 1'); // фильтр «Рейтинг от 4,5» — счётчики выдачи пересчитываются
    }
  }
  // Сделка засчитана или снята, автор заблокирован — пересчитать продавцов (вызывает lib/reputation.js и пересчёт раз в 6 часов).
  const recalcAll = () => { for (const r of db.prepare('SELECT DISTINCT seller_id AS id FROM reviews').all()) recalc(r.id); };

  // Оценка для карточек, объявления, профиля: { avg: 4.9 | null, n }. avg — только с трёх отзывов и без сброса за накрутку.
  const rating = (u) => {
    if (!u) return null;
    const n = u.rv_n || 0;
    const hidden = (u.rep_reset_until || 0) > now();
    return { avg: n >= MIN_SHOWN && !hidden ? Math.round((u.rv_sum / n) * 10) / 10 : null, n: hidden ? 0 : n };
  };
  const ratingOf = (uid) => rating(db.prepare('SELECT rv_n, rv_sum, rep_reset_until FROM users WHERE id = ?').get(uid));
  const ratingText = (r) => (r && r.avg ? `★ ${String(r.avg).replace('.', ',')} · ${r.n} ${plural(r.n, 'отзыв', 'отзыва', 'отзывов')}` : r && r.n ? `${r.n} ${plural(r.n, 'отзыв', 'отзыва', 'отзывов')}` : '');

  const parseTags = (s) => { try { const a = JSON.parse(s); return Array.isArray(a) ? a : []; } catch { return []; } };
  const authorOf = (r) => ({ id: r.author_id, name: r.author_name, avatar: photoUrl(r.author_avatar) });
  const pub = (r) => ({
    id: r.id, stars: r.stars, tags: parseTags(r.tags), text: r.text, at: r.created_at, author: authorOf(r),
    reply: r.reply_status === 'ok' ? { text: r.reply, at: r.reply_at } : null
  });

  // Сводка продавца: оценка, сколько каких звёзд, частые метки (только по хорошим отзывам).
  function summary(sellerId) {
    const rows = db.prepare(`SELECT r.stars, r.tags ${FROM} WHERE r.seller_id = ? AND ${COUNTED}`).all(sellerId);
    const dist = [0, 0, 0, 0, 0];
    const tags = new Map();
    for (const r of rows) {
      dist[r.stars - 1] += 1;
      if (r.stars >= 4) for (const t of parseTags(r.tags)) tags.set(t, (tags.get(t) || 0) + 1);
    }
    const top = [...tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([tag, n]) => ({ tag, n }));
    return { ...ratingOf(sellerId), dist, tags: top, withText: rows.length ? db.prepare(`SELECT COUNT(*) AS n ${FROM} WHERE r.seller_id = ? AND ${COUNTED} AND r.text != ''`).get(sellerId).n : 0, low: dist[0] + dist[1] + dist[2] + dist[3] };
  }

  route('GET', '/api/users/:id/reviews', (ctx) => {
    const id = parseInt(ctx.params.id, 10);
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw new HttpError(404, 'Пользователь не найден');
    const q = ctx.query;
    const f = q.get('f') || '';
    const offset = Math.max(0, parseInt(q.get('offset'), 10) || 0);
    const extra = f === 'text' ? " AND r.text != ''" : f === 'low' ? ' AND r.stars <= 4' : '';
    const rows = db.prepare(`SELECT r.*, a.name AS author_name, a.avatar AS author_avatar ${FROM} WHERE r.seller_id = ? AND ${COUNTED}${extra}
      ORDER BY r.created_at DESC, r.id DESC LIMIT 21 OFFSET ?`).all(id, offset);
    return { summary: summary(id), items: rows.slice(0, 20).map(pub), more: rows.length > 20 };
  });

  // ---------- в чате: оценить продавца ----------
  // Состояние для покупателя (lib/reputation.js → chatState): можно ли оставить или исправить отзыв, и какой уже есть.
  function state(uid, c, d) {
    if (!d || !d.confirmed_at || c.buyer_id !== uid) return null;
    const r = db.prepare('SELECT * FROM reviews WHERE deal_id = ?').get(d.id);
    const until = d.confirmed_at + WINDOW_DAYS * DAY;
    const open = now() < until;
    if (!r && !open) return null;
    return {
      can: open, until, tagsGood: TAGS_GOOD, tagsBad: TAGS_BAD, words: STAR_WORDS,
      mine: r ? { id: r.id, stars: r.stars, tags: parseTags(r.tags), text: r.text, status: r.status, reason: r.reject_reason } : null
    };
  }

  route('POST', '/api/conversations/:id/review', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`review:${u.id}`, 30, 3600 * 1000);
    const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!c || (c.buyer_id !== u.id && c.seller_id !== u.id)) throw new HttpError(404, 'Диалог не найден');
    if (c.buyer_id !== u.id) throw new HttpError(403, 'Отзыв оставляет покупатель — о продавце');
    const d = db.prepare('SELECT * FROM deals WHERE conversation_id = ?').get(c.id);
    if (!d || !d.confirmed_at) throw new HttpError(400, 'Оценить продавца можно после сделки — когда её подтвердите вы оба');
    if (now() > d.confirmed_at + WINDOW_DAYS * DAY) throw new HttpError(409, `Отзыв можно оставить или изменить в течение ${WINDOW_DAYS} дней после сделки`);
    const b = await readJson(ctx.req);
    const stars = Number(b.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new HttpError(400, 'Поставьте оценку от 1 до 5');
    const allowed = stars >= 4 ? TAGS_GOOD : TAGS_BAD;
    const tags = [...new Set(Array.isArray(b.tags) ? b.tags.map(String) : [])];
    if (tags.length > 4 || tags.some((t) => !allowed.includes(t))) throw new HttpError(400, 'Выберите до четырёх меток из списка');
    const text = str(b.text, 1000);
    if (text && text.length < 10) throw new HttpError(400, 'Напишите чуть подробнее — хотя бы пару слов о продавце');
    const status = text ? 'pending' : 'ok'; // текст — сначала модератору; только звёзды и метки — сразу
    const t = now();
    const old = db.prepare('SELECT * FROM reviews WHERE deal_id = ?').get(d.id);
    if (old) {
      db.prepare("UPDATE reviews SET stars = ?, tags = ?, text = ?, status = ?, reject_reason = '', updated_at = ?, decided_at = NULL, decided_by = NULL WHERE id = ?")
        .run(stars, JSON.stringify(tags), text, status, t, old.id);
    } else {
      db.prepare('INSERT INTO reviews (deal_id, conversation_id, author_id, seller_id, stars, tags, text, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(d.id, c.id, u.id, c.seller_id, stars, JSON.stringify(tags), text, status, t, t);
    }
    recalc(c.seller_id);
    const rid = old ? old.id : db.prepare('SELECT id FROM reviews WHERE deal_id = ?').get(d.id).id;
    if (status === 'pending') h.alerts.notifyAdmins('adm-review', { имя: u.name, оценка: String(stars), текст: text.slice(0, 120) }, { url: '/admin?f=people' }, u.id);
    else if (!old) notifySeller(c.seller_id, stars, rid);
    return { review: state(u.id, c, d) };
  });
  const notifySeller = (sellerId, stars, rid) => h.alerts.notify(sellerId, 'review-new', { оценка: `${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}` },
    { url: `/u/${sellerId}?tab=reviews`, icon: 'star', tone: stars >= 4 ? 'ok' : 'wait', tag: `review-${rid}` });

  // Ответ продавца — один раз, на опубликованный отзыв; ответ проверяет модератор.
  route('POST', '/api/reviews/:id/reply', async (ctx) => {
    const u = requireUser(ctx);
    const r = db.prepare('SELECT * FROM reviews WHERE id = ? AND seller_id = ?').get(parseInt(ctx.params.id, 10), u.id);
    if (!r || r.status !== 'ok') throw new HttpError(404, 'Отзыв не найден');
    if (r.reply_status === 'ok' || r.reply_status === 'pending') throw new HttpError(409, 'Ответить на отзыв можно один раз');
    const text = str((await readJson(ctx.req)).text, 600);
    if (text.length < 2) throw new HttpError(400, 'Напишите ответ');
    db.prepare("UPDATE reviews SET reply = ?, reply_status = 'pending', reply_reason = '', reply_at = ? WHERE id = ?").run(text, now(), r.id);
    h.alerts.notifyAdmins('adm-review', { имя: u.name, оценка: 'ответ продавца', текст: text.slice(0, 120) }, { url: '/admin?f=people' }, u.id);
    return { ok: true };
  });

  // Продавцу на своей странице отзывов: отзывы, на которые ещё можно ответить, и статус ответов.
  route('GET', '/api/my/reviews', (ctx) => {
    const u = requireUser(ctx);
    const rows = db.prepare(`SELECT r.*, a.name AS author_name, a.avatar AS author_avatar ${FROM} WHERE r.seller_id = ? AND ${COUNTED} ORDER BY r.created_at DESC LIMIT 100`).all(u.id);
    return {
      summary: summary(u.id),
      items: rows.map((r) => ({ ...pub(r), myReply: r.reply ? { text: r.reply, status: r.reply_status, reason: r.reply_reason } : null, canReply: !r.reply_status || r.reply_status === 'rejected' })),
      reset: (() => { const x = db.prepare('SELECT rep_reset_until, rep_reset_note FROM users WHERE id = ?').get(u.id); return x.rep_reset_until > now() ? { until: x.rep_reset_until, note: x.rep_reset_note } : null; })()
    };
  });

  // Покупателю: сделка, по которой можно оценить продавца (баннер «Оцените продавца» в ленте).
  route('GET', '/api/my/review-ask', (ctx) => {
    const u = requireUser(ctx);
    const d = db.prepare(`SELECT d.*, s.name AS seller_name, s.avatar AS seller_avatar FROM deals d JOIN users s ON s.id = d.seller_id
      LEFT JOIN reviews r ON r.deal_id = d.id
      WHERE d.buyer_id = ? AND d.confirmed_at > ? AND r.id IS NULL AND ${alive('s')} ORDER BY d.confirmed_at DESC LIMIT 1`).get(u.id, now() - WINDOW_DAYS * DAY);
    return { ask: d ? { conversationId: d.conversation_id, title: d.listing_title, seller: { id: d.seller_id, name: d.seller_name, avatar: photoUrl(d.seller_avatar) } } : null };
  });

  // ---------- модерация ----------
  const brief = (id) => { const x = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(id); return x ? { id: x.id, name: x.name, email: x.email } : null; };
  function queue() {
    const rows = db.prepare("SELECT * FROM reviews WHERE status = 'pending' OR reply_status = 'pending' ORDER BY updated_at LIMIT 100").all();
    return rows.map((r) => {
      const part = r.status === 'pending' ? 'review' : 'reply';
      return { id: r.id, part, stars: r.stars, tags: parseTags(r.tags), text: r.text, reply: part === 'reply' ? r.reply : '', at: part === 'reply' ? r.reply_at : r.updated_at,
        conversationId: r.conversation_id, author: brief(r.author_id), seller: brief(r.seller_id) };
    });
  }
  route('POST', '/api/admin/reviews/:id', async (ctx) => {
    const admin = requireAdmin(ctx);
    const r = db.prepare('SELECT * FROM reviews WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!r) throw new HttpError(404, 'Отзыв не найден');
    const b = await readJson(ctx.req);
    const ok = b.decision === 'ok';
    const reason = str(b.reason || b.note, 300);
    if (!ok && reason.length < 3) throw new HttpError(400, 'Напишите причину — её увидит автор');
    const part = r.status === 'pending' ? 'review' : r.reply_status === 'pending' ? 'reply' : '';
    if (!part) throw new HttpError(409, 'Отзыв уже проверен');
    if (part === 'review') {
      db.prepare('UPDATE reviews SET status = ?, reject_reason = ?, decided_at = ?, decided_by = ? WHERE id = ?').run(ok ? 'ok' : 'rejected', ok ? '' : reason, now(), admin.id, r.id);
      recalc(r.seller_id);
      h.alerts.notify(r.author_id, ok ? 'review-ok' : 'review-no', { причина: reason }, { url: `/messages/${r.conversation_id}`, icon: 'star', tone: ok ? 'ok' : 'bad', tag: `review-${r.id}` });
      if (ok && !r.decided_at) notifySeller(r.seller_id, r.stars, r.id);
    } else {
      db.prepare('UPDATE reviews SET reply_status = ?, reply_reason = ? WHERE id = ?').run(ok ? 'ok' : 'rejected', ok ? '' : reason, r.id);
      h.alerts.notify(r.seller_id, ok ? 'review-reply-ok' : 'review-reply-no', { причина: reason }, { url: `/u/${r.seller_id}?tab=reviews`, icon: 'star', tone: ok ? 'ok' : 'bad', tag: `review-reply-${r.id}` });
    }
    h.audit(admin, ok ? `${part}-approved` : `${part}-rejected`, { userId: part === 'review' ? r.author_id : r.seller_id }, { reason, stars: r.stars });
    return { ok: true };
  });
  const pendingCount = () => db.prepare("SELECT COUNT(*) AS n FROM reviews WHERE status = 'pending' OR reply_status = 'pending'").get().n;

  setInterval(() => { try { recalcAll(); } catch (e) { console.error('reviews recalc:', e.message); } }, 6 * 3600 * 1000).unref();

  return { state, rating, ratingOf, ratingText, summary, recalc, recalcAll, queue, pendingCount, TAGS_GOOD, TAGS_BAD, MIN_SHOWN };
};
