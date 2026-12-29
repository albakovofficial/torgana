'use strict';

// Видео объявления: перекодирование в HLS (lib/transcode.js, lib/video.js), отдача плейлистов и кусков,
// исходник после перекодирования не отдаётся, поля video / videoInfo / videoFile, работа без ffmpeg,
// повтор после сбоя, обработка уже лежащих видео, когда ffmpeg появился. Видео переписки — обычный MP4.
// Проверки с настоящим ffmpeg пропускаются, если его нет в PATH; ролик для них делает сам ffmpeg.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { startServer, registerUser } = require('./helpers');
const { ladder, level, master } = require('../lib/transcode');

const HAS_FFMPEG = spawnSync('ffmpeg', ['-hide_banner', '-version']).status === 0 && spawnSync('ffprobe', ['-hide_banner', '-version']).status === 0;
const needFfmpeg = HAS_FFMPEG ? {} : { skip: 'ffmpeg не установлен' };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'torgana-video-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Минимальный «MP4» без настоящего видео: загрузку проходит, ffmpeg на нём споткнётся.
function box(type, body) { const b = Buffer.alloc(8); b.writeUInt32BE(8 + body.length, 0); b.write(type, 4, 'latin1'); return Buffer.concat([b, body]); }
function stub(seconds = 5) {
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(Math.round(seconds * 1000), 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom\0\0\x02\0isomiso2mp41', 'latin1')), box('mdat', Buffer.alloc(3000, 7)), box('moov', box('mvhd', mvhd))]);
}
// Настоящий ролик: 3 секунды, 1280×720, со звуком; служебные данные в конце файла — как у телефонов.
let clipBuf = null;
function clip() {
  if (clipBuf) return clipBuf;
  const out = path.join(tmp, 'clip.mp4');
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', out]);
  assert.equal(r.status, 0, String(r.stderr));
  clipBuf = fs.readFileSync(out);
  return clipBuf;
}
// Поддельный ffmpeg: на вопросы «что умеешь» отвечает как настоящий, а кодировать отказывается (или сначала отказывается).
function fake(name, tail) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, `#!/bin/sh\ncase "$*" in\n  *-version*) echo "ffmpeg version 0.0-fake"; exit 0;;\n  *-encoders*) echo " V..... libx264 x"; echo " A..... aac x"; exit 0;;\n  *-filters*) exit 0;;\nesac\n${tail}\n`, { mode: 0o755 });
  return file;
}

async function upload(srv, c, buf, extra = {}) {
  const s = await c.post('/api/videos', { name: 'clip.mp4', type: 'video/mp4', size: buf.length, duration: 3, ...extra });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const r = await fetch(`${srv.base}/api/videos/${s.data.file}?offset=0`, { method: 'PUT', headers: { cookie: c.cookie, 'content-type': 'application/octet-stream' }, body: buf });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ready, true);
  return s.data.file;
}
const listing = async (c, id) => (await c.get(`/api/listings/${id}`)).data.listing;
async function until(fn, what, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await sleep(100); }
  throw new Error(`не дождались: ${what}`);
}
const withListing = async (srv, seller, file) => {
  const r = await seller.post('/api/listings', { title: 'Самокат с видео', category: 'hobby', city: 'Москва', video: file });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.id;
};

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('лестница качеств: по меньшей стороне, без увеличения, чётные размеры', () => {
  const names = (w, h) => ladder(w, h).map((r) => r.name);
  assert.deepEqual(names(1080, 1920), [360, 720, 1080]);
  assert.deepEqual(names(1920, 1080), [360, 720, 1080]);
  assert.deepEqual(names(2160, 3840), [360, 720, 1080], '4K — не выше 1080');
  assert.deepEqual(names(720, 1280), [360, 720]);
  assert.deepEqual(names(964, 1532), [360, 720, 964], 'родной размер между ступенями — отдельным качеством');
  assert.deepEqual(names(800, 1400), [360, 720], 'чуть больше ступени — родной не добавляем');
  assert.deepEqual(names(480, 640), [360, 480]);
  assert.deepEqual(names(240, 320), [240], 'мелкое видео — одно качество как есть');
  const l = ladder(964, 1532);
  assert.deepEqual(l.map((r) => [r.width, r.height]), [[360, 572], [720, 1144], [964, 1532]]);
  for (const r of ladder(1001, 563)) assert.ok(r.width % 2 === 0 && r.height % 2 === 0, 'чётные размеры');
  assert.ok(l[0].maxrate < l[1].maxrate && l[1].maxrate < l[2].maxrate, 'поток растёт с качеством');
  assert.equal(ladder(360, 640)[0].maxrate, 800);
  assert.equal(level(360, 640, 30), '3.0');
  assert.equal(level(720, 1280, 30), '3.1');
  assert.equal(level(1080, 1920, 30), '4.0');
  const m = master([{ name: 360, width: 360, height: 640, bitrate: 700000, average: 500000, codecs: 'avc1.4d401e,mp4a.40.2' }, { name: 720, width: 720, height: 1280, bitrate: 2500000, average: 1800000, codecs: 'avc1.64001f,mp4a.40.2' },
    { name: 1080, width: 1080, height: 1920, bitrate: 5000000, average: 4000000, codecs: 'avc1.640028,mp4a.40.2' }], 30);
  assert.deepEqual(m.split('\n').filter((x) => x.endsWith('.m3u8')), ['720.m3u8', '360.m3u8', '1080.m3u8'], 'плеер начинает с 720p');
  assert.match(m, /#EXT-X-STREAM-INF:BANDWIDTH=2500000,AVERAGE-BANDWIDTH=1800000,RESOLUTION=720x1280,FRAME-RATE=30\.000,CODECS="avc1\.64001f,mp4a\.40\.2"/);
});

test('без ffmpeg: видео отдаётся как загружено (raw), в журнале — предупреждение', async () => {
  const srv = await startServer({ FFMPEG_PATH: path.join(tmp, 'no-such-ffmpeg') });
  try {
    const seller = await registerUser(srv.base, { name: 'Продавец', email: 'seller@test.local' });
    const guest = await registerUser(srv.base, { name: 'Гость', email: 'guest@test.local' });
    const admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
    const file = await upload(srv, seller, stub());
    const id = await withListing(srv, seller, file);
    const l = await listing(seller, id);
    assert.equal(l.video, `/uploads/${file}`);
    assert.deepEqual(l.videoInfo, { state: 'raw', duration: 5, width: null, height: null, poster: null, qualities: [] });
    assert.equal(l.videoFile, file, 'владельцу — имя файла для редактора');
    const adm = (await admin.get(`/api/admin/listings/${id}`)).data.listing;
    assert.equal(adm.video, l.video);
    assert.equal(adm.videoInfo.state, 'raw');
    assert.equal((await listing(admin, id)).videoFile, file, 'модератору — тоже');
    await admin.post(`/api/admin/listings/${id}/restore`);
    const pub = await listing(guest, id);
    assert.equal(pub.video, `/uploads/${file}`);
    assert.equal(pub.videoFile, undefined, 'посторонним имя файла не отдаём');
    assert.equal((await fetch(`${srv.base}/uploads/${file}`)).status, 200);
    assert.match(srv.log(), /video: ffmpeg не установлен — видео отдаются как загружены/);
    const st = (await admin.get('/api/admin/backup')).data.server.video;
    assert.equal(st.ffmpeg, null);
    assert.equal(st.waiting, 1, 'в модерации видно, что видео ждёт ffmpeg');
    // Объявление без видео.
    const plain = await seller.post('/api/listings', { title: 'Без видео', category: 'home', city: 'Москва' });
    const p = await listing(seller, plain.data.id);
    assert.equal(p.video, null);
    assert.equal(p.videoInfo, null);
    assert.equal(p.videoFile, null);
  } finally { await srv.stop(); }
});

test('ffmpeg не справился: пока идут попытки — processing, после трёх — failed; видео никому не отдаётся', { skip: process.platform === 'win32' ? 'нужен sh' : false }, async () => {
  const bad = fake('ffmpeg-bad', 'sleep 0.4; echo "сломанный файл" >&2; exit 1');
  const srv = await startServer({ FFMPEG_PATH: bad, FFPROBE_PATH: bad, VIDEO_RETRY_MS: '50' });
  try {
    const seller = await registerUser(srv.base, { name: 'Продавец', email: 'seller@test.local' });
    const guest = await registerUser(srv.base, { name: 'Гость', email: 'guest@test.local' });
    const file = await upload(srv, seller, stub());
    const id = await withListing(srv, seller, file);
    let l = await listing(seller, id);
    assert.equal(l.video, null);
    assert.equal(l.videoInfo.state, 'processing');
    assert.deepEqual(l.videoInfo.qualities, []);
    assert.equal(l.videoFile, file);
    l = await until(async () => { const x = await listing(seller, id); return x.videoInfo.state === 'failed' ? x : null; }, 'failed');
    assert.equal(l.video, null);
    assert.equal(l.videoFile, file, 'редактор по-прежнему знает файл — можно заменить видео');
    assert.match(srv.log(), /не перекодировано \(попытка 1 из 3\)/);
    assert.match(srv.log(), /не перекодировано \(попытка 3 из 3\).*сломанный файл/);
    const admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
    await admin.post(`/api/admin/listings/${id}/restore`);
    assert.equal((await listing(guest, id)).video, null);
    assert.equal((await admin.get('/api/admin/backup')).data.server.video.failed, 1);
  } finally { await srv.stop(); }
});

test('HLS: плейлисты, куски, обложка; исходник после перекодирования не отдаётся', needFfmpeg, async () => {
  const srv = await startServer({ FFMPEG_PATH: 'ffmpeg' });
  try {
    const seller = await registerUser(srv.base, { name: 'Продавец', email: 'seller@test.local' });
    const guest = await registerUser(srv.base, { name: 'Гость', email: 'guest@test.local' });
    const admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
    const file = await upload(srv, seller, clip());
    const id = await withListing(srv, seller, file);
    const l = await until(async () => { const x = await listing(seller, id); return x.videoInfo.state === 'ready' ? x : null; }, 'ready');
    const m = /^\/uploads\/hls\/([a-f0-9]{32})\/master\.m3u8$/.exec(l.video);
    assert.ok(m, l.video);
    assert.notEqual(`${m[1]}.mp4`, file, 'имя папки не связано с именем исходника');
    const base = `/uploads/hls/${m[1]}`;
    const vi = l.videoInfo;
    assert.equal(vi.width, 1280); assert.equal(vi.height, 720);
    assert.ok(Math.abs(vi.duration - 3) < 0.3, String(vi.duration));
    assert.equal(vi.poster, `${base}/poster.jpg`);
    assert.deepEqual(vi.qualities.map((q) => [q.height, q.url]), [[360, `${base}/360.m3u8`], [720, `${base}/720.m3u8`]]);
    assert.ok(vi.qualities[0].bitrate > 10000 && vi.qualities[0].bitrate < vi.qualities[1].bitrate, JSON.stringify(vi.qualities));
    assert.equal(l.videoFile, file);
    // Общий плейлист.
    let r = await fetch(srv.base + l.video);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/vnd.apple.mpegurl');
    assert.match(r.headers.get('cache-control'), /immutable/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    const mtext = await r.text();
    assert.match(mtext, /#EXT-X-STREAM-INF:BANDWIDTH=\d+,AVERAGE-BANDWIDTH=\d+,RESOLUTION=1280x720,FRAME-RATE=30\.000,CODECS="avc1\.64[0-9a-f]{4},mp4a\.40\.2"\n720\.m3u8/);
    assert.match(mtext, /RESOLUTION=640x360,FRAME-RATE=30\.000,CODECS="avc1\.4d[0-9a-f]{4},mp4a\.40\.2"\n360\.m3u8/);
    // Плейлист качества: куски fMP4 по 4 секунды, запись закончена.
    r = await fetch(`${srv.base}${base}/720.m3u8`);
    assert.equal(r.headers.get('content-type'), 'application/vnd.apple.mpegurl');
    const ptext = await r.text();
    assert.match(ptext, /#EXT-X-PLAYLIST-TYPE:VOD/); assert.match(ptext, /#EXT-X-MAP:URI="720_init\.mp4"/); assert.match(ptext, /720_000\.m4s/); assert.match(ptext, /#EXT-X-ENDLIST/);
    r = await fetch(`${srv.base}${base}/720_init.mp4`);
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'video/mp4');
    const init = Buffer.from(await r.arrayBuffer());
    assert.ok(init.includes('avc1') && init.includes('mp4a'), 'H.264 + AAC');
    r = await fetch(`${srv.base}${base}/720_000.m4s`, { headers: { range: 'bytes=0-99' } });
    assert.equal(r.status, 206); assert.equal(r.headers.get('content-type'), 'video/mp4');
    assert.match(r.headers.get('content-range'), /^bytes 0-99\/\d+$/);
    assert.match(r.headers.get('cache-control'), /max-age=31536000, immutable/);
    r = await fetch(`${srv.base}${base}/poster.jpg`);
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual([...Buffer.from(await r.arrayBuffer()).subarray(0, 2)], [0xff, 0xd8]);
    // Ключевые кадры во всех качествах совпадают: одинаковое число кусков одинаковой длины.
    const lens = (t) => t.split('\n').filter((x) => x.startsWith('#EXTINF')).join();
    assert.equal(lens(await (await fetch(`${srv.base}${base}/360.m3u8`)).text()), lens(ptext));
    // Исходник больше не отдаётся; лишнего из папки не достать.
    assert.equal((await fetch(`${srv.base}/uploads/${file}`)).status, 404, 'исходник после перекодирования — 404');
    assert.ok(fs.existsSync(path.join(srv.tmp, 'uploads', file)), 'но на диске остаётся — для копий и повторной обработки');
    for (const bad of [`${base}/`, `${base}/master.m3u8.bak`, `${base}/../${file}`, `${base}/720_000.ts`, `/uploads/hls/${file}`, `/uploads/hls/${m[1]}`, `${base}/%2e%2e/${file}`]) {
      const x = await fetch(srv.base + bad);
      assert.ok(x.status === 404 || !(x.headers.get('content-type') || '').startsWith('video/'), `${bad}: ${x.status}`);
    }
    // Все видят одно и то же; имя файла — только владельцу и модератору.
    await admin.post(`/api/admin/listings/${id}/restore`);
    const pub = await listing(guest, id);
    assert.equal(pub.video, l.video); assert.deepEqual(pub.videoInfo, vi); assert.equal(pub.videoFile, undefined);
    const adm = (await admin.get(`/api/admin/listings/${id}`)).data.listing;
    assert.equal(adm.video, l.video); assert.equal(adm.videoInfo.state, 'ready');
    const st = (await admin.get('/api/admin/backup')).data.server.video;
    assert.ok(st.ffmpeg, 'в модерации видна версия ffmpeg'); assert.equal(st.waiting, 0); assert.equal(st.failed, 0);
    // Правка без поля video видео не трогает; то же имя файла — тоже.
    let e = await seller.patch(`/api/listings/${id}`, { title: 'Самокат с видео, почти новый', category: 'hobby', city: 'Москва', video: file });
    assert.equal(e.status, 200, JSON.stringify(e.data));
    assert.equal((await listing(seller, id)).video, l.video);
    // Убрали видео — папка HLS и исходник удалены.
    e = await seller.patch(`/api/listings/${id}`, { title: 'Самокат с видео, почти новый', category: 'hobby', city: 'Москва', video: '' });
    assert.equal(e.status, 200, JSON.stringify(e.data));
    const gone = await listing(seller, id);
    assert.equal(gone.video, null); assert.equal(gone.videoInfo, null);
    await until(async () => !fs.existsSync(path.join(srv.tmp, 'uploads', 'hls', m[1])) && !fs.existsSync(path.join(srv.tmp, 'uploads', file)), 'файлы удалены', 5000);
    assert.equal((await fetch(srv.base + l.video)).status, 404);
  } finally { await srv.stop(); }
});

test('сбой и повтор: первая попытка не удалась — вторая делает видео', { ...needFfmpeg, ...(process.platform === 'win32' ? { skip: 'нужен sh' } : {}) }, async () => {
  const flag = path.join(tmp, 'failed-once');
  const flaky = fake('ffmpeg-flaky', `if [ ! -f "${flag}" ]; then touch "${flag}"; echo "временный сбой" >&2; exit 1; fi\nexec ffmpeg "$@"`);
  const srv = await startServer({ FFMPEG_PATH: flaky, VIDEO_RETRY_MS: '100' });
  try {
    const seller = await registerUser(srv.base, { name: 'Продавец', email: 'seller@test.local' });
    const file = await upload(srv, seller, clip());
    const id = await withListing(srv, seller, file);
    const l = await until(async () => { const x = await listing(seller, id); return x.videoInfo.state === 'ready' ? x : null; }, 'ready после повтора');
    assert.match(l.video, /master\.m3u8$/);
    assert.match(srv.log(), /не перекодировано \(попытка 1 из 3\).*временный сбой/);
    assert.doesNotMatch(srv.log(), /попытка 2 из 3/);
    assert.deepEqual(fs.readdirSync(path.join(srv.tmp, 'uploads', 'hls')).filter((d) => d.endsWith('.tmp')), [], 'недописанное убрано');
  } finally { await srv.stop(); }
});

test('ffmpeg появился: уже лежащие видео перекодируются сами; пропала папка HLS — делается заново', needFfmpeg, async () => {
  let srv = await startServer({ FFMPEG_PATH: 'off' });
  try {
    const seller = await registerUser(srv.base, { name: 'Продавец', email: 'seller@test.local' });
    const file = await upload(srv, seller, clip());
    const id = await withListing(srv, seller, file);
    let l = await listing(seller, id);
    assert.equal(l.video, `/uploads/${file}`); assert.equal(l.videoInfo.state, 'raw');
    assert.match(srv.log(), /video: выключено настройкой FFMPEG_PATH/);
    // Перезапуск уже с ffmpeg — как после apt install на сервере (там хватит и фоновой проверки раз в 5 минут).
    const keep = srv.tmp;
    srv = await require('./helpers').startServer({ FFMPEG_PATH: 'ffmpeg' }, (await stopKeep(srv), keep));
    const again = await login(srv, 'seller@test.local');
    l = await until(async () => { const x = await listing(again, id); return x.videoInfo.state === 'ready' ? x : null; }, 'ready после появления ffmpeg');
    assert.match(l.video, /^\/uploads\/hls\/[a-f0-9]{32}\/master\.m3u8$/);
    assert.equal((await fetch(`${srv.base}/uploads/${file}`)).status, 404);
    // Папку HLS потеряли (восстановление из облачной копии: там только исходники) — при запуске делается заново.
    const dir = path.join(srv.tmp, 'uploads', 'hls');
    fs.rmSync(dir, { recursive: true, force: true });
    srv = await require('./helpers').startServer({ FFMPEG_PATH: 'ffmpeg' }, (await stopKeep(srv), keep));
    const third = await login(srv, 'seller@test.local');
    const l2 = await until(async () => { const x = await listing(third, id); return x.videoInfo.state === 'ready' ? x : null; }, 'ready после потери папки');
    assert.notEqual(l2.video, l.video, 'новая папка');
    assert.equal((await fetch(srv.base + l2.video)).status, 200);
  } finally { await srv.stop(); }
});

test('без ffmpeg → с ffmpeg на лету: фоновая проверка находит его без перезапуска', needFfmpeg, async () => {
  // Ссылка на ffmpeg появляется уже после запуска сайта.
  const link = path.join(tmp, 'ffmpeg-later');
  const srv = await startServer({ FFMPEG_PATH: link, VIDEO_TICK_MS: '300' });
  try {
    const seller = await registerUser(srv.base, { name: 'Продавец', email: 'seller@test.local' });
    const file = await upload(srv, seller, clip());
    const id = await withListing(srv, seller, file);
    assert.equal((await listing(seller, id)).videoInfo.state, 'raw');
    fs.writeFileSync(link, '#!/bin/sh\nexec ffmpeg "$@"\n', { mode: 0o755 });
    const l = await until(async () => { const x = await listing(seller, id); return x.videoInfo.state === 'ready' ? x : null; }, 'ready без перезапуска');
    assert.match(l.video, /master\.m3u8$/);
    assert.match(srv.log(), /перекодирование видео включено/);
  } finally { await srv.stop(); }
});

test('видео в переписке: адрес прежний, файл становится обычным MP4 (H.264, заголовок в начале)', needFfmpeg, async () => {
  const srv = await startServer({ FFMPEG_PATH: 'ffmpeg' });
  try {
    const seller = await registerUser(srv.base, { name: 'Продавец', email: 'seller@test.local' });
    const buyer = await registerUser(srv.base, { name: 'Покупатель', email: 'buyer@test.local' });
    const admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
    const r = await seller.post('/api/listings', { title: 'Самокат', category: 'hobby', city: 'Москва' });
    await admin.post(`/api/admin/listings/${r.data.id}/restore`);
    const conv = await buyer.post('/api/conversations', { listingId: r.data.id });
    assert.equal(conv.status, 200, JSON.stringify(conv.data));
    const cid = conv.data.id || conv.data.conversation.id;
    const normalized = async (file) => until(async () => {
      const x = await fetch(`${srv.base}/uploads/${file}`);
      assert.equal(x.status, 200, 'файл переписки отдаётся всегда');
      const b = Buffer.from(await x.arrayBuffer());
      return b.includes('avc1') && b.indexOf('moov') > 0 && b.indexOf('moov') < b.indexOf('mdat') && b.length !== clip().length ? b : null;
    }, 'MP4 для переписки');
    // Сайт сразу говорит, что видео — для переписки.
    const a = await upload(srv, buyer, clip(), { purpose: 'chat' });
    let m = await buyer.post(`/api/conversations/${cid}/messages`, { video: a });
    assert.equal(m.status, 200, JSON.stringify(m.data));
    assert.equal(m.data.message.video, `/uploads/${a}`);
    await normalized(a);
    // Старое приложение не говорит — видео сперва идёт в HLS, а при отправке в переписку переделывается в MP4.
    const b = await upload(srv, buyer, clip());
    m = await buyer.post(`/api/conversations/${cid}/messages`, { video: b });
    assert.equal(m.data.message.video, `/uploads/${b}`);
    await normalized(b);
    await sleep(300);
    const hls = path.join(srv.tmp, 'uploads', 'hls');
    assert.deepEqual(fs.existsSync(hls) ? fs.readdirSync(hls) : [], [], 'папок HLS от видео переписки не остаётся');
    assert.equal((await fetch(`${srv.base}/uploads/${b}`)).status, 200);
  } finally { await srv.stop(); }
});

async function stopKeep(srv) {
  // Остановить сайт, не удаляя его папку: helpers.stop() её стирает, поэтому на время прячем.
  const hold = `${srv.tmp}-hold`;
  fs.cpSync(srv.tmp, hold, { recursive: true });
  await srv.stop();
  fs.renameSync(hold, srv.tmp);
}
async function login(srv, email) {
  const { client } = require('./helpers');
  const c = client(srv.base);
  const r = await c.post('/api/auth/login', { email, password: 'Password123' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return c;
}

test('обрезка: из длинного видео остаётся только выбранный кусок, целиком его никому не отдают', needFfmpeg, async () => {
  const srv = await startServer({ FFMPEG_PATH: 'ffmpeg' });
  try {
    const seller = await registerUser(srv.base, { name: 'Продавец', email: 'seller@test.local' });
    // 80 секунд: до 40-й красное, после — зелёное
    const src = path.join(srv.tmp, 'long.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=320x568:r=10:d=40', '-f', 'lavfi', '-i', 'color=green:s=320x568:r=10:d=40', '-f', 'lavfi', '-i', 'sine=d=80', '-filter_complex', '[0:v][1:v]concat=n=2[v]', '-map', '[v]', '-map', '2:a', '-pix_fmt', 'yuv420p', '-c:a', 'aac', src]);
    const long = fs.readFileSync(src);
    await until(async () => ((await seller.get('/api/config')).data.video.trim ? 1 : null), 'сервер нашёл ffmpeg');
    const start = (b) => seller.post('/api/videos', { name: 'a.mp4', type: 'video/mp4', size: long.length, duration: 80, ...b });
    assert.equal((await start({})).status, 400, 'без обрезки длинное не принимаем');
    for (const bad of [{ from: 0, to: 80 }, { from: 5, to: 5.5 }, { from: -1, to: 5 }, { from: 'а', to: 5 }, { from: 10 }]) assert.equal((await start(bad)).status, 400, JSON.stringify(bad));
    const file = await upload(srv, seller, long, { from: 42, to: 50 });
    assert.equal((await fetch(`${srv.base}/uploads/${file}`)).status, 404, 'пока не вырезали, исходник закрыт');
    const id = await withListing(srv, seller, file);
    const info = await until(async () => { const v = (await listing(seller, id)).videoInfo; return v && v.state === 'ready' ? v : null; }, 'обрезанное видео готово');
    assert.ok(Math.abs(info.duration - 8) < 0.5, `длится ${info.duration}`);
    const kept = path.join(srv.tmp, 'uploads', file);
    const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', kept]).toString());
    assert.ok(Math.abs(secs - 8) < 0.5, 'на диске — тоже только кусок');
    const px = execFileSync('ffmpeg', ['-v', 'error', '-i', kept, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    assert.ok(px[1] > 80 && px[0] < 60, `первый кадр — уже зелёный: ${[...px]}`);
    assert.equal((await fetch(`${srv.base}/uploads/${file}`)).status, 404, 'исходник по адресу не отдаётся');
  } finally { await srv.stop(); }
});
