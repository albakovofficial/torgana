'use strict';

// Видео в объявлении: одно, до 60 секунд, MP4 или MOV, до 100 МБ. Длиннее — с обрезкой (1.151.0): сайт присылает файл до 300 МБ и до
// 10 минут вместе с выбранным куском, сервер первым делом вырезает его на место исходника. Приложение режет само, на iPhone.
// Загружается частями по 8 МБ (каждая часть — отдельный запрос, укладывается в лимит nginx 12 МБ
// и переживает плохую связь: при обрыве браузер продолжает с принятого места).
// Файл лежит в той же папке, что и фото (uploads), — попадает в ежедневную копию.
// После загрузки видео перекодируется (lib/transcode.js, нужен ffmpeg на сервере):
//  - видео объявления — в HLS (uploads/hls/<случайное имя>/): несколько качеств кусками, играет везде, целого файла
//    для скачивания нет; исходник остаётся на диске (для копий и повторной обработки), но по адресу больше не отдаётся;
//  - видео переписки — в обычный MP4 (H.264, до 720p) на месте исходного файла: адрес тот же, старое приложение не ломается.
// Без ffmpeg всё работает как раньше: файл отдаётся как загружен (состояние raw). Появился ffmpeg — готовые видео
// сами встают в очередь (при запуске и раз в несколько минут).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { photoUrl } = require('./util');

const MAX_SIZE = 100 * 1024 * 1024;
const MAX_SECONDS = 60;
const RAW_SIZE = 300 * 1024 * 1024; // с обрезкой
const RAW_SECONDS = 600;
const CHUNK = 8 * 1024 * 1024;
const NAME_RE = /^[a-f0-9]{32}\.(mp4|mov)$/;
// Что отдаётся из папки HLS: общий плейлист, плейлисты качеств, заголовки и куски, кадр-обложка. Больше ничего.
const HLS_RE = /^hls\/([a-f0-9]{32})\/(master\.m3u8|\d{2,4}\.m3u8|\d{2,4}_init\.mp4|\d{2,4}_\d{3}\.m4s|poster\.jpg)$/;
const MAX_TRIES = 3;

// Длительность из заголовка MP4/MOV (moov → mvhd). null — если заголовок не найден.
function readBoxes(fd, start, end, visit) {
  const head = Buffer.alloc(16);
  let pos = start;
  while (pos + 8 <= end) {
    fs.readSync(fd, head, 0, 16, pos);
    let size = head.readUInt32BE(0);
    const type = head.toString('latin1', 4, 8);
    let hdr = 8;
    if (size === 1) { size = Number(head.readBigUInt64BE(8)); hdr = 16; } else if (size === 0) size = end - pos;
    if (size < hdr) return;
    if (visit(type, pos + hdr, pos + size) === false) return;
    pos += size;
  }
}
function probe(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const st = fs.fstatSync(fd);
    const first = Buffer.alloc(12);
    fs.readSync(fd, first, 0, 12, 0);
    if (first.toString('latin1', 4, 8) !== 'ftyp') return { ok: false };
    const brand = first.toString('latin1', 8, 12);
    let duration = null;
    readBoxes(fd, 0, st.size, (type, from, to) => {
      if (type !== 'moov') return true;
      readBoxes(fd, from, to, (t, f) => {
        if (t !== 'mvhd') return true;
        const b = Buffer.alloc(32);
        fs.readSync(fd, b, 0, 32, f);
        if (b[0] === 1) duration = Number(b.readBigUInt64BE(24)) / b.readUInt32BE(20);
        else duration = b.readUInt32BE(16) / b.readUInt32BE(12);
        return false;
      });
      return false;
    });
    return { ok: true, brand, duration: Number.isFinite(duration) ? duration : null };
  } finally { fs.closeSync(fd); }
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(Object.assign(new Error('Слишком большая часть файла'), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

module.exports = function videos({ route, db, h, dir, ffmpeg, ffprobe, timeout, retryMs = 60 * 1000 }) {
  const { HttpError, requireUser, readJson, rateLimit, now } = h;
  const tc = require('./transcode')({ ffmpeg: ffmpeg || 'ffmpeg', ffprobe: ffprobe || 'ffprobe', ...(timeout ? { timeout } : {}) });
  const HLS_DIR = path.join(dir, 'hls');
  const row = db.prepare('SELECT * FROM videos WHERE file = ?');
  const isHls = (v) => !!(v && v.kind === 'hls' && v.state === 'ready' && v.hls);
  const hlsUrl = (v, name) => `/uploads/hls/${v.hls}/${name}`;
  const rmHls = (id) => { if (/^[a-f0-9]{32}$/.test(id || '')) fs.rm(path.join(HLS_DIR, id), { recursive: true, force: true }, () => {}); };

  // ---------- что отдаём наружу ----------
  // Состояние видео объявления: ready — есть HLS; processing — перекодируется; failed — не получилось;
  // raw — файл как загружен (нет ffmpeg или видео ждёт очереди после его появления).
  const stateOf = (v) => (isHls(v) ? 'ready' : v && v.kind === 'hls' && (v.state === 'processing' || v.state === 'failed') ? v.state : 'raw');
  // Адрес для показа: общий плейлист HLS; пока его нет — исходный файл (raw) или ничего (processing, failed).
  function play(file) {
    if (!file) return null;
    const v = row.get(file);
    const st = stateOf(v);
    return st === 'ready' ? hlsUrl(v, 'master.m3u8') : st === 'raw' ? photoUrl(file) : null;
  }
  function info(file) {
    if (!file) return null;
    const v = row.get(file) || {};
    const state = stateOf(v);
    let qualities = [];
    if (state === 'ready') { try { qualities = JSON.parse(v.ladder).map((q) => ({ height: q.height, url: hlsUrl(v, `${q.height}.m3u8`), bitrate: q.bitrate })); } catch { /* нет списка — плеер возьмёт качества из плейлиста */ } }
    return { state, duration: v.duration ? Math.round(v.duration * 10) / 10 : null, width: v.width || null, height: v.height || null,
      poster: state === 'ready' && v.poster ? hlsUrl(v, 'poster.jpg') : null, qualities };
  }
  // Исходный файл по /uploads/<файл> отдаём, пока нет HLS: после перекодирования видео объявления целиком не скачать.
  // Пока кусок не вырезан, файл не отдаём никому: в нём и то, что человек убрал.
  const served = (file) => { const v = row.get(file); return !isHls(v) && !(v && v.cut_to !== null); };

  // ---------- очередь перекодирования: по одному видео за раз ----------
  const queue = [];
  let current = null;
  const queued = (file) => (current && current.file === file && !current.cancelled) || queue.some((q) => q.file === file);
  function enqueue(file, kind) {
    if (queued(file)) return;
    queue.push({ file, kind });
    setImmediate(pump);
  }
  // Убрать из очереди; если уже идёт — остановить.
  function drop(file) {
    const i = queue.findIndex((q) => q.file === file);
    if (i >= 0) queue.splice(i, 1);
    if (current && current.file === file) { current.cancelled = true; tc.cancel(); }
  }
  async function pump() {
    if (current || !queue.length) return;
    if (!tc.caps().ok) { queue.length = 0; return; }
    const job = queue.shift();
    current = job;
    try { await work(job); } catch (e) { if (!job.cancelled) failed(job, e); } finally { current = null; if (queue.length) setImmediate(pump); }
  }
  async function work(job) {
    const v = row.get(job.file);
    if (!v || !v.ready) return;
    const src = path.join(dir, job.file);
    if (!fs.existsSync(src)) throw Object.assign(new Error('исходный файл не найден'), { final: true });
    const started = Date.now();
    const gone = () => job.cancelled || !row.get(job.file); // пока кодировали, видео убрали или отправили в переписку
    if (v.cut_to !== null) {
      const tmp = `${src}.tmp`;
      try {
        const r = await tc.cut(src, tmp, v.cut_from, v.cut_to, { simple: v.tries > 0 });
        if (gone()) { fs.rmSync(tmp, { force: true }); return; }
        fs.renameSync(tmp, src);
        db.prepare('UPDATE videos SET cut_from = NULL, cut_to = NULL, size = ?, duration = ? WHERE file = ?').run(r.bytes, r.duration, job.file);
        console.log(`video: ${job.file} обрезано до ${r.duration.toFixed(1)} с (${(v.size / 1048576).toFixed(1)} → ${(r.bytes / 1048576).toFixed(1)} МБ)`);
      } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    }
    if (job.kind === 'hls') {
      const id = crypto.randomBytes(16).toString('hex'); // каждый раз новая папка: куски можно кешировать навсегда
      const tmp = path.join(HLS_DIR, `${id}.tmp`);
      try {
        const r = await tc.hls(src, tmp, { simple: v.tries > 0 });
        if (gone()) { fs.rmSync(tmp, { recursive: true, force: true }); return; }
        fs.renameSync(tmp, path.join(HLS_DIR, id));
        db.prepare('UPDATE videos SET kind = \'hls\', state = \'ready\', hls = ?, tries = 0, width = ?, height = ?, duration = ?, ladder = ?, poster = ? WHERE file = ?')
          .run(id, r.width, r.height, r.duration, JSON.stringify(r.qualities.map((q) => ({ height: q.height, bitrate: q.bitrate }))), r.poster ? 1 : 0, job.file);
        rmHls(v.hls);
        console.log(`video: ${job.file} → HLS ${r.qualities.map((q) => `${q.height}p`).join(', ')} за ${Math.round((Date.now() - started) / 1000)} с (${(v.size / 1048576).toFixed(1)} → ${(r.bytes / 1048576).toFixed(1)} МБ)`);
      } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
      return;
    }
    const tmp = `${src}.tmp`;
    try {
      const r = await tc.mp4(src, tmp, { simple: v.tries > 0 });
      if (gone()) { fs.rmSync(tmp, { force: true }); return; }
      fs.renameSync(tmp, src); // тот же адрес, новый файл
      db.prepare('UPDATE videos SET kind = \'mp4\', state = \'ready\', tries = 0, size = ?, width = ?, height = ?, duration = ? WHERE file = ?').run(r.bytes, r.width, r.height, r.duration, job.file);
      console.log(`video: ${job.file} → MP4 ${r.width}×${r.height} за ${Math.round((Date.now() - started) / 1000)} с (${(v.size / 1048576).toFixed(1)} → ${(r.bytes / 1048576).toFixed(1)} МБ)`);
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  }
  // Не получилось: до трёх попыток (вторая и третья — без обработки HDR). Новое видео объявления после них — failed;
  // то, что раньше отдавалось как есть, так и отдаётся.
  function failed(job, e) {
    if (e.code === 'ENOENT') { tc.detect().then(announce, () => {}); return; } // ffmpeg пропал с сервера
    const v = row.get(job.file);
    if (!v) return;
    const tries = e.final ? MAX_TRIES : v.tries + 1;
    const giveUp = tries >= MAX_TRIES;
    db.prepare('UPDATE videos SET tries = ?, state = ? WHERE file = ?').run(tries, giveUp && v.state === 'processing' ? 'failed' : v.state, job.file);
    console.error(`video: ${job.file} не перекодировано (попытка ${Math.min(tries, MAX_TRIES)} из ${MAX_TRIES}): ${e.message}`);
    if (!giveUp) setTimeout(() => { const x = row.get(job.file); if (x && x.state !== 'ready' && x.tries < MAX_TRIES) enqueue(job.file, x.kind === 'mp4' ? 'mp4' : 'hls'); }, retryMs * tries).unref();
  }

  // Пропала папка HLS (сервер восстановили из облачной копии — там только исходники): снова отдаём исходный файл,
  // а перекодирование встанет в очередь как для видео, загруженного без ffmpeg. Нет и исходника — failed.
  function heal() {
    for (const v of db.prepare('SELECT file, hls FROM videos WHERE kind = \'hls\' AND state = \'ready\'').all()) {
      if (fs.existsSync(path.join(HLS_DIR, v.hls, 'master.m3u8'))) continue;
      const src = fs.existsSync(path.join(dir, v.file));
      db.prepare('UPDATE videos SET kind = ?, state = ?, hls = \'\', ladder = \'\', poster = 0, tries = 0 WHERE file = ?').run(src ? '' : 'hls', src ? '' : 'failed', v.file);
      console.warn(`video: ${v.file} — папка HLS не найдена, ${src ? 'перекодируем заново' : 'исходника тоже нет'}`);
    }
  }
  // Всё, что ждёт обработки: недоделанное (сайт перезапускали) и видео объявлений и переписки, загруженные без ffmpeg.
  function backfill() {
    heal();
    if (!tc.caps().ok) return;
    for (const v of db.prepare('SELECT file FROM videos WHERE ready = 1 AND kind = \'hls\' AND state = \'processing\' AND tries < ?').all(MAX_TRIES)) enqueue(v.file, 'hls');
    for (const v of db.prepare('SELECT file FROM videos v WHERE ready = 1 AND state = \'\' AND kind != \'mp4\' AND tries < ? AND EXISTS (SELECT 1 FROM listings l WHERE l.video = v.file)').all(MAX_TRIES)) enqueue(v.file, 'hls');
    for (const v of db.prepare(`SELECT file FROM videos v WHERE ready = 1 AND state = '' AND tries < ? AND (kind = 'mp4'
      OR EXISTS (SELECT 1 FROM messages m WHERE m.video = v.file) OR EXISTS (SELECT 1 FROM support_messages m WHERE m.video = v.file))`).all(MAX_TRIES)) enqueue(v.file, 'mp4');
  }
  let announced = null;
  function announce() {
    const c = tc.caps();
    if (announced === c.ok) return;
    announced = c.ok;
    if (c.ok) console.log(`video: ffmpeg ${c.version} — перекодирование видео включено`);
    else console.warn(`video: ${c.reason} — видео отдаются как загружены, без перекодирования. Установите на сервере: sudo apt install -y ffmpeg`);
  }
  async function tick() {
    try {
      if (!tc.caps().ok) { await tc.detect(); announce(); }
      backfill();
    } catch (e) { console.error('video:', e.message); }
  }
  // Запуск: убрать недописанное с прошлого раза и папки HLS, на которые никто не ссылается; дальше — проверка раз в несколько минут.
  async function start(tickMs = 5 * 60 * 1000) {
    try {
      heal();
      const known = new Set(db.prepare('SELECT hls FROM videos WHERE hls != \'\'').all().map((r) => r.hls));
      if (fs.existsSync(HLS_DIR)) for (const d of fs.readdirSync(HLS_DIR)) if (!known.has(d)) fs.rmSync(path.join(HLS_DIR, d), { recursive: true, force: true });
      for (const f of fs.readdirSync(dir)) if (/^[a-f0-9]{32}\.(mp4|mov)\.tmp$/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
    } catch (e) { console.error('video:', e.message); }
    setInterval(tick, tickMs).unref();
    await tick();
  }
  process.once('exit', () => tc.cancel());
  // Для страницы «Копии и безопасность»: есть ли ffmpeg и сколько видео ждёт.
  const status = () => {
    const c = tc.caps();
    return { ffmpeg: c.ok ? c.version : null, reason: c.ok ? '' : c.reason, queue: queue.length + (current ? 1 : 0),
      waiting: db.prepare('SELECT COUNT(*) AS n FROM videos v WHERE ready = 1 AND state = \'\' AND kind != \'mp4\' AND EXISTS (SELECT 1 FROM listings l WHERE l.video = v.file)').get().n,
      failed: db.prepare('SELECT COUNT(*) AS n FROM videos WHERE state = \'failed\'').get().n };
  };

  const remove = (file) => {
    if (!file) return;
    drop(file);
    const v = row.get(file);
    if (v && v.hls) rmHls(v.hls);
    db.prepare('DELETE FROM videos WHERE file = ?').run(file);
    for (const f of [file, `${file}.part`, `${file}.tmp`]) fs.rm(path.join(dir, f), { force: true }, () => {});
  };

  /** Кусок из запроса: null — видео целиком. Резать умеет только ffmpeg. */
  function cutOf(body) {
    if (body.from === undefined && body.to === undefined) return null;
    const from = Number(body.from); const to = Number(body.to);
    if (!(from >= 0) || !(to - from >= 1) || to - from > MAX_SECONDS + 0.5 || to > RAW_SECONDS + 1) throw new HttpError(400, 'Выберите кусок видео от секунды до минуты');
    if (!tc.caps().ok) throw new HttpError(400, 'Обрезка сейчас не работает — выберите видео до минуты');
    return { from, to };
  }
  // Начать загрузку: размер и формат известны заранее, длительность браузер уже проверил по метаданным.
  // from, to — какой кусок оставить (секунды).
  // purpose: 'chat' — видео для переписки (сразу готовим MP4, а не HLS).
  route('POST', '/api/videos', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`video:${u.id}`, 20, 60 * 60 * 1000);
    const body = await readJson(ctx.req);
    const size = parseInt(body.size, 10);
    const name = String(body.name || '').toLowerCase();
    const type = String(body.type || '').toLowerCase();
    const ext = /\.mov$/.test(name) || type === 'video/quicktime' ? 'mov' : /\.mp4$|\.m4v$/.test(name) || type === 'video/mp4' ? 'mp4' : '';
    if (!ext) throw new HttpError(400, 'Загрузите видео в формате MP4 или MOV');
    if (!Number.isFinite(size) || size < 1000) throw new HttpError(400, 'Файл пустой или повреждён');
    const cut = cutOf(body);
    if (size > (cut ? RAW_SIZE : MAX_SIZE)) throw new HttpError(413, `Видео больше ${cut ? 300 : 100} МБ — выберите поменьше`);
    if (!cut && body.duration !== undefined && Number(body.duration) > MAX_SECONDS + 1) throw new HttpError(400, 'Видео длиннее минуты — обрежьте его до 60 секунд');
    const file = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(dir, `${file}.part`), Buffer.alloc(0));
    db.prepare('INSERT INTO videos (file, user_id, size, received, mime, kind, cut_from, cut_to, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)')
      .run(file, u.id, size, ext, body.purpose === 'chat' ? 'mp4' : '', cut ? cut.from : null, cut ? cut.to : null, now());
    return { file, chunk: CHUNK };
  });

  // Часть файла: ?offset= — с какого байта. Повтор уже принятой части безопасен.
  route('PUT', '/api/videos/:file', async (ctx) => {
    const u = requireUser(ctx);
    const file = String(ctx.params.file);
    const v = db.prepare('SELECT * FROM videos WHERE file = ? AND user_id = ?').get(file, u.id);
    if (!v || !NAME_RE.test(file)) throw new HttpError(404, 'Загрузка не найдена — выберите видео заново');
    if (v.ready) return { received: v.size, ready: true, url: photoUrl(file) };
    const offset = parseInt(ctx.query.get('offset'), 10);
    const buf = await readRaw(ctx.req, CHUNK + 1024);
    if (offset !== v.received) return { received: v.received, ready: false }; // браузер продолжит с этого места
    if (!buf.length || v.received + buf.length > v.size) throw new HttpError(400, 'Размер файла не совпадает — выберите видео заново');
    const part = path.join(dir, `${file}.part`);
    fs.appendFileSync(part, buf);
    const received = v.received + buf.length;
    db.prepare('UPDATE videos SET received = ? WHERE file = ?').run(received, file);
    if (received < v.size) return { received, ready: false };
    // Файл целиком: проверяем, что это действительно видео и не длиннее минуты.
    let info;
    try { info = probe(part); } catch { info = { ok: false }; }
    if (!info.ok) { remove(file); throw new HttpError(400, 'Файл не похож на видео MP4 или MOV'); }
    const cut = v.cut_to !== null;
    if (cut && info.duration !== null && (info.duration > RAW_SECONDS + 1 || v.cut_from > info.duration - 1)) { remove(file); throw new HttpError(400, 'Видео длиннее 10 минут или выбранного куска в нём нет — выберите заново'); }
    if (!cut && info.duration !== null && info.duration > MAX_SECONDS + 1) { remove(file); throw new HttpError(400, 'Видео длиннее минуты — обрежьте его до 60 секунд'); }
    fs.renameSync(part, path.join(dir, file));
    const duration = cut ? Math.min(v.cut_to, info.duration || v.cut_to) - v.cut_from : info.duration;
    db.prepare('UPDATE videos SET ready = 1, duration = ? WHERE file = ?').run(duration, file);
    // Сразу в очередь: пока человек дописывает объявление, видео уже перекодируется.
    if (!tc.caps().checked) { await tc.detect().catch(() => {}); announce(); } // сайт только что запустили
    if (tc.caps().ok) {
      if (v.kind === 'mp4') enqueue(file, 'mp4');
      else { db.prepare('UPDATE videos SET kind = \'hls\', state = \'processing\' WHERE file = ?').run(file); enqueue(file, 'hls'); }
    }
    return { received, ready: true, url: photoUrl(file), duration };
  });

  // Привязать к объявлению (или убрать: file = ''). Прежнее видео удаляется.
  function attach(userId, listingId, file) {
    const cur = db.prepare('SELECT video FROM listings WHERE id = ?').get(listingId);
    if (!cur) return;
    file = String(file || '');
    if (file === cur.video) return;
    if (file) {
      const v = db.prepare('SELECT * FROM videos WHERE file = ? AND user_id = ? AND ready = 1').get(file, userId);
      if (!v || (v.listing_id !== null && v.listing_id !== listingId)) return; // чужое или незагруженное — не трогаем
      db.prepare('UPDATE videos SET listing_id = ? WHERE file = ?').run(listingId, file);
      // Загружали «для переписки» или когда ffmpeg ещё не было — готовим HLS.
      if (v.kind !== 'hls' && tc.caps().ok) {
        drop(file);
        db.prepare('UPDATE videos SET kind = \'hls\', state = \'processing\', tries = 0 WHERE file = ?').run(file);
        enqueue(file, 'hls');
      }
    }
    db.prepare('UPDATE listings SET video = ? WHERE id = ?').run(file, listingId);
    if (cur.video) remove(cur.video);
  }
  // Видео ушло в переписку: там нужен обычный файл по прежнему адресу (так его ждёт и старое приложение).
  function forChat(file) {
    const v = row.get(file);
    if (!v || v.kind === 'mp4') return;
    drop(file);
    rmHls(v.hls);
    db.prepare('UPDATE videos SET kind = \'mp4\', state = \'\', hls = \'\', ladder = \'\', poster = 0, tries = 0 WHERE file = ?').run(file);
    if (tc.caps().ok) enqueue(file, 'mp4');
  }
  const check = (userId, file) => {
    if (!file) return '';
    const v = db.prepare('SELECT ready FROM videos WHERE file = ? AND user_id = ?').get(String(file), userId);
    if (!v || !v.ready) throw new HttpError(400, 'Видео ещё загружается — подождите пару секунд');
    return String(file);
  };

  // Брошенные загрузки: недогруженные — через 6 часов, не привязанные к объявлению — через сутки.
  function cleanup() {
    const t = now();
    const old = db.prepare('SELECT file FROM videos WHERE listing_id IS NULL AND ((ready = 0 AND created_at < ?) OR created_at < ?)').all(t - 6 * 3600 * 1000, t - 24 * 3600 * 1000);
    // 1.57.0: видео, отправленное в переписке, тоже не трогаем.
    const used = db.prepare('SELECT 1 FROM listings WHERE video = ? UNION ALL SELECT 1 FROM messages WHERE video = ? UNION ALL SELECT 1 FROM support_messages WHERE video = ?');
    for (const { file } of old) if (!used.get(file, file, file) && !(h.drafts && h.drafts.uses(file))) remove(file); // 1.139.0: и видео из черновиков
  }

  /** Для браузера: можно ли прислать длинное видео с обрезкой. */
  const limits = () => ({ trim: tc.caps().ok, seconds: MAX_SECONDS, mb: MAX_SIZE / 1048576, rawSeconds: RAW_SECONDS, rawMb: RAW_SIZE / 1048576 });

  return { attach, check, remove, limits, url: photoUrl, play, info, served, forChat, cleanup, probe, start, tick, status, NAME_RE, HLS_RE, MAX_SIZE, MAX_SECONDS, CHUNK };
};
module.exports.probe = probe;
