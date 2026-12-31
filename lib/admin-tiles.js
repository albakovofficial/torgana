'use strict';
// «Живые плитки» модерации: сводка для пульта и раздела «Настройки» одним запросом. Только готовые числа и состояния —
// правят их в самих разделах. Чего у сайта нет (не подключено, не было), то так и называем, без нулей «для красоты».
const fs = require('node:fs');
const path = require('node:path');
const { LIVE_USER } = require('./constants');
const { MSK, dayOf, dbTools } = require('./util');
const { version } = require('../package.json');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const BACKUP_OLD = 36 * HOUR; // как в письме владельцу о сбоях (lib/ops.js)
const CHECK_OLD = 10 * 60 * 1000; // автообновление спрашивает GitHub раз в 30 секунд

module.exports = function adminTiles({ route, db, h, mailer, backedUpAt, dataDir }) {
  const { num } = dbTools(db);
  const midnight = (t) => new Date(dayOf(t)).getTime() - MSK; // начало дня по Москве

  /** Число записей по дням, неделя до сегодня: [шесть дней назад … сегодня]. */
  function week(sql, t) {
    const start = midnight(t) - 6 * DAY;
    const out = Array(7).fill(0);
    for (const r of db.prepare(sql).all(start)) out[Math.min(6, Math.floor((r.t - start) / DAY))] += 1;
    return out;
  }
  function mail(t) {
    return {
      on: mailer.ready(), week: week("SELECT sent_at AS t FROM mail_queue WHERE status = 'sent' AND sent_at >= ?", t),
      month: num("SELECT COUNT(*) AS n FROM mail_queue WHERE status = 'sent' AND sent_at > ?", t - 30 * DAY),
      queued: num("SELECT COUNT(*) AS n FROM mail_queue WHERE status = 'pending'"), failed: num("SELECT COUNT(*) AS n FROM mail_queue WHERE status = 'failed' AND created_at > ?", t - 7 * DAY)
    };
  }
  function site(t) {
    let u = null;
    try { u = JSON.parse(fs.readFileSync(path.join(dataDir, 'update-status.json'), 'utf8')); } catch { /* автообновление ещё не запускалось */ }
    const late = u && u.enabled && u.checkedAt && t - Date.parse(u.checkedAt) > CHECK_OLD;
    return { version, trouble: u && (u.checkError || u.lastError) ? 'обновление не встало' : late ? 'обновления не проверяются' : '' };
  }
  function news(t) {
    const pick = (where, order) => db.prepare(`SELECT title, created_at AS at FROM news WHERE created_at ${where} ? ORDER BY created_at ${order}, id DESC LIMIT 1`).get(t) || null;
    return { next: pick('>', 'ASC'), last: pick('<=', 'DESC') };
  }
  function log(t) {
    const since = midnight(t);
    return { today: num('SELECT COUNT(*) AS n FROM admin_log WHERE created_at >= ?', since),
      who: db.prepare('SELECT u.id, u.name, u.avatar FROM admin_log l JOIN users u ON u.id = l.admin_id WHERE l.created_at >= ? GROUP BY u.id ORDER BY COUNT(*) DESC LIMIT 3').all(since).map((u) => ({ id: u.id, name: u.name, avatar: h.photoUrl(u.avatar) })) };
  }

  route('GET', '/api/admin/tiles', (ctx) => {
    const me = h.requireAdmin(ctx);
    const t = h.now();
    const seo = db.setting('seo') || {};
    const at = backedUpAt();
    const d = {
      listings: { active: num("SELECT COUNT(*) AS n FROM listings WHERE status = 'active' AND is_demo = 0"), today: num('SELECT COUNT(*) AS n FROM listings WHERE created_at >= ? AND is_demo = 0', midnight(t)),
        week: week('SELECT created_at AS t FROM listings WHERE is_demo = 0 AND created_at >= ?', t) },
      users: { total: num(`SELECT COUNT(*) AS n FROM users WHERE ${LIVE_USER}`), today: num(`SELECT COUNT(*) AS n FROM users WHERE created_at >= ? AND ${LIVE_USER}`, midnight(t)) },
      mail: mail(t), backup: { at, fresh: !!at && t - at < BACKUP_OLD }, site: site(t), news: news(t), log: log(t),
      push: { iphone: !h.apns.ready() ? 'none' : h.apns.paused() ? 'paused' : 'on', mine: ['instant', 'hourly', 'off'].includes(me.mod_notify) ? me.mod_notify : 'hourly' },
      money: { on: h.billing.ready(), month: num("SELECT COUNT(*) AS n FROM payments WHERE status = 'succeeded' AND test = 0 AND method != 'budget' AND paid_at > ?", t - 30 * DAY) },
      sales: h.sales.month(),
      seo: { yandex: !!seo.yandex, metrika: !!seo.metrika }, demo: num('SELECT COUNT(*) AS n FROM listings WHERE is_demo = 1')
    };
    // «6 из 6 в порядке»: что должно работать всегда. text — что сказать, если нет.
    d.checks = [
      { key: 'mail', ok: d.mail.on, text: 'почта не подключена' },
      { key: 'backup', ok: d.backup.fresh, text: at ? 'копия базы устарела' : 'копии базы ещё нет' },
      { key: 'apns', ok: d.push.iphone === 'on', text: d.push.iphone === 'paused' ? 'push на паузе' : 'нет ключа push' },
      { key: 'payments', ok: d.money.on, text: 'оплата не подключена' },
      { key: 'seo', ok: d.seo.yandex, text: 'Вебмастер не подключён' },
      { key: 'site', ok: !d.site.trouble, text: d.site.trouble }
    ];
    return d;
  });
};
