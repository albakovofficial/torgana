// Анимации входа: «Входим…» с белым шаром. Поле пароля — в pwfield.js, код из письма — в code.js,
// «Забыли пароль?» — в forgot.js.
import { html, raw } from './core.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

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
