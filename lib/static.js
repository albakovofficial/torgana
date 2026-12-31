'use strict';
// Всё, что не /api/: файлы сайта с версией в адресе, фото и видео из uploads (видео — частями), страницы приложения
// со снимком для поисковиков, карта в отдельной рамке, sitemap, robots, фид, Universal Links.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { sendFile, missing } = require('./send-file');

module.exports = function staticFiles({ db, headers: SECURITY_HEADERS, publicDir: PUBLIC_DIR, uploadDir: UPLOAD_DIR, seo, indexnow, apns, android, video, attach }) {

  const MIME = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
    '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
    '.woff2': 'font/woff2'
  };


  // Карта Яндекса живёт в отдельной странице-рамке со своей политикой безопасности:
  // основной сайт не пускает чужие скрипты, а скрипты карт работают только внутри рамки.
  // Рамка открывается в песочнице (без доступа к сайту, cookie и входу); точки получает сообщением от страницы поиска.
  const MAP_FRAME = fs.readFileSync(path.join(__dirname, 'map-frame.html'), 'utf8');
  function serveMapFrame(res) {
    const key = (db.setting('seo') || {}).mapsKey || '';
    const nonce = crypto.randomBytes(16).toString('base64');
    const Y = 'https://*.yandex.ru https://*.yandex.net https://yandex.ru https://yastatic.net https://*.yastatic.net';
    res.writeHead(key ? 200 : 404, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}' 'unsafe-eval' ${Y}; style-src 'unsafe-inline' blob: ${Y}; img-src 'self' data: blob: ${Y}; connect-src ${Y}; frame-src ${Y}; font-src ${Y}; worker-src blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`
    });
    if (!key) { res.end('Карта не подключена'); return; }
    res.end(MAP_FRAME.replace(/__NONCE__/g, nonce).replace('__KEY__', encodeURIComponent(key)));
  }

  // 1.41.0: ETag — браузер переспрашивает файл (иконки, манифест, sw.js) и получает 304 без повторной загрузки.
  const etagOf = (st) => `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  function serveFile(res, filePath, cache, req = null) {
    sendFile(res, filePath, (st) => {
      const etag = `W/${etagOf(st)}`;
      if (req && req.headers['if-none-match'] === etag) return { status: 304, headers: { ETag: etag, 'Cache-Control': cache }, body: false };
      return {
        headers: { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache, ETag: etag, ...SECURITY_HEADERS },
        body: !(req && req.method === 'HEAD')
      };
    });
  }

  // Видео отдаём частями (Range): браузер сразу начинает показ и может перематывать.
  // HLS (видео объявлений после перекодирования, lib/video.js): плейлисты, заголовки и куски качеств, кадр-обложка.
  const HLS_TYPES = { '.m3u8': 'application/vnd.apple.mpegurl', '.mp4': 'video/mp4', '.m4s': 'video/mp4', '.jpg': 'image/jpeg' };
  function serveVideo(req, res, filePath, type = 'video/mp4') {
    sendFile(res, filePath, (st) => {
      const etag = etagOf(st); const body = req.method !== 'HEAD';
      const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable', ETag: etag, ...SECURITY_HEADERS };
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      const other = req.headers['if-range'] && req.headers['if-range'] !== etag; // у человека начало прежнего файла, а его уже заменили — отдаём новый целиком
      if (!m || (m[1] === '' && m[2] === '') || other) return { headers: { ...base, 'Content-Length': st.size }, body };
      const start = m[1] === '' ? Math.max(0, st.size - Number(m[2])) : Number(m[1]);
      const end = m[1] !== '' && m[2] !== '' ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) return { status: 416, headers: { ...base, 'Content-Range': `bytes */${st.size}` }, body: false };
      return { status: 206, headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 }, start, end, body };
    });
  }

  // Интерфейс — ES-модули без сборщика (public/assets/js, вход — main.js). Версия — хеш стилей и всех модулей:
  // попадает в адреса в index.html (?v=…) и в адреса подключаемых модулей, поэтому после обновления браузер
  // сразу берёт свежие файлы, а до следующего обновления держит их в кеше.
  const JS_DIR = path.join(PUBLIC_DIR, 'assets/js');
  const sources = fs.readdirSync(JS_DIR).filter((f) => f.endsWith('.js')).sort().map((f) => [f, fs.readFileSync(path.join(JS_DIR, f), 'utf8')]);
  // Стили лежат частями (public/assets/css), а браузеру уходят одним файлом /assets/app.css — по порядку номеров: он важен.
  const CSS_DIR = path.join(PUBLIC_DIR, 'assets/css');
  const CSS = Buffer.concat(fs.readdirSync(CSS_DIR).filter((f) => f.endsWith('.css')).sort().map((f) => fs.readFileSync(path.join(CSS_DIR, f))));
  const THEME = fs.readFileSync(path.join(PUBLIC_DIR, 'assets/theme.js'));
  const hash = crypto.createHash('sha1').update(CSS).update(THEME);
  for (const [, code] of sources) hash.update(code);
  const ASSET_VERSION = hash.digest('hex').slice(0, 10);
  // Оболочка сайта — из памяти: пока ставится обновление, работающая версия не отдаст новый файл под старым номером.
  const SHELL = new Map([['/assets/app.css', { type: MIME['.css'], body: CSS }], ['/assets/theme.js', { type: MIME['.js'], body: THEME }]]);
  for (const [f, code] of sources) SHELL.set(`/assets/js/${f}`, { type: MIME['.js'], body: Buffer.from(code.replace(/(\b(?:from|import)\s*\(?\s*)'(\.\/[\w-]+\.js)'/g, `$1'$2?v=${ASSET_VERSION}'`)) });
  const INDEX_HTML = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8')
    .replace(/(\/assets\/(?:app\.css|theme\.js|js\/main\.js))"/g, `$1?v=${ASSET_VERSION}"`);
  // Все модули, нужные при входе, — сразу, а не по цепочке «модуль → его модули» (четыре похода на сервер).
  // Только по HTTP/2: там всё идёт одним соединением, а по HTTP/1.1 браузер открыл бы их десятки (замер 27.12: 20 → 61).
  // Признак HTTP/2 — заголовок Priority: браузеры шлют его только там. Модули по требованию — import('./admin.js') — не сюда.
  const texts = new Map(sources); const needed = new Set();
  (function walk(f) { if (needed.has(f) || !texts.has(f)) return; needed.add(f); for (const m of texts.get(f).matchAll(/\b(?:from|import)\s*'\.\/([\w-]+\.js)'/g)) walk(m[1]); })('main.js');
  const INDEX_H2 = INDEX_HTML.replace('<script type="module"', `${[...needed].filter((f) => f !== 'main.js').map((f) => `<link rel="modulepreload" href="/assets/js/${f}?v=${ASSET_VERSION}">`).join('\n')}\n<script type="module"`);
  // Стили и модули — заранее сжатые (brotli, легче gzip): сжимаем при первом запросе, по одному и в фоне;
  // пока не готово, отдаём как есть — их сжимает nginx.
  const packed = new Map(); let packing = Promise.resolve();
  function pack(req, name, body) {
    if (!/\bbr\b/.test(req.headers['accept-encoding'] || '')) return null;
    if (!packed.has(name)) {
      packed.set(name, null);
      const params = { [zlib.constants.BROTLI_PARAM_QUALITY]: 10, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length };
      packing = packing.then(() => new Promise((ok) => { zlib.brotliCompress(body, { params }, (e, z) => { if (!e) packed.set(name, z); ok(); }); }));
    }
    return packed.get(name);
  }
  function serveShell(req, res, name, search) {
    const f = SHELL.get(name);
    if (!f) { missing(res); return; }
    const etag = `"${ASSET_VERSION}"`;
    const cache = search === `?v=${ASSET_VERSION}` ? 'public, max-age=31536000, immutable' : 'no-cache';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': cache, Vary: 'Accept-Encoding' }); res.end(); return; }
    const z = pack(req, name, f.body); const body = z || f.body;
    res.writeHead(200, { 'Content-Type': f.type, ...(z ? { 'Content-Encoding': 'br' } : {}), 'Content-Length': body.length, 'Cache-Control': cache, ETag: etag, Vary: 'Accept-Encoding', ...SECURITY_HEADERS });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  // Страница приложения: заголовок, описание, карточка для мессенджеров и снимок содержимого для поисковиков (lib/seo.js).
  function serveIndex(req, res, pathname, search = '') {
    const index = req.headers.priority ? INDEX_H2 : INDEX_HTML;
    let page;
    try { page = seo.inject(index, pathname); } catch (e) { console.error('seo:', e.message); page = { status: 200, html: index }; }
    if (page.location) { res.writeHead(301, { Location: page.location + (search || ''), 'Cache-Control': 'public, max-age=3600' }); res.end(); return; }
    const body = Buffer.from(page.html);
    res.writeHead(page.status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      ...SECURITY_HEADERS
    });
    res.end(body);
  }
  function serveText(res, type, text) {
    const body = Buffer.from(text);
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'public, max-age=1800', ...SECURITY_HEADERS });
    res.end(body);
  }

  function serveStatic(req, res, pathname, search) {
    if (pathname.startsWith('/uploads/')) {
      const name = pathname.slice('/uploads/'.length);
      // Исходник видео объявления после перекодирования не отдаём: смотреть — только HLS, целиком не скачать.
      if (video.NAME_RE.test(name)) { if (video.served(name)) serveVideo(req, res, path.join(UPLOAD_DIR, name)); else missing(res); return; }
      // Папка у каждого перекодирования своя (случайное имя), поэтому всё в ней кешируется навсегда.
      if (video.HLS_RE.test(name)) { serveVideo(req, res, path.join(UPLOAD_DIR, name), HLS_TYPES[path.extname(name)]); return; }
      if (attach.NAME_RE.test(name)) { attach.serve(req, res, name, SECURITY_HEADERS); return; }
      if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name)) { res.writeHead(404); res.end(); return; }
      serveFile(res, path.join(UPLOAD_DIR, name), 'public, max-age=31536000, immutable', req);
      return;
    }
    if (pathname.startsWith('/assets/js/') || SHELL.has(pathname)) { serveShell(req, res, pathname, search); return; }
    if (pathname !== '/' && pathname !== '/index.html' && !pathname.includes('..')) {
      const filePath = path.join(PUBLIC_DIR, pathname);
      if (filePath.startsWith(PUBLIC_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const versioned = search === `?v=${ASSET_VERSION}`;
        const cache = versioned ? 'public, max-age=31536000, immutable'
          : pathname.startsWith('/assets/fonts/') ? 'public, max-age=2592000' : 'no-cache';
        serveFile(res, filePath, cache, req);
        return;
      }
    }
    if (pathname === '/map-frame') { serveMapFrame(res); return; }
    if (pathname === '/sitemap.xml') { serveText(res, 'application/xml; charset=utf-8', seo.sitemap()); return; }
    if (pathname === '/robots.txt') { serveText(res, 'text/plain; charset=utf-8', seo.robots()); return; }
    // 1.58.0: фид для Яндекс Товаров и ключ IndexNow. 1.93.2: /favicon.ico — настоящий файл ICO со знаком (16–64 px,
    // public/favicon.ico), а не переадресация на PNG: поисковики держали в выдаче старый значок.
    if (pathname === '/feeds/yandex.yml') { serveText(res, 'application/xml; charset=utf-8', seo.feed()); return; }
    if (pathname === `/${indexnow.key}.txt`) { serveText(res, 'text/plain; charset=utf-8', indexnow.key); return; }
    // 1.56.0: Universal Links — ссылки torgana.ru открываются в приложении. Team ID — из ключа Apple в модерации.
    if (pathname === '/.well-known/apple-app-site-association' || pathname === '/apple-app-site-association') {
      const team = apns.teamId();
      if (!team) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Приложение ещё не подключено'); return; }
      const app = `${team}.${apns.topic()}`;
      serveText(res, 'application/json', JSON.stringify({ applinks: { details: [{ appIDs: [app], components: [{ '/': '/api/*', exclude: true }, { '/': '/.well-known/*', exclude: true }, { '/': '/uploads/*', exclude: true }, { '/': '*' }] }] }, webcredentials: { apps: [app] } }));
      return;
    }
    // 1.157.0: App Links — то же для приложения на Android. Отпечатки ключа подписи — из «Приложение Android» в модерации.
    if (pathname === '/.well-known/assetlinks.json') {
      const prints = android.prints();
      if (!prints.length) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Приложение ещё не подключено'); return; }
      serveText(res, 'application/json', JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: android.pkg, sha256_cert_fingerprints: prints } }]));
      return;
    }
    // Все остальные пути — страницы приложения.
    serveIndex(req, res, pathname, search);
  }

  return { serveStatic };
};
