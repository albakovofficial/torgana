'use strict';
// Очередь писем (1.141.2 — отдельно от mailer.js). Две дорожки идут одновременно: коды — сразу, остальные письма — по порядку.
// 28.12 (владелец: «иногда не приходит письмо с кодом»): раньше код стоял за подборками и письмами модерации, а после
// временного отказа почтового сервиса ждал 2, 4, 8 минут — человек к этому времени уходил. Теперь повтор через секунды.
const { sendMail } = require('./smtp');

const HOUR = 3600 * 1000;
const URGENT = ['code', 'reset', 'device', 'company', 'mailcode'];
const IN = URGENT.map((k) => `'${k}'`).join(', ');
const RETRY = [5, 15, 40, 90, 180, 300]; // секунды до следующей попытки отправить код
const STALE = 25 * 60 * 1000; // код почти просрочен — письмо с ним только запутает
const HOUR_SOFT = 70; // у почтового сервиса предел 100 писем в час: последние 30 — только для кодов

// Ящика нет — повторять бесполезно. «Превышен предел» приходит теми же кодами 55x, его повторяем.
const hopeless = (e) => e.at === 'rcpt' && e.smtp >= 550 && e.smtp <= 554 && !/limit|лимит|quota|exceed|rate|too many|later|попозже|позже/i.test(e.message);

module.exports = function mailQueue({ db, config, ready, inlineOf, send = sendMail, sent = () => {}, retry = RETRY, hourSoft = Number(process.env.MAIL_HOUR_SOFT) || HOUR_SOFT }) {
  function add(kind, to, l, headers = {}) {
    if (!ready() || !to || /@deleted\.torgana$|\.invalid$/.test(to)) return false; // удалённый профиль (lib/account.js) и примеры (lib/demo.js) — писем нет
    const t = Date.now();
    db.prepare('INSERT INTO mail_queue (kind, to_email, subject, html, text, headers, next_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(kind, to, l.subject, l.html, l.text, JSON.stringify(headers), t, t);
    setImmediate(() => lane(URGENT.includes(kind)).catch(() => {}));
    return true;
  }

  const sentHour = () => db.prepare('SELECT COUNT(*) AS n FROM mail_queue WHERE sent_at > ?').get(Date.now() - HOUR).n; // вернувшиеся тоже считаются
  const busy = { true: false, false: false };
  const again = { true: false, false: false }; // письмо пришло, пока шла отправка, — пройдём дорожку ещё раз сразу
  async function lane(urgent) {
    if (busy[urgent]) { again[urgent] = true; return; }
    if (!ready()) return;
    busy[urgent] = true; again[urgent] = false;
    try {
      const cfg = config();
      if (urgent) db.prepare(`UPDATE mail_queue SET status = 'failed', last_error = CASE WHEN last_error = '' THEN 'Код устарел, письмо не отправлено' ELSE last_error END WHERE status = 'pending' AND kind IN (${IN}) AND created_at < ?`).run(Date.now() - STALE);
      const rows = db.prepare(`SELECT * FROM mail_queue WHERE status = 'pending' AND next_at <= ? AND kind ${urgent ? '' : 'NOT '}IN (${IN}) ORDER BY id LIMIT 20`).all(Date.now());
      for (const r of rows) {
        if (!urgent && sentHour() >= hourSoft) break; // остальное — в следующий час, место оставляем кодам
        try {
          await send(cfg, { to: r.to_email, subject: r.subject, html: r.html, text: r.text, headers: JSON.parse(r.headers), inline: inlineOf(r.html) });
          db.prepare('UPDATE mail_queue SET status = \'sent\', sent_at = ?, attempts = attempts + 1, last_error = \'\' WHERE id = ?').run(Date.now(), r.id);
          sent(r); // дальше — дошло ли до ящика (lib/mail-status.js)
        } catch (e) {
          const attempts = r.attempts + 1;
          const wait = urgent ? (retry[attempts - 1] || 0) * 1000 : 60000 * 2 ** attempts;
          const over = hopeless(e) || (urgent ? !wait : attempts >= 5);
          db.prepare('UPDATE mail_queue SET status = ?, attempts = ?, next_at = ?, last_error = ? WHERE id = ?').run(over ? 'failed' : 'pending', attempts, Date.now() + wait, String(e.message).slice(0, 300), r.id);
          if (urgent && !over) setTimeout(() => lane(true).catch(() => {}), wait + 20).unref();
        }
      }
      // Храним журнал 30 дней.
      if (!urgent) db.prepare('DELETE FROM mail_queue WHERE status != \'pending\' AND created_at < ?').run(Date.now() - 30 * 24 * HOUR);
    } finally {
      busy[urgent] = false;
      if (again[urgent]) setImmediate(() => lane(urgent).catch(() => {}));
    }
  }
  const tick = () => Promise.all([lane(true), lane(false)]);

  function stats() {
    const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM mail_queue GROUP BY status').all().map((r) => [r.status, r.n]));
    const recent = db.prepare('SELECT id, kind, to_email, subject, status, attempts, last_error, created_at, sent_at FROM mail_queue ORDER BY id DESC LIMIT 30').all();
    return { pending: counts.pending || 0, sent: counts.sent || 0, failed: counts.failed || 0, recent };
  }
  return { add, tick, stats };
};
