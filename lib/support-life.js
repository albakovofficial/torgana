'use strict';

// Жизнь вопроса в поддержку (29.12, владелец: «если не получили ответ от пользователя, вопрос закрывается сам, писать — заново»).
// Каждый вопрос — свой диалог с темой и номером (темы — lib/support-topics.js). Состояния:
//   waiting  — последнее слово за человеком: ждёт ответа. Сам не закроется никогда.
//   work     — модератор ответил «ещё разбираемся»: ответ за нами. Сам не закроется. Человеку и это, и waiting — «Отвечаем».
//   answered — ответили, слово за человеком: через 2 дня напомним, через 3 — закроется.
//   closed   — закрыт: человеком (user), модератором (staff) или сам (quiet). Писать в него нельзя — только новый вопрос.
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const QUIET = 3 * DAY;
const WARN = 2 * DAY;
const MAX_OPEN = 3; // столько вопросов человек держит открытыми сразу; идеи не в счёт

/** Номер вопроса для человека и модератора: с тысячи, чтобы первый не был «№ 1». Один на всю Торгану и навсегда. */
const numberOf = (id) => 1000 + id;

module.exports = function life({ db, now, notify, mail }) {
  const cols = db.prepare('PRAGMA table_info(support_threads)').all().map((c) => c.name);
  // Было: один диалог на человека (UNIQUE по user_id). Таблицу пересобираем — переписка остаётся.
  if (/user_id\s+INTEGER\s+UNIQUE/i.test(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'support_threads'").get().sql)) {
    const keep = ['id', 'user_id', 'created_at', 'updated_at', 'closed_at', 'guest', 'name', 'email', ...(cols.includes('seen_at') ? ['seen_at'] : [])].join(', ');
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`BEGIN;
      DROP VIEW IF EXISTS support_live;
      CREATE TABLE support_threads_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, closed_at INTEGER,
        guest TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', seen_at INTEGER,
        topic TEXT NOT NULL DEFAULT '', closed_why TEXT NOT NULL DEFAULT '', work_at INTEGER, warned_at INTEGER, reopened_at INTEGER, helped INTEGER, prev_id INTEGER, about TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO support_threads_new (${keep}) SELECT ${keep} FROM support_threads;
      DROP TABLE support_threads;
      ALTER TABLE support_threads_new RENAME TO support_threads;
      CREATE INDEX idx_support_threads_user ON support_threads(user_id, id);
      COMMIT;`);
    db.exec('PRAGMA foreign_keys = ON');
  }

  // Последний ответ поддержки, с какого времени человек ждёт ответа и сколько сообщений — для любого запроса по support_threads t.
  const LAST_STAFF = 'COALESCE((SELECT MAX(x.id) FROM support_live x WHERE x.thread_id = t.id AND x.staff_id IS NOT NULL), 0)';
  const STATE = `
    (SELECT MAX(m.created_at) FROM support_live m WHERE m.thread_id = t.id AND m.staff_id IS NOT NULL) AS answered_at,
    (SELECT MIN(m.created_at) FROM support_live m WHERE m.thread_id = t.id AND m.staff_id IS NULL AND m.id > ${LAST_STAFF}) AS wait_since`;

  function stateOf(r) {
    const closed = !!r.closed_at;
    const waiting = !closed && !!r.wait_since;
    const work = !closed && !waiting && !!r.work_at;
    // Открыли снова — три дня считаем заново.
    const from = Math.max(r.answered_at || r.updated_at, r.reopened_at || 0);
    return { state: closed ? 'closed' : waiting ? 'waiting' : work ? 'work' : 'answered', waiting, work, closed, waitSince: waiting ? r.wait_since : work ? r.work_at : null,
      closesAt: closed || waiting || work ? null : from + QUIET, why: closed ? r.closed_why : '', closedAt: r.closed_at || null };
  }

  const dayText = (ts) => new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }).replace(' в ', ', ');

  /** Закрыть отвеченные, где человек молчит три дня. Зовём и перед списками: на экране не бывает «закроется минус час». */
  function sweep(t0 = now()) {
    let n = 0;
    for (const r of db.prepare(`SELECT t.*, ${STATE} FROM support_threads t WHERE t.closed_at IS NULL AND t.work_at IS NULL`).all()) {
      const at = stateOf(r).closesAt;
      if (!at || at > t0) continue;
      db.prepare("UPDATE support_threads SET closed_at = ?, closed_why = 'quiet' WHERE id = ?").run(at, r.id); n += 1;
    }
    return n;
  }

  /** За сутки до закрытия — одно напоминание: push, колокольчик и письмо. Только днём (9–21 по Москве). */
  function remind(t0 = now()) {
    const hour = new Date(t0 + 3 * HOUR).getUTCHours();
    if (!process.env.SUPPORT_ANY_HOUR && (hour < 9 || hour >= 21)) return 0;
    let n = 0;
    for (const r of db.prepare(`SELECT t.*, ${STATE} FROM support_threads t WHERE t.closed_at IS NULL AND t.work_at IS NULL AND t.user_id IS NOT NULL`).all()) {
      const at = stateOf(r).closesAt;
      const start = at && at - QUIET;
      if (!at || !r.answered_at || at <= t0 || t0 < start + WARN || (r.warned_at && r.warned_at > start)) continue;
      db.prepare('UPDATE support_threads SET warned_at = ? WHERE id = ?').run(t0, r.id); n += 1;
      notify(r.user_id, 'support-soon', { номер: numberOf(r.id), когда: dayText(at) }, { url: `/messages/support?t=${r.id}`, tag: 'support', bell: true, icon: 'clock', tone: 'wait' });
      mail(r.user_id, `Мы ответили на ваш вопрос № ${numberOf(r.id)}. Если он не решён, напишите нам до ${dayText(at)} по Москве. Потом вопрос закроется сам.`, r.id);
    }
    return n;
  }

  function run(ms = Number(process.env.SUPPORT_TICK_MS) || 10 * 60 * 1000) {
    setInterval(() => { try { sweep(); remind(); } catch (e) { console.error('support:', e.message); } }, ms).unref();
  }

  return { STATE, stateOf, sweep, remind, run };
};
module.exports.MAX_OPEN = MAX_OPEN;
module.exports.numberOf = numberOf;
