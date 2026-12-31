'use strict';
// Настройки площадки для страниц и модерации: справочники (/api/config, метро, данные раздела), документы,
// поисковики и Метрика, почта и коды из писем, состояние автообновления.
const fs = require('node:fs');
const path = require('node:path');
const legal = require('./legal');
const { CATEGORIES, CITIES, PRICE_UNITS, SUPPORT_FAQ, LISTING_RULES, IDEA_TOPICS } = require('./constants');
const { sectionPicks } = require('./section-picks');
const { isRussian, VPN_WALL } = require('./ru-nets');

module.exports = function site({ route, db, h, mailer, codesOn, dataDir: DATA_DIR }) {
  const { HttpError, requireAdmin, readJson, rateLimit, str, taxonomy, metro, PUBLIC_URL } = h;
  const SUPPORT_EMAIL = legal.operator().email;
  const PAYMENTS_ENABLED = false; // Безопасная сделка включится после подключения платёжной системы.

  route('GET', '/api/admin/seo', (ctx) => {
    requireAdmin(ctx);
    const base = PUBLIC_URL;
    return { seo: { yandex: '', google: '', metrika: '', mapsKey: '', ...(db.setting('seo') || {}) }, sitemap: `${base}/sitemap.xml`, robots: `${base}/robots.txt`, feed: `${base}/feeds/yandex.yml`, indexnow: h.indexnow.status() };
  });
  route('PUT', '/api/admin/seo', async (ctx) => {
    const admin = requireAdmin(ctx);
    const b = await readJson(ctx.req);
    const code = (v) => str(v, 120).replace(/^.*content=["']?([\w-]+)["']?.*$/s, '$1').replace(/[^\w-]/g, ''); // можно вставить весь <meta …>
    const metrika = str(b.metrika, 20).replace(/\D/g, '');
    const mapsKey = str(b.mapsKey, 80).trim().replace(/[^\w-]/g, ''); // ключ JavaScript API Яндекс Карт
    const next = { yandex: code(b.yandex), google: code(b.google), metrika, mapsKey };
    db.saveSetting('seo', next);
    h.audit(admin, 'seo-settings', {}, next);
    return { seo: next };
  }); // тариф и витрина — в карточке пользователя в модерации

  // Данные раздела для страниц /c/…: заголовок вкладки, числа, города и соседние разделы — из базы (lib/h.seo.js).
  route('GET', '/api/sections/info', (ctx) => {
    const q = ctx.query;
    const info = h.seo.sectionInfo({ category: q.get('category') || '', sub: q.get('sub') || '', city: q.get('city') || '' });
    if (!info) throw new HttpError(404, 'Раздел не найден');
    return info;
  });

  // Марки и модели — 126 из 132 КБ: h.same — повторно не скачивается, пока не изменилось (ETag).
  route('GET', '/api/config', () => h.same({
    categories: CATEGORIES,
    cities: CITIES,
    priceUnits: PRICE_UNITS,
    listingRules: LISTING_RULES, // 1.106.0: цена, описание, сколько фото
    companyCheck: process.env.COMPANY_CHECK !== '0', // 1.109.0: галочка бренда — с подтверждением почты и домена компании
    sectionPicks: sectionPicks(CATEGORIES), // 23.12: страница раздела — «Быстрый подбор» и подборки (lib/section-picks.js)
    iosUpdateWall: process.env.IOS_UPDATE_WALL !== '0', // 23.12: экран «Пора обновиться» в приложении; IOS_UPDATE_WALL=0 — выключить у всех
    androidUpdateWall: process.env.ANDROID_UPDATE_WALL !== '0', // 1.157.0: то же в приложении для Android
    appleMaps: !h.apns.paused(), // 1.156.0: карты Apple в приложении (с 2.3, 223) — на той же паузе, что и push
    video: h.video.limits(), // 1.151.0: длинное видео можно обрезать прямо в подаче
    subcategories: taxonomy.publicTaxonomy(),
    metroCities: metro.cities(),
    leaveReasons: h.account ? h.account.REASONS : [], // 1.142.0: почему удаляют аккаунт
    payments: PAYMENTS_ENABLED,
    mail: mailer.ready(),
    supportEmail: SUPPORT_EMAIL,
    supportFaq: SUPPORT_FAQ,
    vpnWall: VPN_WALL, // 26.12: false — приложение открывается и с VPN (сборки 199–202 тоже слушаются)
    ideaTopics: IDEA_TOPICS, // 25.12: «Идеи и предложения» в меню
    billing: { ready: h.billing.ready(), prices: h.billing.prices(), boostTags: h.boost.TAGS, boostDays: h.boost.BOOST_DAYS },
    metrika: (db.setting('seo') || {}).metrika || '',
    maps: !!(db.setting('seo') || {}).mapsKey,
    operator: (({ name, inn, ogrnip }) => ({ name, inn, ogrnip }))(legal.operator())
  }));

  // 26.12 (решение владельца): Торгана открывается и с VPN; окно «Выключите VPN» выключено, вернуть — VPN_WALL=1. Тогда сайт спрашивает, российский ли адрес у посетителя;
  // окно показывает браузер, если часы на устройстве российские, а адрес — нет (public/assets/js/vpn.js).
  route('GET', '/api/net', (ctx) => ({ wall: VPN_WALL, ru: isRussian(ctx.ip) }));

  // Станции метро города (для выбора в объявлении и фильтра в поиске).
  route('GET', '/api/metro', (ctx) => ({ stations: metro.stations(ctx.query.get('city') || '') }));

  // Юридические документы (реквизиты и раздел «Запрещено» подставляются на сервере).
  route('GET', '/api/pages/:slug', (ctx) => {
    const d = legal.docs({ metrika: !!(db.setting('seo') || {}).metrika })[ctx.params.slug];
    if (!d) throw new HttpError(404, 'Страница не найдена');
    const [lead, brief] = legal.BRIEF[ctx.params.slug] || ['', []];
    return { title: d[0], html: d[1], lead, brief };
  });

  // Раздел «Почта» в модерации: подключение, проверка, журнал отправки.
  route('GET', '/api/admin/mail', (ctx) => {
    requireAdmin(ctx);
    return { config: mailer.publicConfig(), stats: mailer.stats(), codes: codesOn(), delivery: mailer.status.state() };
  });

  route('PUT', '/api/admin/mail/codes', async (ctx) => {
    const a = requireAdmin(ctx);
    const on = (await readJson(ctx.req)).on === true;
    db.saveSetting('mail_codes', { on, at: Date.now(), by: a.id });
    return { codes: on };
  });

  route('PUT', '/api/admin/mail', async (ctx) => {
    requireAdmin(ctx);
    const b = await readJson(ctx.req);
    let config; try { config = mailer.saveConfig(b); } catch (e) { throw new HttpError(400, e.message); }
    return { config, delivery: b.apiKey ? await mailer.status.test() : mailer.status.state() }; // новый ключ сразу проверяем
  });

  route('POST', '/api/admin/mail/test', async (ctx) => {
    const admin = requireAdmin(ctx);
    rateLimit(`mailtest:${admin.id}`, 10, 10 * 60 * 1000);
    const to = str((await readJson(ctx.req)).to, 120) || admin.email;
    try { await mailer.sendTest(to); } catch (e) { throw new HttpError(502, e.message); }
    return { ok: true, to };
  });

  // Раздел «Версия сайта»: состояние автообновления из ветки release (файл пишет deploy/update.sh).
  route('GET', '/api/admin/update', (ctx) => {
    requireAdmin(ctx);
    try { return { update: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'update-status.json'), 'utf8')) }; } catch { return { update: null }; }
  });

  return {};
};
