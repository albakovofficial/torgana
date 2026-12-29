'use strict';

// Перекодирование видео внешним ffmpeg (пакет ffmpeg в системе; своих зависимостей у сайта нет).
// Телефоны снимают в HEVC с большим потоком и служебными данными в конце файла — такое видео не играет
// в половине браузеров и не стартует на слабой связи. Поэтому после загрузки делаем из него:
//  - для объявления — HLS: 2–4 качества (H.264 + AAC), куски по 4 секунды в fMP4, общий плейлист master.m3u8;
//    плеер сам выбирает качество по скорости связи, а целого файла, который можно сохранить, нет;
//  - для переписки — один MP4 (H.264, до 720p, заголовок в начале файла), он играет везде как обычный файл.
// Здесь только работа с ffmpeg/ffprobe; очередь и состояния — в lib/video.js.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const STEPS = [360, 720, 1080]; // качества по меньшей стороне кадра; больше исходника не делаем
const SEGMENT = 4; // секунд в куске
const GOP = 2; // ключевой кадр каждые 2 секунды — одинаково во всех качествах
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

// Лестница качеств для кадра w×h (уже с учётом поворота). 964×1532 → 360, 720 и родные 964;
// 1080×1920 → 360, 720, 1080; 720×1280 → 360, 720; 480×640 → 360, 480; 240×320 → только 240.
function ladder(w, h) {
  const small = Math.min(w, h);
  const top = Math.min(small, STEPS[STEPS.length - 1]);
  let steps = STEPS.filter((s) => s <= top);
  if (!steps.length) steps = [top];
  else if (top >= steps[steps.length - 1] * 1.2) steps.push(top); // родное заметно чётче — добавляем и его
  return steps.map((s) => {
    const k = s / small;
    const rw = even(w * k); const rh = even(h * k);
    // Потолок потока — от числа точек: 360p ≈ 0,8 Мбит/с, 720p ≈ 2,5, 1080p ≈ 5.
    const maxrate = Math.min(6000, Math.max(300, Math.round(800 * ((rw * rh) / 230400) ** 0.83 / 50) * 50));
    return { name: even(s), width: rw, height: rh, maxrate, audio: s <= 480 ? 96 : 128, crf: s <= 480 ? 24 : 23 };
  });
}

// Уровень H.264 по размеру кадра и частоте (таблица A-1 стандарта): по нему телефон понимает, потянет ли декодер.
const LEVELS = [['3.0', 1620, 40500], ['3.1', 3600, 108000], ['3.2', 5120, 216000], ['4.0', 8192, 245760], ['4.2', 8704, 522240], ['5.1', 36864, 983040]];
function level(w, h, fps) {
  const mb = Math.ceil(w / 16) * Math.ceil(h / 16);
  return (LEVELS.find(([, frame, rate]) => mb <= frame && mb * fps <= rate) || LEVELS[LEVELS.length - 1])[0];
}

// Общий плейлист: по строке на качество. Первым идёт то, с чего плеер начинает (720p или ближайшее снизу).
function master(variants, fps) {
  const start = [...variants].reverse().find((v) => v.name <= 720) || variants[0];
  const order = [start, ...variants.filter((v) => v !== start)];
  return ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS',
    ...order.flatMap((v) => [`#EXT-X-STREAM-INF:BANDWIDTH=${v.bitrate},AVERAGE-BANDWIDTH=${v.average},RESOLUTION=${v.width}x${v.height},FRAME-RATE=${fps.toFixed(3)},CODECS="${v.codecs}"`, `${v.name}.m3u8`]), ''].join('\n');
}

// Что получилось на деле: пиковый и средний поток качества — по размерам кусков из его плейлиста.
function measure(dir, name) {
  const lines = fs.readFileSync(path.join(dir, `${name}.m3u8`), 'utf8').split('\n');
  let peak = 0; let bytes = 0; let seconds = 0; let dur = 0;
  for (const line of lines) {
    const m = /^#EXTINF:([\d.]+)/.exec(line);
    if (m) { dur = Number(m[1]); continue; }
    if (!line || line.startsWith('#') || !dur) continue;
    const size = fs.statSync(path.join(dir, line.trim())).size;
    bytes += size; seconds += dur;
    if (dur >= 1) peak = Math.max(peak, (size * 8) / dur);
    dur = 0;
  }
  if (!seconds) throw new Error(`пустой плейлист ${name}`);
  const average = Math.round((bytes * 8) / seconds);
  return { bitrate: Math.round(Math.max(peak, average)), average, bytes: bytes + fs.statSync(path.join(dir, `${name}_init.mp4`)).size, seconds };
}
// Строка CODECS — из заголовка первого куска (avcC: профиль, совместимость, уровень).
function codecs(dir, name, hasAudio) {
  const init = fs.readFileSync(path.join(dir, `${name}_init.mp4`));
  const at = init.indexOf('avcC', 0, 'latin1');
  const avc = at > 0 && at + 8 <= init.length ? `avc1.${init.subarray(at + 5, at + 8).toString('hex')}` : 'avc1.64001f';
  return hasAudio ? `${avc},mp4a.40.2` : avc;
}

module.exports = function transcode({ ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', timeout = 15 * 60 * 1000 } = {}) {
  let caps = { ok: false, checked: false, version: '', reason: 'ещё не проверяли', nice: false, tonemap: false };
  let child = null;

  // Запуск без оболочки. Вывод ошибок храним хвостом — он попадает в журнал, если ffmpeg не справился.
  function run(bin, args, { cwd, limit = timeout, track = false, out = false } = {}) {
    return new Promise((resolve, reject) => {
      let p;
      try { p = spawn(bin, args, { cwd, stdio: ['ignore', out ? 'pipe' : 'ignore', 'pipe'], windowsHide: true }); } catch (e) { reject(e); return; }
      if (track) child = p;
      let stdout = ''; let stderr = ''; let timedOut = false;
      if (out) p.stdout.on('data', (d) => { if (stdout.length < 4e6) stdout += d; });
      p.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
      const timer = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, limit);
      p.on('error', (e) => { clearTimeout(timer); if (child === p) child = null; reject(e); });
      p.on('close', (code, signal) => {
        clearTimeout(timer); if (child === p) child = null;
        if (code === 0) { resolve(stdout); return; }
        const tail = stderr.trim().split('\n').slice(-3).join(' | ');
        reject(Object.assign(new Error(timedOut ? `не уложились в ${Math.round(limit / 60000)} мин` : signal ? `остановлено (${signal})` : `${path.basename(bin)}: код ${code}${tail ? ` — ${tail}` : ''}`), { killed: !!signal && !timedOut }));
      });
    });
  }
  // ffmpeg работает с пониженным приоритетом: сайт на том же сервере не должен тормозить.
  const heavy = (args, opts) => (caps.nice ? run('nice', ['-n', '15', ffmpeg, ...args], { ...opts, track: true }) : run(ffmpeg, args, { ...opts, track: true }));

  // Есть ли в системе ffmpeg с нужным: кодировщик H.264 (libx264), AAC, ffprobe.
  async function detect() {
    const was = caps.ok;
    try {
      if (!ffmpeg || ffmpeg === 'off') throw new Error('выключено настройкой FFMPEG_PATH');
      const ver = await run(ffmpeg, ['-hide_banner', '-version'], { limit: 15000, out: true });
      const enc = await run(ffmpeg, ['-hide_banner', '-encoders'], { limit: 15000, out: true });
      if (!/\blibx264\b/.test(enc)) throw new Error('ffmpeg собран без libx264');
      if (!/\baac\b/.test(enc)) throw new Error('ffmpeg собран без кодировщика AAC');
      await run(ffprobe, ['-hide_banner', '-version'], { limit: 15000, out: true });
      const filters = await run(ffmpeg, ['-hide_banner', '-filters'], { limit: 15000, out: true });
      let nice = false;
      if (process.platform !== 'win32') { try { await run('nice', ['-n', '15', ffmpeg, '-hide_banner', '-version'], { limit: 15000, out: true }); nice = true; } catch { /* нет nice — работаем без него */ } }
      caps = { ok: true, checked: true, version: (/ffmpeg version (\S+)/.exec(ver) || [])[1] || '?', reason: '', nice, tonemap: /\bzscale\b/.test(filters) && /\btonemap\b/.test(filters) };
    } catch (e) {
      caps = { ok: false, checked: true, version: '', reason: e.code === 'ENOENT' ? 'ffmpeg не установлен' : e.message, nice: false, tonemap: false };
    }
    return { ...caps, changed: was !== caps.ok };
  }

  // Что за видео: размер кадра (после поворота), длительность, частота, звук, HDR.
  async function probe(file) {
    const json = JSON.parse(await run(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { limit: 60000, out: true }));
    const streams = json.streams || [];
    const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
    if (!v || !v.width || !v.height) throw Object.assign(new Error('в файле нет видеодорожки'), { final: true });
    const side = (v.side_data_list || []).find((s) => s.rotation !== undefined);
    const rotation = Math.round(Number(side ? side.rotation : (v.tags && v.tags.rotate) || 0)) || 0;
    const [sn, sd] = String(v.sample_aspect_ratio || '1:1').split(':').map(Number);
    const sar = sn > 0 && sd > 0 ? sn / sd : 1;
    let width = Math.round(v.width * sar); let height = v.height;
    if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
    const [fn, fd] = String(v.avg_frame_rate && v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate || '30/1').split('/').map(Number);
    const rate = fn > 0 && fd > 0 ? fn / fd : 30;
    const duration = Number((json.format || {}).duration) || Number(v.duration) || null;
    return {
      width, height, duration, codec: v.codec_name || '',
      fps: Math.min(30, Math.max(10, Math.round(rate))), // телефоны пишут с плавающей частотой — выравниваем, не больше 30
      hasAudio: streams.some((s) => s.codec_type === 'audio'),
      hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer)
    };
  }

  // Общее начало обработки кадра: ровная частота и 8 бит. HDR приводим к обычным цветам (нужен ffmpeg с zscale);
  // simple — повторная попытка без этого: цвета бледнее, зато видео точно получится.
  const head = (info, simple) => [`fps=${info.fps}`,
    ...(info.hdr && caps.tonemap && !simple ? ['zscale=t=linear:npl=100', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv'] : []),
    'format=yuv420p'].join(',');
  const videoArgs = (r, info) => ['-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', r.name <= 480 ? 'main' : 'high', '-level:v', level(r.width, r.height, info.fps),
    '-crf', String(r.crf), '-maxrate', `${r.maxrate}k`, '-bufsize', `${r.maxrate * 2}k`, '-g', String(info.fps * GOP), '-keyint_min', String(info.fps * GOP), '-sc_threshold', '0',
    ...(info.hdr && caps.tonemap ? ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'] : [])];
  const audioArgs = (r, info) => (info.hasAudio ? ['-c:a', 'aac', '-b:a', `${r.audio}k`, '-ac', '2', '-ar', '48000'] : []);

  // HLS в папку out (её создаём сами; при ошибке убирает вызывающий). Ответ — что записать в базу.
  async function hls(src, out, { simple = false } = {}) {
    const info = await probe(src);
    const rungs = ladder(info.width, info.height);
    fs.mkdirSync(out, { recursive: true });
    const graph = `[0:v:0]${head(info, simple)},split=${rungs.length}${rungs.map((r, i) => `[s${i}]`).join('')};${rungs.map((r, i) => `[s${i}]scale=${r.width}:${r.height}:flags=bicubic,setsar=1[v${i}]`).join(';')}`;
    const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', src, '-filter_complex', graph];
    rungs.forEach((r, i) => {
      args.push('-map', `[v${i}]`, ...(info.hasAudio ? ['-map', '0:a:0'] : []), ...videoArgs(r, info), ...audioArgs(r, info), '-map_metadata', '-1',
        '-f', 'hls', '-hls_time', String(SEGMENT), '-hls_playlist_type', 'vod', '-hls_flags', 'independent_segments', '-hls_segment_type', 'fmp4',
        '-hls_fmp4_init_filename', `${r.name}_init.mp4`, '-hls_segment_filename', `${r.name}_%03d.m4s`, `${r.name}.m3u8`);
    });
    await heavy(args, { cwd: out }); // имена — относительные: ffmpeg пишет прямо в папку
    const variants = rungs.map((r) => ({ ...r, ...measure(out, r.name), codecs: codecs(out, r.name, info.hasAudio) }));
    fs.writeFileSync(path.join(out, 'master.m3u8'), master(variants, info.fps));
    // Кадр-обложка: показывается, пока видео не началось. Не получилась — не беда.
    const topRung = rungs[rungs.length - 1];
    let poster = false;
    try {
      const at = info.duration && info.duration > 2 ? 1 : 0;
      await heavy(['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-ss', String(at), '-i', src, '-frames:v', '1',
        '-vf', `${head(info, simple)},scale=${topRung.width}:${topRung.height}:flags=bicubic,setsar=1`, '-q:v', '4', '-update', '1', 'poster.jpg'], { cwd: out, limit: 60000 });
      poster = fs.statSync(path.join(out, 'poster.jpg')).size > 0;
    } catch { fs.rmSync(path.join(out, 'poster.jpg'), { force: true }); }
    return {
      width: topRung.width, height: topRung.height, duration: variants[0].seconds, poster, source: { width: info.width, height: info.height, codec: info.codec, hdr: info.hdr },
      bytes: variants.reduce((n, v) => n + v.bytes, 0),
      qualities: variants.map((v) => ({ height: v.name, width: v.width, lines: v.height, bitrate: v.bitrate, average: v.average }))
    };
  }

  // Обрезка (1.151.0): выбранный кусок — обычным MP4 на месте исходника, до 1080p, почти без потерь (дальше из него делаем HLS).
  // Кадры вне выбранного куска в файле не остаются: в них может быть то, что человек как раз хотел убрать.
  async function cut(src, dst, from, to, { simple = false } = {}) {
    const info = await probe(src);
    const k = Math.min(1, 1080 / Math.min(info.width, info.height));
    await heavy(['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-ss', from.toFixed(2), '-t', (to - from).toFixed(2), '-i', src, '-map', '0:v:0', ...(info.hasAudio ? ['-map', '0:a:0'] : []),
      '-vf', `${head(info, simple)},scale=${even(info.width * k)}:${even(info.height * k)}:flags=bicubic,setsar=1`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
      ...(info.hasAudio ? ['-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000'] : []), '-map_metadata', '-1', '-movflags', '+faststart', '-f', 'mp4', dst]);
    const r = await probe(dst);
    if (!r.duration) throw new Error('после обрезки видео пустое');
    return { duration: r.duration, bytes: fs.statSync(dst).size };
  }

  // Один MP4 для переписки: H.264 до 720p, заголовок в начале файла (играет сразу, без загрузки целиком).
  async function mp4(src, dst, { simple = false } = {}) {
    const info = await probe(src);
    const k = Math.min(1, 720 / Math.min(info.width, info.height));
    const r = { name: 720, width: even(info.width * k), height: even(info.height * k), crf: 23, audio: 128 };
    r.maxrate = Math.min(3000, Math.max(300, Math.round(800 * ((r.width * r.height) / 230400) ** 0.83 / 50) * 50));
    await heavy(['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', src, '-map', '0:v:0', ...(info.hasAudio ? ['-map', '0:a:0'] : []),
      '-vf', `${head(info, simple)},scale=${r.width}:${r.height}:flags=bicubic,setsar=1`, ...videoArgs(r, info), ...audioArgs(r, info),
      '-map_metadata', '-1', '-movflags', '+faststart', '-f', 'mp4', dst]);
    const done = await probe(dst);
    return { width: done.width, height: done.height, duration: done.duration, bytes: fs.statSync(dst).size };
  }

  return { detect, caps: () => caps, probe, hls, mp4, cut, cancel: () => { if (child) child.kill('SIGKILL'); } };
};
Object.assign(module.exports, { ladder, level, master, STEPS, SEGMENT });
