'use strict';

// Посещаемость: сколько людей заходит за день (по Москве) на сайт и в приложение — «Модерация → Статистика → Посещаемость».
//
// Что считаем заходом: и сайт, и приложение при открытии (а вошедшие — ещё и раз в 30 секунд) спрашивают GET /api/me.
// Первый такой запрос человека за сутки — заход; повторные открытия и обновления страницы ничего не добавляют.
// - вошедший — по аккаунту: строка (день, аккаунт, сайт или приложение) хранится 400 дней; из этих строк — аудитория
//   за неделю и за месяц и то, как возвращаются новые;
// - гость — обезличенный ключ из IP и браузера с солью дня, как в lib/stats.js: сами IP-адреса не хранятся, ключи живут
//   только текущие сутки, за прошлые дни остаются одни числа (audience_days). Узнать гостя на другой день нельзя,
//   поэтому неделя и месяц считаются только по аккаунтам;
// - гость, который в тот же день вошёл или зарегистрировался в этом же браузере, считается один раз — как аккаунт;
// - не считаются: модераторы, заблокированные, примеры продавцов, роботы и запросы без браузера;
// - приложение — по метке TorganaApp в User-Agent: её шлют и родные экраны, и страницы сайта внутри приложения.
// Запись дешёвая: кто уже засчитан сегодня, помним в памяти; в базу — одна строка на человека в сутки.

const crypto = require('node:crypto');
const { BOT_UA } = require('./stats');

const DAY = 24 * 3600 * 1000;
const MSK = 3 * 3600 * 1000;
const KEEP_DAYS = 400; // сколько дней храним заходы аккаунтов
const APP_UA = /TorganaApp\//;
// Новых гостей с одного IP за сутки — от накрутки подменой браузера (за одним IP бывает много людей, поэтому щедро).
const GUESTS_PER_IP = parseInt(process.env.AUDIENCE_GUESTS_PER_IP, 10) || 300;
const dayOf = (ts) => new Date(ts + MSK).toISOString().slice(0, 10);
const shift = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const startOf = (day) => Date.parse(day) - MSK; // начало дня по Москве

module.exports = function audience({ route, db, h }) {
  const { requireAdmin, now } = h;

  db.exec(`
    CREATE TABLE IF NOT EXISTS audience_users (
      day TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      platform TEXT NOT NULL,
      PRIMARY KEY (day, user_id, platform)
    ) WITHOUT ROWID;
    -- Гости за текущие сутки. claimed = 1 — в этом браузере сегодня вошли в аккаунт: гостем не считаем.
    CREATE TABLE IF NOT EXISTS audience_guests (
      day TEXT NOT NULL,
      key TEXT NOT NULL,
      platform TEXT NOT NULL,
      claimed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, key)
    ) WITHOUT ROWID;
    -- Гости за прошлые дни — только числа.
    CREATE TABLE IF NOT EXISTS audience_days (
      day TEXT PRIMARY KEY,
      guests_site INTEGER NOT NULL DEFAULT 0,
      guests_app INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID;
  `);
  // С какого дня идёт учёт: до него нулей в среднем и в возвращаемости быть не должно.
  if (!db.setting('audience_since')) db.saveSetting('audience_since', dayOf(now()));

  // Соль ключей гостей — тот же постоянный секрет, что у статистики объявлений (lib/stats.js); читаем один раз.
  let secretValue = '';
  function secret() {
    if (!secretValue) {
      db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('stats_secret', crypto.randomBytes(32).toString('hex'));
      secretValue = db.prepare('SELECT value FROM settings WHERE key = ?').get('stats_secret').value;
    }
    return secretValue;
  }
  const hmac = (s) => crypto.createHmac('sha256', secret()).update(s).digest('hex').slice(0, 24);
  // У родных экранов приложения User-Agent один на всех, у страниц сайта внутри него — другой: гостя приложения различаем по IP.
  const guestKey = (ctx, day, platform, ua) => hmac(platform === 'app' ? `aud|${day}|app|${ctx.ip}` : `aud|${day}|${ctx.ip}|${ua}`);

  const addUser = db.prepare('INSERT OR IGNORE INTO audience_users (day, user_id, platform) VALUES (?, ?, ?)');
  const addGuest = db.prepare('INSERT OR IGNORE INTO audience_guests (day, key, platform) VALUES (?, ?, ?)');
  const claimGuest = db.prepare('INSERT INTO audience_guests (day, key, platform, claimed) VALUES (?, ?, ?, 1) ON CONFLICT(day, key) DO UPDATE SET claimed = 1');

  // Кто уже засчитан сегодня (и сколько новых гостей пришло с IP) — только в памяти, до конца суток.
  let mem = { day: '', seen: new Set(), ips: new Map() };

  // Заход: вызывается из GET /api/me (lib/profile.js). Ошибка учёта не должна ломать ответ.
  function seen(ctx) {
    try {
      const hd = ctx.req.headers;
      const ua = String(hd['user-agent'] || '');
      if (!ua || ua.length < 20 || BOT_UA.test(ua)) return;
      if (hd['sec-fetch-site'] && hd['sec-fetch-site'] !== 'same-origin') return; // не со страницы сайта
      if (hd['x-torgana-peek']) return; // приложение проверяет непрочитанное у других своих аккаунтов — это не заход
      const u = ctx.user;
      const day = dayOf(now());
      if (mem.day !== day || mem.seen.size > 500000) mem = { day, seen: new Set(), ips: new Map() };
      const platform = APP_UA.test(ua) ? 'app' : 'site';
      if (u) {
        const k = `${u.id}:${platform}`;
        if (mem.seen.has(k)) return;
        // модераторов, заблокированных и примеры не считаем — но и гостем этот браузер сегодня уже не считается
        if (!(u.is_admin || u.is_blocked || u.is_demo)) addUser.run(day, u.id, platform);
        const g = guestKey(ctx, day, platform, ua);
        claimGuest.run(day, g, platform);
        mem.seen.add(k).add(g);
        return;
      }
      const g = guestKey(ctx, day, platform, ua);
      if (mem.seen.has(g)) return;
      const fromIp = mem.ips.get(ctx.ip) || 0;
      if (fromIp >= GUESTS_PER_IP) return;
      if (addGuest.run(day, g, platform).changes) mem.ips.set(ctx.ip, fromIp + 1);
      mem.seen.add(g);
    } catch (e) { console.error('audience:', e.message); }
  }

  // Прошлые дни: гости — в числа, их ключи удаляются; заходы аккаунтов старше 400 дней — тоже.
  function cleanup() {
    try {
      const today = dayOf(now());
      if (db.prepare('SELECT 1 FROM audience_guests WHERE day < ? LIMIT 1').get(today)) {
        db.exec('BEGIN');
        try {
          db.prepare(`INSERT INTO audience_days (day, guests_site, guests_app)
            SELECT day, COALESCE(SUM(platform = 'site' AND claimed = 0), 0), COALESCE(SUM(platform = 'app' AND claimed = 0), 0) FROM audience_guests WHERE day < ? GROUP BY day
            ON CONFLICT(day) DO UPDATE SET guests_site = guests_site + excluded.guests_site, guests_app = guests_app + excluded.guests_app`).run(today);
          db.prepare('DELETE FROM audience_guests WHERE day < ?').run(today);
          db.exec('COMMIT');
        } catch (e) { db.exec('ROLLBACK'); throw e; }
      }
      db.prepare('DELETE FROM audience_users WHERE day < ?').run(shift(today, -KEEP_DAYS));
    } catch (e) { console.error('audience:', e.message); }
  }
  cleanup();

  // Возвращаемость: из зарегистрировавшихся за последние 30 дней (с начала учёта, без модераторов), у кого день n
  // уже закончился, — сколько зашли ровно на n-й день после регистрации.
  function retention(n, today, since) {
    const first = [shift(today, -30), since].sort()[1];
    const last = shift(today, -(n + 1));
    if (last < first) return { cohort: 0, back: 0, pct: null };
    const r = db.prepare(`SELECT COUNT(*) AS cohort, COALESCE(SUM(EXISTS (SELECT 1 FROM audience_users a
        WHERE a.day = strftime('%Y-%m-%d', (u.created_at + ${MSK}) / 1000 + ${n * 86400}, 'unixepoch') AND a.user_id = u.id)), 0) AS back
      FROM users u WHERE u.created_at >= ? AND u.created_at < ? AND u.is_admin = 0 AND u.is_demo = 0`).get(startOf(first), startOf(last) + DAY);
    return { cohort: r.cohort, back: r.back, pct: r.cohort ? Math.round((r.back / r.cohort) * 100) : null };
  }

  function report(days) {
    cleanup(); // после неё в audience_guests — только сегодняшние
    const today = dayOf(now());
    const since = db.setting('audience_since') || today;
    const span = Math.max(days, 8); // «вчера» и «в среднем за 7 дней» нужны при любом периоде
    const from = shift(today, -(span - 1));
    const rows = new Map();
    for (let i = 0; i < span; i++) { const day = shift(from, i); rows.set(day, { day, all: 0, users: 0, guests: 0, site: 0, app: 0, signups: 0, listings: 0, messages: 0, chats: 0 }); }
    const each = (list, fn) => list.forEach((x) => { const r = rows.get(x.day); if (r) fn(r, x); });

    each(db.prepare(`SELECT day, COUNT(DISTINCT user_id) AS users, SUM(platform = 'site') AS site, SUM(platform = 'app') AS app
      FROM audience_users WHERE day >= ? GROUP BY day`).all(from), (r, x) => { r.users = x.users; r.site += x.site; r.app += x.app; });
    const guests = (r, x) => { r.guests += x.site + x.app; r.site += x.site; r.app += x.app; };
    each(db.prepare('SELECT day, guests_site AS site, guests_app AS app FROM audience_days WHERE day >= ?').all(from), guests);
    each(db.prepare(`SELECT day, SUM(platform = 'site') AS site, SUM(platform = 'app') AS app FROM audience_guests WHERE day >= ? AND claimed = 0 GROUP BY day`).all(today), guests);
    // Что люди сделали за день — из существующих таблиц (примеры и автоответы не считаем).
    const byDay = (key, table) => each(db.prepare(`SELECT strftime('%Y-%m-%d', (created_at + ${MSK}) / 1000, 'unixepoch') AS day, COUNT(*) AS n
      FROM ${table} GROUP BY 1`).all(startOf(from)), (r, x) => { r[key] = x.n; });
    byDay('signups', 'users WHERE created_at >= ? AND is_demo = 0 AND is_admin = 0');
    byDay('listings', 'listings WHERE created_at >= ? AND is_demo = 0');
    byDay('messages', 'messages WHERE created_at >= ? AND auto = 0 AND support = 0');
    byDay('chats', 'conversations WHERE created_at >= ?');

    const list = [...rows.values()];
    list.forEach((r) => { r.all = r.users + r.guests; });
    const daily = list.slice(-days);
    const sum = (key, of = daily) => of.reduce((s, r) => s + r[key], 0);
    const visit = (r) => ({ day: r.day, all: r.all, users: r.users, guests: r.guests, site: r.site, app: r.app });
    const week = list.slice(-8, -1).filter((r) => r.day >= since); // семь полных дней до сегодня, не раньше начала учёта
    const reach = (n) => db.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM audience_users WHERE day >= ?').get(shift(today, -(n - 1))).n;
    const places = sum('site') + sum('app');
    return {
      days, since,
      summary: {
        today: visit(list[list.length - 1]),
        yesterday: visit(list[list.length - 2]),
        avg7: week.length ? Math.round((sum('all', week) / week.length) * 10) / 10 : null,
        wau: reach(7), mau: reach(30), // только аккаунты: гостя на другой день не узнать
        appShare: places ? Math.round((sum('app') / places) * 100) : null, // доля заходов из приложения за период
        retention: { d1: retention(1, today, since), d7: retention(7, today, since) }
      },
      totals: { signups: sum('signups'), listings: sum('listings'), messages: sum('messages'), chats: sum('chats') },
      daily
    };
  }

  route('GET', '/api/admin/audience', (ctx) => {
    requireAdmin(ctx);
    const days = { 7: 7, 30: 30, 90: 90 }[ctx.query.get('days') || '30'] || 30;
    return report(days);
  });

  return { seen, cleanup, report };
};
