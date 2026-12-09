'use strict';

// 1.72.0: инструменты «Магазина Про» для чатов — сотрудники и автоответ.
//
// Сотрудники (до MAX_STAFF): владелец приглашает человека, у которого уже есть аккаунт на Торгане, по почте аккаунта;
// тот принимает приглашение в «Для бизнеса». Сотрудник видит чаты магазина и отвечает в них от имени магазина:
// сообщение пишется от владельца (sender_id), а кто ответил — в staff_id; подпись «Ответила Анна» видят только
// владелец и сотрудники, покупатель — нет. Тариф, платежи, витрина и предложения цены — только у владельца.
// Доступ действует, пока у владельца «Магазин Про» (или это официальный аккаунт): тариф кончился — чаты закрываются сами.
//
// Автоответ: одно сообщение в чат, когда покупатель пишет в нерабочее время (часы и часовой пояс задаёт владелец),
// не чаще раза в 12 часов на чат. Автоответ не считается ответом продавца в скорости ответа (lib/chat.js).
const DAY = 24 * 3600 * 1000;
const MAX_STAFF = 3;
const AUTO_GAP = 12 * 3600 * 1000;
const TZ = { 'Europe/Kaliningrad': 'Калининград (МСК−1)', 'Europe/Moscow': 'Москва (МСК)', 'Europe/Samara': 'Самара (МСК+1)', 'Asia/Yekaterinburg': 'Екатеринбург (МСК+2)',
  'Asia/Omsk': 'Омск (МСК+3)', 'Asia/Krasnoyarsk': 'Красноярск (МСК+4)', 'Asia/Irkutsk': 'Иркутск (МСК+5)', 'Asia/Yakutsk': 'Якутск (МСК+6)',
  'Asia/Vladivostok': 'Владивосток (МСК+7)', 'Asia/Magadan': 'Магадан (МСК+8)', 'Asia/Kamchatka': 'Камчатка (МСК+9)' };
// Пн–пт 9:00–20:00, сб 10:00–18:00, вс — выходной.
const HOURS0 = [[540, 1200], [540, 1200], [540, 1200], [540, 1200], [540, 1200], [600, 1080], null];
const TEXT0 = 'Здравствуйте! Сейчас мы не на связи — ответим в рабочее время. Пока можно посмотреть все товары на нашей витрине.';
const WD = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

module.exports = function shoptools({ route, db, h, business }) {
  const { HttpError, readJson, requireUser, rateLimit, str, now, photoUrl } = h;

  db.exec(`
    CREATE TABLE IF NOT EXISTS shop_staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'invited',   -- invited → active
      created_at INTEGER NOT NULL,
      accepted_at INTEGER,
      UNIQUE (owner_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_staff_user ON shop_staff(user_id, status);
  `);

  const userRow = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  // У владельца сейчас «Магазин Про» (или это официальный аккаунт) и аккаунт в порядке.
  const isPro = (u) => !!(u && !u.is_blocked && !u.deactivated_at && !u.deleted_at && (business.isOfficial(u) || (business.planOf(u) || {}).id === 'pro'));
  const shopName = (u) => (u.biz_status === 'verified' && u.biz_name) || u.name;

  // Магазины, где человек — действующий сотрудник: [{ id, name, avatar }].
  function shopsOf(userId) {
    return db.prepare('SELECT owner_id FROM shop_staff WHERE user_id = ? AND status = \'active\'').all(userId)
      .map((r) => userRow(r.owner_id)).filter(isPro).map((o) => ({ id: o.id, name: shopName(o), avatar: photoUrl(o.avatar) }));
  }
  const isStaff = (userId, ownerId) => !!(userId && ownerId && userId !== ownerId
    && db.prepare('SELECT 1 FROM shop_staff WHERE owner_id = ? AND user_id = ? AND status = \'active\'').get(ownerId, userId) && isPro(userRow(ownerId)));
  // Кому из сотрудников слать уведомления о новом сообщении в чат магазина.
  const staffIds = (ownerId) => (isPro(userRow(ownerId)) ? db.prepare('SELECT user_id FROM shop_staff WHERE owner_id = ? AND status = \'active\'').all(ownerId).map((r) => r.user_id) : []);

  function staffList(ownerId) {
    return db.prepare(`SELECT s.id, s.status, s.created_at, s.accepted_at, u.id AS uid, u.name, u.email, u.avatar,
        (SELECT MAX(m.created_at) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.seller_id = s.owner_id AND m.staff_id = s.user_id) AS last_at
      FROM shop_staff s JOIN users u ON u.id = s.user_id WHERE s.owner_id = ? ORDER BY s.id`).all(ownerId)
      .map((r) => ({ id: r.id, status: r.status, createdAt: r.created_at, acceptedAt: r.accepted_at, lastAt: r.last_at || null, user: { id: r.uid, name: r.name, email: r.email, avatar: photoUrl(r.avatar) } }));
  }

  // ---------- владелец: сотрудники ----------
  route('GET', '/api/my/staff', (ctx) => {
    const u = business.requirePlan(ctx, 'pro');
    return { items: staffList(u.id), max: MAX_STAFF };
  });

  route('POST', '/api/my/staff', async (ctx) => {
    const u = business.requirePlan(ctx, 'pro');
    rateLimit(`staff-invite:${u.id}`, 20, DAY);
    const email = str((await readJson(ctx.req)).email, 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Проверьте адрес почты');
    if (email === String(u.email || '').toLowerCase()) throw new HttpError(400, 'Это ваша почта — себя пригласить нельзя');
    const who = db.prepare('SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL').get(email);
    if (!who || who.deactivated_at) throw new HttpError(404, 'На Торгане нет аккаунта с этой почтой. Пусть сотрудник сначала зарегистрируется — и пригласите снова.');
    if (who.is_blocked) throw new HttpError(400, 'Этот аккаунт заблокирован');
    if (db.prepare('SELECT 1 FROM shop_staff WHERE owner_id = ? AND user_id = ?').get(u.id, who.id)) throw new HttpError(400, 'Этот человек уже приглашён');
    if (db.prepare('SELECT COUNT(*) AS n FROM shop_staff WHERE owner_id = ?').get(u.id).n >= MAX_STAFF) throw new HttpError(400, `Сотрудников — не больше ${MAX_STAFF}. Сначала уберите одного.`);
    db.prepare('INSERT INTO shop_staff (owner_id, user_id, created_at) VALUES (?, ?, ?)').run(u.id, who.id, now());
    h.alerts.notify(who.id, 'staff-invite', { магазин: shopName(u) }, { url: '/profile/business', tag: `staff-${u.id}`, icon: 'store' });
    return { items: staffList(u.id), max: MAX_STAFF };
  });

  // Убрать сотрудника или отозвать приглашение. Тариф не нужен: убрать можно и после его окончания.
  route('DELETE', '/api/my/staff/:id', (ctx) => {
    const u = requireUser(ctx);
    const s = db.prepare('SELECT * FROM shop_staff WHERE id = ? AND owner_id = ?').get(parseInt(ctx.params.id, 10), u.id);
    if (!s) throw new HttpError(404, 'Сотрудник не найден');
    db.prepare('DELETE FROM shop_staff WHERE id = ?').run(s.id);
    if (s.status === 'active') h.alerts.notify(s.user_id, 'staff-removed', { магазин: shopName(u) }, { url: '/messages', tag: `staff-${u.id}`, icon: 'store' });
    return { items: staffList(u.id), max: MAX_STAFF };
  });

  // ---------- сотрудник: приглашения и магазины ----------
  const invitesOf = (userId) => db.prepare('SELECT * FROM shop_staff WHERE user_id = ? ORDER BY id').all(userId)
    .map((s) => ({ s, o: userRow(s.owner_id) })).filter(({ o }) => isPro(o))
    .map(({ s, o }) => ({ id: s.id, status: s.status, shop: { id: o.id, name: shopName(o), avatar: photoUrl(o.avatar) }, createdAt: s.created_at }));
  route('GET', '/api/my/staff-invites', (ctx) => ({ items: invitesOf(requireUser(ctx).id) }));

  route('POST', '/api/my/staff-invites/:id/accept', (ctx) => {
    const u = requireUser(ctx);
    const s = db.prepare('SELECT * FROM shop_staff WHERE id = ? AND user_id = ?').get(parseInt(ctx.params.id, 10), u.id);
    if (!s || !isPro(userRow(s.owner_id))) throw new HttpError(404, 'Приглашение не найдено');
    if (s.status !== 'active') {
      db.prepare('UPDATE shop_staff SET status = \'active\', accepted_at = ? WHERE id = ?').run(now(), s.id);
      h.alerts.notify(s.owner_id, 'staff-joined', { имя: u.name }, { url: '/profile/business/staff', tag: `staff-${s.id}`, icon: 'store', tone: 'ok' });
    }
    return { items: invitesOf(u.id) };
  });

  // Отказаться от приглашения или уйти из магазина.
  route('POST', '/api/my/staff-invites/:id/leave', (ctx) => {
    const u = requireUser(ctx);
    const s = db.prepare('SELECT * FROM shop_staff WHERE id = ? AND user_id = ?').get(parseInt(ctx.params.id, 10), u.id);
    if (!s) throw new HttpError(404, 'Приглашение не найдено');
    db.prepare('DELETE FROM shop_staff WHERE id = ?').run(s.id);
    if (s.status === 'active') h.alerts.notify(s.owner_id, 'staff-left', { имя: u.name }, { url: '/profile/business/staff', tag: `staff-${s.id}`, icon: 'store' });
    return { items: invitesOf(u.id) };
  });

  // ---------- автоответ ----------
  function hoursOf(u) {
    try { const a = JSON.parse(u.auto_hours || ''); if (Array.isArray(a) && a.length === 7) return a; } catch { /* по умолчанию */ }
    return HOURS0;
  }
  const autoView = (u) => ({ on: !!u.auto_reply, text: u.auto_text || TEXT0, hours: hoursOf(u), tz: TZ[u.auto_tz] ? u.auto_tz : 'Europe/Moscow', zones: TZ, allowed: isPro(u) });

  // Магазин сейчас работает: день недели и минуты по его часовому поясу.
  function isOpen(u, ts) {
    const tz = TZ[u.auto_tz] ? u.auto_tz : 'Europe/Moscow';
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ts)).map((p) => [p.type, p.value]));
    const day = hoursOf(u)[WD[parts.weekday]];
    const m = Number(parts.hour) * 60 + Number(parts.minute);
    return !!(day && m >= day[0] && m < day[1]);
  }

  route('GET', '/api/my/autoreply', (ctx) => autoView(requireUser(ctx)));
  route('PUT', '/api/my/autoreply', async (ctx) => {
    const u = requireUser(ctx);
    const b = await readJson(ctx.req);
    const on = !!b.on;
    if (on && !isPro(u)) throw new HttpError(403, 'Автоответ есть в тарифе «Магазин Про»');
    const text = str(b.text, 600) || TEXT0;
    const tz = TZ[b.tz] ? b.tz : (TZ[u.auto_tz] ? u.auto_tz : 'Europe/Moscow');
    let hours = hoursOf(u);
    if (b.hours !== undefined) {
      if (!Array.isArray(b.hours) || b.hours.length !== 7) throw new HttpError(400, 'Укажите часы на каждый день недели');
      hours = b.hours.map((d) => {
        if (!d) return null;
        const [a, z] = [parseInt(d[0], 10), parseInt(d[1], 10)];
        if (!Number.isInteger(a) || !Number.isInteger(z) || a < 0 || z > 1440 || a >= z) throw new HttpError(400, 'Проверьте часы работы: «с» должно быть раньше «до»');
        return [a, z];
      });
    }
    db.prepare('UPDATE users SET auto_reply = ?, auto_text = ?, auto_hours = ?, auto_tz = ? WHERE id = ?').run(on ? 1 : 0, text, JSON.stringify(hours), tz, u.id);
    return autoView(userRow(u.id));
  });

  // Покупатель написал в чат магазина — ответить автоматически, если сейчас нерабочее время. Возвращает строку сообщения или null.
  function autoReply(c) {
    const s = userRow(c.seller_id);
    if (!s || !s.auto_reply || !isPro(s)) return null;
    const t = now();
    if (isOpen(s, t)) return null;
    if (c.auto_at && t - c.auto_at < AUTO_GAP) return null;
    const info = db.prepare('INSERT INTO messages (conversation_id, sender_id, body, auto, created_at) VALUES (?, ?, ?, 1, ?)').run(c.id, s.id, s.auto_text || TEXT0, t + 1);
    db.prepare('UPDATE conversations SET auto_at = ?, updated_at = ? WHERE id = ?').run(t, t + 1, c.id);
    return db.prepare('SELECT * FROM messages WHERE id = ?').get(info.lastInsertRowid);
  }

  // Для «Для бизнеса»: сколько сотрудников и включён ли автоответ.
  const summary = (u) => ({ staff: db.prepare('SELECT COUNT(*) AS n FROM shop_staff WHERE owner_id = ? AND status = \'active\'').get(u.id).n,
    invited: db.prepare('SELECT COUNT(*) AS n FROM shop_staff WHERE owner_id = ? AND status = \'invited\'').get(u.id).n, staffMax: MAX_STAFF, autoReply: !!u.auto_reply });

  return { shopsOf, isStaff, staffIds, autoReply, isOpen, summary, invitesOf, MAX_STAFF };
};
