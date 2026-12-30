'use strict';
const crypto = require('node:crypto');
const { isReservedName, RESERVED_TEXT } = require('./names');
// Вход и регистрация по почте: пароль, код из письма, восстановление и смена пароля, отписка от писем.
// Подбор пароля ограничен и по адресу, и по аккаунту (lib/http.js guard/failure).
const auth = require('./auth');
const { EDITION } = require('./legal');
const { failure, guard } = require('./http');
const { sha256 } = require('./util');

module.exports = function session({ route, db, h, mailer, codesOn, publicUser, adminEmails: ADMIN_EMAILS, secureCookies: SECURE_COOKIES }) {
  const { HttpError, readJson, rateLimit, requireUser, now, str } = h;
  // На боевом сайте (https); в тестах — MAIL_DNS с выдуманным списком доменов.
  const mailDomain = require('./mail-domain')({ off: !process.env.MAIL_DNS && !SECURE_COOKIES, fake: /^\{/.test(process.env.MAIL_DNS || '') ? JSON.parse(process.env.MAIL_DNS) : null });
  // 1.82.0 (решение владельца 14 декабря): пароль — не короче 8 символов, с заглавной буквой и цифрой.
  // Проверяется при регистрации, сбросе и смене; со старыми паролями входить можно, как раньше.
  function checkPassword(password, what = 'Пароль') {
    if (password.length > 200) throw new HttpError(400, 'Слишком длинный пароль');
    if (password.length < 8) throw new HttpError(400, `${what} — минимум 8 символов, с заглавной буквой и цифрой`);
    const miss = [!/[A-ZА-ЯЁ]/.test(password) && 'заглавная буква', !/\d/.test(password) && 'цифра'].filter(Boolean);
    if (miss.length) throw new HttpError(400, `${what === 'Пароль' ? 'В пароле' : 'В новом пароле'} нужна ${miss.join(' и ')}`);
  }

  const CODE_ERR = { bad: 'Неверный код — проверьте цифры', expired: 'Код устарел — отправьте новый', tries: 'Слишком много попыток — отправьте новый код', none: 'Отправьте код ещё раз' };
  const DUMMY_HASH = auth.hashPassword(crypto.randomBytes(12).toString('hex'));

  const mailOf = (body) => { const email = str(body.email, 120).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Проверьте email'); return email; };
  // Опечатка в адресе (gmial.com) — скажем сразу, пока человек не ушёл ждать письмо (lib/mail-domain.js).
  const realMail = async (ctx, email) => { const bad = await mailDomain(email, ctx.ip); if (bad) throw new HttpError(400, bad); };
  // Имя, пароль и согласие — одни и те же правила в обоих порядках регистрации.
  function person(body, email) {
    const name = str(body.name, 60); const password = String(body.password || '');
    if (name.length < 2) throw new HttpError(400, 'Укажите имя');
    if (isReservedName(name) && !ADMIN_EMAILS.includes(email)) throw new HttpError(400, RESERVED_TEXT);
    checkPassword(password);
    if (body.consent !== true) throw new HttpError(400, 'Нужно согласие на обработку персональных данных');
    return { name, passwordHash: auth.hashPassword(password), src: body.src };
  }
  // Согласие на обработку данных: когда и на какую редакцию.
  const agreed = (id) => db.prepare('UPDATE users SET consent_at = ?, consent_ed = ? WHERE id = ?').run(now(), EDITION, id);
  // 1.156.0: прежние пользователи принимают новую редакцию — окно на сайте (reconsent.js) и в приложении с 2.3 (223).
  route('POST', '/api/me/consent', async (ctx) => {
    const u = h.requireUser(ctx);
    if ((await readJson(ctx.req)).consent !== true) throw new HttpError(400, 'Нужно согласие на обработку персональных данных');
    agreed(u.id);
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) };
  });
  function enter(ctx, id) {
    const s = auth.createSession(db, id);
    ctx.setCookie(auth.sessionCookie(s.token, s.expires, SECURE_COOKIES));
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  }

  // ---------- регистрация: почта → код → имя и пароль (28.12, как у других) ----------
  // Аккаунт на эту почту уже есть — { exists }, дальше шаг «Введите пароль». Письма выключены — { skip }: код не нужен.
  route('POST', '/api/auth/start', async (ctx) => {
    rateLimit(`reg:${ctx.ip}`, 10, 10 * 60 * 1000);
    const body = await readJson(ctx.req); const email = mailOf(body);
    const was = db.prepare('SELECT email_verified FROM users WHERE email = ?').get(email);
    if (was && (was.email_verified || !codesOn())) return { exists: true, email };
    if (!was && codesOn()) await realMail(ctx, email);
    return codesOn() ? h.signup.start(ctx, email, body.src) : { skip: true, email };
  });
  route('POST', '/api/auth/start/code', async (ctx) => {
    rateLimit(`code:${ctx.ip}`, 30, 10 * 60 * 1000);
    const b = await readJson(ctx.req);
    const r = h.signup.ticket(ctx, mailOf(b), String(b.code || '').replace(/\D/g, ''));
    if (r.error) throw new HttpError(400, CODE_ERR[r.error]);
    return r;
  });
  route('POST', '/api/auth/finish', async (ctx) => {
    rateLimit(`finish:${ctx.ip}`, 30, 10 * 60 * 1000);
    const body = await readJson(ctx.req);
    const row = h.signup.byTicket(body.ticket);
    if (!row) throw new HttpError(410, 'Прошло слишком много времени. Начните заново — подтвердите почту ещё раз.');
    const p = person(body, row.email);
    const was = db.prepare('SELECT email_verified, is_blocked FROM users WHERE email = ?').get(row.email);
    if (was && was.is_blocked) throw new HttpError(403, 'Аккаунт заблокирован. Напишите в поддержку.');
    if (was && was.email_verified) throw new HttpError(409, 'Этот email уже зарегистрирован');
    const user = h.signup.finish(ctx, row, p);
    agreed(user.id);
    if (ADMIN_EMAILS.includes(row.email)) db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(user.id); // почта модератора подтверждена
    return { user: enter(ctx, user.id), created: true };
  });

  // Старые версии приложения: имя, почта и пароль сразу, код — последним (/api/auth/code).
  route('POST', '/api/auth/register', async (ctx) => {
    rateLimit(`reg:${ctx.ip}`, 10, 10 * 60 * 1000);
    const body = await readJson(ctx.req); const email = mailOf(body); const p = person(body, email);
    const was = db.prepare('SELECT email_verified FROM users WHERE email = ?').get(email);
    if (was && (was.email_verified || !codesOn())) throw new HttpError(409, 'Этот email уже зарегистрирован');
    // Почта подключена — аккаунт появится только после кода из письма (28.12, lib/signup.js). Без почты код не отправить — входим сразу.
    if (codesOn()) { if (!was) await realMail(ctx, email); return h.signup.begin(ctx, { email, ...p }); }
    const isAdmin = ADMIN_EMAILS.includes(email) ? 1 : 0;
    const info = db.prepare('INSERT INTO users (email, name, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(email, p.name, p.passwordHash, isAdmin, now());
    agreed(info.lastInsertRowid);
    db.prepare('DELETE FROM signups WHERE email = ?').run(email);
    h.sources.tag(info.lastInsertRowid, body.src);
    return { user: enter(ctx, Number(info.lastInsertRowid)) };
  });

  route('POST', '/api/auth/login', async (ctx) => {
    rateLimit(`login:${ctx.ip}`, 15, 10 * 60 * 1000);
    const body = await readJson(ctx.req);
    const email = str(body.email, 120).toLowerCase();
    const password = String(body.password || '');
    // Подбор к одному аккаунту с разных адресов: 10 неверных паролей — вход в него закрыт на 15 минут.
    const fails = `login-fail:${email}`;
    guard(fails, 10, 'Слишком много неверных паролей для этого аккаунта. Подождите 15 минут или восстановите пароль.');
    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    // 1.111.0: неизвестный адрес проверяем так же долго, как пароль, — по времени ответа не узнать, кто зарегистрирован
    let ok = auth.verifyPassword(password, user ? user.password_hash : DUMMY_HASH) && !!user;
    if (!ok && !(user && user.email_verified)) { // начал регистрацию, но код ещё не ввёл
      const r = h.signup.login(ctx, email, password, codesOn());
      if (r && r.needCode) return r;
      if (r) { user = r.user; ok = true; }
    }
    if (!ok) { failure(fails, 15 * 60 * 1000); throw new HttpError(401, 'Неверный email или пароль'); }
    if (ADMIN_EMAILS.includes(email) && !user.is_admin && (user.email_verified || !codesOn())) {
      db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(user.id);
      user.is_admin = 1;
    }
    // Почта не подтверждена — сначала код (новый, если прошлому больше минуты).
    if (!user.email_verified && codesOn()) { mailer.sendCode(user); return { needCode: true, email: user.email }; }
    const s = auth.createSession(db, user.id);
    ctx.setCookie(auth.sessionCookie(s.token, s.expires, SECURE_COOKIES));
    return { user: publicUser(user) };
  });

  route('POST', '/api/auth/logout', (ctx) => {
    if (ctx.token) db.prepare('DELETE FROM sessions WHERE token = ?').run(sha256(ctx.token));
    ctx.setCookie(auth.clearCookie(SECURE_COOKIES));
    return { ok: true };
  });

  // ---------- письма: подтверждение email, восстановление пароля, отписка ----------

  function requireMail() {
    if (!mailer.ready()) throw new HttpError(503, 'Отправка писем пока не подключена. Напишите в поддержку.');
  }

  route('POST', '/api/auth/forgot', async (ctx) => {
    requireMail();
    rateLimit(`forgot:${ctx.ip}`, 10, 60 * 60 * 1000);
    const email = str((await readJson(ctx.req)).email, 120).toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ? AND is_blocked = 0').get(email);
    // 28.12: раньше здесь отвечали «отправили» и тем, кому письма не будет (нет аккаунта, предел писем), — человек ждал зря.
    // Есть ли аккаунт, уже видно на первом шаге регистрации, поэтому говорим прямо; перебор держит предел по адресу сети.
    if (user) {
      rateLimit(`forgot-mail:${email}`, 5, 60 * 60 * 1000, 'На этот адрес уже отправили пять писем за час. Проверьте «Спам» или напишите в поддержку.');
      return { ok: true, wait: mailer.sendResetLetter(user).wait };
    }
    if (db.prepare('SELECT 1 FROM users WHERE email = ? AND is_blocked = 1').get(email)) throw new HttpError(403, 'Аккаунт заблокирован. Напишите в поддержку.');
    if (codesOn() && h.signup.recover(ctx, email)) return { ok: true, wait: 30 }; // регистрация не закончена — код закончит её
    throw new HttpError(404, 'Аккаунта с такой почтой нет. Проверьте адрес или зарегистрируйтесь.');
  });

  // Код из письма «Забыли пароль?» → ключ для нового пароля (1.92.0). Нет такого аккаунта — «неверный код»,
  // чтобы по ответу нельзя было узнать, кто зарегистрирован.
  route('POST', '/api/auth/forgot/code', async (ctx) => {
    rateLimit(`forgot-code:${ctx.ip}`, 30, 10 * 60 * 1000);
    const b = await readJson(ctx.req);
    const email = str(b.email, 120).toLowerCase(); const code = String(b.code || '').replace(/\D/g, '');
    const user = db.prepare('SELECT * FROM users WHERE email = ? AND is_blocked = 0').get(email);
    if (!user) {
      const r = codesOn() ? h.signup.recovered(ctx, email, code) : { error: 'bad' };
      if (r.error) throw new HttpError(400, CODE_ERR[r.error]);
      return { token: mailer.resetToken(r.user) };
    }
    const r = mailer.resetByCode(user, code);
    if (r.error) throw new HttpError(400, CODE_ERR[r.error]);
    return { token: r.token };
  });

  route('GET', '/api/auth/reset', (ctx) => ({ valid: !!mailer.checkToken(ctx.query.get('token'), 'reset', false) }));

  route('POST', '/api/auth/reset', async (ctx) => {
    rateLimit(`reset:${ctx.ip}`, 20, 60 * 60 * 1000);
    const body = await readJson(ctx.req);
    const password = String(body.password || '');
    checkPassword(password);
    const t = mailer.checkToken(body.token, 'reset');
    if (!t) throw new HttpError(400, 'Ссылка устарела или уже использована. Запросите новую.');
    // Ссылка пришла на этот ящик — значит, он подтверждён. Все старые сессии завершаем.
    db.prepare('UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?').run(auth.hashPassword(password), t.user_id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(t.user_id);
    // 1.153.0: вход через Apple закрываем. Задал пароль — привязка больше не нужна, и в настройках не просим о пароле.
    db.prepare('DELETE FROM oauth_accounts WHERE user_id = ?').run(t.user_id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(t.user_id);
    if (user.is_blocked) throw new HttpError(403, 'Аккаунт заблокирован. Напишите в поддержку.');
    const s = auth.createSession(db, user.id);
    ctx.setCookie(auth.sessionCookie(s.token, s.expires, SECURE_COOKIES));
    return { user: publicUser(user) };
  });

  route('POST', '/api/auth/verify', async (ctx) => {
    rateLimit(`verify:${ctx.ip}`, 30, 60 * 60 * 1000);
    const t = mailer.checkToken((await readJson(ctx.req)).token, 'verify');
    if (!t) throw new HttpError(400, 'Ссылка устарела или уже использована. Отправьте письмо ещё раз из профиля.');
    db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(t.user_id);
    return { ok: true };
  });

  route('POST', '/api/me/verify', (ctx) => {
    const u = requireUser(ctx);
    requireMail();
    if (u.email_verified) return { ok: true, already: true };
    rateLimit(`verify-send:${u.id}`, 10, 60 * 60 * 1000);
    return { ok: true, email: u.email, ...mailer.sendCode(u) };
  });

  // Код из письма: подтверждает почту и открывает вход (при регистрации, при входе и из профиля).
  route('POST', '/api/auth/code', async (ctx) => {
    rateLimit(`code:${ctx.ip}`, 30, 10 * 60 * 1000);
    const b = await readJson(ctx.req);
    const email = str(b.email, 120).toLowerCase(); const code = String(b.code || '').replace(/\D/g, '');
    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email); let created = false;
    if (user && user.is_blocked) throw new HttpError(403, 'Аккаунт заблокирован. Напишите в поддержку.');
    if ((!user || !user.email_verified) && h.signup.pending(ctx, email)) { // начатая регистрация: верный код создаёт аккаунт
      const r = h.signup.confirm(ctx, email, code);
      if (r.error) throw new HttpError(400, CODE_ERR[r.error]);
      user = r.user; created = true;
      if (ADMIN_EMAILS.includes(email)) db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(user.id);
    } else if (!user) throw new HttpError(400, CODE_ERR.none);
    else if (!user.email_verified) {
      const r = mailer.checkCode(user, code);
      if (r !== 'ok') throw new HttpError(400, CODE_ERR[r]);
      db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
      if (ADMIN_EMAILS.includes(user.email) && !user.is_admin) db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(user.id); // почта модератора подтверждена
    } else if (!(ctx.user && ctx.user.id === user.id)) throw new HttpError(400, 'Почта уже подтверждена — войдите с паролем');
    const s = auth.createSession(db, user.id);
    ctx.setCookie(auth.sessionCookie(s.token, s.expires, SECURE_COOKIES));
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)), ...(created ? { created } : {}) }; // created — регистрация закончена: цель в Метрике
  });

  // Отправить код ещё раз. Отправлять нечего — ошибка с подсказкой, а не «отправили».
  route('POST', '/api/auth/code/resend', async (ctx) => {
    rateLimit(`code-resend:${ctx.ip}`, 10, 60 * 60 * 1000);
    requireMail();
    const email = str((await readJson(ctx.req)).email, 120).toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ? AND email_verified = 0 AND is_blocked = 0').get(email);
    const r = user && !h.signup.pending(ctx, email) ? mailer.sendCode(user) : h.signup.resend(ctx, email);
    return { ok: true, wait: r.wait };
  });

  // Отписка: со страницы /unsubscribe и «в один клик» из почтового клиента (List-Unsubscribe-Post).
  route('POST', '/api/unsubscribe', async (ctx) => {
    const body = ctx.req.headers['content-type'] === 'application/json' ? await readJson(ctx.req) : {};
    const ok = mailer.unsubscribe(body.t || ctx.query.get('t'), body.k || ctx.query.get('k') || 'all');
    if (!ok) throw new HttpError(400, 'Ссылка для отписки неверная');
    return { ok: true };
  });

  // Смена пароля идёт в два шага (26.12): текущий пароль проверяем сразу, до ввода нового. Смена всё равно проверит его ещё раз.
  route('POST', '/api/me/password/check', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`password-check:${u.id}`, 10, 60 * 60 * 1000);
    const { current } = await readJson(ctx.req);
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(u.id);
    if (!auth.verifyPassword(String(current || ''), row.password_hash)) throw new HttpError(400, 'Текущий пароль указан неверно');
    return { ok: true };
  });

  // Смена пароля из настроек: нужен текущий пароль; остальные устройства выходят из аккаунта.
  route('POST', '/api/me/password', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`password:${u.id}`, 10, 60 * 60 * 1000);
    const body = await readJson(ctx.req);
    const password = String(body.password || '');
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(u.id);
    if (!auth.verifyPassword(String(body.current || ''), row.password_hash)) throw new HttpError(400, 'Текущий пароль указан неверно');
    checkPassword(password, 'Новый пароль');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(password), u.id);
    const others = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(u.id, ctx.token ? sha256(ctx.token) : '');
    return { ok: true, signedOut: Number(others.changes) };
  });

  return {};
};
