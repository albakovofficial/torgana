// Анимации входа (1.84.0, холст «Торгана — меню и код из письма», версия 3): «Входим…» со знаком-монетой,
// кнопка-кружок, конверт, условия нового пароля. Поле пароля — в pwfield.js, код из письма — в code.js.
import { $, $$, html, raw } from './core.js';
import { ic } from './icons.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// «Входим…» поверх размытого экрана (1.90.0 — по видео владельца, знак на белом шаре): экран за 0,18 с размывается
// и светлеет, появляется белый шар со знаком Торганы — шар вращается на месте (знак проплывает по шару и остаётся
// прямым, свет и тень стоят),
// у «Входим» бегут точки. Возвращает функцию, которая плавно убирает вуаль — лента проступает сквозь неё.
const LOGO = '<svg width="34" height="38" viewBox="250 210 524 620" fill="none" aria-hidden="true"><path d="M357 303H667M512 303V524" stroke="#316BFF" stroke-width="124" stroke-linecap="round"/><path d="M320 663C420 782 604 782 704 663" stroke="#FF5A4E" stroke-width="86" stroke-linecap="round"/></svg>';
export const ball = () => `<span class="ball-w"><span class="ball"><span class="ball-m">${LOGO}</span><span class="ball-m">${LOGO}</span></span><span class="ball-sh"></span></span>`;

export function veil(title = 'Входим', sub = 'Готовим вашу ленту') {
  const el = document.createElement('div');
  el.className = 'veil';
  el.setAttribute('role', 'status');
  const word = title.replace(/[.…]+$/, '');
  el.innerHTML = String(html`${raw(ball())}<b class="veil-t">${word}<span class="veil-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></b><span class="veil-s">${sub}</span>`);
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
  return async () => { el.classList.remove('on'); el.classList.add('off'); await wait(260); el.remove(); };
}

// Кнопка сжимается в круг со спиннером; ok() — круг зеленеет с галочкой; back() — возвращается как была.
export function morph(btn) {
  if (reduce()) return { ok: async () => {}, back: () => {} };
  const w = btn.offsetWidth;
  btn.style.width = `${w}px`;
  btn.classList.add('morphing');
  void btn.offsetWidth;
  btn.dataset.label = btn.textContent;
  btn.classList.add('morph');
  btn.style.width = '56px';
  return {
    async ok() { btn.classList.add('morph-ok'); await wait(700); },
    back() { btn.classList.remove('morph', 'morph-ok'); btn.style.width = `${w}px`; setTimeout(() => { btn.classList.remove('morphing'); btn.style.width = ''; }, 500); }
  };
}

// Новый пароль: список условий с галочками и полоска из четырёх частей (спецсимвол — желательно).
export function pwRules(input, box) {
  const RULES = [['Не меньше 8 символов', (p) => p.length >= 8], ['Заглавная буква', (p) => /[A-ZА-ЯЁ]/.test(p)], ['Цифра', (p) => /\d/.test(p)], ['Спецсимвол — желательно: ! ? # -', (p) => /[^A-Za-zА-Яа-яЁё0-9]/.test(p)]];
  box.innerHTML = String(html`<div class="pw-segs" aria-hidden="true"><i></i><i></i><i></i><i></i></div><ul class="pw-rules">${RULES.map(([t]) => html`<li><span class="pw-tick" aria-hidden="true">${ic('check', 14, 3)}</span>${t}</li>`)}</ul>`);
  const paint = () => {
    const p = input.value;
    const met = RULES.map(([, f]) => f(p));
    const n = met.filter(Boolean).length;
    box.dataset.n = String(n);
    $$('.pw-rules li', box).forEach((li, i) => li.classList.toggle('on', met[i]));
    $$('.pw-segs i', box).forEach((s, i) => s.classList.toggle('on', i < n));
  };
  input.addEventListener('input', paint);
  paint();
}

// Конверт с письмом, которое выезжает (экран «Проверьте почту»).
export const envelope = () => `<svg class="env" width="150" height="140" viewBox="0 0 150 140" aria-hidden="true"><rect x="15" y="52" width="120" height="82" rx="14" fill="#2F5BFF"/><path d="M15 66 L75 22 L135 66 Z" fill="#2449D8" stroke="#2449D8" stroke-width="8" stroke-linejoin="round"/><g class="env-letter"><rect x="32" y="40" width="86" height="70" rx="8" fill="#fff"/><rect x="44" y="54" width="40" height="5" rx="2.5" fill="#101318"/><rect x="44" y="66" width="62" height="4" rx="2" fill="#C9CFDA"/><rect x="44" y="76" width="50" height="4" rx="2" fill="#C9CFDA"/><rect x="44" y="88" width="34" height="9" rx="4.5" fill="#FF8A3D"/></g><path d="M15 72 L75 108 L135 72 V120 A14 14 0 0 1 121 134 H29 A14 14 0 0 1 15 120 Z" fill="#4C80FF"/></svg>`;
