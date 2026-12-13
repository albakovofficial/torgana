'use strict';
const { isReservedName } = require('./names');

// Вход через сервис — только «Войти с Apple» (приложение для iPhone). 1.79.0: вход через Яндекс ID и VK ID убран
// по решению владельца 13 декабря — остаются почта с паролем и Apple; прежние привязки к Яндексу и VK удалены при запуске,
// подтверждённые через них телефоны остаются подтверждёнными.
// Apple: приложение показывает системное окно и отдаёт identityToken; сервер проверяет подпись по ключам Apple (RS256),
// aud = Bundle ID приложения, срок и nonce (одноразовый, выдан сервером; в токене — его SHA-256).
// - Есть привязка → входим в этот аккаунт. Нет, но почта совпадает с аккаунтом → привязываем и входим.
// - Иначе создаём аккаунт: имя и почта от Apple, почта сразу подтверждена, согласие — на кнопке входа.
const crypto = require('node:crypto');

const STATE_TTL = 10 * 60 * 1000;
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

module.exports = function oauth({ route, db, h, auth, secureCookies, adminEmails, testBase = '' }) {
  const { HttpError, readJson, rateLimit, str, now } = h;
  // В тестах адреса сервисов подменяются на локальный «сервис» (OAUTH_TEST_BASE).
  const at = (real, path) => (testBase ? `${testBase}/${path}` : real);
  async function getJson(url, headers) {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`сервис ответил ${res.status}`);
    return res.json();
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_accounts (
      provider TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      PRIMARY KEY (provider, provider_id)
    );
    CREATE INDEX IF NOT EXISTS idx_oauth_user ON oauth_accounts(user_id);
    CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      verifier TEXT NOT NULL,
      next TEXT NOT NULL DEFAULT '/',
      link_user INTEGER,
      created_at INTEGER NOT NULL
    );
  `);
  // 1.38: откуда пришёл человек — переносим через вход сервиса до создания аккаунта
  if (!db.prepare('PRAGMA table_info(oauth_states)').all().some((c) => c.name === 'src')) db.exec("ALTER TABLE oauth_states ADD COLUMN src TEXT NOT NULL DEFAULT ''");

  // 1.79.0: Яндекс ID и VK ID убраны — их привязки и ключи больше не нужны.
  db.prepare("DELETE FROM oauth_accounts WHERE provider IN ('yandex', 'vk')").run();
  db.prepare("DELETE FROM oauth_states WHERE provider != 'apple'").run();
  db.prepare("DELETE FROM settings WHERE key = 'oauth'").run();
  const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n.slice(0, 300) : '/profile');

  // Аккаунт по профилю сервиса (Apple): привязка → вход; почта совпала → привязываем;
  // иначе — новый аккаунт с подтверждённой почтой. linkUser — привязать к открытому аккаунту (из настроек).
  // Ответ: { user } или { error }, { taken } — сервис уже привязан к другому аккаунту.
  function signIn(ctx, key, p, { linkUser = null, src = '' } = {}) {
    const linked = db.prepare('SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_id = ?').get(key, p.id);
    let user;
    if (linkUser) {
      if (linked && linked.user_id !== linkUser) return { taken: true };
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(linkUser);
    } else if (linked) {
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(linked.user_id);
    } else {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) return { error: `Разрешите Apple передать адрес почты — без него аккаунт не создать` };
      user = db.prepare('SELECT * FROM users WHERE email = ?').get(p.email);
      if (!user) {
        const raw = str(p.name, 60);
        const name = isReservedName(raw) && !adminEmails.includes(p.email) ? '' : raw; // 1.75.0: имя от сервиса — тоже не «Поддержка Торганы»
        const info = db.prepare('INSERT INTO users (email, name, password_hash, is_admin, email_verified, created_at, consent_at) VALUES (?, ?, ?, ?, 1, ?, ?)')
          .run(p.email, name.length >= 2 ? name : 'Пользователь', auth.hashPassword(crypto.randomBytes(24).toString('hex')), adminEmails.includes(p.email) ? 1 : 0, now(), now());
        if (h.sources) h.sources.tag(info.lastInsertRowid, src);
        user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
      } else if (!user.email_verified) {
        db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id); // сервис подтвердил эту почту
      }
    }
    if (!user || user.is_blocked) return { error: 'Аккаунт заблокирован. Напишите в поддержку.' };
    db.prepare('INSERT OR IGNORE INTO oauth_accounts (provider, provider_id, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)').run(key, p.id, user.id, p.email, now());
    if (!linkUser) {
      const s = auth.createSession(db, user.id);
      ctx.setCookie(auth.sessionCookie(s.token, s.expires, secureCookies));
    }
    return { user };
  }

  // ---------- «Войти с Apple» (приложение для iPhone) ----------
  const APPLE_ISS = 'https://appleid.apple.com';
  const APPLE_KEYS = at('https://appleid.apple.com/auth/keys', 'apple/keys');
  const appleAud = () => process.env.APPLE_BUNDLE_ID || 'ru.torgana.app';
  let appleJwks = { at: 0, keys: [] };
  async function appleKey(kid) {
    if (Date.now() - appleJwks.at > 3600 * 1000 || !appleJwks.keys.some((k) => k.kid === kid)) {
      appleJwks = { at: Date.now(), keys: (await getJson(APPLE_KEYS, {})).keys || [] };
    }
    const jwk = appleJwks.keys.find((k) => k.kid === kid);
    if (!jwk) throw new Error('неизвестный ключ Apple');
    return crypto.createPublicKey({ key: jwk, format: 'jwk' });
  }
  async function appleClaims(token) {
    const [h64, p64, s64] = String(token || '').split('.');
    if (!s64) throw new Error('нет токена');
    const head = JSON.parse(Buffer.from(h64, 'base64url'));
    if (head.alg !== 'RS256') throw new Error('не тот алгоритм');
    const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h64}.${p64}`), await appleKey(head.kid), Buffer.from(s64, 'base64url'));
    if (!ok) throw new Error('подпись не сходится');
    const c = JSON.parse(Buffer.from(p64, 'base64url'));
    if (c.iss !== APPLE_ISS || c.aud !== appleAud() || !(c.exp * 1000 > Date.now()) || !c.sub) throw new Error('токен не для Торганы или просрочен');
    return c;
  }
  // Одноразовый nonce на 10 минут: приложение передаёт Apple его SHA-256, сервер сверяет и сразу удаляет.
  route('POST', '/api/auth/apple/nonce', async (ctx) => {
    rateLimit(`oauth:${ctx.ip}`, 30, 10 * 60 * 1000);
    const b = await readJson(ctx.req);
    if (b.link && !ctx.user) throw new HttpError(401, 'Нужно войти в аккаунт');
    const nonce = b64u(crypto.randomBytes(24));
    db.prepare('DELETE FROM oauth_states WHERE created_at < ?').run(now() - STATE_TTL);
    db.prepare('INSERT INTO oauth_states (state, provider, verifier, next, link_user, created_at, src) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(nonce, 'apple', '', safeNext(b.next), b.link ? ctx.user.id : null, now(), String(b.src || '').slice(0, 120));
    return { nonce };
  });
  route('POST', '/api/auth/apple', async (ctx) => {
    rateLimit(`oauth:${ctx.ip}`, 30, 10 * 60 * 1000);
    const b = await readJson(ctx.req);
    const st = db.prepare('SELECT * FROM oauth_states WHERE state = ? AND provider = ?').get(String(b.nonce || ''), 'apple');
    if (st) db.prepare('DELETE FROM oauth_states WHERE state = ?').run(st.state);
    if (!st || st.created_at < now() - STATE_TTL) throw new HttpError(400, 'Вход устарел — нажмите «Войти с Apple» ещё раз');
    if (!st.link_user && b.consent !== true) throw new HttpError(400, 'Нужно согласие на обработку персональных данных');
    let c;
    try { c = await appleClaims(b.identityToken); } catch (e) { console.error('apple:', e.message); throw new HttpError(400, 'Apple не подтвердил вход — попробуйте ещё раз'); }
    if (c.nonce !== crypto.createHash('sha256').update(st.state).digest('hex')) throw new HttpError(400, 'Вход устарел — нажмите «Войти с Apple» ещё раз');
    // Почта и имя: почта — из подписанного токена; имя Apple отдаёт приложению только при первом входе.
    const email = String(c.email || '').toLowerCase();
    const r = signIn(ctx, 'apple', { id: String(c.sub), email: c.email_verified === false || c.email_verified === 'false' ? '' : email, name: str(b.name, 60) }, { linkUser: st.link_user, src: st.src });
    if (r.taken) throw new HttpError(409, 'Этот Apple ID уже привязан к другому аккаунту Торганы');
    if (r.error) throw new HttpError(400, r.error);
    return { ok: true, next: st.link_user ? '/profile/settings#sp' : st.next };
  });

  // Привязанные сервисы — для настроек; отвязать можно, если остаётся пароль или другой сервис (пароль есть всегда).
  const linkedOf = (userId) => db.prepare('SELECT provider FROM oauth_accounts WHERE user_id = ?').all(userId).map((r) => r.provider);
  route('POST', '/api/auth/oauth/:provider/unlink', (ctx) => {
    const u = h.requireUser(ctx);
    db.prepare('DELETE FROM oauth_accounts WHERE user_id = ? AND provider = ?').run(u.id, ctx.params.provider);
    return { linked: linkedOf(u.id) };
  });

  return { linkedOf };
};
