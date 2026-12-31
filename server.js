'use strict';

// Торгана — площадка объявлений. Сервер без внешних зависимостей: Node.js 22+ и встроенная SQLite.
// Здесь — настройки, подключение разделов и сам сервер; разделы живут в lib/ (по файлу на раздел).
try { process.loadEnvFile(); } catch { /* .env не обязателен */ }

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { openDb } = require('./lib/db');
const { HttpError, readJson, rateLimit } = require('./lib/http');
const { str } = require('./lib/util');
const auth = require('./lib/auth');
const { CATEGORIES, CATEGORY_IDS } = require('./lib/constants');
const { norm, searchSpec, specSql } = require('./lib/search');
const { createMailer } = require('./lib/mailer');
const legal = require('./lib/legal');
const taxonomy = require('./lib/taxonomy');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const UPLOAD_DIR = path.resolve(ROOT, process.env.UPLOAD_DIR || 'uploads');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PUBLIC_URL = process.env.PUBLIC_URL || '';
const BASE_URL = PUBLIC_URL || `http://localhost:${PORT}`;
const SECURE_COOKIES = PUBLIC_URL.startsWith('https://');
// Модераторы — адреса из ADMIN_EMAIL через запятую; первый адрес — владелец площадки.
const ADMIN_EMAILS = (process.env.ADMIN_EMAIL || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const OWNER_EMAIL = ADMIN_EMAILS[0] || '';
const LISTING_TTL = Number(process.env.LISTING_TTL_MS) || 30 * 24 * 3600 * 1000; // срок показа объявления (в тестах — короче)

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = openDb(path.join(DATA_DIR, 'torgana.db'));
require('./lib/auth').hashOldSessions(db); // 1.111.0: в базе — только отпечатки ключей сессий
// Модерация только у адресов из ADMIN_EMAIL: убранный из списка адрес теряет доступ при перезапуске сайта.
if (ADMIN_EMAILS.length) {
  const removed = db.prepare(`UPDATE users SET is_admin = 0 WHERE is_admin = 1 AND email NOT IN (${ADMIN_EMAILS.map(() => '?').join(',')})`).run(...ADMIN_EMAILS);
  // 1.111.0: права модератора — только аккаунту с подтверждённой почтой (иначе адрес мог бы занять кто-то другой)
  db.prepare(`UPDATE users SET is_admin = 1 WHERE is_admin = 0 AND email_verified = 1 AND email IN (${ADMIN_EMAILS.map(() => '?').join(',')})`).run(...ADMIN_EMAILS);
  if (removed.changes) console.log(`Модерация снята у аккаунтов, которых нет в ADMIN_EMAIL: ${removed.changes}`);
}
const mailer = createMailer({
  db,
  baseUrl: BASE_URL,
  supportEmail: legal.operator().email,
  tickMs: Number(process.env.MAIL_TICK_MS) || undefined,
  chatDelayMs: process.env.CHAT_NOTIFY_DELAY_MS ? Number(process.env.CHAT_NOTIFY_DELAY_MS) : undefined,
  chatGapMs: process.env.CHAT_NOTIFY_GAP_MS ? Number(process.env.CHAT_NOTIFY_GAP_MS) : undefined,
  modGapMs: process.env.MOD_NOTIFY_GAP_MS ? Number(process.env.MOD_NOTIFY_GAP_MS) : undefined
});
// Коды по почте (6 цифр при регистрации и входе, код для модерации) можно временно выключить в «Модерация → Почта»,
// например пока письма не доходят. Выключены — вход без кода, как до 1.14.
const codesOn = () => mailer.ready() && (db.setting('mail_codes') || {}).on !== false;

// ---------- разделы ----------
// h — общий набор помощников и разделов. Раздел берёт из h то, что нужно ему при запросе (h.alerts, h.business…),
// поэтому порядок подключения важен только для того, что раздел использует сразу при создании.

const SECURITY_HEADERS = require('./lib/headers')({ publicUrl: PUBLIC_URL });
let ops = null; // lib/ops.js — подключается ниже; до него ошибки только в журнал
const api = require('./lib/router')({
  db, trustProxy: process.env.TRUST_PROXY === '1', headers: SECURITY_HEADERS, onError: (e) => ops && ops.onError(e),
  onUser: (id, ip, req, token) => { if (h.signIn) h.signIn.seen(token, req); if (h.trades) h.trades.seen(id, ip); if (h.presence) h.presence.seen(id, req); } // 1.77.0: сеть аккаунта — для проверки сделок; 28.12: в Торгане ли человек
});
const { route } = api;

const now = () => Date.now();
function requireUser(ctx) {
  if (!ctx.user) throw new HttpError(401, 'Нужно войти в аккаунт');
  if (ctx.user.is_blocked) throw new HttpError(403, 'Аккаунт заблокирован. Напишите в поддержку.');
  if (ctx.user.deactivated_at) { const e = new HttpError(403, 'Профиль удалён — восстановите его, чтобы продолжить'); e.extra = { deactivated: true }; throw e; }
  return ctx.user;
}
// Модерация: с 1.18 — ещё и подтверждённое устройство (lib/ops.js: код из письма, помним 30 дней).
function requireAdmin(ctx) {
  if (ops) return ops.requireAdmin(ctx);
  const u = requireUser(ctx);
  if (!u.is_admin) throw new HttpError(403, 'Нет доступа');
  return u;
}

const h = { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now, norm, taxonomy, OWNER_EMAIL, redirect: api.redirect, file: api.file, same: api.same, PUBLIC_URL: BASE_URL };
const mod = (name, deps = {}) => require(`./lib/${name}`)({ route, db, h, ...deps });

h.guest = require('./lib/guest')({ secureCookies: SECURE_COOKIES }); // 28.12: человек без аккаунта — метка браузера
h.metro = require('./lib/metro')({ dataDir: DATA_DIR }); // станции метро (справочник hh.ru)
h.place = require('./lib/place')({ metro: h.metro, HttpError: h.HttpError }); // место объявления на карте
// Видео перекодируется ffmpeg из системы (lib/transcode.js); FFMPEG_PATH=off — не перекодировать.
h.video = mod('video', { dir: UPLOAD_DIR, ffmpeg: process.env.FFMPEG_PATH, ffprobe: process.env.FFPROBE_PATH, timeout: Number(process.env.VIDEO_TIMEOUT_MS) || undefined, retryMs: Number(process.env.VIDEO_RETRY_MS) || undefined });
h.attach = mod('attach', { dir: UPLOAD_DIR, video: h.video });
const uploads = mod('uploads', { dir: UPLOAD_DIR });
Object.assign(h, { photoUrl: uploads.photoUrl, setAvatar: uploads.setAvatar });
const cards = mod('cards');
Object.assign(h, { cardFromRow: cards.cardFromRow, attrsOf: cards.attrsOf });
const listings = mod('listings', { cards, uploads, ttl: LISTING_TTL });
Object.assign(h, { loadListing: listings.loadListing, publishListing: listings.publishListing, renewable: listings.renewable, marketEstimate: listings.marketEstimate, attachPhotos: listings.attachPhotos });
const chat = mod('chat');
Object.assign(h, { replyStats: chat.replyStats, unreadCount: chat.unreadCount, chatPhoto: chat.chatPhoto, loadConversation: chat.loadConversation });

h.autoChecks = require('./lib/checks')({ db, marketEstimate: listings.marketEstimate });
h.goodPrice = require('./lib/goodprice')({ db }); // 1.48.0: «Хорошая цена»
// Push — только в приложение Торгана для iPhone (Apple APNs). 1.60.0: push в браузер (web-push) убраны.
h.pushBody = mod('push-body', { baseUrl: BASE_URL }); // настоящий текст push — по одноразовому ключу
h.apns = mod('apns', { testUrl: process.env.APNS_TEST_URL || '', baseUrl: BASE_URL });
db.exec("DROP TABLE IF EXISTS push_subs; DELETE FROM settings WHERE key = 'vapid';"); // подписки браузеров и их ключ больше не нужны
h.alerts = mod('alerts', { mailer, apns: h.apns, categories: CATEGORIES });
// 1.104.0: число на значке приложения — одно для push и для /api/me: непрочитанные чаты и ответы поддержки, колокольчик,
// у модератора ещё «Ждут решения». Раньше push модератору приходил с 0 и стирал число, а поддержка в него не попадала.
h.badgeOf = (uid) => {
  const u = db.prepare('SELECT is_admin FROM users WHERE id = ?').get(uid);
  return chat.unreadCount(uid) + h.support.unreadFor(uid) + h.alerts.unreadNotices(uid) + (u && u.is_admin && h.inboxCount ? h.inboxCount() : 0);
};
h.apns.setBadge(h.badgeOf);
const { logEvent, audit, setBlocked, inboxCount } = mod('moderation', { mailer }); // очередь, проверка, жалобы, история
Object.assign(h, { logEvent, audit, setBlocked, inboxCount }); // журнал модерации и блокировка нужны и отзывам, и поддержке, и чатам
h.support = mod('support', { mailer });
h.stats = mod('stats');
h.serviceDocs = mod('service-docs', { dataDir: DATA_DIR }); // 1.144.0: документы на услуги, где нужна лицензия
h.serviceDocs.run();
mod('reason-texts');
h.trust = mod('trust', { mailer, dataDir: DATA_DIR }); // «Телефон подтверждён», проверенный бизнес
h.sellerStatus = mod('seller-status', { mailer, npdUrl: process.env.NPD_URL || undefined, gap: Number(process.env.NPD_GAP_MS) || undefined, retry: Number(process.env.NPD_RETRY_MS) || undefined }); // 1.146.0: частное лицо, самозанятый, ИП, компания
h.sellerStatus.run(Number(process.env.NPD_TICK_MS) || undefined);
h.companyVerify = mod('company-verify', { mailer }); // 1.109.0: почта на домене компании и домен
h.adminApi = mod('admin', { trust: h.trust }); // сводка, пользователи, журнал, письма модератору
h.sources = mod('sources'); // откуда пришли люди (1.38)
h.audience = mod('audience'); // посещаемость: сколько людей заходит за день
h.oauth = mod('oauth'); // вход через сервисы закрыт, остались прежние привязки к Apple
h.categoryIds = CATEGORY_IDS;
// Платные услуги: оплата через ЮKassa, тарифы «Магазин» и «Магазин Про», реклама в ленте, продвижение.
h.billing = mod('billing', { mailer, baseUrl: BASE_URL, testBase: process.env.YOOKASSA_TEST_BASE || '' });
h.business = mod('business', { billing: h.billing, mailer, stats: h.stats });
h.shopReview = mod('shop-review', { mailer }); // 1.108.0: витрина — после проверки модератором
h.shoptools = mod('shoptools', { business: h.business }); // 1.72.0: сотрудники и автоответ «Магазина Про»
h.promo = mod('promo', { billing: h.billing, business: h.business, stats: h.stats, mailer, searchSpec, specSql, categoryIds: CATEGORY_IDS });
h.boost = mod('boost', { billing: h.billing }); // XL-карточка, рамка, метки на фото (1.21.0)
h.sale = mod('sale'); // 1.95.0: скидки магазинов
h.blocks = mod('blocks'); // 1.48.0: чёрный список
require('./lib/gender').dropMedal(db); // 21.12: медали «Один из первых» больше нет — убрать её колонки
h.deals = mod('deals', { alerts: h.alerts }); // предложение цены, быстрые ответы, подписки
h.trades = mod('trades', { replyStats: chat.replyStats }); // 1.46.0: сделки в чате и жалобы по сделке
h.sales = mod('sales'); // 31.12: почему сняли объявление, «Продано на Торгане» и защита счётчика от накруток
h.presence = require('./lib/presence')({ db, now });
h.style = mod('style'); // 27.12: награды и коллекция оформления, стикеры
h.reviews = mod('reviews'); // 21.12: отзывы о продавце вместо уровней
h.safety = mod('safety'); // 1.75.0: защита переписки от мошенников и помощь поддержки в чате
h.news = mod('news'); // 1.112.0: «Что нового» — новости Торганы в колокольчике
h.drafts = mod('drafts'); // 23.12: черновик нового объявления на сервере — продолжить на другом устройстве
mod('near', { cards }); // 25.12: «Рядом» — по удалённости, круг 3–100 км
h.hints = mod('hints'); // 25.12: подсказки — черновик, ответ покупателю, отзыв, просмотры без сообщений
// Копия в облако (Selectel S3), письма владельцу о сбоях, вход в модерацию по коду с нового устройства.
ops = mod('ops', { mailer, codesOn, root: ROOT, dataDir: DATA_DIR, uploadDir: UPLOAD_DIR, ownerEmail: OWNER_EMAIL, publicUrl: PUBLIC_URL, secureCookies: SECURE_COOKIES,
  deviceCheck: process.env.ADMIN_DEVICE_CHECK !== '0' });
mod('admin-search'); // поиск на пульте модерации
mod('admin-tiles', { mailer, backedUpAt: ops.backedUpAt, dataDir: DATA_DIR }); // «живые плитки» пульта и настроек
const profile = mod('profile', { cards, secureCookies: SECURE_COOKIES });
h.badgesOf = profile.badgesOf;
h.signup = mod('signup', { mailer, remindAfter: Number(process.env.SIGNUP_REMIND_MS) || undefined, anyHour: process.env.SIGNUP_ANY_HOUR === '1' }); // 28.12: аккаунт — только после кода из письма
h.signIn = mod('sign-in', { mailer, codesOn, adminEmails: ADMIN_EMAILS, secureCookies: SECURE_COOKIES }); // «Вход и безопасность»: сеансы, смена почты
const entry = mod('session', { mailer, codesOn, publicUser: profile.publicUser, adminEmails: ADMIN_EMAILS, secureCookies: SECURE_COOKIES });
Object.assign(h, { mailOf: entry.mailOf, realMail: entry.realMail });
h.account = require('./lib/account')({ route, db, h: { ...h, secureCookies: SECURE_COOKIES }, removeListing: listings.removeListing, auth, mailer }); // удаление аккаунта (1.39, 1.142)
h.account.run(Number(process.env.ACCOUNT_TICK_MS) || undefined);
mod('demo', { listings, uploads, dir: path.join(ROOT, 'demo'), auto: SECURE_COOKIES }); // 1.67.0: примеры объявлений — добавить и удалить в Модерации
h.seo = require('./lib/seo')({ db, base: BASE_URL, getSetting: db.setting, statusOf: h.sellerStatus.publicOf });
// 1.58.0: IndexNow — Яндекс узнаёт о новых, изменённых и снятых объявлениях за минуты (lib/indexnow.js).
h.indexnow = require('./lib/indexnow')({ db, base: PUBLIC_URL, listingPath: h.seo.listingPath, endpoint: process.env.INDEXNOW_URL ?? 'https://yandex.com/indexnow', every: Number(process.env.INDEXNOW_EVERY) || 5 * 60 * 1000 });
mod('site', { mailer, codesOn, dataDir: DATA_DIR });
const { serveStatic } = require('./lib/static')({ db, headers: SECURITY_HEADERS, publicDir: PUBLIC_DIR, uploadDir: UPLOAD_DIR, seo: h.seo, indexnow: h.indexnow, apns: h.apns, video: h.video, attach: h.attach });

// ---------- сервер ----------

// 1.41.0: www.torgana.ru → torgana.ru одним адресом (301), чтобы не было дублей страниц.
const CANON_HOST = PUBLIC_URL ? new URL(PUBLIC_URL).host : '';

const server = http.createServer((req, res) => {
  let url; let pathname;
  // Битая кодировка в адресе (%E0%A4%A) раньше роняла весь процесс — теперь просто 400.
  try { url = new URL(req.url, 'http://localhost'); pathname = decodeURIComponent(url.pathname); } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Неверный адрес'); return;
  }
  const reqHost = req.headers['x-forwarded-host'] || req.headers.host || '';
  if (CANON_HOST && reqHost === `www.${CANON_HOST}` && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(301, { Location: `${PUBLIC_URL.replace(/\/$/, '')}${req.url}`, 'Cache-Control': 'public, max-age=86400' }); res.end(); return;
  }
  if (pathname.startsWith('/api/')) { api.handle(req, res, url, pathname); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  serveStatic(req, res, pathname, url.search);
});

// Раз в час: просроченные сессии и брошенные загрузки.
setInterval(() => {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  h.drafts.cleanup();
  uploads.cleanup();
  h.video.cleanup();
  h.attach.cleanup();
  h.audience.cleanup();
}, 60 * 60 * 1000).unref();
h.video.start(Number(process.env.VIDEO_TICK_MS) || undefined);
h.metro.start();
ops.start(Number(process.env.OPS_TICK_MS) || undefined);
mailer.start();
require('./lib/migrations')({ db, mailer, searchText: listings.searchText, autoChecks: h.autoChecks });
h.alerts.start({ tickMs: Number(process.env.DIGEST_TICK_MS) || undefined, minAge: process.env.DIGEST_MIN_AGE_MS ? Number(process.env.DIGEST_MIN_AGE_MS) : undefined, anyHour: process.env.DIGEST_ANY_HOUR === '1' });
h.signup.run(Number(process.env.SIGNUP_TICK_MS) || undefined);
h.hints.start({ tickMs: Number(process.env.HINT_TICK_MS) || undefined, anyHour: process.env.HINT_ANY_HOUR === '1' });
// Раз в минуту: запланированные публикуются, у кого прошло 30 дней — снимаются (lib/listings.js listingTick).
setInterval(() => { try { listings.listingTick(); } catch (e) { console.error('listings:', e.message); } }, Number(process.env.LISTING_TICK_MS) || 60 * 1000).unref();

// Страховка: необработанная ошибка в фоне пишется в журнал и владельцу, но не роняет сайт.
process.on('unhandledRejection', (e) => { console.error('unhandledRejection:', e); try { ops.onError(e instanceof Error ? e : new Error(String(e))); } catch { /* нет */ } });

server.listen(PORT, HOST, () => {
  console.log(`Торгана запущена: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (!ADMIN_EMAILS.length) console.log('Подсказка: задайте ADMIN_EMAIL в .env, чтобы получить доступ к модерации.');
});
