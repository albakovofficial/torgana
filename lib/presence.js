'use strict';
// В Торгане ли человек сейчас и когда был (28.12, владелец). Видит только модератор: «Поддержка», «Чаты», карточка человека.
// Открытая страница сайта раз в полминуты спрашивает /api/me, приложение — тоже. Свёрнутая вкладка (x-torgana-bg) и
// проверка значка у других аккаунтов приложения (x-torgana-peek) — не заход.
const ONLINE = 90 * 1000; // между двумя запросами открытой страницы — 30 секунд
const SAVE = 60 * 1000; // в базу — не чаще раза в минуту
const APP_UA = /TorganaApp/;

module.exports = function presence({ db, now }) {
  const has = (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
  if (!has('users', 'seen_at')) {
    db.exec('ALTER TABLE users ADD COLUMN seen_at INTEGER; ALTER TABLE users ADD COLUMN seen_app INTEGER NOT NULL DEFAULT 0');
    db.exec('UPDATE users SET seen_at = (SELECT MAX(last_at) FROM user_ips i WHERE i.user_id = users.id)'); // прошлые заходы — из проверки сделок
  }
  if (!has('support_threads', 'seen_at')) db.exec('ALTER TABLE support_threads ADD COLUMN seen_at INTEGER'); // гость: аккаунта ещё нет

  const live = new Map(); // id → { at, app, saved }
  const save = db.prepare('UPDATE users SET seen_at = ?, seen_app = ? WHERE id = ?');
  const saveGuest = db.prepare('UPDATE support_threads SET seen_at = ? WHERE id = ?');
  /** Страница свёрнута: запрос идёт сам по себе, человек её не видит. */
  const away = (req) => !!(req.headers['x-torgana-bg'] || req.headers['x-torgana-peek']);

  function seen(uid, req) {
    if (away(req)) return;
    const at = now(); const app = APP_UA.test(String(req.headers['user-agent'] || '')); const was = live.get(uid);
    const saved = was && at - was.saved < SAVE ? was.saved : at;
    if (saved === at) save.run(at, app ? 1 : 0, uid);
    if (live.size > 50000) live.clear();
    live.set(uid, { at, app, saved });
  }
  const seenGuest = (threadId, req) => { if (!away(req)) saveGuest.run(now(), threadId); };

  const view = (at, app) => (at ? { at, online: now() - at < ONLINE, app: !!app } : null);
  /** { at, online, app } или null — ещё не заходил. */
  function of(uid) {
    const x = live.get(uid); if (x) return view(x.at, x.app);
    const u = db.prepare('SELECT seen_at, seen_app FROM users WHERE id = ?').get(uid);
    return u ? view(u.seen_at, u.seen_app) : null;
  }
  return { seen, seenGuest, away, of, guest: (t) => view(t.seen_at, false) };
};
