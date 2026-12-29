// Обрезка видео в подаче (1.151.0): просмотр, полоса с кадрами, две ручки, не больше минуты. Здесь только выбирают кусок —
// вырезает его сервер (lib/video.js), а в приложении — сам iPhone. Окно в приложении такое же (VideoTrim.swift).
import { $, $$, html, mmss } from './core.js';
import { ic } from './icons.js';
import { openModal } from './ui.js';

const FRAMES = 10;
const MIN = 1; // короче секунды не бывает
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

const once = (el, ev, ms) => new Promise((done) => { const t = setTimeout(done, ms); el.addEventListener(ev, () => { clearTimeout(t); done(); }, { once: true }); });
/** Кадры на полосу: по одному, чтобы слабый телефон не держал в памяти всё видео. */
async function paintFrames(box, url, duration) {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url; v.load();
  await once(v, 'loadeddata', 6000);
  for (const c of $$('canvas', box)) {
    if (!box.isConnected) break;
    v.currentTime = duration * ((Number(c.dataset.i) + 0.5) / FRAMES); await once(v, 'seeked', 2500);
    const k = Math.max(c.width / (v.videoWidth || 1), c.height / (v.videoHeight || 1)); const w = v.videoWidth * k; const h = v.videoHeight * k;
    if (w) c.getContext('2d').drawImage(v, (c.width - w) / 2, (c.height - h) / 2, w, h);
  }
  v.removeAttribute('src'); v.load();
}

/** Окно обрезки. Ответ — { from, to } в секундах или null, если передумали. */
export function trimVideo({ url, duration, max, from = 0, to = Math.min(duration, max) }) {
  return new Promise((resolve) => {
    const step = (k, t) => html`<div class="vt-step"><button type="button" data-s="${k}" data-d="-1" aria-label="${t} раньше на секунду">${ic('left', 16, 2.4)}</button><b data-t="${k}"></b>
      <button type="button" data-s="${k}" data-d="1" aria-label="${t} позже на секунду">${ic('right', 16, 2.4)}</button></div>`;
    openModal(String(html`<h2>Обрезать видео</h2>
      <p class="muted vt-sub">Оставьте лучшее, до минуты. Двигайте края полосы.</p>
      <div class="vt-stage"><video src="${url}" playsinline preload="auto"></video><button type="button" class="vt-play" aria-label="Смотреть выбранное">${ic('play', 26)}</button></div>
      <div class="vt-strip"><div class="vt-frames">${Array.from({ length: FRAMES }, (_, i) => html`<canvas width="96" height="112" data-i="${i}"></canvas>`)}</div>
        <i class="vt-dim" data-l></i><i class="vt-dim" data-r></i>
        <div class="vt-win"><span class="vt-h" data-h="a" role="slider" tabindex="0" aria-label="Начало"></span><i class="vt-now"></i><span class="vt-h" data-h="b" role="slider" tabindex="0" aria-label="Конец"></span></div></div>
      <div class="vt-times">${step('a', 'Начало')}<span class="vt-len" aria-live="polite"></span>${step('b', 'Конец')}</div>
      <div class="modal-actions"><button type="button" class="btn btn-soft" data-x>Отмена</button><button type="button" class="btn btn-accent" data-ok>Готово</button></div>`), (m, close) => {
      m.classList.add('vt'); m.setAttribute('aria-label', 'Обрезать видео');
      const v = $('.vt-stage video', m); const strip = $('.vt-strip', m); const win = $('.vt-win', m); const now = $('.vt-now', m); const play = $('.vt-play', m);
      let a = from; let b = to; let answer = null;
      const paint = () => {
        const p = (x) => `${(x / duration) * 100}%`;
        win.style.left = p(a); win.style.right = p(duration - b); $('[data-l]', m).style.width = p(a); $('[data-r]', m).style.width = p(duration - b);
        for (const [k, x, lo, hi] of [['a', a, 0, b - MIN], ['b', b, a + MIN, duration]]) {
          $(`[data-t="${k}"]`, m).textContent = mmss(x); const h = $(`[data-h="${k}"]`, m);
          h.setAttribute('aria-valuemin', Math.round(lo)); h.setAttribute('aria-valuemax', Math.round(hi)); h.setAttribute('aria-valuenow', Math.round(x)); h.setAttribute('aria-valuetext', mmss(x));
        }
        $('.vt-len', m).textContent = `${Math.round(b - a)} сек`;
      };
      const seek = (t) => { v.pause(); v.currentTime = t; };
      // Край двигаем, а второй — вслед, если вышло больше минуты.
      const set = (k, t) => {
        if (k === 'a') { a = clamp(t, 0, duration - MIN); b = clamp(b, a + MIN, Math.min(duration, a + max)); seek(a); } else { b = clamp(t, MIN, duration); a = clamp(a, Math.max(0, b - max), b - MIN); seek(Math.max(a, b - 0.05)); }
        paint();
      };
      const shift = (t) => { const len = b - a; a = clamp(t, 0, duration - len); b = a + len; seek(a); paint(); };
      strip.onpointerdown = (e) => {
        const box = strip.getBoundingClientRect(); const at = (x) => ((x - box.left) / box.width) * duration; const t = at(e.clientX);
        const near = 22 / box.width * duration; const k = Math.abs(t - a) <= near || Math.abs(t - b) <= near ? (Math.abs(t - a) < Math.abs(t - b) ? 'a' : 'b') : t > a && t < b ? 'w' : t < a ? 'a' : 'b';
        const off = k === 'w' || k === 'a' ? t - a : t - b; e.preventDefault(); strip.setPointerCapture(e.pointerId);
        const move = (x) => (k === 'w' ? shift(at(x) - off) : set(k, at(x) - (Math.abs(off) <= near ? off : 0)));
        if (k !== 'w' && Math.abs(off) > near) move(e.clientX);
        strip.onpointermove = (ev) => move(ev.clientX);
        strip.onpointerup = strip.onpointercancel = () => { strip.onpointermove = null; };
      };
      $$('[data-s]', m).forEach((x) => { x.onclick = () => set(x.dataset.s, (x.dataset.s === 'a' ? a : b) + Number(x.dataset.d)); });
      $$('.vt-h', m).forEach((h) => { h.onkeydown = (e) => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (d) { e.preventDefault(); set(h.dataset.h, (h.dataset.h === 'a' ? a : b) + d); } }; });
      const toggle = () => { if (!v.paused) { v.pause(); return; } if (v.currentTime < a - 0.1 || v.currentTime >= b - 0.1) v.currentTime = a; v.play().catch(() => {}); };
      play.onclick = v.onclick = toggle;
      v.onplay = v.onpause = () => { play.classList.toggle('off', !v.paused); };
      // Метка просмотра; дошли до конца куска — снова с начала. Окно закрыли — ответ и уборка.
      const tick = () => {
        if (!m.isConnected) { v.removeAttribute('src'); v.load(); resolve(answer); return; }
        if (!v.paused && v.currentTime >= b) v.currentTime = a;
        now.style.left = `${clamp((v.currentTime - a) / (b - a), 0, 1) * 100}%`; requestAnimationFrame(tick);
      };
      v.onloadeddata = () => { v.onloadeddata = null; v.currentTime = a; };
      $('[data-x]', m).onclick = close; $('[data-ok]', m).onclick = () => { answer = { from: Math.round(a * 100) / 100, to: Math.round(b * 100) / 100 }; close(); };
      paint(); requestAnimationFrame(tick); paintFrames($('.vt-frames', m), url, duration);
    });
  });
}
