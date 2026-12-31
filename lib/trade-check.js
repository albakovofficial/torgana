'use strict';
// 1.77.0: правила зачёта сделки (решение владельца 11 декабря, холст «Торгана — репутация»).
// Сделка засчитывается, когда обе стороны нажали «Сделка состоялась» и:
//   young — объявление висело хотя бы 48 часов до первого сообщения покупателя (иначе не засчитана);
//   twice — по объявлению «одна вещь» (без вариантов) засчитывается одна сделка;
//   wait  — от первого сообщения прошло хотя бы 2 часа (иначе засчитается сама, когда пройдёт);
// и на проверку модератору (не засчитана, пока он не решит):
//   ring  — эти двое продавали друг другу (встречная сделка за 90 дней);
//   net   — продавец и покупатель заходили из одной сети (домашний Wi-Fi: адрес, на котором бывает не больше
//           NET_MAX_USERS аккаунтов — общий адрес мобильного оператора не в счёт);
//   burst — покупатель подтвердил сделки с 5+ разными продавцами за сутки (у одного магазина — сколько угодно);
//   few   — больше половины сделок продавца за год — от одного-двух покупателей (раз в 90 дней на продавца).
// Повторные покупки у того же продавца засчитываются без предела; новые покупатели — сразу. Сделка выпадает из
// уровня, пока вторая сторона удалена (в том числе временно) или заблокирована (alive).
// После сделки товар продан: объявление «одна вещь» само снимается как «Продано», у варианта с остатком (продавец
// выбрал, что продал) — минус одна штука. Услуги, работа и аренда не снимаются.
const variants = require('./variants');

const DAY = 24 * 3600 * 1000;
const H = 3600 * 1000;
const env = (k, d) => (process.env[k] !== undefined ? Number(process.env[k]) : d); // в тестах — 0
const LISTING_AGE = env('REP_LISTING_AGE_H', 48) * H;
const MIN_WAIT = env('REP_WAIT_MIN', 120) * 60 * 1000;
const NET_CHECK = env('REP_NET', 1) === 1;
const NET_DAYS = 30;
const NET_MAX_USERS = 5;
const FEW_MIN = 6;
// Не «товар»: после сделки объявление не снимается, и сделок по нему может быть сколько угодно.
const NO_SALE_CATS = ['services', 'jobs'];
const NO_SALE_SUBS = ['flats_rent', 'daily', 'rooms', 'commercial'];

// Почему сделка не засчитана — одни слова для продавца на сайте и в приложении и для модератора.
const REASONS = {
  young: 'Объявление висело меньше 48 часов до первого сообщения',
  twice: 'По этому объявлению уже засчитана сделка',
  wait: 'Засчитается сама: от первого сообщения должно пройти 2 часа',
  ring: 'Вы продавали друг другу — модератор проверит, обычно за день',
  net: 'Покупатель заходил из той же сети, что и вы — модератор проверит, обычно за день',
  burst: 'Покупатель подтвердил сделки со многими продавцами за сутки — модератор проверит, обычно за день',
  few: 'Больше половины ваших сделок — от одного-двух покупателей. Модератор посмотрит, обычно за день',
  dropped: 'Модератор не засчитал сделку',
  gone: 'Аккаунт покупателя удалён — сделка не в счёт',
  blocked: 'Покупатель заблокирован — сделка не в счёт'
};
// Коротко — для модератора в разделе «Сделки и отзывы».
const FLAGS = {
  ring: 'Встречные сделки — продавали друг другу',
  net: 'Продавец и покупатель — из одной сети',
  burst: 'Покупатель подтвердил сделки с 5+ продавцами за сутки',
  few: 'Больше половины сделок продавца — от одного-двух покупателей'
};

// Вторая сторона сделки «жива»: не удалена (и не удалена на время) и не заблокирована. SQL для JOIN users AS x.
const alive = (x) => `${x}.is_blocked = 0 AND ${x}.deleted_at IS NULL AND ${x}.deactivated_at IS NULL`;

module.exports = function tradeCheck({ db, h }) {
  const { now } = h;
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_ips (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ip TEXT NOT NULL, last_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, ip)
    );
    CREATE INDEX IF NOT EXISTS idx_user_ips_ip ON user_ips(ip, last_at);
  `);

  // ---------- сеть: где бывает аккаунт ----------
  const seenAt = new Map(); // «пользователь|адрес» → когда записали; в базу — не чаще раза в 10 минут
  function seen(uid, ip) {
    if (!uid || !ip) return;
    const k = `${uid}|${ip}`; const t = now();
    if ((seenAt.get(k) || 0) > t - 10 * 60 * 1000) return;
    if (seenAt.size > 50000) seenAt.clear();
    seenAt.set(k, t);
    db.prepare('INSERT INTO user_ips (user_id, ip, last_at) VALUES (?, ?, ?) ON CONFLICT(user_id, ip) DO UPDATE SET last_at = excluded.last_at').run(uid, ip, t);
  }
  function sameNetwork(a, b) {
    if (!NET_CHECK) return false;
    const since = now() - NET_DAYS * DAY;
    return !!db.prepare(`SELECT 1 FROM user_ips x JOIN user_ips y ON y.ip = x.ip AND y.user_id = ? AND y.last_at > ?
      WHERE x.user_id = ? AND x.last_at > ? AND (SELECT COUNT(*) FROM user_ips z WHERE z.ip = x.ip AND z.last_at > ?) <= ? LIMIT 1`)
      .get(b, since, a, since, since, NET_MAX_USERS);
  }

  // ---------- объявление ----------
  const listingOf = (id) => db.prepare('SELECT id, user_id, category, subcategory, status, variants, created_at FROM listings WHERE id = ?').get(id);
  const saleable = (l) => !!l && !NO_SALE_CATS.includes(l.category) && !NO_SALE_SUBS.includes(l.subcategory);
  const single = (l) => saleable(l) && !variants.parse(l.variants);
  // Когда объявление появилось: первая запись в его истории (переопубликация меняет created_at).
  const bornAt = (l) => (db.prepare("SELECT MIN(created_at) AS t FROM listing_events WHERE listing_id = ? AND kind IN ('created', 'published')").get(l.id).t || l.created_at);
  const firstMessageAt = (cid) => db.prepare('SELECT MIN(created_at) AS t FROM messages WHERE conversation_id = ?').get(cid).t;
  /** Варианты с остатком, из которых продавец выбирает проданный: [{ color, size, label, qty }]. */
  function stockChoices(listingId) {
    const l = listingOf(listingId);
    const v = l && saleable(l) && variants.forListing(l.subcategory, l.variants, (x) => x);
    if (!v) return [];
    return v.items.flatMap((it) => it.sizes.filter((s) => !s.out && s.qty).map((s) => ({ color: it.color, size: s.v, label: [it.color, s.label].filter(Boolean).join(' · '), qty: s.qty })));
  }
  /** Товар продан: «одна вещь» — «Продано», выбранный вариант с остатком — минус штука (последняя — «Продано»). */
  function markSold(d) {
    const l = listingOf(d.listing_id);
    if (!l || l.status !== 'active' || !saleable(l)) return;
    const sold = () => {
      db.prepare("UPDATE listings SET status = 'sold', publish_at = NULL, updated_at = ? WHERE id = ?").run(now(), l.id);
      h.logEvent(l.id, null, 'status', { status: 'sold', deal: d.id });
      h.sales.record(db.prepare('SELECT * FROM listings WHERE id = ?').get(l.id), { reason: 'here', src: 'deal', conv: { id: d.conversation_id, buyer_id: d.buyer_id } });
    };
    if (!variants.parse(l.variants)) { sold(); return; }
    let pick = null;
    try { pick = d.sold_variant ? JSON.parse(d.sold_variant) : null; } catch { pick = null; }
    const choice = pick && stockChoices(l.id).find((x) => x.color === String(pick.color || '') && x.size === String(pick.size));
    if (!choice) return;
    try {
      const v = variants.setStock(l.variants, choice.color, choice.size, choice.qty <= 1, choice.qty - 1);
      db.prepare('UPDATE listings SET variants = ?, price = ? WHERE id = ?').run(JSON.stringify(v), variants.minPrice(v), l.id);
      h.logEvent(l.id, null, 'stock', { color: choice.color, size: choice.size, qty: choice.qty - 1, deal: d.id });
    } catch { sold(); } // продана последняя штука последнего варианта
  }

  // ---------- засчитывать ли сделку ----------
  function judge(d) {
    const t = now();
    const l = listingOf(d.listing_id);
    const first = firstMessageAt(d.conversation_id) || t;
    if (l && first - bornAt(l) < LISTING_AGE) return { counted: 0, flag: 'young', review: '' };
    if (single(l) && db.prepare('SELECT 1 FROM deals WHERE listing_id = ? AND id != ? AND counted = 1').get(l.id, d.id)) return { counted: 0, flag: 'twice', review: '' };
    if (db.prepare('SELECT 1 FROM deals WHERE id != ? AND counted = 1 AND confirmed_at > ? AND seller_id = ? AND buyer_id = ?').get(d.id, t - 90 * DAY, d.buyer_id, d.seller_id)) return { counted: 0, flag: 'ring', review: 'pending' };
    if (sameNetwork(d.seller_id, d.buyer_id)) return { counted: 0, flag: 'net', review: 'pending' };
    if (db.prepare('SELECT COUNT(DISTINCT seller_id) AS n FROM deals WHERE buyer_id = ? AND confirmed_at > ? AND id != ? AND seller_id != ?').get(d.buyer_id, t - DAY, d.id, d.seller_id).n >= 4) return { counted: 0, flag: 'burst', review: 'pending' };
    if (t - first < MIN_WAIT) return { counted: 0, flag: 'wait', review: '' };
    if (few(d, t)) return { counted: 0, flag: 'few', review: 'pending' };
    return { counted: 1, flag: '', review: '' };
  }
  // Больше половины засчитанных сделок продавца за год (вместе с этой) — от одного-двух покупателей.
  function few(d, t) {
    const s = db.prepare('SELECT deals_checked_at FROM users WHERE id = ?').get(d.seller_id);
    if (s && (s.deals_checked_at || 0) > t - 90 * DAY) return false;
    const rows = db.prepare('SELECT buyer_id, COUNT(*) AS n FROM deals WHERE seller_id = ? AND counted = 1 AND confirmed_at > ? GROUP BY buyer_id').all(d.seller_id, t - 365 * DAY);
    const by = new Map(rows.map((r) => [r.buyer_id, r.n]));
    by.set(d.buyer_id, (by.get(d.buyer_id) || 0) + 1);
    const total = [...by.values()].reduce((a, b) => a + b, 0);
    const top = [...by.values()].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
    return total >= FEW_MIN && top * 2 > total;
  }
  // Ждущие двух часов — засчитать, как только пройдёт время (вызывается раз в 10 минут). Вернёт продавцов и покупателей.
  function waitTick() {
    const touched = new Set();
    for (const d of db.prepare("SELECT * FROM deals WHERE flag = 'wait' AND confirmed_at IS NOT NULL LIMIT 500").all()) {
      const j = judge(d);
      if (j.flag === 'wait') continue;
      db.prepare('UPDATE deals SET counted = ?, flag = ?, review = ? WHERE id = ?').run(j.counted, j.flag, j.review, d.id);
      if (j.review === 'pending') h.alerts.notifyAdmins('adm-deal', { объявление: d.listing_title }, { url: '/admin?status=rep' });
      touched.add(d.seller_id); touched.add(d.buyer_id);
    }
    return [...touched];
  }

  /** Состояние сделки для продавца: counted | wait | review | off, и почему. other — вторая сторона (строка users). */
  function statusOf(d, other) {
    if (d.counted && other && other.is_blocked) return { status: 'removed', reason: REASONS.blocked };
    if (d.counted && other && (other.deleted_at || other.deactivated_at)) return { status: 'removed', reason: REASONS.gone };
    if (d.counted) return { status: 'counted', reason: '' };
    if (d.flag === 'wait') {
      const left = Math.max(1, Math.ceil((MIN_WAIT - (now() - (firstMessageAt(d.conversation_id) || now()))) / 60000));
      return { status: 'wait', reason: `Засчитается сама через ${left} мин: от первого сообщения должно пройти 2 часа` };
    }
    if (d.review === 'pending') return { status: 'review', reason: REASONS[d.flag] || 'Модератор проверит, обычно за день' };
    if (d.review === 'dropped') return { status: 'off', reason: REASONS.dropped };
    return { status: 'off', reason: REASONS[d.flag] || REASONS.dropped };
  }

  return { seen, sameNetwork, judge, waitTick, markSold, stockChoices, statusOf, alive, REASONS, FLAGS };
};
module.exports.alive = alive;
module.exports.env = env;
module.exports.NO_SALE = `(l.category IN (${NO_SALE_CATS.map((c) => `'${c}'`)}) OR l.subcategory IN (${NO_SALE_SUBS.map((c) => `'${c}'`)}))`; // услуги, работа, аренда — «сделки», а не «продажи»
