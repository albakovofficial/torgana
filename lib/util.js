'use strict';
// Общие мелкие функции сервера (28.12, владелец: «проверь дублирующие функции»): раньше каждая жила в нескольких файлах.
// Новую такую же рядом не заводить — брать отсюда. Для браузера то же место — public/assets/js/core.js.
const crypto = require('crypto');
const { HttpError } = require('./http');

const DAY = 24 * 3600 * 1000;
const MSK = 3 * 3600 * 1000; // дни считаем по Москве

/** Строка из запроса: без пробелов по краям и не длиннее max. */
const str = (v, max) => String(v ?? '').trim().slice(0, max);
/** Для сравнения названий: строчные, «ё» как «е». */
const fold = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();
const sha256 = (data) => crypto.createHash('sha256').update(Buffer.isBuffer(data) ? data : String(data)).digest('hex');
const photoUrl = (file) => (file ? `/uploads/${file}` : null);

/** «2026-12-28» — день по Москве. */
const dayOf = (ts) => new Date(ts + MSK).toISOString().slice(0, 10);
const shiftDay = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
/** «28 декабря» по Москве. */
const dateRu = (ts) => new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' });
/** «27 500 ₽». */
const rub = (n) => `${new Intl.NumberFormat('ru-RU').format(n)} ₽`;
const plural = (n, one, few, many) => { const a = n % 10; const b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };

const made = new WeakMap();
/** Частые запросы к базе — одни на все модули. */
function dbTools(db) {
  if (made.has(db)) return made.get(db);
  const num = (sql, ...p) => db.prepare(sql).get(...p).n;
  const userRow = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  /** Коротко о человеке — для модерации. */
  const userBrief = (id) => { const x = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(id); return x ? { id: x.id, name: x.name, email: x.email } : null; };
  const hasTable = (t) => !!db.prepare('SELECT 1 FROM sqlite_master WHERE type = \'table\' AND name = ?').get(t);
  /** Диалог, в котором участвует u; чужой — «не найден». */
  function convOf(u, id) {
    const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    if (!c || (c.buyer_id !== u.id && c.seller_id !== u.id)) throw new HttpError(404, 'Диалог не найден');
    return c;
  }
  // Ключ гостя в статистике и посещаемости: IP и браузер не храним, только отпечаток с постоянным секретом из базы.
  let secret = '';
  function guestHash(s) {
    if (!secret) {
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('stats_secret', crypto.randomBytes(32).toString('hex'));
      secret = db.prepare('SELECT value FROM settings WHERE key = ?').get('stats_secret').value;
    }
    return crypto.createHmac('sha256', secret).update(s).digest('hex').slice(0, 24);
  }
  const t = { num, userRow, userBrief, hasTable, convOf, guestHash };
  made.set(db, t);
  return t;
}

/** Подписи и ключи в запросах к Apple и Google. */
const b64u = (v) => Buffer.from(v).toString('base64url');
/** Push — не больше 4 КБ: длинную причину модератора (до 2000 знаков) сокращаем, целиком она — в приложении. */
const pushText = (t) => { const x = String(t || ''); return x.length > 240 ? `${x.slice(0, 239).trimEnd()}…` : x; };

module.exports = { DAY, MSK, str, fold, sha256, photoUrl, dayOf, shiftDay, dateRu, rub, plural, b64u, pushText, dbTools };
