// Концовка обычной страницы (26.12, макет владельца «Торгана: вид в приложении»): кнопка сжимается в круг с загрузкой и
// галочкой, затем — фигура и «Отправили на проверку». Публикация (editor.js), отзыв (reviews.js), проверка ИП (profile.js),
// окно VPN (vpn.js). Вход и пароли — authcard.js. В приложении — Design/FigureDone.swift.
import { $, html, raw } from './core.js';
import { FIGURES, figureHTML } from './figures.js';
import { burst } from './burst.js';
import { DRAW, EASE, POP, SOFT, an, cur, fade, pause, reduced } from './motion.js';

const SPIN = '<svg class="mb-spin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.500" opacity=".28"/><g><circle cx="12" cy="12" r="8.500" pathLength="1" stroke-dasharray=".32 1"/></g></svg>';
const TICK = '<svg class="mb-tick" viewBox="0 0 26 26" aria-hidden="true"><path pathLength="1" d="M6.500 13.500l4.500 4.500 9-10"/></svg>';

// Кнопка сжимается сразу, work уже идёт. Ответ пришёл — галочка; ошибка — кнопка возвращается и ошибка летит дальше.
// aside — соседние кнопки: прячутся, чтобы круг встал по центру.
export async function morph(btn, work, { ok = true, aside = [] } = {}) {
  aside.forEach((x) => { x.style.display = 'none'; });
  const w = btn.offsetWidth, h = btn.offsetHeight; const was = btn.innerHTML; const label = btn.getAttribute('aria-label');
  btn.classList.add('mb'); btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.setAttribute('aria-label', 'Минутку…');
  btn.innerHTML = `<span class="mb-l">${was}</span><i class="mb-g"></i>${SPIN}${TICK}`;
  const [l, g, spin, tick] = btn.children;
  an(l, { opacity: [1, 0] }, 110, EASE); const size = an(btn, { width: [`${w}px`, `${h}px`], borderRadius: [cur(btn, 'borderRadius'), `${h / 2}px`] }, 520, SOFT); an(spin, { opacity: [0, 1] }, 180, EASE, 90);
  const back = () => { btn.classList.remove('mb'); btn.disabled = false; btn.removeAttribute('aria-busy'); if (label) btn.setAttribute('aria-label', label); else btn.removeAttribute('aria-label'); btn.innerHTML = was; aside.forEach((x) => { x.style.display = ''; }); };
  try {
    const [r] = await Promise.all([work(), pause(420)]);
    if (ok) {
      fade(spin, 0, 120); fade(g, 1, 240); an(tick, { opacity: [0, 1] }, 40, EASE, 60); an($('path', tick), { strokeDashoffset: [1, 0] }, 240, DRAW, 70);
      an(btn, { transform: ['scale(1)', 'scale(1.12)', 'scale(1)'] }, 420, EASE, 60); await pause(440);
    }
    return r;
  } catch (e) {
    fade(spin, 0, 120); const wide = an(btn, { width: [`${h}px`, `${w}px`], borderRadius: [`${h / 2}px`, `${h / 2}px`] }, 480); an(l, { opacity: [0, 1] }, 220, EASE, 160);
    wide.finished.then(() => { wide.cancel(); size.cancel(); back(); }, () => {});
    throw e;
  }
}

// Фигура со всеми движениями: tint 0 — своя, 1 — зелёная, 2 — красная. photo — сначала фото, потом «card» под галочку.
export function figure(host, kind, { photo = '' } = {}) {
  host.innerHTML = String(html`<div class="fd-fig" aria-hidden="true"><canvas class="ac-fx"></canvas><div class="ac-glow"><i></i><i></i><i></i></div>
    <div class="fd-body"><div class="ac-tilt">${raw(figureHTML(kind))}${photo ? html`<img class="fd-photo" src="${photo}" alt="">` : ''}
      <svg class="ac-check" viewBox="0 0 80 92"><path pathLength="1" d="M24.500 48.500l10.500 10.500 20.500-23"/></svg><svg class="ac-cross" viewBox="0 0 80 92"><path pathLength="1" d="M29.500 36.500l21 21"/><path pathLength="1" d="M50.500 36.500l-21 21"/></svg></div></div></div>`);
  const q = (s) => $(s, host); const skins = [...host.querySelectorAll('.ac-skin')], glow = [...host.querySelectorAll('.ac-glow i')];
  const dy = FIGURES[kind].cy - 47.5; ['.ac-check', '.ac-cross'].forEach((s) => { q(s).style.translate = `0 ${dy}px`; q(s).style.scale = FIGURES[kind].mark || 1; });
  if (kind === 'star') glow[0].style.background = 'rgba(246, 178, 27, .55)';
  if (photo) an(glow[0], { opacity: [0, 0] }, 1);
  an(q('.ac-figure'), { opacity: [photo ? 0 : 1, photo ? 0 : 1] }, 1);
  const tint = (i, ms = 210) => { skins.forEach((s, k) => { s.style.zIndex = k === i ? 1 : 0; fade(s, k === i ? 1 : 0, ms, k === i ? 0 : ms); }); glow.forEach((g, k) => fade(g, k === i ? 1 : 0, ms * 2)); };
  const det = (on) => an(q('.ac-det'), { opacity: [cur(q('.ac-det'), 'opacity'), on ? 1 : 0], transform: on ? ['scale(.6)', 'none'] : ['none', 'scale(.6)'] }, on ? 380 : 180, on ? POP : EASE);
  const cheer = () => { an(q('.fd-body'), [{ transform: 'none', easing: EASE }, { transform: 'scale(1.14)', offset: 0.3, easing: 'cubic-bezier(.3,0,.2,1)' }, { transform: 'scale(.965)', offset: 0.68, easing: EASE }, { transform: 'none' }], 780, 'linear'); setTimeout(() => { if (!reduced()) burst(q('.ac-fx')); }, 170); };
  return {
    pop() { an(q('.fd-body'), { transform: ['scale(.7)', 'none'], opacity: [0, 1] }, 420, POP); },
    spin() { an(q('.ac-tilt'), { transform: ['perspective(400px) rotateY(0deg)', 'perspective(400px) rotateY(360deg)'] }, 950, EASE); },
    async check(party = true) {
      if (photo) { an(q('.ac-tilt'), { transform: ['perspective(400px) rotateY(0deg)', 'perspective(400px) rotateY(180deg)', 'perspective(400px) rotateY(360deg)'] }, 620, EASE); await pause(200); an(q('.ac-figure'), { opacity: [1, 1] }, 1); an(q('.fd-photo'), { opacity: [1, 0] }, 120, EASE); }
      det(false); tint(1, 160); await pause(photo ? 330 : 240);
      an(q('.ac-check'), { opacity: [0, 1], transform: ['none', 'none'] }, 40); an(q('.ac-check path'), { strokeDashoffset: [1, 0] }, 230, DRAW); await pause(220); if (party) cheer();
    },
    async cross(keep = false) { // keep — остаётся красной
      det(false); tint(2, 160); an(q('.ac-tilt'), { transform: [0, -7, 6, -4, 2.5, -1, 0].map((x) => `rotate(${x}deg)`) }, 620, EASE);
      an(q('.ac-cross'), { opacity: [0, 1], transform: ['none', 'none'] }, 30, EASE, 130); [...host.querySelectorAll('.ac-cross path')].forEach((p, i) => { an(p, { strokeDashoffset: [1, 0] }, 130, DRAW, 140 + i * 130); an(p, { opacity: [0, 1] }, 20, 'linear', 140 + i * 130); });
      if (keep) return;
      await pause(1500); an(q('.ac-cross'), { opacity: [1, 0], transform: ['none', 'scale(.5)'] }, 150, EASE); tint(0, 220); det(true); await pause(200);
    }
  };
}

// «Отправили на проверку»: поверх всей страницы или внутри host (окно отзыва). buttons: [[подпись, действие], …].
export function doneScreen({ host = null, fig, photo = '', title, sub = '', buttons }) {
  const el = document.createElement('div'); el.className = `fd${host ? ' in' : ''}`; el.setAttribute('role', host ? 'group' : 'dialog'); el.setAttribute('aria-labelledby', 'fd-t'); if (!host) el.setAttribute('aria-modal', 'true');
  el.innerHTML = String(html`<div class="fd-box"><div data-fig></div><h1 id="fd-t" tabindex="-1">${title}</h1><p>${sub}</p><div class="fd-btns">${buttons.map(([t], i) => html`<button type="button" class="btn ${i ? 'btn-soft' : 'btn-dark'}" data-b="${i}">${t}</button>`)}</div></div>`);
  if (host) { host.replaceChildren(el); } else { document.body.append(el); document.documentElement.classList.add('modal-open'); }
  const close = () => { window.removeEventListener('torgana:route', close); el.remove(); if (!host) document.documentElement.classList.remove('modal-open'); };
  window.addEventListener('torgana:route', close);
  [...el.querySelectorAll('[data-b]')].forEach((b) => { b.onclick = () => { close(); buttons[Number(b.dataset.b)][1](); }; });
  const f = figure($('[data-fig]', el), fig, { photo }); an(el, { opacity: [0, 1] }, 200, EASE); f.pop();
  [$('h1', el), $('p', el), ...el.querySelectorAll('.btn')].forEach((x, i) => an(x, { opacity: [0, 1], transform: [`translateY(${i > 1 ? 14 : 10}px)`, 'none'] }, 400, SOFT, 80 + i * 60));
  setTimeout(() => { if (photo || fig === 'card') f.check(); else f.spin(); }, 300);
  $('h1', el).focus({ preventScroll: true });
}
