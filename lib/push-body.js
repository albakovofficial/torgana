'use strict';

// 1.154.0. Имя, фото и текст уведомления в Apple не уходят:
// в push — общая фраза и одноразовый ключ, а настоящий текст iPhone забирает у нас сам (TorganaNotify, сборка 222 и новее).
// Ключ — на одно устройство и один раз, живёт сутки, как и само уведомление (apns-expiration); в базе — только его отпечаток.
const crypto = require('node:crypto');

const TTL = 24 * 3600 * 1000;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

module.exports = function pushBody({ db, route, h, baseUrl = '' }) {
  const { HttpError, rateLimit, now } = h;
  db.exec(`CREATE TABLE IF NOT EXISTS push_bodies (
    key_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_push_bodies_user ON push_bodies(user_id);`);
  const clean = () => db.prepare('DELETE FROM push_bodies WHERE expires_at < ?').run(now());
  clean();
  setInterval(() => { try { clean(); } catch (e) { console.error('push-body:', e.message); } }, 3600 * 1000).unref();

  /** Положить настоящее содержимое; ответ — адрес, по которому iPhone заберёт его один раз. */
  function put(userId, data) {
    const key = crypto.randomBytes(24).toString('base64url');
    db.prepare('INSERT INTO push_bodies (key_hash, user_id, data, expires_at) VALUES (?, ?, ?, ?)').run(sha256(key), userId, JSON.stringify(data), now() + TTL);
    return `${baseUrl.replace(/\/$/, '')}/api/push/body/${key}`;
  }
  route('GET', '/api/push/body/:key', (ctx) => {
    rateLimit(`push-body:${ctx.ip}`, 300, 10 * 60 * 1000);
    const r = db.prepare('DELETE FROM push_bodies WHERE key_hash = ? RETURNING data, expires_at').get(sha256(String(ctx.params.key)));
    if (!r || r.expires_at < now()) throw new HttpError(404, 'Уведомление уже показано или устарело');
    return JSON.parse(r.data);
  });
  return { put };
};
