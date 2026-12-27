'use strict';

// 25.12 (владелец выбрал по макету: 1, 2, 3, 8) — «Подсказки»: push о том, что человек начал сам и не закончил.
//   hint-wait   — покупатель написал 3+ часа назад, продавец не ответил;
//   hint-draft  — черновик объявления лежит 2+ часа;
//   hint-review — сделка подтверждена сутки назад, покупатель не оставил отзыв;
//   hint-views  — объявление смотрят (20+ за неделю), но никто не пишет.
// Не надоедаем: человеку — одна подсказка в сутки (важная первой — порядок как выше), только с 10 до 21 по времени его
// города, об одном и том же — один раз. Выключатель «Подсказки» (users.push_hints) убирает их и из колокольчика.
// Это не реклама: подборок, скидок и новостей здесь быть не должно — для них нужно отдельное согласие.
const { cityCenter } = require('./geo');
const { SUB } = require('./taxonomy');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const MIN_VIEWS = 20;
const THANKS = /^(спасибо( большое)?|благодарю|хорошо|ок(ей)?|ok|понятно|понял[а]?|ясно|договорились|до свидания|👍|🙏|❤️)[\s.!)🙏👍]*$/iu;

// Чего в черновике не хватает — по самим полям, а не по шагу: на сайте шаги можно пройти в любом порядке.
function leftIn(d) {
  const no = [!(d.photos || []).length && 'добавить фото', !String(d.price || '').trim() && !d.negotiable && !(d.variants && (d.variants.rows || d.variants).length) && 'указать цену',
    !String(d.description || d.text || '').trim() && 'написать описание'].filter(Boolean);
  return no.length > 1 ? `${no.slice(0, -1).join(', ')} и ${no[no.length - 1]}` : no[0] || 'проверить и опубликовать';
}

// Часовой пояс города — по долготе (Калининград — как Москва, разница в час для окна 10–21 не важна).
const zoneOf = (lng) => (lng < 50 ? 3 : lng < 54 ? 4 : lng < 70 ? 5 : lng < 77 ? 6 : lng < 97 ? 7 : lng < 109 ? 8 : lng < 130 ? 9 : 10);
const ago = (ms) => { const n = Math.floor(ms / HOUR); if (n >= 24) return 'больше суток'; const d = n % 10; return `${n} ${n > 10 && n < 20 ? 'часов' : d === 1 ? 'час' : d >= 2 && d <= 4 ? 'часа' : 'часов'}`; };
const times = (n) => { const m = n % 100; const d = n % 10; return `${n} ${m > 10 && m < 20 ? 'просмотров' : d === 1 ? 'просмотр' : d >= 2 && d <= 4 ? 'просмотра' : 'просмотров'}`; };

module.exports = function hints({ db, h }) {
  const { now } = h;
  db.exec(`CREATE TABLE IF NOT EXISTS hints (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, ref TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind, ref)
  )`);
  let anyHour = false;

  const LIVE = 'u.push_hints = 1 AND u.is_blocked = 0 AND u.deactivated_at IS NULL AND u.deleted_at IS NULL AND u.is_demo = 0';
  const lastHint = db.prepare('SELECT MAX(at) AS at FROM hints WHERE user_id = ?');
  const seen = db.prepare('SELECT at FROM hints WHERE user_id = ? AND kind = ? AND ref = ?');
  const save = db.prepare('INSERT INTO hints (user_id, kind, ref, at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, kind, ref) DO UPDATE SET at = excluded.at');
  const cityOf = db.prepare('SELECT city FROM listings WHERE user_id = ? ORDER BY id DESC LIMIT 1');

  function goodHour(userId, t, city = '') {
    if (anyHour) return true;
    const own = city || (cityOf.get(userId) || {}).city;
    const c = cityCenter(own);
    const hour = new Date(t + (c ? zoneOf(c.lng) : 3) * HOUR).getUTCHours();
    return hour >= 10 && hour < 21;
  }
  // repeat — через сколько можно напомнить о том же снова (0 — никогда).
  function send(userId, kind, ref, vars, extra, { repeat = 0, city = '' } = {}) {
    const t = now();
    const was = seen.get(userId, kind, String(ref));
    if (was && (!repeat || t - was.at < repeat)) return false;
    if (t - (lastHint.get(userId).at || 0) < 20 * HOUR || !goodHour(userId, t, city)) return false;
    save.run(userId, kind, String(ref), t);
    h.alerts.notify(userId, kind, vars, { tag: `${kind}-${ref}`, tone: 'wait', ...extra });
    return true;
  }

  function waiting(t) {
    const rows = db.prepare(`SELECT c.id, c.seller_id, b.name AS buyer, l.title, l.city, m.body, m.created_at AS at,
        (SELECT COALESCE(MAX(s.id), 0) FROM messages s WHERE s.conversation_id = c.id AND s.sender_id = c.seller_id AND s.auto = 0) AS answered
      FROM conversations c JOIN users u ON u.id = c.seller_id JOIN users b ON b.id = c.buyer_id JOIN listings l ON l.id = c.listing_id
      JOIN messages m ON m.id = (SELECT MAX(x.id) FROM messages x WHERE x.conversation_id = c.id AND x.auto = 0)
      WHERE c.updated_at > ? AND m.created_at BETWEEN ? AND ? AND m.sender_id = c.buyer_id AND m.kind IN ('', 'offer')
        AND l.status = 'active' AND b.is_blocked = 0 AND b.deactivated_at IS NULL AND ${LIVE}
        AND EXISTS (SELECT 1 FROM apns_tokens a WHERE a.user_id = c.seller_id)
        AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = c.seller_id AND k.blocked_id = c.buyer_id) OR (k.user_id = c.buyer_id AND k.blocked_id = c.seller_id))
        AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.conversation_id = c.id AND d.confirmed_at IS NOT NULL)
      ORDER BY m.created_at LIMIT 500`).all(t - 3 * DAY, t - 2 * DAY, t - 3 * HOUR);
    for (const r of rows) {
      if (THANKS.test(String(r.body || '').trim())) continue; // «Спасибо!» ответа не ждёт
      send(r.seller_id, 'hint-wait', `${r.id}:${r.answered}`, { имя: r.buyer, объявление: r.title, сколько: ago(t - r.at) }, { url: `/messages/${r.id}`, noBell: true }, { city: r.city });
    }
  }

  function drafts(t) {
    const rows = db.prepare(`SELECT d.user_id, d.data FROM my_drafts d JOIN users u ON u.id = d.user_id WHERE d.updated_at BETWEEN ? AND ? AND ${LIVE}
      AND NOT EXISTS (SELECT 1 FROM my_drafts n WHERE n.user_id = d.user_id AND n.updated_at > d.updated_at) LIMIT 500`).all(t - 7 * DAY, t - 2 * HOUR);
    for (const r of rows) {
      let d; try { d = JSON.parse(r.data); } catch { continue; }
      const sub = SUB[d.subcategory];
      if (!sub) continue; // только открыл подачу — напоминать не о чем
      const up = (d.photos || [])[0] && db.prepare('SELECT file, thumb FROM uploads WHERE file = ? AND user_id = ?').get(d.photos[0].file, r.user_id);
      send(r.user_id, 'hint-draft', 'new', { раздел: sub.name, осталось: leftIn(d) }, { url: '/new', icon: 'edit', photo: up ? up.thumb || up.file : '' }, { repeat: 7 * DAY, city: d.city });
    }
  }

  function reviews(t) {
    const rows = db.prepare(`SELECT d.id, d.conversation_id AS cid, d.buyer_id, d.listing_title AS title
      FROM deals d JOIN users u ON u.id = d.buyer_id JOIN users s ON s.id = d.seller_id
      WHERE d.confirmed_at BETWEEN ? AND ? AND d.review != 'dropped' AND s.is_blocked = 0 AND s.deleted_at IS NULL AND ${LIVE}
        AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.deal_id = d.id) ORDER BY d.confirmed_at LIMIT 500`).all(t - 14 * DAY, t - DAY);
    for (const r of rows) send(r.buyer_id, 'hint-review', r.id, { объявление: r.title }, { url: `/messages/${r.cid}#review`, icon: 'star' });
  }

  function views(t) {
    const from = new Date(t + 3 * HOUR - 6 * DAY).toISOString().slice(0, 10); // дни статистики — по Москве (lib/stats.js)
    const rows = db.prepare(`SELECT l.id, l.user_id, l.title, l.city, SUM(s.views) AS n, (SELECT COUNT(*) FROM uploads p WHERE p.listing_id = l.id) AS photos
      FROM listings l JOIN users u ON u.id = l.user_id JOIN listing_stats s ON s.listing_id = l.id AND s.day >= ?
      WHERE l.status = 'active' AND l.created_at < ? AND ${LIVE} AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.listing_id = l.id AND c.updated_at > ?)
      GROUP BY l.id HAVING n >= ? ORDER BY n DESC LIMIT 500`).all(from, t - 7 * DAY, t - 7 * DAY, MIN_VIEWS);
    for (const r of rows) {
      send(r.user_id, 'hint-views', r.id, { объявление: r.title, просмотры: times(r.n), совет: r.photos < 4 ? 'Добавьте фото' : 'Проверьте цену и описание' }, { url: `/edit/${r.id}`, icon: 'eye' }, { city: r.city });
    }
  }

  function tick() { const t = now(); for (const f of [waiting, drafts, reviews, views]) f(t); }
  function start({ tickMs = 10 * 60 * 1000, anyHour: any = false } = {}) {
    anyHour = any; // только в тестах
    setInterval(() => { try { tick(); } catch (e) { console.error('hints:', e.message); } }, tickMs).unref();
  }
  return { start, tick };
};
module.exports.zoneOf = zoneOf;
module.exports.THANKS = THANKS;
module.exports.leftIn = leftIn;
