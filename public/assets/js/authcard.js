// Карточка входа с фигурой (26.12, по видео владельца и макету «Торгана: вид в приложении»): одно поле за раз, кнопка
// сжимается в круг, фигура показывает итог. На ней — вход, регистрация (authflow.js), «Забыли пароль?» (forgot.js),
// подтверждение почты (auth.js) и смена пароля (authsheet.js). То же в приложении — Screens/Login/FigureCard.swift.
//
// Шаг: { fig, title, sub, label, kind: 'text' | 'email' | 'password' | 'code', ac, note, cta, ok(v), dots: [n, из], prev,
//   seg — показать переключатель «Вход / Регистрация», rules — условия пароля, consent — согласия (AGREE),
//   fill — подставить value() и при ходе вперёд, shut — замок открыт и защёлкнется, help / onHelp / peek — помощь под подсказкой (guest-support.js), submit(v) }.
// submit возвращает { to, mid } — следующий шаг (mid — что получилось: «Код отправлен», показывается с галочкой) или { done: { title, sub, pill, safe } }.
// instant: true — без запроса. Ошибка с полем bad: { title, sub, note } — «не подошло»: поле очищается; прочие — текст под заголовком.
import { $, $$, html, raw } from './core.js';
import { ic } from './icons.js';
import { FIGURES, figureHTML } from './figures.js';
import { burst } from './burst.js';
import { DRAW, EASE, POP, SOFT, an, cur, fade, pause, reduced } from './motion.js';

const touch = () => window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
export const RULES = [['8 символов', (p) => p.length >= 8], ['Заглавная', (p) => /[A-ZА-ЯЁ]/.test(p)], ['Цифра', (p) => /\d/.test(p)]];
export const strong = (p) => RULES.every(([, t]) => t(p));
export const looksLikeMail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

const H = 428, SEG = 50, BTN = 52;
// Каждое согласие — своей галочкой: с 01.09.2025 согласие на обработку данных нельзя соединять с другими документами,
// а показ данных всем — ещё одно отдельное (ст. 9 и 10.1 закона № 152-ФЗ). То же в приложении — FigureAgree.swift.
const doc = (slug, t) => `<a href="/page/${slug}" target="_blank">${t}</a>`;
const AGREE = [`Принимаю ${doc('terms', 'соглашение')} и ${doc('rules', 'правила')}`, `Согласие на ${doc('consent', 'обработку моих данных')}`, `Согласие на ${doc('public', 'показ имени и фото всем')}`];
const plain = (h) => h.replace(/<[^>]+>/g, '');

const SAFE = '<svg viewBox="0 0 16 16" fill="none" stroke="#27b45f" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.3l5.7 2v4c0 3.700-2.500 6-5.700 7.400C4.800 13.300 2.300 11 2.300 7.300v-4zM5.500 7.800l1.900 1.900 3.200-3.500"/></svg>';
const BANG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.7"/><path d="M8 4.700v4M8 11.200v.1"/></svg>';
export const errNote = (inner) => `<span class="ac-err">${BANG}${inner}</span>`;
const ruleHTML = RULES.map(([t]) => `<span class="ac-rule"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.7"/><path pathLength="1" stroke="#fff" stroke-width="1.9" d="M5 8.300l2.100 2.100L11 6.200"/></svg>${t}</span>`).join('');
const cellsHTML = [0, 1, 2, 3, 4, 5].map(() => '<div class="ac-cell"><i><b></b></i><i class="o"><b></b></i><i class="x"><b></b></i></div>').join('');

export function authCard(host, { steps, start, seg = null, onLayout = () => {}, onStep = () => {} }) {
  host.innerHTML = String(html`<div class="ac"><div class="ac-halo ok"></div><div class="ac-halo no"></div><div class="ac-bg"></div>
    ${seg ? html`<div class="ac-seg"><i></i>${seg.map(([k, t]) => html`<button type="button" data-seg="${k}">${t}</button>`)}</div>` : ''}
    <div class="ac-bars" aria-hidden="true"></div>
    <div class="ac-in"><canvas class="ac-fx" aria-hidden="true"></canvas><div class="ac-glow" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="ac-fig" aria-hidden="true"><div class="ac-tilt">${raw(['user', 'mail', 'lock', 'key'].map(figureHTML).join(''))}<div class="ac-sheen"><i></i></div>
        <svg class="ac-check" viewBox="0 0 80 92"><path pathLength="1" d="M24.500 48.500l10.500 10.500 20.500-23"/></svg><svg class="ac-cross" viewBox="0 0 80 92"><path pathLength="1" d="M29.500 36.500l21 21"/><path pathLength="1" d="M50.500 36.500l-21 21"/></svg></div></div>
      <h1 class="ac-title ac-sw" aria-live="polite"></h1><div class="ac-sub ac-sw"></div>
      <div class="ac-pill"></div>
      <form class="ac-row" novalidate autocomplete="on"><div class="ac-field"><i class="n"></i><i class="o"></i><i class="x"></i><i class="f"></i><span class="ac-label"></span><span class="ac-text" aria-hidden="true"><span class="ac-track"></span></span>
          <span class="ac-valid" aria-hidden="true"><svg viewBox="0 0 24 24"><path pathLength="1" d="M7.500 12.400l3 3 6-6.400"/></svg></span></div>
        <div class="ac-cells" aria-hidden="true">${raw(cellsHTML)}</div><span class="ac-ring" aria-hidden="true"></span><span class="ac-ccaret" aria-hidden="true"><i></i></span><span class="ac-wave"></span><span class="ac-wave"></span>
        <span class="ac-input-box"></span><button type="button" class="ac-eye" aria-label="Показать пароль">${ic('eye', 22, 2)}</button></form>
      <div class="ac-pin"><span class="ac-dot"><svg viewBox="0 0 29 29"><path pathLength="1" d="M9.500 15l3.500 3.500 6.500-7"/></svg></span><span></span></div>
      <div class="ac-note ac-sw" role="status"></div>
      <div class="ac-help ac-sw"></div>
      <div class="ac-consent">${raw(AGREE.map((t) => `<div><button type="button" class="ac-box" aria-pressed="false" aria-label="${plain(t)}">${ic('check', 14, 3.4)}</button><span>${t}</span></div>`).join(''))}</div>
      <div class="ac-low"><button type="button" class="ac-btn"><i class="p"></i><i class="b"></i><i class="g"></i><i class="r"></i><span class="ac-lab ac-sw"></span>
        <svg class="ac-spin" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" opacity=".28"/><g><circle class="arc" cx="12" cy="12" r="8.5" pathLength="1"/></g></svg><svg class="ac-bx" viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg><svg class="ac-bt" viewBox="0 0 24 24"><path pathLength="1" d="M5.800 12.700l4 4 8.400-9.200"/></svg></button></div>
    </div></div>`);
  const q = (s) => $(s, host);
  const root = q('.ac'), box = q('.ac-in'), low = q('.ac-low'), btn = q('.ac-btn'), row = q('.ac-row'), field = q('.ac-field'), track = q('.ac-track');
  const cells = $$('.ac-cell', host).map((e) => ({ e, o: $('.o', e), x: $('.x', e), b: $$('b', e) }));
  const boxes = $$('.ac-box', host), on = (b) => b.getAttribute('aria-pressed') === 'true', agreed = () => boxes.every(on);
  const [, blue, green, red] = $$(':scope > i', btn); const glow = $$('.ac-glow i', host);
  let name = start, st = steps[start], fig = '', input = null, val = '', busy = true, shown = false, valid = false, focused = false, over = false, clock = 0, glyph = false, alive = true;

  // ---------- мелкие движения ----------
  const figEl = () => q(`[data-fig="${fig}"]`); const skins = () => $$('.ac-skin', figEl()); const det = () => $('.ac-det', figEl());
  const swap = (sel, h, d = 0, dir = 1, late = 50) => { // late — на сколько новый текст ждёт уходящий
    const c = q(sel); const n = document.createElement('span'); n.innerHTML = h;
    [...c.children].forEach((x) => { x.inert = true; an(x, { opacity: [cur(x, 'opacity'), 0], transform: ['none', `translateY(${-9 * dir}px)`], filter: ['blur(0px)', 'blur(7px)'] }, 240, EASE, d).finished.then(() => x.remove(), () => {}); });
    c.append(n);
    an(n, { opacity: [0, 1], transform: [`translateY(${9 * dir}px)`, 'none'], filter: ['blur(7px)', 'blur(0px)'] }, 340, SOFT, d + late);
  };
  const tint = (i, ms) => { skins().forEach((s, k) => { s.style.zIndex = k === i ? 1 : 0; fade(s, k === i ? 1 : 0, ms, k === i ? 0 : ms); }); glow.forEach((g, k) => fade(g, k === i ? 1 : 0, ms * 2)); };
  const paint = (l, ms) => [blue, green, red].forEach((x) => { if (x === l) fade(x, 1, ms); else if (+cur(x, 'opacity') > 0) fade(x, 0, ms, l ? ms * 0.7 : 0); });
  const sheen = (...ds) => ds.forEach((d) => an(q('.ac-sheen i'), { transform: ['none', 'translateX(170px)'] }, 360, EASE, d));
  const bump = (k = 1.05, ms = 460) => an(q('.ac-fig'), { transform: ['none', `scale(${k})`, 'none'] }, ms, EASE);
  const OPEN = 'translate(0px, -5px) rotate(15deg)', SHUT = 'translate(0px, 0px) rotate(0deg)';
  const shackle = (open) => $$('.ac-shackle', figEl()).forEach((e) => an(e, { transform: [cur(e, 'transform'), open ? OPEN : SHUT] }, 420, open ? POP : 'cubic-bezier(.5,0,.3,1.4)'));
  function perk(d = 0) { // своё движение предмета при появлении
    if (fig === 'mail') $$('.ac-letter', figEl()).forEach((e) => an(e, { transform: ['translateY(22px)', 'none'] }, 560, POP, d + 120));
    if (fig === 'lock') $$('.ac-shackle', figEl()).forEach((e) => (st.shut ? an(e, { transform: [SHUT, OPEN] }, 420, POP, d + 180) : an(e, { transform: ['translate(0px, -8px)', SHUT] }, 380, POP, d + 140)));
    if (fig === 'key') an(figEl(), { transform: ['rotate(-28deg) scale(.5)', 'none'] }, 620, POP, d);
  }
  function dress(k) { fig = k; q('.ac-sheen').style.clipPath = `path(evenodd, "${FIGURES[k].d}")`; ['.ac-check', '.ac-cross'].forEach((s) => { q(s).style.translate = `0 ${FIGURES[k].cy - 47.5}px`; q(s).style.scale = FIGURES[k].mark || 1; }); }
  function setFigure(k) {
    if (k === fig) { if (!glyph) an(det(), { opacity: [0, 1], transform: ['scale(.5)', 'none'] }, 380, POP, 80); if (k === 'lock') shackle(!!st.shut); glyph = true; return; }
    const first = !fig;
    if (!first) an(figEl(), { opacity: [1, 0], transform: ['none', 'scale(.5) rotate(10deg)'], filter: ['blur(0px)', 'blur(3px)'] }, 200, EASE);
    dress(k);
    an(figEl(), { opacity: [0, 1], filter: ['none', 'none'] }, first ? 1 : 140, EASE, first ? 0 : 110);
    if (k !== 'key') an(figEl(), { transform: [first ? 'none' : 'scale(.5) rotate(-10deg)', 'none'] }, 480, POP, 110);
    an(det(), { opacity: [1, 1], transform: ['none', 'none'] }, 1); skins().forEach((s, i) => an(s, { opacity: i ? [0, 0] : [1, 1] }, 1)); glyph = true; perk(first ? 0 : 110);
  }
  const hideDet = () => { an(det(), { opacity: [cur(det(), 'opacity'), 0], transform: ['none', 'scale(.6)'] }, 180, EASE); glyph = false; };

  // ---------- раскладка: высота карточки, переключатель, полоски шагов ----------
  const compact = () => focused && touch();
  function layout(ms = 440) {
    const s = !!(seg && st.seg && !compact() && !over); const dy = st.consent ? q('.ac-consent').offsetHeight + 8 : st.dy || 0; // на узком экране согласия в две строки
    const h = H + dy + (s ? SEG : 0) - (over ? BTN + 8 : 0);
    const c = q('.ac-consent'), bars = q('.ac-bars'), hold = !(st.consent && !over) && +cur(c, 'opacity') > 0.05 ? 110 : 0;
    an(root, { height: [cur(root, 'height'), `${h}px`] }, ms, SOFT, hold);
    an(box, { transform: [cur(box, 'transform'), `translateY(${s ? SEG : 0}px)`] }, ms); an(low, { transform: [cur(low, 'transform'), `translateY(${dy}px)`] }, ms, SOFT, hold);
    if (seg) { const g = q('.ac-seg'); g.inert = !s; fade(g, s ? 1 : 0, s ? ms * 0.6 : 130, s ? 130 : 0); $$('[data-seg]', g).forEach((b, i) => { const on = b.dataset.seg === st.seg; b.classList.toggle('on', on); if (on) an(g.firstElementChild, { transform: [cur(g.firstElementChild, 'transform'), `translateX(${i * 100}%)`] }, ms); }); }
    c.inert = !st.consent || over; fade(c, st.consent && !over ? 1 : 0, st.consent && !over ? 260 : 120, st.consent && !over ? 180 : 0);
    const [n, all] = st.dots || [0, 0];
    if (!over) { while (bars.children.length < all) bars.insertAdjacentHTML('beforeend', '<i><b></b></i>'); [...bars.children].forEach((b, i) => { b.hidden = i >= all; an(b.firstElementChild, { transform: [cur(b.firstElementChild, 'transform'), `scaleX(${i < n ? 1 : 0})`] }, 420, SOFT, i < n ? i * 40 : 0); }); }
    fade(bars, n && !s && !over ? 1 : 0, n && !s && !over ? 200 : 110, n && !s && !over && seg ? 130 : 0);
    onLayout({ step: name, st, compact: compact(), over });
  }

  // ---------- ввод ----------
  // Поле — обычное: буквы, курсор, выделение и «Вставить» — как в телефоне по умолчанию (28.12, владелец). Рисованные буквы
  // (track) появляются поверх, только пока играет ответ: зелёный пробегает по ним или они краснеют.
  const live = () => [...track.children];
  const blink = (e) => { e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; };
  const glyphOf = (c) => { const e = document.createElement('span'); if (st.kind === 'password' && !shown) e.className = 'ac-star'; else e.textContent = c; return e; };
  function play() {
    if (st.kind === 'code') return;
    track.replaceChildren(...[...val].map(glyphOf)); row.classList.add('play');
    track.style.left = `${Math.min(0, q('.ac-text').offsetWidth - track.offsetWidth)}px`; // длинная почта — виден её конец, как в поле
  }
  const dropLetter = (e, d = 0) => an(e, { opacity: [1, 0], transform: ['none', 'translateY(13px) scale(.7)'], filter: ['blur(0px)', 'blur(4px)'] }, 190, EASE, d);
  const putCell = (i, d) => cells[i].b.forEach((b) => { b.textContent = d; an(b, { opacity: [1, 1], transform: ['none', 'none'], filter: ['none', 'none'] }, 1); });
  const dropCell = (i, d = 0) => cells[i].b.forEach((b) => an(b, { opacity: [1, 0], transform: ['none', 'translateY(13px) scale(.8)'], filter: ['blur(0px)', 'blur(5px)'] }, 200, EASE, d));
  function focusCell(i, jump) {
    const r = q('.ac-ring'), c = q('.ac-ccaret');
    if (i > 5 || !focused) { fade(r, 0, 140); fade(c, 0, 60); return; }
    const x = cells[i].e.offsetLeft;
    if (jump || +cur(r, 'opacity') < 0.05) { an(r, { opacity: [0, 1], transform: [`translateX(${x}px) scale(.94)`, `translateX(${x}px)`] }, 320); an(c, { opacity: [0, 1], transform: [`translateX(${x}px)`, `translateX(${x}px)`] }, 160); } else { an(r, { transform: [cur(r, 'transform'), `translateX(${x}px)`] }, 300); an(c, { transform: [cur(c, 'transform'), `translateX(${x}px)`] }, 90, EASE); }
    blink(c.firstElementChild);
  }
  let failed = false; // показана ошибка: начали вводить заново — возвращаем обычные слова
  const calm = () => { if (!failed) return; failed = false; swap('.ac-title', text(st.title)); swap('.ac-sub', text(st.sub), 30); swap('.ac-note', noteOf(), 60); };
  function setVal(v) {
    if (st.kind === 'code') { for (let i = 0; i < 6; i++) if (v[i] !== val[i]) putCell(i, v[i] || ''); val = v; focusCell(v.length); } else { val = v; label(); }
    check();
  }
  let up = false;
  const label = () => { const on = focused || !!val; if (on === up) return; up = on; an(q('.ac-label'), { transform: [cur(q('.ac-label'), 'transform'), on ? 'translateY(-10px) scale(.76)' : 'none'] }, 300); };
  function check() {
    if (st.rules) { const r = RULES.map(([, t]) => t(val)); $$('.ac-note > span:last-child .ac-rule', host).forEach((e, i) => e.classList.toggle('on', r[i])); }
    const v = !!st.ok(val) && (!st.consent || agreed());
    btn.setAttribute('aria-disabled', String(!v));
    if (v === valid) return;
    valid = v; paint(v ? blue : null, 170);
    if (v) an(btn, { transform: ['scale(1)', 'scale(1.026)', 'scale(1)'] }, 380, EASE);
    if (st.kind === 'text' || st.kind === 'email') { const t = q('.ac-valid'); an(t, v ? { opacity: [0, 1], transform: ['scale(0)', 'none'] } : { opacity: [1, 0], transform: ['none', 'scale(.4)'] }, v ? 380 : 150, v ? POP : EASE); if (v) an($('path', t), { strokeDashoffset: [1, 0] }, 220, EASE, 130); }
  }
  let blurAt = 0;
  function setFocus(on) {
    clearTimeout(blurAt);
    if (!on) { blurAt = setTimeout(() => { if (alive && document.activeElement !== input) { focused = false; lights(false); label(); layout(); } }, 180); return; }
    const was = focused; focused = true; if (!busy) lights(true); label(); if (!was) layout(); keepVisible(500);
  }
  function lights(on) { // рамка и курсор поля
    if (st.kind === 'code') { focusCell(on ? val.length : 9, on); return; }
    const f = $('.f', field); if ((+cur(f, 'opacity') > 0.5) !== on) an(f, on ? { opacity: [0, 1], transform: ['scale(.985)', 'none'] } : { opacity: [1, 0] }, on ? 320 : 130);
  }
  // Поле шага. Новое поле получает фокус раньше, чем уйдёт прежнее, — клавиатура телефона не прыгает.
  function mount(keep) {
    const old = input; const wrap = q('.ac-input-box'); const code = st.kind === 'code';
    const i = document.createElement('input');
    i.type = st.kind === 'password' ? 'password' : 'text'; i.className = 'ac-input'; i.name = st.name || st.kind; i.setAttribute('autocomplete', code ? 'one-time-code' : st.ac || 'off');
    i.inputMode = code ? 'numeric' : st.kind === 'email' ? 'email' : 'text'; i.maxLength = code ? 6 : st.max || 200; i.enterKeyHint = 'next'; i.spellcheck = false;
    if (st.kind !== 'text') { i.autocapitalize = 'none'; i.setAttribute('autocorrect', 'off'); }
    i.setAttribute('aria-label', st.label || 'Код из письма');
    const had = document.activeElement === old && old; input = i; wrap.append(i); if (had) i.focus({ preventScroll: true });
    $$('.ac-user', wrap).forEach((u) => u.remove()); if (old) old.remove();
    // Почта рядом с паролем — менеджер паролей предложит сохранить и подставит его.
    if (st.kind === 'password' && st.user) { const u = document.createElement('input'); u.type = 'text'; u.name = 'username'; u.autocomplete = 'username'; u.value = st.user(); u.className = 'ac-user'; u.tabIndex = -1; u.setAttribute('aria-hidden', 'true'); wrap.prepend(u); }
    i.onfocus = () => setFocus(true); i.onblur = () => setFocus(false);
    i.oninput = () => { if (busy) { i.value = val; return; } if (code) { const d = i.value.replace(/\D/g, '').slice(0, 6); if (d !== i.value) i.value = d; } else if (st.kind === 'email' && /\s/.test(i.value)) i.value = i.value.replace(/\s/g, ''); if (i.value) calm(); setVal(i.value); if (code && val.length === 6) setTimeout(() => { if (alive && val.length === 6 && input === i) advance(); }, 420); };
    i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); advance(); } };
    track.replaceChildren(); row.classList.remove('play', 'busy'); val = ''; valid = false; shown = false; up = false; q('.ac-label').textContent = st.label || ''; an(q('.ac-label'), { transform: ['none', 'none'] }, 1);
    cells.forEach((c) => c.b.forEach((b) => { b.textContent = ''; })); [...cells.map((c) => c.o), ...cells.map((c) => c.x), $('.o', field), $('.x', field)].forEach((e) => an(e, { opacity: [0, 0] }, 1));
    row.dataset.kind = st.kind; an(q('.ac-valid'), { opacity: [0, 0] }, 1); fade(q('.ac-eye'), 1, 200, 120); setEye(false);
    if (keep) { i.value = keep; setVal(keep); } else check();
    btn.setAttribute('aria-label', st.cta);
  }
  const setEye = (on) => { shown = on; const e = q('.ac-eye'); e.innerHTML = ic(on ? 'eyeOff' : 'eye', 22, 2); e.setAttribute('aria-label', on ? 'Скрыть пароль' : 'Показать пароль'); };
  // Телефон: открылась клавиатура — поднимаем страницу, чтобы кнопка была над ней.
  function keepVisible(ms = 0) { setTimeout(() => { const vv = window.visualViewport; if (!alive || !vv || vv.height > window.innerHeight - 80) return; const r = btn.getBoundingClientRect(); if (r.bottom > vv.height - 10) window.scrollBy({ top: r.bottom - vv.height + 18, behavior: reduced() ? 'auto' : 'smooth' }); }, ms); }
  const onVv = () => keepVisible(60);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onVv);

  // ---------- шаг ----------
  const okNote = (t) => `<span class="ac-safe">${SAFE}${t}</span>`;
  const text = (x) => (typeof x === 'function' ? x() : x || '');
  const noteOf = () => (st.rules ? ruleHTML : text(st.note));
  function timer() { // «Повтор через 0:59» → «Отправить ещё раз»
    clearInterval(clock); if (st.kind !== 'code') return;
    let n = 0;
    clock = setInterval(() => { n += 1; if (st.peek && (n === 28 || n % 40 === 0)) st.peek().then((x) => { if (x && alive && !busy) swap('.ac-help', text(st.help)); }, () => {}); const b = q('.ac-note > span:last-child [data-wait]'); if (!b) return; const left = Math.max(0, Math.ceil((+b.dataset.wait - Date.now()) / 1000)); if (left) b.textContent = `Повтор через ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; else b.outerHTML = '<button type="button" data-act="resend">Отправить ещё раз</button>'; }, 250);
  }
  async function goTo(k, dir = 1, { note = '' } = {}) {
    const from = st; busy = true; failed = false; clearInterval(clock); lights(false); fade(q('.ac-valid'), 0, 120); fade(q('.ac-eye'), 0, 140);
    if (from.kind === 'code') { fade(q('.ac-ring'), 0, 120); cells.forEach((c, i) => an(c.e, { opacity: [1, 0], transform: ['none', `translateY(${-20 * dir}px) scale(.9)`] }, 190, EASE, i * 14)); } else an(field, { opacity: [1, 0], transform: ['none', `translateY(${-30 * dir}px) scale(.88)`], filter: ['blur(0px)', 'blur(4px)'] }, 220, EASE);
    name = k; st = steps[k]; setFigure(st.fig); bump(); sheen(120);
    swap('.ac-title', text(st.title), 0, dir); swap('.ac-sub', text(st.sub), 40, dir); swap('.ac-note', note || noteOf(), 0, dir, 260); swap('.ac-help', text(st.help), 0, dir, 260); if (from.cta !== st.cta || cur(q('.ac-lab'), 'opacity') !== '1') swap('.ac-lab', st.cta, 0, dir);
    paint(null, 200); layout(); onStep(k);
    await pause(200); if (!alive) return;
    busy = false; mount((dir < 0 || st.fill) && st.value ? st.value() : ''); an(field, { filter: ['none', 'none'] }, 1);
    if (st.kind === 'code') cells.forEach((c, i) => an(c.e, { opacity: [0, 1], transform: [`translateY(${22 * dir}px) scale(.86)`, 'none'] }, 420, POP, i * 38)); else an(field, { opacity: [0, 1], transform: [`translateY(${24 * dir}px) scale(.96)`, 'none'] }, 400);
    timer(); if (document.activeElement !== input) input.focus({ preventScroll: true }); lights(focused); label(); keepVisible(480);
  }
  let narrow = null;
  function widen(ms) { const a = an(btn, { width: [`${BTN}px`, `${low.offsetWidth}px`] }, ms); const n = narrow; a.finished.then(() => { a.cancel(); if (n) n.cancel(); }, () => {}); } // дальше ширина — снова из стилей
  function squeeze(txt) { // кнопка сжимается в круг с загрузкой
    an(btn, { transform: ['scale(1)', 'scale(.97)', 'scale(1)'] }, 260, EASE); fade(q('.ac-lab'), 0, 110); narrow = an(btn, { width: [`${low.offsetWidth}px`, `${BTN}px`] }, 560, SOFT, 40);
    an(q('.ac-spin'), { opacity: [0, 1] }, 180, EASE, 90); an(q('.arc'), { strokeDashoffset: [0.68, 0.68] }, 1); swap('.ac-note', txt); bump(1.045, 900); sheen(300, 820);
  }
  function sign() { // верно: дуга замыкается в кольцо, кольцо сменяет галочка
    an(q('.arc'), { strokeDashoffset: [0.68, 0] }, 300); fade(q('.ac-spin'), 0, 130, 300);
    an(q('.ac-bt'), { opacity: [0, 1], transform: ['scale(.7)', 'none'] }, 260, POP, 330); an(q('.ac-bt path'), { strokeDashoffset: [1, 0] }, 260, DRAW, 340);
  }
  function grow() { fade(q('.ac-bt'), 0, 120); widen(560); an(q('.ac-lab'), { opacity: [0, 1] }, 200, EASE, 160); }
  const HOP = [{ transform: 'none', easing: 'cubic-bezier(.2,.8,.3,1)' }, { transform: 'translateY(-5px) scale(1.07)', offset: 0.35, easing: EASE }, { transform: 'none' }];
  function wave() { // верно: зелёный пробегает по полю или клеткам
    paint(green, 280); sign(); fade(q('.ac-eye'), 0, 120); play(); if (fig === 'lock') shackle(!st.shut);
    if (st.kind === 'code') { cells.forEach((c, i) => { fade(c.o, 1, 170, i * 66); an(c.e, HOP, 430, 'linear', i * 66); }); return; }
    an($('.o', field), { opacity: [1, 1], clipPath: ['inset(-12px 100% -24px -12px round 18px)', 'inset(-12px -12px -24px -12px round 18px)'] }, 480, 'cubic-bezier(.4,.1,.3,1)');
    const gap = Math.min(38, 420 / Math.max(1, live().length)); live().forEach((e, i) => { const d = 40 + i * gap; an(e, { color: [cur(e, 'color'), cur(q('.ac-pin'), 'color')] }, 150, EASE, d); an(e, [HOP[0], { ...HOP[1], transform: 'translateY(-5px) scale(1.25)' }, HOP[2]], 400, 'linear', d); });
  }
  async function tick() { tint(1, 210); hideDet(); await pause(330); an(q('.ac-check'), { opacity: [0, 1], transform: ['none', 'none'] }, 40); an(q('.ac-check path'), { strokeDashoffset: [1, 0] }, 230, DRAW); await pause(330); }
  async function advance() {
    if (busy || !st.ok(val) || (st.consent && !agreed())) { if (!busy && st.consent && !agreed() && st.ok(val)) boxes.filter((b) => !on(b)).forEach((b) => an(b.parentNode, { transform: [0, -6, 5, -3, 2, 0].map((x) => `translateX(${x}px)`) }, 380, EASE)); return; }
    if (st.instant) { const r = await st.submit(val); goTo(r.to); return; }
    busy = true; row.classList.add('busy'); failed = false; clearInterval(clock); lights(false); if (q('.ac-title').lastElementChild.textContent !== text(st.title)) { swap('.ac-title', text(st.title)); swap('.ac-sub', text(st.sub), 40); }
    squeeze(st.busy || 'Минутку…');
    let r; // ответ показываем, когда кнопка уже стала кругом
    try { [r] = await Promise.all([st.submit(val), pause(480), narrow.finished]); } catch (e) { if (alive) fail(e); return; }
    if (!alive) return;
    if (r.done) { await success(r.done); return; }
    // Следующий шаг — только после полной анимации: поле зеленеет, фигура получает галочку, внизу — что получилось.
    wave(); swap('.ac-note', okNote(r.mid || 'Готово')); await pause(470); await tick(); bump(1.08, 420); await pause(640);
    an(q('.ac-check'), { opacity: [1, 0], transform: ['none', 'scale(.5)'] }, 150, EASE); await pause(150); tint(0, 220);
    if (!alive) return;
    grow(); goTo(r.to);
  }
  async function success(f) {
    wave(); swap('.ac-note', ''); swap('.ac-help', ''); await pause(470); await tick(); if (!alive) return;
    const page = root.closest('.af'); if (page) page.classList.add('done'); // «назад» и тема больше не нужны
    swap('.ac-title', f.title, 60); swap('.ac-sub', f.sub || '', 110);
    an(q('.ac-fig'), [{ transform: 'none', easing: EASE }, { transform: 'scale(1.14)', offset: 0.3, easing: 'cubic-bezier(.3,0,.2,1)' }, { transform: 'scale(.965)', offset: 0.68, easing: EASE }, { transform: 'none' }], 780, 'linear');
    await pause(170); an(q('.ac-halo.ok'), [{ opacity: 0 }, { opacity: 1, offset: 0.16 }, { opacity: 0.8, offset: 0.5 }, { opacity: 0.22 }], 1700, 'linear'); if (!reduced()) burst(q('.ac-fx'));
    await pause(700); if (!alive) return;
    if (document.activeElement === input) input.blur();
    clearTimeout(blurAt); focused = false; over = true; an(btn, { opacity: [1, 0], transform: ['none', 'scale(.4)'] }, 240, EASE, 40); layout(560);
    await pause(90); const w = row.offsetWidth;
    if (st.kind === 'code') cells.forEach((c, i) => { const k = i - 2.5; an(c.e, { transform: ['none', `translateX(${-k * w * 0.153}px) scale(.8)`] }, 400, 'cubic-bezier(.5,0,.6,1)', (Math.abs(k) - 0.5) * 34); an(c.e, { opacity: [1, 0] }, 170, EASE, 50 + (Math.abs(k) - 0.5) * 26); }); else {
      fade(q('.ac-label'), 0, 150); live().forEach((e, i) => an(e, { transform: ['none', `translateX(${(w / 2 - 18 - e.offsetLeft - e.offsetWidth / 2) * 0.85}px) scale(.6)`], opacity: [1, 0] }, 380, 'cubic-bezier(.5,0,.6,1)', i * 8));
      an(field, { transform: ['none', 'scale(.36, .86)'] }, 380, 'cubic-bezier(.5,0,.6,1)'); an(field, { opacity: [1, 0] }, 190, EASE, 200);
    }
    await pause(320); an(q('.ac-pill'), { clipPath: ['inset(0 36% round 18px)', 'inset(0 0% round 18px)'], opacity: [0, 1] }, 420); q('.ac-pin > span:last-child').textContent = f.pill;
    await pause(120); const [dot, t] = q('.ac-pin').children;
    an(dot, [{ opacity: 0, transform: 'scale(0)' }, { opacity: 1, offset: 0.2 }, { opacity: 1, transform: 'none' }], 420, POP); swap('.ac-note', okNote(f.safe), 60);
    an(t, { opacity: [0, 1], transform: ['translateX(-8px)', 'none'] }, 320, SOFT, 110); an($('path', dot), { strokeDashoffset: [1, 0] }, 280, EASE, 260);
    await pause(1500); if (alive && f.then) f.then(); // дать прочитать и доиграть вспышке
  }
  async function fail(e) {
    const bad = e.bad || { title: 'Не получилось', sub: String(html`${e.message}`), note: '', keep: true }; play(); const chars = live(); const ink = cur(q('.ac-err-ink'), 'color');
    paint(red, 300); tint(2, 170); an(q('.ac-halo.no'), [{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0.75, offset: 0.55 }, { opacity: 0 }], 1250, 'linear');
    an(row, { transform: [0, -10, 9, -7, 5, -3, 1.5, 0].map((x) => `translateX(${x}px)`) }, 560, 'cubic-bezier(.3,.3,.5,1)'); if (navigator.vibrate) navigator.vibrate(30);
    if (st.kind === 'code') cells.forEach((c, i) => fade(c.x, 1, 130, i * 28)); else { fade($('.x', field), 1, 130); chars.forEach((x, i) => an(x, { color: [cur(x, 'color'), ink] }, 120, EASE, i * 18)); }
    $$('.ac-wave', host).forEach((w, i) => an(w, [{ opacity: 0, transform: 'none' }, { opacity: i ? 0.6 : 0.95, offset: 0.06 }, { opacity: 0.5, offset: 0.5 }, { opacity: 0, transform: 'scale(1.12, 1.8)' }], 760, 'cubic-bezier(.2,.6,.4,1)', i * 130));
    an(q('.ac-tilt'), { transform: [0, -7, 6, -4, 2.5, -1, 0].map((x) => `rotate(${x}deg)`) }, 620, EASE); hideDet();
    fade(q('.ac-spin'), 0, 100); an(q('.ac-bx'), { opacity: [0, 1], transform: ['rotate(-90deg) scale(.5)', 'none'] }, 380, POP, 60);
    swap('.ac-title', bad.title, 40); swap('.ac-sub', bad.sub, 80); swap('.ac-note', '');
    an(q('.ac-cross'), { opacity: [0, 1], transform: ['none', 'none'] }, 30, EASE, 130); $$('.ac-cross path', host).forEach((p, i) => { an(p, { strokeDashoffset: [1, 0] }, 130, DRAW, 140 + i * 130); an(p, { opacity: [0, 1] }, 20, 'linear', 140 + i * 130); });
    await pause(430); swap('.ac-note', bad.note ? errNote(bad.note) : noteOf()); await pause(1000); if (!alive) return;
    if (st.kind === 'code') for (let i = 5; i >= 0; i--) { const d = (5 - i) * 55; dropCell(i, d); fade(cells[i].x, 0, 240, d + 90); } else { if (!bad.keep) chars.forEach((x, i) => dropLetter(x, (chars.length - 1 - i) * Math.min(45, 400 / chars.length))); else chars.forEach((x) => an(x, { color: [ink, cur(q('.ac-title'), 'color')] }, 240, EASE, 200)); fade($('.x', field), 0, 300, 240); }
    await pause(480); tint(0, 220); an(q('.ac-cross'), { opacity: [1, 0], transform: ['none', 'scale(.5)'] }, 150, EASE); setFigure(st.fig); bump(1.04, 500);
    await pause(140); if (!alive) return;
    row.classList.remove('play', 'busy'); track.replaceChildren();
    if (!bad.keep || st.kind === 'code') { val = ''; input.value = ''; up = !focused; label(); swap('.ac-sub', text(st.sub)); }
    valid = false; busy = false; failed = true; if (focused) lights(true); paint(null, 200); check(); timer();
    an(q('.ac-bx'), { opacity: [1, 0], transform: ['none', 'scale(.7)'] }, 150, EASE); widen(620); an(q('.ac-lab'), { opacity: [0, 1] }, 260, EASE, 60);
  }

  // ---------- нажатия ----------
  btn.onmousedown = (e) => e.preventDefault(); btn.onclick = advance; row.onsubmit = (e) => { e.preventDefault(); advance(); };
  q('.ac-eye').onmousedown = (e) => e.preventDefault();
  q('.ac-eye').onclick = () => {
    if (busy) return; const at = input.selectionEnd; setEye(!shown); input.type = shown ? 'text' : 'password'; if (focused) { input.focus({ preventScroll: true }); input.setSelectionRange(at, at); }
  };
  boxes.forEach((b) => { b.onclick = () => { b.setAttribute('aria-pressed', String(!on(b))); check(); }; });
  root.addEventListener('click', (e) => {
    const s = e.target.closest('[data-seg]'); if (s && !busy && s.dataset.seg !== st.seg) { const k = Object.keys(steps).find((x) => steps[x].seg === s.dataset.seg); goTo(k, k === start ? -1 : 1); return; }
    const a = e.target.closest('[data-act]'); if (!a || busy) return; e.preventDefault();
    if (a.dataset.act === 'back') back(); else if (a.dataset.act === 'help') st.onHelp().then(() => { if (alive) swap('.ac-help', text(st.help)); }); else if (a.dataset.act === 'resend') st.resend().then(() => { swap('.ac-note', noteOf()); timer(); }, (x) => swap('.ac-note', errNote(html`${x.message}`)));
  });
  function back() { if (busy || over || !st.prev) return false; goTo(st.prev, -1); return true; }

  root.insertAdjacentHTML('beforeend', '<i class="ac-err-ink" hidden></i>');
  for (const [s, h] of [['.ac-title', text(st.title)], ['.ac-sub', text(st.sub)], ['.ac-note', noteOf()], ['.ac-help', text(st.help)], ['.ac-lab', st.cta]]) q(s).innerHTML = `<span>${h}</span>`;
  setFigure(st.fig); busy = false; mount(st.value ? st.value() : ''); layout(1); timer();
  return { back, advance, focus: () => input.focus({ preventScroll: true }), get step() { return name; }, get busy() { return busy || over; }, destroy() { alive = false; clearInterval(clock); clearTimeout(blurAt); if (window.visualViewport) window.visualViewport.removeEventListener('resize', onVv); } };
}

// Подпись под клетками кода: «Не пришёл код? Повтор через 0:59».
export const codeNote = (until) => `Не пришёл код? <b data-wait="${until}">${until > Date.now() ? 'Повтор через минуту' : ''}</b>`;
// Почта под заголовком и «Изменить» — назад, к шагу почты.
// Длинный адрес укорачиваем перед «@»: опечатки чаще всего в конце — gmail.con, yanded.ru (28.12).
export const mailChip = (email) => String(html`<span class="ac-mail cut"><i>${email.split('@')[0]}</i><b>@${email.split('@')[1] || ''}</b></span> <button type="button" data-act="back">Изменить</button>`);
