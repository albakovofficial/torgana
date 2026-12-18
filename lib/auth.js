'use strict';

const crypto = require('node:crypto');

const SESSION_COOKIE = 'tg_sid';
const SESSION_DAYS = 30;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, actual);
}

// 1.111.0 (аудит): в базе — только отпечаток ключа сессии (SHA-256), сам ключ живёт лишь в cookie. Утечка копии базы
// больше не даёт войти в чужие аккаунты. keyOf — во всех запросах к таблице sessions.
const keyOf = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expires = now + SESSION_DAYS * 24 * 3600 * 1000;
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(keyOf(token), userId, now, expires);
  return { token, expires };
}

// Один раз: сессии, записанные до 1.111.0 открытым ключом, — в отпечатки (входы пользователей сохраняются).
function hashOldSessions(db) {
  if (db.setting && db.setting('sessions-hashed')) return 0;
  const rows = db.prepare('SELECT rowid AS r, token FROM sessions').all();
  const upd = db.prepare('UPDATE sessions SET token = ? WHERE rowid = ?');
  db.exec('BEGIN'); try { for (const x of rows) upd.run(keyOf(x.token), x.r); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (db.saveSetting) db.saveSetting('sessions-hashed', { at: Date.now(), count: rows.length });
  return rows.length;
}

// 1.59.3: кто пользуется сайтом или приложением, не выходит сам — когда до конца сессии меньше половины срока,
// продлеваем её на полный срок (вызывается из GET /api/me; сайт и приложение спрашивают его раз в 30 секунд).
function renewSession(db, token, expiresAt) {
  const now = Date.now();
  if (!token || expiresAt - now > SESSION_DAYS * 12 * 3600 * 1000) return null;
  const expires = now + SESSION_DAYS * 24 * 3600 * 1000;
  db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(expires, keyOf(token));
  return expires;
}

function sessionCookie(token, expires, secure) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${new Date(expires).toUTCString()}`
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function clearCookie(secure) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure ? '; Secure' : ''}`;
}

function userFromSession(db, token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = db.prepare(`
    SELECT u.*, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?`).get(keyOf(token));
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(keyOf(token));
    return null;
  }
  return row;
}

module.exports = { SESSION_COOKIE, hashPassword, verifyPassword, createSession, renewSession, sessionCookie, clearCookie, userFromSession, keyOf, hashOldSessions };
