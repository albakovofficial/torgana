// Плеер видео объявления: свои кнопки вместо браузерных — пауза, перемотка, звук, качество, полный экран.
// Видео отдаётся кусками (HLS, несколько качеств): Safari и iPhone играют его сами, остальным подгружается hls.js.
// Видео, которое сервер не перекодировал (state: raw), — обычный файл: всё то же, только без выбора качества.
import { html, raw } from './core.js';
import { ic } from './icons.js';

// hls.js лежит в репозитории (public/assets/vendor/README.md) и загружается, только когда без него не обойтись.
const HLS_JS = '/assets/vendor/hls-1.6.19.light.min.js';
const ASSET_V = new URL(import.meta.url).searchParams.get('v'); // с номером сборки сервер отдаёт файл «навсегда»
const HLS_TYPE = 'application/vnd.apple.mpegurl';
let hlsLib = null;
const loadHls = () => {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (!hlsLib) {
    hlsLib = new Promise((done, fail) => {
      const s = document.createElement('script');
      s.src = HLS_JS + (ASSET_V ? `?v=${ASSET_V}` : '');
      s.onload = () => (window.Hls ? done(window.Hls) : fail(new Error('hls.js')));
      s.onerror = () => { s.remove(); hlsLib = null; fail(new Error('hls.js')); };
      document.head.append(s);
    });
  }
  return hlsLib;
};

export const isHlsUrl = (src) => /\.m3u8(?:$|[?#])/.test(src || '');
const mmss = (sec) => { const s = Math.max(0, Math.floor(sec || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const MSG = {
  raw: ['Видео не открывается в этом браузере', 'Откройте объявление в приложении Торгана или в Safari'],
  old: ['Браузер не умеет показывать это видео', 'Обновите браузер или откройте объявление в приложении Торгана'],
  net: ['Видео не загрузилось', 'Проверьте интернет и попробуйте ещё раз']
};

// host — куда поставить плеер; src — адрес из listing.video; info — listing.videoInfo (качества, обложка, длительность).
// Возвращает { el, pause(), resume(), destroy() }: pause/resume — для страницы (ушли со слайда, свернули вкладку).
export function videoPlayer(host, { src, info = null, poster = '', autoplay = true, loop = true, label = 'Видео объявления' }) {
  const qualities = isHlsUrl(src) && info && Array.isArray(info.qualities) ? info.qualities.filter((q) => q && q.height && q.url) : [];
  host.innerHTML = String(html`<div class="vpl is-paused" tabindex="0" role="group" aria-label="${label}">
    <video class="vpl-video" ${autoplay ? raw('muted') : ''} playsinline webkit-playsinline preload="auto" controlslist="nodownload noremoteplayback noplaybackrate" disablepictureinpicture disableremoteplayback draggable="false" aria-label="${label}" tabindex="-1"></video>
    <div class="vpl-tap"></div>
    <span class="vpl-big" aria-hidden="true">${ic('play', 30, 0)}</span>
    <span class="vpl-spin" aria-hidden="true" hidden></span>
    <div class="vpl-bar">
      <div class="vpl-seek" role="slider" tabindex="0" aria-label="Перемотка" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" aria-valuetext="0:00">
        <span class="vpl-track"><i class="vpl-buf"></i><i class="vpl-fill"></i></span><i class="vpl-knob"></i></div>
      <div class="vpl-row">
        <button type="button" class="vpl-btn vpl-solid" data-play aria-label="Смотреть">${ic('play', 22, 0)}</button>
        <span class="vpl-time" aria-hidden="true"><b data-cur>0:00</b><span data-total></span></span>
        <span class="vpl-gap"></span>
        <button type="button" class="vpl-btn" data-mute aria-label="Включить звук" aria-pressed="false">${ic('mute', 22, 1.9)}</button>
        <div class="vpl-q" hidden><button type="button" class="vpl-btn vpl-qbtn" data-q aria-haspopup="menu" aria-expanded="false" aria-label="Качество">${ic('gear', 20, 1.8)}<span data-qlabel>Авто</span></button>
          <div class="vpl-menu" role="menu" aria-label="Качество видео" hidden></div></div>
        <button type="button" class="vpl-btn" data-fs aria-label="На весь экран">${ic('expand', 22, 1.9)}</button>
      </div>
    </div>
    <div class="vpl-note" role="alert" hidden></div>
  </div>`);
  const root = host.firstElementChild;
  const $ = (sel) => root.querySelector(sel);
  const video = $('video');
  const bar = $('.vpl-bar'); const seek = $('.vpl-seek'); const menu = $('.vpl-menu'); const qBox = $('.vpl-q'); const qBtn = $('[data-q]');
  const playBtn = $('[data-play]'); const muteBtn = $('[data-mute]'); const fsBtn = $('[data-fs]'); const spin = $('.vpl-spin');
  const canNative = !!video.canPlayType(HLS_TYPE);
  const hasMse = !!(window.ManagedMediaSource || window.MediaSource);
  let hls = null;
  let mode = ''; // 'hlsjs' | 'native' | 'file'
  let quality = 'auto'; // 'auto' или число — как в videoInfo.qualities[].height
  let actual = 0; // какое качество идёт сейчас (для «Авто · 720p»)
  let list = qualities.map((q) => q.height);
  let want = autoplay; // должно ли видео играть (человек не ставил на паузу)
  let held = false; // страница попросила подождать: ушли со слайда или свернули вкладку
  let dead = false; let failedMsg = false; let dragging = false; let overBar = false; let idleT = 0; let spinT = 0; let seekT = 0;

  video.muted = autoplay; video.loop = loop; // само включается только без звука; запущенное кнопкой — со звуком
  if (poster) video.poster = poster;
  const dur = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : (info && info.duration) || 0);
  const tryPlay = () => { if (want && !held && !dead && !failedMsg) { const p = video.play(); if (p && p.catch) p.catch(() => {}); } };

  // ---------- что на экране ----------
  const setIcon = (btn, name, text, sw) => { btn.firstElementChild.outerHTML = String(ic(name, 22, sw)); btn.setAttribute('aria-label', text); };
  const paintPlay = () => {
    const paused = video.paused;
    root.classList.toggle('is-paused', paused);
    setIcon(playBtn, paused ? 'play' : 'pausebars', paused ? 'Смотреть' : 'Пауза', 0);
  };
  const paintMute = () => {
    const off = video.muted || video.volume === 0;
    setIcon(muteBtn, off ? 'mute' : 'volume', off ? 'Включить звук' : 'Выключить звук', 1.9);
    muteBtn.setAttribute('aria-pressed', String(!off));
  };
  const paintTime = (t = video.currentTime) => {
    const d = dur();
    const p = d ? clamp(t / d, 0, 1) : 0;
    root.style.setProperty('--vpl-p', `${(p * 100).toFixed(2)}%`);
    $('[data-cur]').textContent = mmss(t);
    $('[data-total]').textContent = d ? ` / ${mmss(d)}` : '';
    seek.setAttribute('aria-valuemax', String(Math.round(d)));
    seek.setAttribute('aria-valuenow', String(Math.round(t)));
    seek.setAttribute('aria-valuetext', d ? `${mmss(t)} из ${mmss(d)}` : mmss(t));
  };
  const paintBuffer = () => {
    const d = dur(); let end = 0;
    for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= video.currentTime + 0.5) end = Math.max(end, video.buffered.end(i));
    root.style.setProperty('--vpl-b', d ? `${(clamp(end / d, 0, 1) * 100).toFixed(2)}%` : '0%');
  };
  const busy = (on) => { clearTimeout(spinT); root.classList.toggle('vpl-wait', on); if (on) spinT = setTimeout(() => { spin.hidden = false; }, 350); else spin.hidden = true; };
  // Панель прячется через пару секунд, пока видео играет; любое движение её возвращает.
  const wake = () => {
    root.classList.remove('vpl-idle');
    clearTimeout(idleT);
    idleT = setTimeout(() => {
      let focused = false;
      try { focused = !!bar.querySelector(':focus-visible'); } catch { /* старый браузер */ }
      if (!video.paused && !dragging && menu.hidden && !focused && !overBar) root.classList.add('vpl-idle');
    }, 2600);
  };
  function fail(kind, retry) {
    failedMsg = true; busy(false);
    root.classList.add('vpl-failed');
    const [title, text] = MSG[kind];
    const note = $('.vpl-note');
    note.innerHTML = String(html`${ic('video', 30, 1.6)}<b>${title}</b><span>${text}</span>${retry ? html`<button type="button" class="vpl-again">Повторить</button>` : ''}`);
    note.hidden = false;
    const again = note.querySelector('.vpl-again');
    if (again) again.onclick = () => { failedMsg = false; note.hidden = true; root.classList.remove('vpl-failed'); stop(); start(); };
  }

  // ---------- качество ----------
  const nearest = (h) => (list.length ? list.reduce((a, b) => (Math.abs(b - h) < Math.abs(a - h) ? b : a)) : 0);
  const paintQuality = () => {
    qBox.hidden = list.length < 2;
    const auto = quality === 'auto';
    $('[data-qlabel]').textContent = auto ? 'Авто' : `${quality}p`;
    qBtn.setAttribute('aria-label', auto ? `Качество: авто${actual ? `, сейчас ${actual}p` : ''}` : `Качество: ${quality}p`);
    const rows = [['auto', actual && auto ? `Авто · ${actual}p` : 'Авто'], ...[...list].sort((a, b) => b - a).map((h) => [String(h), `${h}p`])];
    menu.innerHTML = String(html`${rows.map(([id, text]) => html`<button type="button" role="menuitemradio" aria-checked="${String(String(quality) === id)}" data-pick="${id}"><span>${text}</span>${String(quality) === id ? ic('check', 16, 2.4) : ''}</button>`)}`);
  };
  const levelOf = (h) => (hls ? hls.levels.findIndex((l) => Math.min(l.width, l.height) === h) : -1);
  // Safari играет HLS сам и качество не даёт выбрать — подменяем адрес на плейлист одного качества, с того же места.
  function nativeSrc(url) {
    const t = video.currentTime; const from = video.src;
    if (from && new URL(url, location.href).href === from) return;
    video.removeAttribute('poster');
    video.src = url; video.load();
    video.addEventListener('loadedmetadata', () => { if (t > 0.3) { try { video.currentTime = t; } catch { /* начнёт сначала */ } } tryPlay(); }, { once: true });
  }
  function setQuality(q) {
    quality = q === 'auto' ? 'auto' : Number(q);
    if (mode === 'hlsjs' && hls) {
      if (quality === 'auto') hls.nextLevel = -1; // дальше выбирает сам, по скорости интернета
      else { const i = levelOf(quality); if (i >= 0) hls.currentLevel = i; } // сразу, не дожидаясь конца куска
    } else if (mode === 'native') {
      const one = qualities.find((x) => x.height === quality);
      nativeSrc(quality === 'auto' || !one ? src : one.url);
    }
    paintQuality();
  }
  const openMenu = (on, focusBack) => {
    menu.hidden = !on; qBtn.setAttribute('aria-expanded', String(on));
    if (on) { paintQuality(); menu.hidden = false; const cur = menu.querySelector('[aria-checked="true"]') || menu.firstElementChild; if (cur) cur.focus(); }
    else if (focusBack) qBtn.focus();
    wake();
  };

  // ---------- полный экран ----------
  const fsNow = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const fsOwn = !!(root.requestFullscreen || root.webkitRequestFullscreen);
  const fsVideo = () => { try { video.webkitEnterFullscreen(); } catch { /* не вышло — остаёмся в объявлении */ } }; // iPhone: только само видео
  function toggleFs() {
    if (fsNow() === root) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    if (!fsOwn) { fsVideo(); return; }
    try {
      const p = (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
      if (p && p.catch) p.catch(() => { if (video.webkitEnterFullscreen) fsVideo(); });
    } catch { if (video.webkitEnterFullscreen) fsVideo(); }
  }
  const onFs = () => {
    const on = fsNow() === root;
    root.classList.toggle('vpl-fs', on);
    setIcon(fsBtn, on ? 'shrink' : 'expand', on ? 'Свернуть' : 'На весь экран', 1.9);
    if (on && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
    wake();
  };
  if (!fsOwn && !video.webkitEnterFullscreen) fsBtn.hidden = true;

  // ---------- управление ----------
  const toggle = () => { if (video.paused) { want = true; tryPlay(); } else { want = false; video.pause(); } wake(); };
  const toggleMute = () => { video.muted = !(video.muted || video.volume === 0); if (!video.muted && video.volume === 0) video.volume = 1; wake(); };
  const jump = (t, now = true) => {
    const d = dur(); if (!d) return;
    const to = clamp(t, 0, Math.max(0, d - 0.05));
    paintTime(to);
    clearTimeout(seekT);
    if (now) video.currentTime = to; else seekT = setTimeout(() => { video.currentTime = to; }, 120); // пока тянут — не чаще нескольких раз в секунду
  };
  const at = (e) => { const r = seek.getBoundingClientRect(); return (r.width ? clamp((e.clientX - r.left) / r.width, 0, 1) : 0) * dur(); };
  seek.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    dragging = true; root.classList.add('vpl-drag');
    try { seek.setPointerCapture(e.pointerId); } catch { /* не страшно */ }
    seek.focus({ preventScroll: true });
    jump(at(e), false); wake();
  });
  seek.addEventListener('pointermove', (e) => { if (dragging) { jump(at(e), false); wake(); } });
  const drop = (e) => { if (!dragging) return; dragging = false; root.classList.remove('vpl-drag'); if (e.type === 'pointerup') jump(at(e)); wake(); };
  seek.addEventListener('pointerup', drop);
  seek.addEventListener('pointercancel', drop);
  let touch = false;
  $('.vpl-tap').addEventListener('pointerup', (e) => { touch = e.pointerType === 'touch'; });
  $('.vpl-tap').addEventListener('click', () => {
    root.focus({ preventScroll: true });
    if (!menu.hidden) { openMenu(false); return; }
    if (touch && root.classList.contains('vpl-idle')) { wake(); return; } // первое касание — показать кнопки
    toggle();
  });
  $('.vpl-tap').addEventListener('dblclick', () => { if (!touch) toggleFs(); });
  playBtn.onclick = toggle;
  muteBtn.onclick = toggleMute;
  fsBtn.onclick = toggleFs;
  qBtn.onclick = () => openMenu(menu.hidden);
  menu.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (!b) return; setQuality(b.dataset.pick); openMenu(false, true); });
  root.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || failedMsg) return;
    const inMenu = !!e.target.closest('.vpl-menu');
    const onBtn = !!e.target.closest('button');
    if (e.code === 'Escape' && !menu.hidden) { openMenu(false, true); e.stopPropagation(); }
    else if (inMenu && (e.code === 'ArrowDown' || e.code === 'ArrowUp')) {
      const items = [...menu.children]; const i = items.indexOf(document.activeElement);
      items[(i + (e.code === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    } else if ((e.code === 'Space' || e.code === 'KeyK') && !onBtn) toggle();
    else if (e.code === 'ArrowLeft' && !inMenu) jump(video.currentTime - 5);
    else if (e.code === 'ArrowRight' && !inMenu) jump(video.currentTime + 5);
    else if (e.code === 'Home' && e.target === seek) jump(0);
    else if (e.code === 'End' && e.target === seek) jump(dur());
    else if (e.code === 'KeyF') toggleFs();
    else if (e.code === 'KeyM') toggleMute();
    else return;
    e.preventDefault(); wake();
  });
  for (const ev of ['pointermove', 'pointerdown', 'focusin']) root.addEventListener(ev, wake, { passive: true });
  // Мышь стоит на панели — панель не прячем: иначе кнопка уезжает из-под курсора.
  bar.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') overBar = true; });
  bar.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { overBar = false; wake(); } });
  root.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !video.paused && menu.hidden && !dragging) root.classList.add('vpl-idle'); });
  root.addEventListener('contextmenu', (e) => e.preventDefault()); // без «Сохранить видео как…»
  root.addEventListener('dragstart', (e) => e.preventDefault());
  const outside = (e) => { if (!menu.hidden && !qBox.contains(e.target)) openMenu(false); };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);
  // Узкий плеер (телефон 320–360): у «Качества» остаётся только значок, у времени — только текущее.
  const ro = window.ResizeObserver ? new ResizeObserver(() => root.classList.toggle('vpl-narrow', root.clientWidth < 350)) : null;
  if (ro) ro.observe(root);

  video.addEventListener('play', () => { paintPlay(); wake(); });
  video.addEventListener('pause', () => { paintPlay(); wake(); });
  video.addEventListener('playing', () => { busy(false); root.classList.add('vpl-started'); });
  video.addEventListener('waiting', () => busy(true));
  video.addEventListener('canplay', () => busy(false));
  video.addEventListener('seeked', () => { if (!dragging) paintTime(); });
  video.addEventListener('timeupdate', () => { if (!dragging) paintTime(); paintBuffer(); });
  video.addEventListener('durationchange', () => paintTime());
  video.addEventListener('progress', paintBuffer);
  video.addEventListener('volumechange', paintMute);
  video.addEventListener('resize', () => { if (mode === 'native' && quality === 'auto' && video.videoWidth) { actual = nearest(Math.min(video.videoWidth, video.videoHeight)); paintQuality(); } });
  video.addEventListener('webkitendfullscreen', () => setTimeout(tryPlay, 50)); // iPhone после полного экрана ставит на паузу
  video.addEventListener('error', () => { if (mode === 'file') fail('raw'); else if (mode === 'native') fail('net', true); });

  // ---------- запуск ----------
  function stop() {
    if (hls) { try { hls.destroy(); } catch { /* уже разобран */ } hls = null; }
    video.removeAttribute('src'); video.load();
  }
  async function start() {
    busy(true);
    if (!isHlsUrl(src)) { mode = 'file'; video.src = src; tryPlay(); return; }
    // Safari (и всё на iPhone) — своими силами; остальные, даже если уверяют, что умеют HLS, — через hls.js: там выбор качества надёжный.
    if (canNative && (/Apple/.test(navigator.vendor || '') || !hasMse)) { mode = 'native'; video.src = src; tryPlay(); return; }
    if (!hasMse) { fail('old'); return; }
    let Hls;
    try { Hls = await loadHls(); } catch { if (!dead) fail('net', true); return; }
    if (dead) return;
    if (!Hls.isSupported()) { if (canNative) { mode = 'native'; video.src = src; tryPlay(); } else fail('old'); return; }
    mode = 'hlsjs';
    // enableWorker: false — куски уже в MP4, тяжёлой работы в фоне нет, а фоновому потоку из blob: пришлось бы открывать правила CSP.
    hls = new Hls({ enableWorker: false, maxBufferLength: 20, maxMaxBufferLength: 40 });
    let net = 0; let media = 0;
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const got = [...new Set(hls.levels.map((l) => Math.min(l.width, l.height)).filter(Boolean))].sort((a, b) => a - b);
      if (got.length) list = got;
      if (quality !== 'auto') { const i = levelOf(quality); if (i >= 0) hls.currentLevel = i; else quality = 'auto'; }
      paintQuality(); tryPlay();
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_, d) => { const l = hls.levels[d.level]; if (l) { actual = Math.min(l.width, l.height); paintQuality(); } });
    hls.on(Hls.Events.FRAG_BUFFERED, () => { net = 0; });
    hls.on(Hls.Events.ERROR, (_, d) => {
      if (!d.fatal || dead) return;
      if (d.type === Hls.ErrorTypes.NETWORK_ERROR && net < 3) { net += 1; setTimeout(() => { if (hls) { if (/manifest/i.test(d.details)) hls.loadSource(src); else hls.startLoad(); } }, 800 * net); return; }
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR && media < 2) { media += 1; hls.recoverMediaError(); return; }
      fail(d.type === Hls.ErrorTypes.NETWORK_ERROR ? 'net' : 'old', d.type === Hls.ErrorTypes.NETWORK_ERROR);
    });
    hls.loadSource(src);
    hls.attachMedia(video);
  }
  paintPlay(); paintMute(); paintTime(0); paintQuality();
  start();

  const player = {
    el: root,
    video,
    pause() { held = true; if (!video.paused) video.pause(); },
    resume() { held = false; tryPlay(); },
    destroy() {
      if (dead) return;
      dead = true;
      clearInterval(guard);
      clearTimeout(idleT); clearTimeout(spinT); clearTimeout(seekT);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
      if (ro) ro.disconnect();
      try { video.pause(); } catch { /* уже нет */ }
      stop();
    }
  };
  // Страницу перерисовали, а плеер не разобрали — разбираем сами, чтобы видео не грузилось дальше.
  const guard = setInterval(() => { if (!root.isConnected) player.destroy(); }, 2000);
  return player;
}
