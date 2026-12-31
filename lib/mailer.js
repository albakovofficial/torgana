'use strict';

// Всё о письмах в одном месте: настройки SMTP (хранятся в базе, вводит модератор на сайте),
// очередь с повторами, одноразовые ссылки, уведомления о сообщениях и решениях модерации.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { sendMail } = require('./smtp'); // проверка из «Почты»; остальные письма — через очередь
const { T } = require('./emails');
const { sha256, str } = require('./util');
const { numberOf } = require('./support-life');

const HOUR = 3600 * 1000;
const SECURITY = ['ssl', 'starttls', 'none'];
// Логотип вкладываем в само письмо (cid:tg-logo) — он виден сразу, без загрузки картинок с сайта.
const LOGO = (() => { try { return fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'icons', 'mail-logo.png')); } catch { return null; } })();
const withLogo = (html) => (LOGO && html.includes('cid:tg-logo') ? [{ cid: 'tg-logo', type: 'image/png', name: 'torgana.png', data: LOGO }] : []);

function createMailer({ db, baseUrl, supportEmail = '', tickMs = 15000, chatDelayMs = 5 * 60 * 1000, chatGapMs = 15 * 60 * 1000, modGapMs = 60 * 1000 }) {
  const base = String(baseUrl).replace(/\/+$/, '');
  const support = String(supportEmail).trim().toLowerCase();
  // Письмо по шаблону: адрес сайта и поддержки подставляются во все письма одинаково.
  const letter = (kind, data) => T[kind]({ base, support, ...data });

  // ---------- настройки ----------
  // Ответы на письма по умолчанию — в поддержку (SUPPORT_EMAIL), если в «Почте» не указан другой адрес.
  function config() {
    const c = db.setting('smtp', {}); // испорченная запись — как будто не настроено
    return { ...c, replyTo: c.replyTo || support };
  }
  const ready = () => { const c = config(); return !!(c.host && c.port && c.from); };
  function publicConfig() {
    const { pass, apiKey, ...c } = config();
    return { ...c, hasPass: !!pass, hasKey: !!apiKey, ready: ready() };
  }
  function saveConfig(input) {
    const cur = config();
    const next = {
      host: str(input.host, 200), port: parseInt(input.port, 10) || 0,
      security: SECURITY.includes(input.security) ? input.security : 'ssl',
      user: str(input.user, 200), pass: input.pass ? String(input.pass).slice(0, 500) : (cur.pass || ''),
      from: str(input.from, 200).toLowerCase(), fromName: str(input.fromName, 100) || 'Торгана',
      replyTo: str(input.replyTo, 200).toLowerCase(),
      apiKey: str(input.apiKey, 300) || cur.apiKey || '' // ключ журнала SMTP.BZ (lib/mail-status.js)
    };
    const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
    if (!next.host || !next.port) throw new Error('Укажите сервер и порт');
    if (!isEmail(next.from)) throw new Error('Проверьте адрес отправителя');
    if (next.replyTo && !isEmail(next.replyTo)) throw new Error('Проверьте адрес для ответов');
    if (next.replyTo === support) next.replyTo = '';
    db.saveSetting('smtp', next);
    return publicConfig();
  }

  // ---------- очередь: коды — сразу, остальные — по порядку (lib/mail-queue.js) ----------
  const status = require('./mail-status')({ db, keyOf: () => config().apiKey || '', waits: process.env.SMTPBZ_WAITS ? process.env.SMTPBZ_WAITS.split(',').map(Number) : undefined });
  const queue = require('./mail-queue')({ db, config, ready, inlineOf: withLogo, sent: (r) => status.watch(r) });
  const { add: enqueue, tick, stats } = queue;

  // ---------- одноразовые ссылки ----------
  function issueToken(user, kind, ttlMs) {
    const raw = crypto.randomBytes(32).toString('hex');
    const t = Date.now();
    db.prepare('DELETE FROM email_tokens WHERE user_id = ? AND kind = ?').run(user.id, kind);
    db.prepare('INSERT INTO email_tokens (token_hash, user_id, kind, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(sha256(raw), user.id, kind, user.email, t, t + ttlMs);
    return raw;
  }
  // consume=false — только проверить (страница «новый пароль» до отправки формы).
  function checkToken(raw, kind, consume = true) {
    if (!/^[a-f0-9]{64}$/.test(String(raw || ''))) return null;
    const row = db.prepare(`SELECT t.*, u.email AS current_email FROM email_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ? AND t.kind = ?`).get(sha256(raw), kind);
    if (!row || row.used_at || row.expires_at < Date.now() || row.email !== row.current_email) return null;
    if (consume) db.prepare('UPDATE email_tokens SET used_at = ? WHERE token_hash = ?').run(Date.now(), row.token_hash);
    return row;
  }

  function unsubscribeUrl(userId, kind) {
    let { unsub_token: tok } = db.prepare('SELECT unsub_token FROM users WHERE id = ?').get(userId);
    if (!tok) {
      tok = crypto.randomBytes(16).toString('hex');
      db.prepare('UPDATE users SET unsub_token = ? WHERE id = ?').run(tok, userId);
    }
    return `${base}/unsubscribe?t=${tok}&k=${kind}`;
  }
  // Заголовки «отписаться в один клик» (RFC 8058) — почтовики показывают кнопку рядом с отправителем.
  const unsubHeaders = (url) => ({ 'List-Unsubscribe': `<${url.replace('/unsubscribe?', '/api/unsubscribe?')}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });

  function unsubscribe(tok, kind) {
    if (!/^[a-f0-9]{32}$/.test(String(tok || ''))) return false;
    // follow-<id> — отписаться от одного продавца (ссылка в подборке за день).
    const fm = /^follow-(\d+)$/.exec(String(kind));
    if (fm) {
      const u = db.prepare('SELECT id FROM users WHERE unsub_token = ?').get(tok);
      if (!u) return false;
      db.prepare('DELETE FROM follows WHERE user_id = ? AND seller_id = ?').run(u.id, Number(fm[1]));
      return true;
    }
    const cols = { messages: ['notify_messages'], moderation: ['notify_moderation'], digest: ['notify_digest'], all: ['notify_messages', 'notify_moderation', 'notify_digest'] }[kind];
    if (!cols) return false;
    const r = db.prepare(`UPDATE users SET ${cols.map((c) => `${c} = 0`).join(', ')} WHERE unsub_token = ?`).run(tok);
    return r.changes > 0;
  }

  // ---------- коды из письма (6 цифр) ----------
  // Храним только хеш. Код действует 30 минут (на почту компании — 15), 5 попыток; новый — не чаще, чем через gap.
  // Прошлый код тоже подходит, пока не истёк: первое письмо могло прийти позже второго (28.12).
  // email_codes — подтверждение почты (регистрация, вход, профиль); reset_codes — «Забыли пароль?» (1.92.0).
  function codeStore(table, gap, salt, ttl = 30 * 60 * 1000) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL, email TEXT NOT NULL, expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL
    )`);
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes('prev_hash')) db.exec(`ALTER TABLE ${table} ADD COLUMN prev_hash TEXT NOT NULL DEFAULT ''; ALTER TABLE ${table} ADD COLUMN prev_until INTEGER NOT NULL DEFAULT 0`);
    const hash = (userId, code) => sha256(`${salt}${userId}:${code}`);
    return {
      // Новый код или { wait } — сколько секунд ещё ждать.
      issue(user) {
        const row = db.prepare(`SELECT sent_at FROM ${table} WHERE user_id = ?`).get(user.id);
        const wait = row ? Math.ceil((row.sent_at + gap - Date.now()) / 1000) : 0;
        if (wait > 0) return { wait };
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        const t = Date.now();
        db.prepare(`INSERT INTO ${table} (user_id, code_hash, email, expires_at, tries, sent_at) VALUES (?, ?, ?, ?, 0, ?)
          ON CONFLICT(user_id) DO UPDATE SET prev_hash = CASE WHEN email = excluded.email THEN code_hash ELSE '' END, prev_until = expires_at, code_hash = excluded.code_hash, email = excluded.email, expires_at = excluded.expires_at, tries = 0, sent_at = excluded.sent_at`)
          .run(user.id, hash(user.id, code), user.email, t + ttl, t);
        return { code, wait: gap / 1000 };
      },
      // ok | bad | expired | tries (кончились попытки) | none (кода нет)
      check(user, code) {
        const row = db.prepare(`SELECT * FROM ${table} WHERE user_id = ?`).get(user.id);
        if (!row || row.email !== user.email) return 'none';
        if (row.expires_at < Date.now()) return 'expired';
        if (row.tries >= 5) return 'tries';
        const got = /^\d{6}$/.test(String(code)) ? hash(user.id, String(code)) : '-';
        if (got !== row.code_hash && !(got === row.prev_hash && row.prev_until > Date.now())) {
          db.prepare(`UPDATE ${table} SET tries = tries + 1 WHERE user_id = ?`).run(user.id);
          return row.tries + 1 >= 5 ? 'tries' : 'bad';
        }
        db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(user.id);
        return 'ok';
      }
    };
  }
  const mailCodes = codeStore('email_codes', 60 * 1000, '');
  const resetCodes = codeStore('reset_codes', 30 * 1000, 'reset:');

  // Код подтверждения почты. sent: false — рано, тогда в ответе — сколько ждать.
  function sendCode(user) {
    const r = mailCodes.issue(user);
    if (!r.code) return { sent: false, wait: r.wait };
    enqueue('code', user.email, letter('code', { name: user.name, code: r.code }));
    return { sent: true, wait: r.wait };
  }
  const checkCode = (user, code) => mailCodes.check(user, code);
  // 28.12: регистрация (lib/signup.js) — код и одно напоминание, если его так и не ввели.
  const sendSignupCode = (row, code) => enqueue('code', row.email, letter('code', { name: row.name, code }));
  const sendSignupReminder = (row, code, path) => enqueue('signup', row.email, letter('signup', { name: row.name, confirmed: !!row.confirmed_at, code, url: base + path }));
  const notifyGuest = (row, text) => enqueue('support', row.email, letter('guest', { name: row.name, preview: text.length > 1500 ? `${text.slice(0, 1500)}…` : text }));
  // 1.109.0: код на рабочую почту компании (lib/company-verify.js): тот же порядок — 15 минут, 5 попыток, новый — через минуту.
  const companyCodes = codeStore('company_codes', 60 * 1000, 'company:', 15 * 60 * 1000);
  function sendCompanyCode(user, email, company) {
    const r = companyCodes.issue({ id: user.id, email });
    if (!r.code) return { sent: false, wait: r.wait };
    enqueue('company', email, letter('company', { company, code: r.code }));
    return { sent: true, wait: r.wait };
  }
  const checkCompanyCode = (user, email, code) => companyCodes.check({ id: user.id, email }, code);

  // «Вход и безопасность» (lib/sign-in.js): смена почты — код на текущую, потом код на новую; 15 минут, 5 попыток, новый — через минуту.
  const oldMailCodes = codeStore('email_old_codes', 60 * 1000, 'email-old:', 15 * 60 * 1000);
  const newMailCodes = codeStore('email_new_codes', 60 * 1000, 'email-new:', 15 * 60 * 1000);
  function sendMailCode(store, kind, user, email) {
    const r = store.issue({ id: user.id, email });
    if (!r.code) return { sent: false, wait: r.wait };
    enqueue('mailcode', email, letter(kind, { name: user.name, code: r.code }));
    return { sent: true, wait: r.wait };
  }
  const sendOldMailCode = (user) => sendMailCode(oldMailCodes, 'mailOld', user, user.email);
  const sendNewMailCode = (user, email) => sendMailCode(newMailCodes, 'mailNew', user, email);
  const checkOldMailCode = (user, code) => oldMailCodes.check(user, code);
  const checkNewMailCode = (user, email, code) => newMailCodes.check({ id: user.id, email }, code);
  const sendSignIn = (user, device, at) => enqueue('security', user.email, letter('signIn', { name: user.name, device, at }));
  const sendEmailChanged = (user, email) => enqueue('security', user.email, letter('mailChanged', { name: user.name, email })); // user — ещё с прежним адресом
  /** Меняет администратор: на новый адрес — кнопка, на прежний — предупреждение. */
  function sendMailLink(user, email, ttl) {
    enqueue('security', email, letter('mailLink', { name: user.name, email, url: `${base}/email?token=${issueToken(user, 'email', ttl)}` }));
    enqueue('security', user.email, letter('mailWarn', { name: user.name }));
  }

  // ---------- письма ----------
  // «Забыли пароль?» (1.92.0): в письме — код (вводится на сайте или в приложении и сразу ведёт к новому паролю)
  // и запасная ссылка (1 час, одноразовая). sent: false — рано (меньше 30 секунд), wait — сколько ждать.
  function sendResetLetter(user) {
    const r = resetCodes.issue(user);
    if (!r.code) return { sent: false, wait: r.wait };
    const raw = issueToken(user, 'reset', HOUR);
    enqueue('reset', user.email, letter('reset', { name: user.name, code: r.code, url: `${base}/reset?token=${raw}` }));
    return { sent: true, wait: r.wait };
  }
  // Верный код → одноразовый ключ для нового пароля (тот же, что в ссылке; старая ссылка из письма гаснет).
  const resetToken = (user) => issueToken(user, 'reset', 15 * 60 * 1000);
  function resetByCode(user, code) {
    const r = resetCodes.check(user, code);
    return r === 'ok' ? { token: resetToken(user) } : { error: r };
  }


  function notifyModeration(listingId, event, reason = '') {
    const r = db.prepare(`SELECT l.id, l.title, u.id AS uid, u.email, u.name, u.notify_moderation, u.is_blocked
      FROM listings l JOIN users u ON u.id = l.user_id WHERE l.id = ?`).get(listingId);
    if (!r || !r.notify_moderation || r.is_blocked) return false;
    const unsub = unsubscribeUrl(r.uid, 'moderation');
    const path = event === 'rejected' || event === 'appeal-denied' ? `/edit/${r.id}` : event === 'scheduled' ? '/profile?status=scheduled' : event === 'expired' ? '/profile?status=archived' : `/l/${r.id}`;
    return enqueue('moderation', r.email, letter('moderation', { name: r.name, title: r.title, reason, event, url: base + path, unsubscribe: unsub }), unsubHeaders(unsub));
  }

  // Непрочитанные сообщения старше chatDelayMs → одно письмо на диалог, не чаще раза в chatGapMs.
  function chatTick() {
    if (!ready()) return 0;
    const t = Date.now();
    const rows = db.prepare(`
      SELECT m.id, m.conversation_id AS cid, CASE WHEN m.body = '' THEN '📷 Фото' ELSE m.body END AS body, m.support, su.name AS sender, l.title, ru.id AS rid, ru.email, ru.name
      FROM messages m
      JOIN conversations c ON c.id = m.conversation_id
      JOIN listings l ON l.id = c.listing_id
      JOIN users su ON su.id = m.sender_id
      JOIN users ru ON ru.id = CASE WHEN m.sender_id = c.buyer_id THEN c.seller_id ELSE c.buyer_id END
      LEFT JOIN chat_notify n ON n.conversation_id = c.id AND n.user_id = ru.id
      WHERE m.read_at IS NULL AND m.created_at <= ? AND m.created_at > ?
        AND m.id > COALESCE(n.last_message_id, 0) AND COALESCE(n.last_at, 0) <= ?
        AND ru.notify_messages = 1 AND ru.email_verified = 1 AND ru.is_blocked = 0 AND m.kind NOT IN ('help', 'support-in', 'support-out', 'sys')
      ORDER BY m.id`).all(t - chatDelayMs, t - 2 * 24 * HOUR, t - chatGapMs);
    const latest = new Map();
    for (const r of rows) latest.set(`${r.cid}:${r.rid}`, r);
    for (const r of latest.values()) {
      const unsub = unsubscribeUrl(r.rid, 'messages');
      const preview = r.body.length > 300 ? `${r.body.slice(0, 300)}…` : r.body;
      enqueue('message', r.email, letter('message', { name: r.name, from: r.support ? 'Поддержка Торганы' : r.sender, title: r.title, preview, url: `${base}/messages/${r.cid}`, unsubscribe: unsub }), unsubHeaders(unsub));
      db.prepare(`INSERT INTO chat_notify (conversation_id, user_id, last_message_id, last_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(conversation_id, user_id) DO UPDATE SET last_message_id = excluded.last_message_id, last_at = excluded.last_at`).run(r.cid, r.rid, r.id, t);
    }
    return latest.size;
  }

  // Ответ поддержки — сразу письмом (если пользователь не отключил письма о сообщениях).
  function notifySupport(userId, body, tid = 0) {
    const u = db.prepare('SELECT id, email, name, notify_messages, is_blocked FROM users WHERE id = ?').get(userId);
    if (!u || !u.notify_messages || u.is_blocked) return false;
    const unsub = unsubscribeUrl(u.id, 'messages');
    const preview = body.length > 300 ? `${body.slice(0, 300)}…` : body;
    return enqueue('support', u.email, letter('message', { name: u.name, from: 'Поддержка Торганы', title: tid ? `ответ на вопрос № ${numberOf(tid)}` : 'ответ поддержки', about: tid ? `ответила на вопрос № ${numberOf(tid)}` : 'ответила в чате поддержки', preview, url: `${base}/messages/support${tid ? `?t=${tid}` : ''}`, unsubscribe: unsub }), unsubHeaders(unsub));
  }

  // Подборка за день: новое у продавцов из подписок и снижение цен в избранном (собирает lib/alerts.js).
  function notifyDigest(userId, { prices, follows = [] }) {
    const u = db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(userId);
    if (!u) return false;
    const unsub = unsubscribeUrl(u.id, 'digest');
    const fl = follows.map((f) => ({ ...f, unsubscribe: unsubscribeUrl(u.id, `follow-${f.id}`) }));
    return enqueue('digest', u.email, letter('digest', { name: u.name, prices, follows: fl, unsubscribe: unsub }), unsubHeaders(unsub));
  }

  // Блокировка и разблокировка аккаунта — служебное письмо, приходит независимо от настроек рассылок.
  // Код входа в модерацию с нового устройства и служебные письма владельцу — независимо от настроек рассылок.
  function sendDevice(u, code, where) { return enqueue('device', u.email, letter('device', { name: u.name, code, where })); }
  function notifyOps(to, title, lines, url) { return enqueue('ops', to, letter('ops', { title, lines, url })); }

  function notifyAccount(userId, event, reason = '', until = 0) {
    const u = db.prepare('SELECT email, name FROM users WHERE id = ?').get(userId);
    return u ? enqueue('account', u.email, letter('account', { name: u.name, event, reason, until })) : false;
  }

  // Платные услуги: оплата, возврат, тариф заканчивается, продвижение запущено или остановлено, витрина очищена.
  // Служебные письма — приходят независимо от настроек рассылок (как чек и сведения о заказе).
  function notifyBilling(userId, event, data = {}) {
    const u = db.prepare('SELECT email, name FROM users WHERE id = ?').get(userId);
    return u ? enqueue('billing', u.email, letter('billing', { name: u.name, event, ...data, url: data.url ? base + data.url : `${base}/profile/business` })) : false;
  }

  // Письма модераторам о новом: instant — не чаще раза в минуту, hourly — не чаще раза в час, одним письмом.
  // «Новое» — всё, что появилось после прошлого письма этому модератору; уже обработанное не присылаем.
  const MOD_GAP = { instant: modGapMs, hourly: HOUR };
  function modTick() {
    if (!ready()) return 0;
    const t = Date.now();
    let sent = 0;
    for (const a of db.prepare('SELECT * FROM users WHERE is_admin = 1 AND is_blocked = 0 AND mod_notify != \'off\'').all()) {
      if (!a.mod_notify_at) { db.prepare('UPDATE users SET mod_notify_at = ? WHERE id = ?').run(t, a.id); continue; }
      if (t - a.mod_notify_at < (MOD_GAP[a.mod_notify] || HOUR)) continue;
      const kinds = a.mod_notify_kinds.split(',');
      const since = a.mod_notify_at;
      const pending = kinds.includes('pending') ? db.prepare(`SELECT DISTINCT l.id, l.title, l.flags, l.checks FROM listing_events e JOIN listings l ON l.id = e.listing_id
        WHERE e.kind IN ('created', 'edited') AND e.created_at > ? AND l.status = 'pending' AND l.user_id != ? ORDER BY l.id LIMIT 30`).all(since, a.id) : [];
      const reports = kinds.includes('reports') ? db.prepare(`SELECT r.reason, l.id, l.title FROM reports r JOIN listings l ON l.id = r.listing_id
        WHERE r.created_at > ? AND r.resolved_at IS NULL ORDER BY r.id LIMIT 30`).all(since) : [];
      const support = kinds.includes('support') ? db.prepare(`SELECT m.body, t.id AS tid, COALESCE(u.name, t.name) AS name FROM support_live m JOIN support_threads t ON t.id = m.thread_id LEFT JOIN users u ON u.id = t.user_id
        WHERE m.staff_id IS NULL AND m.created_at > ? AND m.read_at IS NULL ORDER BY m.id LIMIT 30`).all(since) : [];
      if (!pending.length && !reports.length && !support.length) continue;
      const queue = db.prepare('SELECT COUNT(*) AS n FROM listings WHERE status = \'pending\'').get().n;
      enqueue('mod', a.email, letter('mod', { name: a.name, mode: a.mod_notify, pending, reports, chats: support, queue }));
      db.prepare('UPDATE users SET mod_notify_at = ? WHERE id = ?').run(t, a.id);
      sent += 1;
    }
    return sent;
  }

  // Проверка из раздела «Почта»: отправляет сразу и возвращает ошибку сервиса как есть.
  async function sendTest(to, cfgOverride) {
    const cfg = { ...config(), ...(cfgOverride || {}) };
    const l = letter('test', {});
    await sendMail(cfg, { to, ...l, inline: withLogo(l.html) });
    db.prepare('INSERT INTO mail_queue (kind, to_email, subject, html, text, status, attempts, next_at, created_at, sent_at) VALUES (?, ?, ?, ?, ?, \'sent\', 1, ?, ?, ?)')
      .run('test', to, l.subject, '', '', Date.now(), Date.now(), Date.now());
  }

  function start() {
    setInterval(() => {
      try { chatTick(); modTick(); } catch (e) { console.error('notify:', e.message); }
      tick().catch((e) => console.error('mail:', e.message));
    }, tickMs).unref();
  }

  return { status, sendDevice, notifyOps, ready, publicConfig, saveConfig, stats, checkToken, sendResetLetter, resetByCode, resetToken, sendSignupCode, sendSignupReminder, notifyGuest, sendCode, checkCode, sendCompanyCode, sendOldMailCode, sendNewMailCode, checkOldMailCode, checkNewMailCode, sendSignIn, sendEmailChanged, sendMailLink, checkCompanyCode, notifyModeration, notifySupport, notifyAccount, notifyDigest, notifyBilling, unsubscribe, chatTick, modTick, tick, sendTest, start };
}

module.exports = { createMailer };
