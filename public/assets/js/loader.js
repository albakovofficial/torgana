// Загрузка Торганы (26.12, по видео владельца; прежняя — знак с полоской — убрана): логотип по центру, внизу дуга то
// вытягивается почти в кольцо, то сжимается. Без задержек: работа закончилась — загрузка тает сразу. Числа — замер видео,
// те же, что LoaderArc в приложении: отметки каждые 0,1 с — начало дуги (оборот 1,5 с) и её длина (круг 6 с), градусы.
import { logo } from './icons.js';

const TURN = [318, 336, 354, 372, 390, 408, 426, 446, 495, 542, 588, 606, 624, 642, 660, 678];
const SPAN = [126, 135, 144, 153, 162, 172, 181, 190, 199, 209, 217, 227, 237, 246, 255, 263, 273, 282, 292, 301, 309, 320, 329, 324, 311, 281, 245, 213, 188, 167, 150, 136, 124, 114, 105, 96, 90, 83, 79, 73, 69, 67, 64, 61, 59, 56, 55, 54, 53, 52, 51, 51, 50, 61, 69, 79, 89, 98, 107, 117];

export function veil(title = '') {
  const el = document.createElement('div'); el.className = 'veil'; el.setAttribute('role', 'status'); el.setAttribute('aria-label', title || 'Загрузка');
  el.innerHTML = `${String(logo()).replace('<a href="/"', '<span').replace(/<\/a>$/, '</span>')}<svg class="ldr" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" pathLength="360"/></svg>`;
  document.body.append(el);
  const c = el.querySelector('circle');
  c.animate({ transform: TURN.map((a) => `rotate(${a - 84}deg)`) }, { duration: 1500, iterations: Infinity });
  c.animate({ strokeDasharray: [...SPAN, SPAN[0]].map((d) => `${d - 12} 360`) }, { duration: 6000, iterations: Infinity });
  el.animate({ opacity: [0, 1] }, { duration: 140 });
  return async () => { await el.animate({ opacity: [1, 0] }, { duration: 220, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {}); el.remove(); };
}
