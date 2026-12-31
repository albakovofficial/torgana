'use strict';
// «Вход и безопасность» (1 января 2027, владелец: «Да, покажи и подпиши их красиво и порядочно, официально», «сначала старую почту кодом
// и новую почту с кодом»). Три вещи:
// - активные сеансы: с каких устройств вошли, завершить один или все другие;
// - письмо о входе паролем с нового устройства. Устройство узнаём по случайной метке (cookie tg_own), в базе — только её отпечаток;
// - смена почты: код на текущую → новый адрес и пароль → код на новый. На прежний адрес уходит уведомление.
// Нет доступа к прежней почте — адрес меняет администратор (владелец площадки) из карточки человека: новый адрес подтверждают кнопкой
// в письме (кода нет нарочно: сотрудники Торганы коды не спрашивают), прежний предупреждаем сразу.
const crypto = require('node:crypto');
const auth = require('./auth');
const { deviceOf } = require('./device');
const { failure, guard } = require('./http');
const { sha256, dbTools } = require('./util');

const MIN = 60 * 1000; const HOUR = 60 * MIN; const DAY = 24 * HOUR;
const DEVICE_COOKIE = 'tg_own';
const STEP = 15 * MIN; // сколько действует подтверждение текущей почты
const LINK = DAY; // сколько действует кнопка из письма при смене администратором
const CODE_ERR = { bad: 'Неверный код — проверьте цифры', expired: 'Код устарел — отправьте новый', tries: 'Слишком много попыток — отправьте новый код', none: 'Отправьте код ещё раз' };
const TAKEN = 'На эту почту уже есть аккаунт. Укажите другую.';

module.exports = function signIn({ route, db, h, mailer, codesOn, adminEmails: ADMIN_EMAILS, secureCookies }) {
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, now, OWNER_EMAIL } = h;
  const { userRow } = dbTools(db);
  const cols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
  for (const [c, def] of [['device', "TEXT NOT NULL DEFAULT ''"], ['app', 'INTEGER NOT NULL DEFAULT 0'], ['phone', 'INTEGER NOT NULL DEFAULT 0'], ['seen_at', 'INTEGER']]) if (!cols.includes(c)) db.exec(`ALTER TABLE sessions ADD COLUMN ${c} ${def}`);
  db.exec(`CREATE TABLE IF NOT EXISTS known_devices (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, device_hash TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, device_hash)
    );
    CREATE TABLE IF NOT EXISTS email_changes (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      session TEXT NOT NULL DEFAULT '', old_email TEXT NOT NULL, new_email TEXT NOT NULL DEFAULT '', admin_id INTEGER, created_at INTEGER NOT NULL, until INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS session_end AFTER DELETE ON sessions BEGIN DELETE FROM apns_tokens WHERE session != '' AND session = OLD.token; END;`); // сеанс завершён — уведомления на то устройство больше не идут

  // ---------- сеансы ----------
  const live = new Map(); // отпечаток сеанса → когда отметили: в базу не чаще раза в минуту
  const mark = db.prepare('UPDATE sessions SET device = ?, app = ?, phone = ?, seen_at = ? WHERE token = ?');
  /** Каждый запрос вошедшего: когда был и с какого устройства (у сеансов до 1.160.0 название появляется при первом заходе). */
  function seen(token, req) {
    if (!token || h.presence.away(req)) return;
    const key = sha256(token); const t = now();
    if (t - (live.get(key) || 0) < MIN) return;
    if (live.size > 50000) live.clear();
    live.set(key, t);
    const d = deviceOf(req); mark.run(d.name, d.app ? 1 : 0, d.phone ? 1 : 0, t, key);
  }
  const tagOf = (ctx) => (/^[a-f0-9]{32}$/.test(ctx.cookies[DEVICE_COOKIE] || '') ? ctx.cookies[DEVICE_COOKIE] : '');
  const isKnown = (ctx, uid) => { const t = tagOf(ctx); return !!t && !!db.prepare('SELECT 1 FROM known_devices WHERE user_id = ? AND device_hash = ?').get(uid, sha256(t)); };
  /** Запомнить устройство за человеком; метка живёт 400 дней (больше браузеры не разрешают). */
  function remember(ctx, uid) {
    let t = tagOf(ctx);
    if (!t) {
      t = crypto.randomBytes(16).toString('hex'); ctx.cookies[DEVICE_COOKIE] = t;
      ctx.setCookie(`${DEVICE_COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${400 * 24 * 3600}${secureCookies ? '; Secure' : ''}`);
    }
    db.prepare('INSERT OR IGNORE INTO known_devices (user_id, device_hash, at) VALUES (?, ?, ?)').run(uid, sha256(t), now());
  }
  /** Вошёл раньше, чем появились метки (до 1.160.0), — это устройство своё, письма о нём не будет. */
  const adopt = (ctx) => { if (ctx.user && !h.presence.away(ctx.req) && !isKnown(ctx, ctx.user.id)) remember(ctx, ctx.user.id); };
  /** Новый сеанс. byPassword — вошли паролем: с незнакомого устройства сообщаем письмом (вход по коду из письма сам это доказывает). */
  function enter(ctx, uid, { byPassword = false } = {}) {
    const s = auth.createSession(db, uid);
    ctx.setCookie(auth.sessionCookie(s.token, s.expires, secureCookies));
    seen(s.token, ctx.req);
    if (byPassword && !isKnown(ctx, uid)) { const u = userRow(uid); if (u.email_verified) mailer.sendSignIn(u, deviceOf(ctx.req).name, now()); }
    remember(ctx, uid);
  }
  const mine = (ctx) => (ctx.token ? sha256(ctx.token) : '');
  // Почту модератора задаёт ADMIN_EMAIL на сервере: сменить её здесь — потерять модерацию.
  const fixed = (u) => !!u.is_admin || ADMIN_EMAILS.includes(u.email);

  route('GET', '/api/me/security', (ctx) => {
    const u = requireUser(ctx); const cur = mine(ctx);
    const items = db.prepare('SELECT * FROM sessions WHERE user_id = ? AND expires_at > ?').all(u.id, now())
      .map((s) => ({ id: s.token.slice(0, 16), device: s.device || 'Устройство не определено', app: !!s.app, phone: !!s.phone, createdAt: s.created_at, seenAt: s.seen_at || s.created_at, current: s.token === cur }))
      .sort((a, b) => b.current - a.current || b.seenAt - a.seenAt);
    return { email: u.email, emailVerified: !!u.email_verified, emailFixed: fixed(u), mail: codesOn(), sessions: items };
  });
  route('DELETE', '/api/me/sessions/:id', (ctx) => {
    const u = requireUser(ctx); const id = String(ctx.params.id);
    if (mine(ctx).startsWith(id)) throw new HttpError(400, 'Это текущий сеанс. Чтобы завершить его, выйдите из аккаунта');
    const r = db.prepare('DELETE FROM sessions WHERE user_id = ? AND substr(token, 1, 16) = ?').run(u.id, id);
    if (!r.changes) throw new HttpError(404, 'Этот сеанс уже завершён');
    return { ok: true };
  });
  route('POST', '/api/me/sessions/end-others', (ctx) => {
    const u = requireUser(ctx);
    return { ok: true, ended: Number(db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(u.id, mine(ctx)).changes) };
  });

  // ---------- смена почты: текущая → новая ----------
  const changeOf = (uid) => { const c = db.prepare('SELECT * FROM email_changes WHERE user_id = ?').get(uid); return c && c.until > now() ? c : null; };
  function canChange(ctx) {
    const u = requireUser(ctx);
    if (fixed(u)) throw new HttpError(403, 'Почта модератора задана в настройках сервера — здесь её не изменить');
    if (!codesOn()) throw new HttpError(503, 'Отправка писем временно не работает. Попробуйте позже.');
    return u;
  }
  const codeFrom = async (ctx) => String((await readJson(ctx.req)).code || '').replace(/\D/g, '');
  /** Подтверждение текущей почты — только для этого же сеанса. */
  function confirmed(ctx, u) {
    const c = changeOf(u.id);
    if (!c || c.admin_id || c.session !== mine(ctx) || c.old_email !== u.email) { const e = new HttpError(409, 'Прошло больше 15 минут. Подтвердите текущую почту ещё раз.'); e.extra = { restart: true }; throw e; }
    return c;
  }
  async function newMail(ctx, u, raw) {
    const email = h.mailOf({ email: raw });
    if (email === u.email) throw new HttpError(400, 'Это ваша текущая почта. Укажите другую.');
    await h.realMail(ctx, email);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, TAKEN);
    return email;
  }
  /** Поменять адрес: старые ссылки и коды гаснут, на прежний адрес — уведомление. */
  function apply(u, email) {
    try { db.prepare('UPDATE users SET email = ?, email_verified = 1 WHERE id = ?').run(email, u.id); } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, TAKEN); throw e; }
    for (const t of ['email_changes', 'email_tokens', 'email_codes', 'reset_codes', 'email_old_codes', 'email_new_codes']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(u.id);
    db.prepare('DELETE FROM signups WHERE email = ?').run(email); // начатая на этот адрес регистрация уже не нужна
    mailer.sendEmailChanged(u, email);
  }

  route('POST', '/api/me/email/start', (ctx) => {
    const u = canChange(ctx);
    rateLimit(`email-old:${u.id}`, 10, HOUR);
    return { email: u.email, wait: mailer.sendOldMailCode(u).wait };
  });
  route('POST', '/api/me/email/confirm', async (ctx) => {
    const u = canChange(ctx);
    rateLimit(`email-old-code:${u.id}`, 20, HOUR);
    const r = mailer.checkOldMailCode(u, await codeFrom(ctx));
    if (r !== 'ok') throw new HttpError(400, CODE_ERR[r]);
    db.prepare(`INSERT INTO email_changes (user_id, session, old_email, created_at, until) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET session = excluded.session, old_email = excluded.old_email, new_email = '', admin_id = NULL, created_at = excluded.created_at, until = excluded.until`).run(u.id, mine(ctx), u.email, now(), now() + STEP);
    return { ok: true };
  });
  route('POST', '/api/me/email/new', async (ctx) => {
    const u = canChange(ctx); const c = confirmed(ctx, u);
    rateLimit(`email-new:${u.id}`, 20, HOUR);
    const b = await readJson(ctx.req);
    // Повторная отправка кода на тот же адрес — без пароля: он уже проверен на этом шаге.
    if (!(b.again && c.new_email)) {
      const fails = `email-pass:${u.id}`;
      guard(fails, 10, 'Слишком много неверных паролей. Подождите 15 минут.');
      if (!auth.verifyPassword(String(b.password || ''), userRow(u.id).password_hash)) { failure(fails, 15 * MIN); throw new HttpError(400, 'Неверный пароль'); }
    }
    const email = b.again && c.new_email ? c.new_email : await newMail(ctx, u, b.email);
    db.prepare('UPDATE email_changes SET new_email = ?, until = ? WHERE user_id = ?').run(email, now() + STEP, u.id);
    return { email, wait: mailer.sendNewMailCode(u, email).wait };
  });
  route('POST', '/api/me/email/finish', async (ctx) => {
    const u = canChange(ctx); const c = confirmed(ctx, u);
    if (!c.new_email) throw new HttpError(400, 'Сначала укажите новую почту');
    rateLimit(`email-new-code:${u.id}`, 20, HOUR);
    const r = mailer.checkNewMailCode(u, c.new_email, await codeFrom(ctx));
    if (r !== 'ok') throw new HttpError(400, CODE_ERR[r]);
    apply(u, c.new_email);
    return { ok: true, email: c.new_email };
  });

  // ---------- меняет администратор: у человека нет доступа к прежней почте ----------
  function owner(ctx) {
    const a = requireAdmin(ctx);
    if (!OWNER_EMAIL || a.email !== OWNER_EMAIL) throw new HttpError(403, 'Менять почту может только администратор');
    return a;
  }
  /** Для карточки человека: ждём ли подтверждения нового адреса. */
  const pendingOf = (uid) => { const c = changeOf(uid); return c && c.admin_id ? { email: c.new_email, at: c.created_at, until: c.until } : null; };
  route('POST', '/api/admin/users/:id/email', async (ctx) => {
    const a = owner(ctx); const u = userRow(parseInt(ctx.params.id, 10));
    if (!u || u.deleted_at) throw new HttpError(404, 'Пользователь не найден');
    if (fixed(u)) throw new HttpError(400, 'Почта модератора задана в настройках сервера');
    if (!codesOn()) throw new HttpError(503, 'Отправка писем выключена: подтвердить новый адрес нечем');
    rateLimit(`email-admin:${u.id}`, 5, HOUR);
    const email = await newMail(ctx, u, (await readJson(ctx.req)).email);
    db.prepare(`INSERT INTO email_changes (user_id, session, old_email, new_email, admin_id, created_at, until) VALUES (?, '', ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET session = '', old_email = excluded.old_email, new_email = excluded.new_email, admin_id = excluded.admin_id, created_at = excluded.created_at, until = excluded.until`).run(u.id, u.email, email, a.id, now(), now() + LINK);
    mailer.sendMailLink(u, email, LINK);
    h.audit(a, 'user-email', { userId: u.id }, { from: u.email, to: email });
    return { ok: true, pending: pendingOf(u.id) };
  });
  route('DELETE', '/api/admin/users/:id/email', (ctx) => {
    const a = owner(ctx); const id = parseInt(ctx.params.id, 10);
    const r = db.prepare('DELETE FROM email_changes WHERE user_id = ? AND admin_id IS NOT NULL').run(id);
    if (r.changes) { db.prepare("DELETE FROM email_tokens WHERE user_id = ? AND kind = 'email'").run(id); h.audit(a, 'user-email-cancel', { userId: id }, {}); }
    return { ok: true };
  });
  // Кнопка из письма: страница показывает адрес, меняем только по нажатию (почтовые проверки сами открывают ссылки).
  const byLink = (token, consume) => { const t = mailer.checkToken(token, 'email', consume); const c = t && changeOf(t.user_id); return c && c.admin_id ? { u: userRow(t.user_id), c } : null; };
  route('GET', '/api/auth/email', (ctx) => { rateLimit(`email-link:${ctx.ip}`, 30, HOUR); const x = byLink(ctx.query.get('token'), false); return { email: x ? x.c.new_email : '' }; });
  route('POST', '/api/auth/email', async (ctx) => {
    rateLimit(`email-link:${ctx.ip}`, 30, HOUR);
    const x = byLink((await readJson(ctx.req)).token, true);
    if (!x) throw new HttpError(400, 'Ссылка устарела или уже использована. Напишите в поддержку.');
    apply(x.u, x.c.new_email);
    h.audit({ id: x.c.admin_id }, 'user-email-done', { userId: x.u.id }, { to: x.c.new_email });
    return { ok: true, email: x.c.new_email };
  });

  return { seen, adopt, enter, pendingOf };
};
