'use strict';

// 1.157.0: push в приложение Торгана для Android — через RuStore (VK, Россия), а на телефонах без него — через Google (FCM, США).
// Без зависимостей. Ключи вставляет модератор в «Модерация → Настройки → Приложение Android»; наружу они не отдаются —
// приложение получает только открытые номера проектов (GET /api/push/android) и до этого ни к кому не обращается.
// Как и в Apple, наружу уходит только общая фраза и одноразовый адрес: имя, фото и текст приложение берёт у нас (lib/push-body.js).
// У каждого сервиса своя пауза, сразу включённая: Google — за рубежом, его включают, когда передача разрешена.
const crypto = require('node:crypto');
const { GENERAL_ANY } = require('./push-texts');
const { coversAndroid } = require('./legal');
const { b64u, pushText: short } = require('./util');

const TTL = '86400s'; const PKG = 'ru.torgana.app';
const NAMES = { rustore: 'RuStore', google: 'Google' };
const PAUSED = 'Уведомления на Android пока на паузе. Сообщения видны в Торгане и приходят на почту';
const NO_CONSENT = 'Сначала примите новое согласие: окно появится, когда вы снова откроете Торгану';

module.exports = function androidPush({ db, route, h, baseUrl = '', rustoreUrl = 'https://vkpns.rustore.ru', googleUrl = 'https://fcm.googleapis.com', oauthUrl = 'https://oauth2.googleapis.com/token' }) {
  const { HttpError, readJson, requireUser, requireAdmin, rateLimit, now } = h;
  db.exec(`CREATE TABLE IF NOT EXISTS android_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    via TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_ok_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_android_user ON android_tokens(user_id);`);

  const config = () => ({ rustore: {}, google: {}, prints: [], on: {}, ...db.setting('android_push', {}) });
  const save = (part) => db.saveSetting('android_push', { ...config(), ...part });
  const ready = (via) => { const c = config()[via]; return via === 'rustore' ? !!(c.projectId && c.token) : !!(c.projectId && c.appId && c.key); };
  const live = (via) => ready(via) && !!config().on[via];
  const agreed = (userId) => coversAndroid((db.prepare('SELECT consent_ed FROM users WHERE id = ?').get(userId) || {}).consent_ed);
  const count = (userId) => db.prepare('SELECT COUNT(*) AS n FROM android_tokens WHERE user_id = ?').get(userId).n;
  const abs = (u) => (!u ? '' : /^https?:/.test(u) ? u : `${baseUrl.replace(/\/$/, '')}${u.startsWith('/') ? '' : '/'}${u}`);
  let badgeOf = () => 0; let lastError = null; let oauth = null;
  const fail = (via, text) => { lastError = { at: now(), text: `${NAMES[via]}: ${text}` }; };

  // Вход в Google по ключу сервисного аккаунта: токен живёт час, берём новый за пять минут до конца.
  async function bearer(via) {
    const c = config()[via];
    if (via === 'rustore') return c.token;
    if (oauth && oauth.id === c.key.client_email && oauth.until > Date.now()) return oauth.token;
    const at = Math.floor(Date.now() / 1000);
    const body = `${b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64u(JSON.stringify({ iss: c.key.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: oauthUrl, iat: at, exp: at + 3600 }))}`;
    const jwt = `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), c.key.private_key).toString('base64url')}`;
    const r = await fetch(oauthUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }), signal: AbortSignal.timeout(10000) });
    const d = await r.json().catch(() => ({}));
    if (!d.access_token) throw new Error(`вход по ключу не принят: ${d.error_description || d.error || r.status}`);
    oauth = { id: c.key.client_email, token: d.access_token, until: Date.now() + (Number(d.expires_in || 3600) - 300) * 1000 };
    return oauth.token;
  }
  async function post(t, data) {
    const via = t.via; const c = config()[via];
    const r = await fetch(`${via === 'rustore' ? rustoreUrl : googleUrl}/v1/projects/${encodeURIComponent(c.projectId)}/messages:send`, {
      method: 'POST', headers: { authorization: `Bearer ${await bearer(via)}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ message: { token: t.token, data, android: { ttl: TTL, ...(via === 'google' ? { priority: 'high' } : {}) } } })
    });
    if (r.ok) return true;
    const e = ((await r.json().catch(() => ({}))).error) || {};
    // Адрес устарел (приложение удалено, данные стёрты) — больше на него не шлём. Неверный проект или ключ — другое дело.
    const dead = r.status === 404 || (e.details || []).some((x) => x.errorCode === 'UNREGISTERED') || /registration token|unregistered/i.test(e.message || '');
    if (dead) { db.prepare('DELETE FROM android_tokens WHERE id = ?').run(t.id); fail(via, 'на телефоне уведомления выключены или приложение удалено'); return false; }
    if (r.status === 401 && via === 'google') oauth = null;
    fail(via, r.status === 401 || r.status === 403 ? 'ключ не подошёл — проверьте ID проекта и ключ' : e.message || `ответ ${r.status}`);
    return false;
  }

  /** Отправить на все телефоны человека; msg — как у Apple (lib/apns.js). Ответ — сколько принято. */
  async function send(userId, msg) {
    if (!agreed(userId)) return 0;
    const rows = db.prepare('SELECT * FROM android_tokens WHERE user_id = ?').all(userId).filter((t) => live(t.via));
    if (!rows.length) return 0;
    let badge = 0; try { badge = badgeOf(userId); } catch { /* без числа */ }
    let extra = {}; try { extra = h.apns.pictureOf(msg); } catch { /* без картинки */ }
    const general = msg.general || GENERAL_ANY; const full = { title: String(msg.title || ''), body: short(msg.body), ...extra };
    const oks = await Promise.all(rows.map(async (t) => {
      try {
        const data = { title: general.title, body: general.body, url: String(msg.url || '/'), tag: String(msg.tag || '').slice(0, 64), badge: String(badge), full: h.pushBody.put(userId, full) };
        if (!(await post(t, data))) return 0;
        lastError = null; db.prepare('UPDATE android_tokens SET last_ok_at = ? WHERE id = ?').run(now(), t.id); return 1;
      } catch (e) { fail(t.via, e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'сервер не смог связаться — попробуйте через минуту' : e.message); console.error('android-push:', e.message); return 0; }
    }));
    return oks.reduce((a, b) => a + b, 0);
  }
  const blocked = (userId) => (!live('rustore') && !live('google') ? PAUSED : agreed(userId) ? '' : NO_CONSENT);

  // Приложение: что подключено. Пока на паузе или согласие не принято — пусто, и телефон адреса не создаёт.
  route('GET', '/api/push/android', (ctx) => {
    const u = requireUser(ctx); const c = config(); const ok = agreed(u.id); const g = c.google;
    return { ...(ok && live('rustore') ? { rustore: c.rustore.projectId } : {}), ...(ok && live('google') ? { google: { projectId: g.projectId, appId: g.appId, apiKey: g.apiKey, senderId: g.senderId } } : {}) };
  });
  // Адрес телефона для вошедшего человека. Тот же адрес у другого (сменили аккаунт) — переносим.
  route('POST', '/api/push/android', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`android-push:${u.id}`, 30, 60 * 60 * 1000);
    const b = await readJson(ctx.req); const token = String(b.token || ''); const via = String(b.via || '');
    if (!NAMES[via] || !/^[\w:.=/+-]{20,4096}$/.test(token)) throw new HttpError(400, 'Неверный адрес устройства');
    if (!agreed(u.id)) throw new HttpError(400, NO_CONSENT);
    db.prepare(`INSERT INTO android_tokens (user_id, token, via, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, via = excluded.via`).run(u.id, token, via, now());
    return { ok: true };
  });
  route('POST', '/api/push/android/off', async (ctx) => {
    const u = requireUser(ctx);
    db.prepare('DELETE FROM android_tokens WHERE user_id = ? AND token = ?').run(u.id, String((await readJson(ctx.req)).token || ''));
    return { ok: true };
  });

  // Модерация. Ключи не отдаём обратно — только «сохранён».
  route('GET', '/api/admin/android-push', (ctx) => {
    requireAdmin(ctx);
    const c = config(); const state = (via) => ({ ready: ready(via), paused: !c.on[via], projectId: c[via].projectId || '' });
    return { rustore: { ...state('rustore'), hasToken: !!c.rustore.token }, google: { ...state('google'), hasKey: !!c.google.key }, prints: c.prints,
      devices: db.prepare('SELECT COUNT(*) AS n FROM android_tokens').get().n, mine: count(ctx.user.id), lastError };
  });
  route('PUT', '/api/admin/android-push', async (ctx) => {
    const admin = requireAdmin(ctx); const b = await readJson(ctx.req); const c = config();
    if (b.clear) { if (!NAMES[b.clear]) throw new HttpError(400, 'Нет такого сервиса'); save({ [b.clear]: {}, on: { ...c.on, [b.clear]: false } }); oauth = null; }
    if (b.rustore) {
      const projectId = String(b.rustore.projectId || '').trim(); const token = String(b.rustore.token || '').trim() || c.rustore.token;
      if (!/^[\w-]{6,100}$/.test(projectId)) throw new HttpError(400, 'ID проекта — в RuStore Консоли: приложение → Push-уведомления');
      if (!token) throw new HttpError(400, 'Вставьте сервисный токен — он рядом с ID проекта');
      save({ rustore: { projectId, token } });
    }
    if (b.google) save({ google: google(b.google, c.google) });
    if (b.prints !== undefined) {
      const list = String(b.prints).toUpperCase().split(/[\s,;]+/).filter(Boolean);
      if (!list.every((x) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x))) throw new HttpError(400, 'Отпечаток SHA-256 — 32 пары через двоеточие, например 14:6D:E9:…');
      save({ prints: [...new Set(list)] });
    }
    lastError = null;
    h.audit(admin, 'android-push', {}, { what: Object.keys(b).join(', ') });
    return { ok: true };
  });
  /** google-services.json приложения и ключ сервисного аккаунта; пустое поле — оставить прежнее. */
  function google(b, cur) {
    const parse = (t, what) => { try { return JSON.parse(String(t)); } catch { throw new HttpError(400, `${what}: вставьте файл целиком, от { до }`); } };
    const next = { ...cur };
    if (String(b.app || '').trim()) {
      const j = parse(b.app, 'google-services.json'); const p = j.project_info || {};
      const app = (j.client || []).find((x) => (((x.client_info || {}).android_client_info) || {}).package_name === PKG);
      const apiKey = app && ((app.api_key || [])[0] || {}).current_key;
      if (!p.project_id || !apiKey) throw new HttpError(400, `В google-services.json нет приложения ${PKG} — добавьте его в Firebase и скачайте файл заново`);
      Object.assign(next, { projectId: p.project_id, senderId: String(p.project_number || ''), appId: app.client_info.mobilesdk_app_id, apiKey });
    }
    if (String(b.key || '').trim()) {
      const k = parse(b.key, 'Ключ сервисного аккаунта');
      try { if (k.type !== 'service_account' || !k.client_email || crypto.createPrivateKey(k.private_key).asymmetricKeyType !== 'rsa') throw new Error('not sa'); } catch { throw new HttpError(400, 'Это не ключ сервисного аккаунта: Firebase → Настройки проекта → Сервисные аккаунты → Создать закрытый ключ'); }
      next.key = { client_email: k.client_email, private_key: k.private_key, project_id: k.project_id }; oauth = null;
    }
    if (next.key && next.projectId && next.key.project_id && next.key.project_id !== next.projectId) throw new HttpError(400, 'Файл приложения и ключ — из разных проектов Firebase');
    return next;
  }
  route('POST', '/api/admin/android-push/pause', async (ctx) => {
    const admin = requireAdmin(ctx); const b = await readJson(ctx.req);
    if (!NAMES[b.via]) throw new HttpError(400, 'Нет такого сервиса');
    if (b.on !== true && !ready(b.via)) throw new HttpError(400, `Сначала сохраните ключ ${NAMES[b.via]}`);
    save({ on: { ...config().on, [b.via]: b.on !== true } });
    h.audit(admin, 'android-pause', {}, { via: b.via, on: b.on === true });
    return { ok: true };
  });
  const PROBE = { title: 'Проверка push', body: 'Уведомления из Торганы приходят на этот телефон' };
  route('POST', '/api/admin/android-push/test', async (ctx) => {
    const admin = requireAdmin(ctx);
    if (blocked(admin.id)) throw new HttpError(400, blocked(admin.id));
    if (!count(admin.id)) throw new HttpError(400, 'Откройте приложение Торгана на своём телефоне, войдите и включите уведомления — тогда сюда придёт проверка');
    const n = await send(admin.id, { ...PROBE, general: PROBE, url: '/admin?status=android', tag: 'android-test' });
    if (!n) throw new HttpError(502, lastError ? lastError.text : 'Уведомление не принято — проверьте ключи');
    return { ok: true, sent: n };
  });

  return { send, count, blocked, agreed, live, on: () => live('rustore') || live('google'), any: () => ready('rustore') || ready('google'), prints: () => config().prints, pkg: PKG, setBadge: (fn) => { badgeOf = fn; }, lastError: () => lastError };
};
