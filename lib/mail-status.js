'use strict';
// Дошло ли письмо (28.12, журнал возвратов SMTP.BZ: ящика нет, ящик переполнен). Почтовый сервис принимает письмо сразу, а отказ
// ящика узнаёт через секунды — сайт об этом не знал. С ключом API (вписывает владелец в «Модерация → Почта») спрашиваем журнал
// SMTP.BZ о письмах с кодом и говорим человеку на шаге с кодом. Без ключа не делаем ничего.
// Вид ответа в документации SMTP.BZ не описан, поэтому письмо узнаём по коду из темы, а возврат — по статусу или тексту отказа;
// не узнали — считаем, что письмо дошло, а модератору показываем, какие поля пришли.
const KINDS = ['code', 'signup', 'reset'];
const WAITS = [4, 6, 10, 20, 40, 90, 300]; // секунды между вопросами: до 8 минут после отправки
const BACK = ['return', 'returned', 'bounce', 'bounced'];

// Причина → что сказать человеку (строка под клетками кода, до 40 знаков).
const REASONS = {
  nobox: 'Такого ящика нет — проверьте адрес', full: 'Ящик переполнен — укажите другую почту',
  domain: 'Такой почты не бывает — проверьте адрес', other: 'Почта не приняла письмо — укажите другую'
};
function reasonOf(text) {
  if (/over ?quota|quota|mailbox (is )?full|5\.2\.2|переполнен/i.test(text)) return 'full';
  if (/does not exist|no such (user|mailbox)|nosuchuser|user (is )?(unknown|not found)|unknown (user|recipient)|invalid (mailbox|recipient)|mailbox (unavailable|not found)|5\.1\.1|не существует/i.test(text)) return 'nobox';
  if (/resolve|mx (server|record)|relay|domain not found|5\.1\.2/i.test(text)) return 'domain';
  return 'other';
}
/** Список писем из ответа любого вида: { data: […] }, { data: { data: […] } } или сразу […]. */
function listOf(x, depth = 0) {
  if (Array.isArray(x)) return x.filter((i) => i && typeof i === 'object');
  if (!x || typeof x !== 'object' || depth > 3) return [];
  for (const v of Object.values(x)) { const l = listOf(v, depth + 1); if (l.length) return l; }
  return [];
}
/** Отказ ли это: статус письма, а если его в ответе нет — текст с кодом 5xx. */
function refused(item) {
  const status = Object.entries(item).filter(([k, v]) => /status/i.test(k) && typeof v === 'string').map(([, v]) => v.toLowerCase());
  return status.length ? status.some((s) => BACK.includes(s)) : /(^|[^\d])5[05]\d[ -]/.test(JSON.stringify(item));
}

module.exports = function mailStatus({ db, keyOf, base = process.env.SMTPBZ_API || 'https://api.smtp.bz/v1', waits = WAITS }) {
  if (!db.prepare('PRAGMA table_info(mail_queue)').all().some((c) => c.name === 'returned')) db.exec("ALTER TABLE mail_queue ADD COLUMN returned TEXT NOT NULL DEFAULT ''");
  const state = { at: 0, ok: null, error: '', fields: '' };

  async function ask(path, query, key = keyOf()) {
    let r;
    try { r = await fetch(`${base}${path}?${new URLSearchParams(query)}`, { headers: { Authorization: key, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }); } catch { throw new Error('SMTP.BZ не отвечает'); }
    if (r.status === 404) return []; // таких писем нет
    if (r.status === 401 || r.status === 403) throw new Error('SMTP.BZ не принял ключ — скопируйте его заново');
    if (!r.ok) throw new Error(`SMTP.BZ ответил ошибкой ${r.status}`);
    return listOf(await r.json().catch(() => null));
  }
  const note = (error) => Object.assign(state, { at: Date.now(), ok: !error, error });
  /** Подходит ли ключ — сразу после сохранения. */
  async function test() {
    if (!keyOf()) return Object.assign(state, { at: 0, ok: null, error: '' });
    try { await ask('/log/message', { limit: '1' }); note(''); } catch (e) { note(e.message); }
    return state;
  }

  /** Вернулось ли письмо с этим кодом. Нашли — в журнале оно «не доставлено», с причиной. */
  async function check(id) {
    const row = db.prepare("SELECT * FROM mail_queue WHERE id = ? AND status = 'sent'").get(id);
    const code = row && (/\d{6}/.exec(row.subject) || [])[0];
    if (!code) return true;
    for (const status of ['return', 'bounce']) {
      const items = (await ask('/log/message', { to: row.to_email, status, limit: '20' })).filter(refused);
      const hit = items.find((x) => JSON.stringify(x).includes(code));
      if (items.length && !items.some((x) => /\d{6}/.test(JSON.stringify(x)) && Object.keys(x).some((k) => /subj/i.test(k)))) state.fields = Object.keys(items[0]).join(', ').slice(0, 300);
      if (!hit) continue;
      const why = reasonOf(JSON.stringify(hit));
      db.prepare("UPDATE mail_queue SET status = 'failed', returned = ?, last_error = ? WHERE id = ?").run(why, REASONS[why], id);
      return true;
    }
    return false;
  }
  /** Письмо ушло — следим за ним, пока не вернулось или не вышел срок. */
  function watch(row, n = 0) {
    if (!keyOf() || !KINDS.includes(row.kind) || n >= waits.length) return;
    setTimeout(async () => {
      try { const over = await check(row.id); note(''); if (over) return; } catch (e) { note(e.message); if (/ключ/.test(e.message)) return; }
      watch(row, n + 1);
    }, waits[n] * 1000).unref();
  }
  /** Последнее письмо на этот адрес вернулось (за minutes) — что сказать человеку, или ''. */
  function returnedTo(email, minutes = 24 * 60) {
    const r = db.prepare('SELECT returned, created_at FROM mail_queue WHERE to_email = ? AND kind IN (\'code\', \'signup\', \'reset\') ORDER BY id DESC LIMIT 1').get(email);
    return r && r.returned && r.created_at > Date.now() - minutes * 60000 ? REASONS[r.returned] : '';
  }
  if (keyOf()) setTimeout(() => { test().catch(() => {}); }, 3000).unref(); // после обновления сайта — работает ли ключ
  const back = () => db.prepare("SELECT COUNT(*) AS n FROM mail_queue WHERE returned != ''").get().n;
  return { watch, test, returnedTo, state: () => ({ ...state, returned: back() }) };
};
Object.assign(module.exports, { reasonOf, listOf, refused });
