'use strict';

// Общие помощники для тестов: запуск сервера на временной базе и HTTP-клиент с cookie.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');

// Картинки 1×1 для проверки загрузки фото.
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const JPEG_HEAD = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]).toString('base64');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

// Запускает отдельный экземпляр сайта с пустой базой во временной папке.
async function startServer(extraEnv = {}, keepTmp = null) {
  const port = await freePort();
  const tmp = keepTmp || fs.mkdtempSync(path.join(os.tmpdir(), 'torgana-test-'));
  const env = {
    PATH: process.env.PATH,
    HOME: tmp,
    PORT: String(port),
    HOST: '127.0.0.1',
    PUBLIC_URL: '',
    ADMIN_EMAIL: 'admin@test.local',
    SUPPORT_EMAIL: 'support@test.local',
    DATA_DIR: path.join(tmp, 'data'),
    UPLOAD_DIR: path.join(tmp, 'uploads'),
    TRUST_PROXY: '0',
    METRO_SOURCE: path.join(ROOT, 'tests', 'fixtures', 'metro.json'), // справочник метро без сети
    INDEXNOW_URL: '', // IndexNow — только в tests/seo.test.js, на поддельный адрес
    ADMIN_DEVICE_CHECK: '0', // код для входа в модерацию проверяется в tests/ops.test.js
    // 1.77.0: правила зачёта сделки (48 часов объявлению, 2 часа от первого сообщения, одна сеть — все с 127.0.0.1)
    // проверяются в tests/rep-rules.test.js на боевых значениях; в остальных тестах сделка засчитывается сразу.
    REP_LISTING_AGE_H: '0', REP_WAIT_MIN: '0', REP_NET: '0',
    // 1.106.0: требования к объявлению (цена, описание, 2 фото) — в tests/quality.test.js, в остальных выключены.
    LISTING_RULES: '0',
    NPD_URL: 'off', // сервис налоговой — в tests/seller-status.test.js
    DOC_RULES: '0', // документы на услуги — в tests/service-docs.test.js
    // 1.109.0: подтверждение компании (почта на домене, домен) для галочки бренда — в tests/company.test.js.
    COMPANY_CHECK: '0', CV_WHOIS: '{}',
    // Перекодирование видео (ffmpeg) — в tests/video.test.js; в остальных тестах видео отдаётся как загружено.
    FFMPEG_PATH: 'off',
    ...extraEnv
  };
  // cwd — временная папка, чтобы не подхватить .env боевого сайта.
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'server.js')], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Сервер не запустился:\n${log}`);
    try { const r = await fetch(`${base}/api/config`); if (r.ok) break; } catch { /* ещё стартует */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) throw new Error(`Сервер не ответил за 10 секунд:\n${log}`);
  }
  return {
    base,
    tmp,
    log: () => log,
    async stop() {
      child.kill();
      await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
      fs.rmSync(tmp, { recursive: true, force: true });
    },
    // Перезапуск на той же базе — проверить, что делается при запуске (1.48.0).
    async restart() {
      child.kill();
      await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
      return startServer(extraEnv, tmp);
    }
  };
}

// Клиент, который хранит cookie, как браузер: по имени, пустое значение удаляет куку.
function client(base) {
  const jar = new Map();
  const header = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const take = (line) => {
    const [pair] = line.split(';');
    const i = pair.indexOf('=');
    const [k, v] = [pair.slice(0, i).trim(), pair.slice(i + 1).trim()];
    if (v) jar.set(k, v); else jar.delete(k);
  };
  async function req(method, url, body, headers = {}) {
    const cookie = header();
    const r = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual'
    });
    r.headers.getSetCookie().forEach(take);
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data, headers: r.headers };
  }
  return {
    base,
    req,
    get: (u, h) => req('GET', u, undefined, h),
    post: (u, b = {}, h) => req('POST', u, b, h),
    patch: (u, b = {}, h) => req('PATCH', u, b, h),
    put: (u, b = {}, h) => req('PUT', u, b, h),
    del: (u, h) => req('DELETE', u, undefined, h),
    get cookie() { return header(); },
    set cookie(v) { jar.clear(); String(v || '').split(';').filter((x) => x.includes('=')).forEach(take); }
  };
}

// Когда почта подключена, вход — только после кода из письма: передайте smtp (поддельный сервер), код возьмём из письма.
async function registerUser(base, { name, email, password = 'Password123', smtp = null }) {
  const c = client(base);
  const r = await c.post('/api/auth/register', { name, email, password, consent: true });
  if (r.status !== 200) throw new Error(`Регистрация ${email}: ${r.status} ${JSON.stringify(r.data)}`);
  if (r.data.needCode) {
    if (!smtp) throw new Error(`Регистрация ${email}: нужен код из письма — передайте smtp`);
    const m = await smtp.waitFor((x) => x.to === email && /код подтверждения/.test(x.subject));
    const v = await c.post('/api/auth/code', { email, code: codeOf(m) });
    if (v.status !== 200) throw new Error(`Код ${email}: ${v.status} ${JSON.stringify(v.data)}`);
    c.user = v.data.user;
    return c;
  }
  c.user = r.data.user;
  return c;
}
const codeOf = (m) => /^(\d{6}) — код/.exec(m.subject)[1];

// Поддельный SMTP-сервер: принимает письма как настоящий и складывает их в inbox (тема и HTML уже раскодированы).
async function startSmtp({ user = 'smtp-user', pass = 'smtp-pass' } = {}) {
  const inbox = [];
  const decodeWord = (s) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
  const part = (raw, type) => {
    const m = new RegExp(`Content-Type: ${type}; charset=utf-8\\r\\nContent-Transfer-Encoding: base64\\r\\n\\r\\n([\\s\\S]*?)--tg-`).exec(raw);
    return m ? Buffer.from(m[1].replace(/\s+/g, ''), 'base64').toString('utf8') : '';
  };
  const server = net.createServer((sock) => {
    let buf = '';
    let data = null;
    let mail = {};
    sock.write('220 fake smtp\r\n');
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      if (data !== null) {
        const end = buf.indexOf('\r\n.\r\n');
        if (end < 0) return;
        const raw = buf.slice(0, end).replace(/^\.\./gm, '.');
        buf = buf.slice(end + 5);
        data = null;
        const headers = raw.slice(0, raw.indexOf('\r\n\r\n'));
        const h = (k) => (new RegExp(`^${k}: (.*)$`, 'm').exec(headers) || [])[1] || '';
        inbox.push({ ...mail, subject: decodeWord(h('Subject')), from: decodeWord(h('From')), headers, html: part(raw, 'text/html'), text: part(raw, 'text/plain') });
        mail = {};
        sock.write('250 queued\r\n');
      }
      let nl;
      while (data === null && (nl = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const cmd = line.split(' ')[0].toUpperCase();
        if (cmd === 'EHLO') sock.write('250-fake\r\n250-AUTH PLAIN LOGIN\r\n250 OK\r\n');
        else if (cmd === 'AUTH') {
          const got = Buffer.from(line.split(' ')[2] || '', 'base64').toString('utf8');
          sock.write(got === `\0${user}\0${pass}` ? '235 ok\r\n' : '535 bad credentials\r\n');
        } else if (cmd === 'MAIL') { mail.mailFrom = line; sock.write('250 ok\r\n'); }
        else if (cmd === 'RCPT') { mail.to = /<([^>]+)>/.exec(line)[1]; sock.write('250 ok\r\n'); }
        else if (cmd === 'DATA') { data = ''; sock.write('354 go\r\n'); }
        else if (cmd === 'QUIT') { sock.end('221 bye\r\n'); }
        else sock.write('500 ?\r\n');
      }
    });
    sock.on('error', () => {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    port: server.address().port, user, pass, inbox,
    // Ждём письмо, подходящее под условие (очередь отправляет асинхронно).
    async waitFor(fn, ms = 5000) {
      for (let t = 0; t < ms; t += 50) {
        const m = inbox.find(fn);
        if (m) return m;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`Письмо не пришло. Есть: ${inbox.map((x) => `${x.to}: ${x.subject}`).join('; ') || 'ничего'}`);
    },
    close: () => new Promise((r) => server.close(r))
  };
}

// Все объявления публикуются после проверки: продавец создаёт, модератор одобряет. Возвращает id.
async function publish(seller, admin, body) {
  const r = await seller.post('/api/listings', body);
  if (r.status !== 200) throw new Error(`Объявление: ${r.status} ${JSON.stringify(r.data)}`);
  const ok = await admin.post(`/api/admin/listings/${r.data.id}/restore`);
  if (ok.status !== 200) throw new Error(`Одобрение: ${ok.status} ${JSON.stringify(ok.data)}`);
  return r.data.id;
}

// Поддельное хранилище S3: проверяет подпись AWS V4 так же, как настоящее, хранит файлы в памяти.
function fakeS3({ access = 'AKTEST', secret = 'secret-key', bucket = 'torgana-backup', region = 'ru-1' } = {}) {
  const store = new Map();
  const st = { fail: false, requests: 0 };
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const enc = (x) => encodeURIComponent(x).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const err = (res, status, code) => { res.writeHead(status, { 'content-type': 'application/xml' }); res.end(`<Error><Code>${code}</Code></Error>`); };
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c)).on('end', () => {
      st.requests += 1;
      const body = Buffer.concat(chunks);
      const u = new URL(req.url, 'http://x');
      const auth = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([a-f0-9]{64})$/.exec(req.headers.authorization || '');
      if (!auth || auth[1] !== access) return err(res, 403, 'InvalidAccessKeyId');
      const signed = auth[4].split(';');
      const payload = req.headers['x-amz-content-sha256'];
      if (payload !== crypto.createHash('sha256').update(body).digest('hex')) return err(res, 400, 'XAmzContentSHA256Mismatch');
      const qs = [...u.searchParams.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${enc(k)}=${enc(v)}`).join('&');
      const canonical = [req.method, u.pathname, qs, signed.map((h) => `${h}:${String(req.headers[h]).trim()}\n`).join(''), signed.join(';'), payload].join('\n');
      const scope = `${auth[2]}/${auth[3]}/s3/aws4_request`;
      const toSign = ['AWS4-HMAC-SHA256', req.headers['x-amz-date'], scope, crypto.createHash('sha256').update(canonical).digest('hex')].join('\n');
      const key = hmac(hmac(hmac(hmac(`AWS4${secret}`, auth[2]), auth[3]), 's3'), 'aws4_request');
      if (crypto.createHmac('sha256', key).update(toSign).digest('hex') !== auth[5] || auth[3] !== region) return err(res, 403, 'SignatureDoesNotMatch');
      if (st.fail) return err(res, 503, 'ServiceUnavailable');
      const parts = u.pathname.split('/').slice(1).map(decodeURIComponent);
      if (parts[0] !== bucket) return err(res, 404, 'NoSuchBucket');
      const k = parts.slice(1).join('/');
      if (req.method === 'PUT') { store.set(k, { body, at: new Date() }); res.writeHead(200, { etag: '"x"' }); return res.end(); }
      if (req.method === 'DELETE') { store.delete(k); res.writeHead(204); return res.end(); }
      if (req.method === 'GET' && !k) {
        const prefix = u.searchParams.get('prefix') || '';
        const items = [...store.entries()].filter(([x]) => x.startsWith(prefix));
        res.writeHead(200, { 'content-type': 'application/xml' });
        return res.end(`<ListBucketResult><IsTruncated>false</IsTruncated>${items.map(([x, v]) => `<Contents><Key>${x}</Key><Size>${v.body.length}</Size><LastModified>${v.at.toISOString()}</LastModified></Contents>`).join('')}</ListBucketResult>`);
      }
      const o = store.get(k);
      if (!o) return err(res, 404, 'NoSuchKey');
      res.writeHead(200, { 'content-length': o.body.length });
      return res.end(req.method === 'HEAD' ? undefined : o.body);
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, store, st, endpoint: `http://127.0.0.1:${srv.address().port}`, access, secret, bucket })));
}

// Apple «понарошку» (1.60.0, вместо push в браузер): поддельный сервер APNs (HTTP/2) — что ушло на какой iPhone.
// connect(admin) вставляет ключ Apple в модерации, phone(user, n) — iPhone с приложением у человека,
// GONE — адрес устройства, на который Apple отвечает «приложение удалено» (410).
// 1.154.0: в самом push — общая фраза (general), настоящий текст телефон забирает у сайта по full, как сборка 222.
async function fakeApns() {
  const http2 = require('node:http2');
  let base = '';
  const GONE = 'f'.repeat(64);
  const got = [];
  const srv = http2.createServer();
  srv.on('stream', (stream, headers) => {
    let body = '';
    stream.on('data', (d) => { body += d; });
    stream.on('end', async () => {
      const token = headers[':path'].split('/').pop();
      let b = {}; try { b = JSON.parse(body); } catch { /* пусто */ }
      const general = (b.aps && b.aps.alert) || {};
      const f = await fetch(base + new URL(b.full).pathname).then((r) => r.json()).catch(() => ({}));
      got.push({ token, headers, general, raw: body, title: f.title, body: f.body, sender: f.sender, image: f.image, url: b.url, tag: b.aps && b.aps['thread-id'] });
      stream.respond({ ':status': token === GONE ? 410 : 200 });
      stream.end(token === GONE ? JSON.stringify({ reason: 'Unregistered' }) : '');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const key = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const token = (n) => crypto.createHash('sha256').update(String(n)).digest('hex');
  return {
    url: `http://127.0.0.1:${srv.address().port}`, got, GONE, token,
    connect: (admin) => { base = admin.base; return admin.put('/api/admin/apns', { teamId: 'ABCDE12345', keyId: 'KEY1234567', key }); },
    phone: (user, n) => user.post('/api/push/apns', { token: token(n), env: 'production' }),
    to: (n) => got.filter((m) => m.token === token(n)),
    close: () => srv.close()
  };
}

// База работающего тестового сервера. Сервер сам пишет в неё (очередь писем, счётчики) — ждём его, а не падаем с «database is locked».
function dbOf(srv) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); db.exec('PRAGMA busy_timeout = 5000');
  return db;
}

// Телефон подтверждён — напрямую в базе тестового сервера (настоящее подтверждение идёт через звонок или СМС).
function phoneVerified(srv, user) {
  const db = dbOf(srv);
  db.prepare('UPDATE users SET phone_verified = 1 WHERE id = ?').run(user.user.id);
  db.close();
}

// 1.79.0: аккаунту больше недели — без предела «10 новых диалогов в сутки» для новичков (lib/safety.js).
function weekOld(srv, user) {
  const db = dbOf(srv);
  db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(Date.now() - 8 * 24 * 3600 * 1000, user.user.id);
  db.close();
}

module.exports = { dbOf, phoneVerified, weekOld, fakeApns, ROOT, PNG_1PX, JPEG_HEAD, startServer, startSmtp, client, registerUser, publish, codeOf, fakeS3 };
