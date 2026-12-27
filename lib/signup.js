'use strict';
// 28.12 (владелец: «обязательно подтверждение кодом из письма, и только тогда вход»): аккаунт появляется после кода.
// До этого — запись о начатой регистрации (signups): имя, почта, хеш пароля. Её видит только модератор («Не закончили
// регистрацию»), через 7 дней она удаляется. Адреса API прежние: старые приложения работают без изменений.
//
// Вернулся с той же почтой — новый код, а не «уже зарегистрирован». Чей это вход, помнит браузер или приложение (кука
// tg_guest): код подходит только к своей попытке, поэтому чужая регистрация на вашу почту не подставит свой пароль.
// Напоминание — одно, через час, днём: в письме код на 7 дней и кнопка, которая открывает ввод кода (/confirm?k=…).
const crypto = require('node:crypto');
const auth = require('./auth');

const MIN = 60 * 1000; const HOUR = 60 * MIN; const DAY = 24 * HOUR;
const KEEP = 7 * DAY; const CODE_TTL = 15 * MIN; const GAP = MIN; const TRIES = 5;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

module.exports = function signup({ route, db, h, mailer, remindAfter = HOUR, anyHour = false }) {
  const { HttpError, readJson, rateLimit, requireAdmin, now, str } = h;
  db.exec(`CREATE TABLE IF NOT EXISTS signups (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL, src TEXT NOT NULL DEFAULT '', guest TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, sent_at INTEGER NOT NULL DEFAULT 0,
      code_hash TEXT NOT NULL DEFAULT '', code_until INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, reminded_at INTEGER, link TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_signups_email ON signups(email);`);

  const guest = h.guest; // метка браузера или приложения (lib/guest.js)
  const mine = (ctx, email) => { const g = guest(ctx); return g ? db.prepare('SELECT * FROM signups WHERE email = ? AND guest = ? ORDER BY id DESC LIMIT 1').get(email, g) : undefined; };
  const last = (email) => db.prepare('SELECT * FROM signups WHERE email = ? ORDER BY id DESC LIMIT 1').get(email);
  const find = (ctx, email) => mine(ctx, email) || last(email);

  const newCode = (row, until) => {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    db.prepare('UPDATE signups SET code_hash = ?, code_until = ?, tries = 0, sent_at = ? WHERE id = ?').run(sha(`signup:${row.id}:${code}`), until, now(), row.id);
    return code;
  };
  // Новый код этой попытке: не чаще раза в минуту и не больше 8 писем в час на один адрес.
  function send(row) {
    const wait = Math.ceil((row.sent_at + GAP - now()) / 1000);
    if (row.code_hash && wait > 0) return { sent: false, wait };
    rateLimit(`signup-mail:${row.email}`, 8, HOUR, 'Слишком много писем на этот адрес. Попробуйте через час или напишите в поддержку.');
    mailer.sendSignupCode(row, newCode(row, now() + CODE_TTL));
    return { sent: true, wait: GAP / 1000 };
  }

  /** Регистрация: запомнить и отправить код. */
  function begin(ctx, { email, name, passwordHash, src }) {
    const g = guest(ctx, true); const t = now(); const was = mine(ctx, email);
    if (was) db.prepare('UPDATE signups SET name = ?, password_hash = ?, src = ?, expires_at = ? WHERE id = ?').run(name, passwordHash, String(src || was.src).slice(0, 120), t + KEEP, was.id);
    else db.prepare('INSERT INTO signups (email, name, password_hash, src, guest, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(email, name, passwordHash, String(src || '').slice(0, 120), g, t, t + KEEP);
    send(mine(ctx, email));
    return { needCode: true, email };
  }
  /** Вход с почтой, которую ещё не подтвердили: пароль верный — новый код. null — такой попытки нет.
   *  codes: false — письма временно выключены в «Почте»: тогда аккаунт создаётся сразу ({ user }), как и при регистрации. */
  function login(ctx, email, password, codes) {
    const row = db.prepare('SELECT * FROM signups WHERE email = ? ORDER BY id DESC LIMIT 5').all(email).find((x) => auth.verifyPassword(password, x.password_hash));
    if (!row) return null;
    if (!codes) return db.prepare('SELECT 1 FROM users WHERE email = ?').get(email) ? null : { user: create(ctx, row, 0) }; // чужой аккаунт без кода не забрать
    db.prepare('UPDATE signups SET guest = ?, expires_at = ? WHERE id = ?').run(guest(ctx, true), now() + KEEP, row.id);
    send(row);
    return { needCode: true, email };
  }
  const resend = (ctx, email) => { const row = find(ctx, email); return row ? send(row) : { sent: true, wait: GAP / 1000 }; };

  /** Код из письма: ok — аккаунт создан ({ user }); иначе { error }: bad | expired | tries | none. */
  function confirm(ctx, email, code) {
    const row = find(ctx, email);
    if (!row || !row.code_hash) return { error: 'none' };
    if (row.code_until < now()) return { error: 'expired' };
    if (row.tries >= TRIES) return { error: 'tries' };
    if (!/^\d{6}$/.test(code) || row.code_hash !== sha(`signup:${row.id}:${code}`)) {
      db.prepare('UPDATE signups SET tries = tries + 1 WHERE id = ?').run(row.id);
      return { error: row.tries + 1 >= TRIES ? 'tries' : 'bad' };
    }
    return { user: create(ctx, row, 1) };
  }
  /** Начатая регистрация становится аккаунтом: источник рекламы и переписка с поддержкой переходят к нему. */
  function create(ctx, row, verified) {
    const { email } = row; let id;
    db.exec('BEGIN');
    try {
      // Аккаунт с этой почтой уже был, но без подтверждения: код доказал, чья почта, — он переходит к владельцу.
      const old = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (old) { db.prepare('UPDATE users SET name = ?, password_hash = ?, email_verified = ? WHERE id = ?').run(row.name, row.password_hash, verified, old.id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(old.id); }
      id = old ? old.id : Number(db.prepare('INSERT INTO users (email, name, password_hash, email_verified, created_at, consent_at) VALUES (?, ?, ?, ?, ?, ?)').run(email, row.name, row.password_hash, verified, now(), row.created_at).lastInsertRowid);
      db.prepare('DELETE FROM signups WHERE email = ?').run(email);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    h.sources.tag(id, row.src);
    h.support.adopt([guest(ctx), row.guest], id);
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  }

  // Кнопка из напоминания: открыть ввод кода для этой почты на любом устройстве. Сам код всё равно нужен.
  route('POST', '/api/auth/pending', async (ctx) => {
    rateLimit(`pending:${ctx.ip}`, 30, HOUR);
    const k = String((await readJson(ctx.req)).k || '');
    const row = /^[a-f0-9]{32}$/.test(k) ? db.prepare('SELECT * FROM signups WHERE link = ?').get(sha(k)) : null;
    if (!row) throw new HttpError(400, 'Ссылка устарела. Начните регистрацию заново — это полминуты.');
    db.prepare('UPDATE signups SET guest = ? WHERE id = ?').run(guest(ctx, true), row.id);
    return { email: row.email, name: row.name };
  });

  // ---------- напоминание и уборка ----------
  const daytime = (t) => { const hour = new Date(t + 3 * HOUR).getUTCHours(); return hour >= 10 && hour < 20; }; // по Москве
  // Не больше пяти писем за проход (раз в 5 минут): у почтового сервиса предел — 100 писем в час на всю Торгану.
  function tick() {
    const t = now();
    db.prepare('DELETE FROM signups WHERE expires_at < ? OR email IN (SELECT email FROM users WHERE email_verified = 1)').run(t);
    if (!mailer.ready() || !(anyHour || daytime(t))) return 0;
    const rows = db.prepare(`SELECT * FROM signups s WHERE id = (SELECT MAX(id) FROM signups x WHERE x.email = s.email) AND MAX(sent_at, created_at) <= ?
      AND NOT EXISTS (SELECT 1 FROM signups x WHERE x.email = s.email AND x.reminded_at IS NOT NULL) ORDER BY id LIMIT 5`).all(t - remindAfter);
    for (const r of rows) {
      const k = crypto.randomBytes(16).toString('hex');
      const code = newCode(r, r.expires_at);
      db.prepare('UPDATE signups SET reminded_at = ?, link = ? WHERE id = ?').run(t, sha(k), r.id);
      mailer.sendSignupReminder(r, code, `/confirm?k=${k}`);
    }
    return rows.length;
  }

  // Один раз: кто застрял до этой версии — неподтверждённые и пустые аккаунты — переезжают сюда. Есть хоть что-то
  // (объявление, переписка, оплата) — остаётся как есть и при входе получит код.
  function migrate() {
    if (!mailer.ready() || db.setting('signups_v1')) return 0;
    const skip = new Set(['sessions', 'email_codes', 'email_tokens', 'reset_codes', 'company_codes', 'user_style']);
    const refs = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().flatMap(({ name }) => (skip.has(name) ? [] : db.prepare(`PRAGMA foreign_key_list(${name})`).all().filter((f) => f.table === 'users').map((f) => [name, f.from])));
    const busy = (id) => refs.some(([t, c]) => db.prepare(`SELECT 1 FROM ${t} WHERE ${c} = ? LIMIT 1`).get(id));
    let n = 0; const t = now();
    for (const u of db.prepare('SELECT * FROM users WHERE email_verified = 0 AND is_admin = 0 AND is_blocked = 0 AND is_demo = 0 AND deleted_at IS NULL AND deactivated_at IS NULL').all()) {
      if (busy(u.id)) continue;
      db.prepare('INSERT INTO signups (email, name, password_hash, src, created_at, expires_at, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(u.email, u.name, u.password_hash, [u.src, u.src_campaign].filter(Boolean).join('|'), u.created_at, t + KEEP, u.created_at);
      db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
      n += 1;
    }
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('signups_v1', JSON.stringify({ at: t, moved: n }));
    if (n) console.log(`Не закончили регистрацию — перенесено: ${n}`);
    return n;
  }

  // ---------- модерация: «Не закончили регистрацию» ----------
  const ONE = 'FROM signups s WHERE id = (SELECT MAX(id) FROM signups x WHERE x.email = s.email)';
  const like = (q) => (q ? { sql: ' AND (lower_ru(s.name) LIKE ? OR lower_ru(s.email) LIKE ?)', args: [`%${q}%`, `%${q}%`] } : { sql: '', args: [] });
  const count = (q = '') => { const f = like(q); return db.prepare(`SELECT COUNT(*) AS n ${ONE}${f.sql}`).get(...f.args).n; };
  route('GET', '/api/admin/signups', (ctx) => {
    requireAdmin(ctx);
    const q = str(ctx.query.get('q'), 100).toLowerCase().replace(/ё/g, 'е'); const f = like(q);
    const letter = db.prepare('SELECT status, last_error FROM mail_queue WHERE to_email = ? ORDER BY id DESC LIMIT 1');
    return {
      total: count(q),
      items: db.prepare(`SELECT s.*, (SELECT MIN(created_at) FROM signups x WHERE x.email = s.email) AS began, (SELECT MAX(reminded_at) FROM signups x WHERE x.email = s.email) AS reminded ${ONE}${f.sql} ORDER BY s.id DESC LIMIT 30 OFFSET ?`)
        .all(...f.args, Math.max(0, parseInt(ctx.query.get('offset') || '0', 10) || 0))
        .map((r) => { const m = letter.get(r.email); return { id: r.id, name: r.name, email: r.email, startedAt: r.began, remindedAt: r.reminded || null, expiresAt: r.expires_at, letter: m ? m.status : '', letterError: m && m.status !== 'sent' ? m.last_error : '' }; })
    };
  });

  function start(tickMs = 5 * MIN) { migrate(); setInterval(() => { try { tick(); } catch (e) { console.error('signup:', e.message); } }, tickMs).unref(); }
    /** Для карточки обращения: что с регистрацией этого гостя. */
  const stateOf = (email) => { const r = last(email); const m = db.prepare('SELECT status, last_error FROM mail_queue WHERE to_email = ? ORDER BY id DESC LIMIT 1').get(email); return { going: !!r, letter: m ? m.status : '', error: m && m.status !== 'sent' ? m.last_error : '' }; };
  return { begin, login, resend, confirm, pending: (email) => !!last(email), stateOf, count, start, tick, migrate };
};
