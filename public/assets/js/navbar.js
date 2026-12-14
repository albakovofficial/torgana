// Нижнее меню на телефоне (1.83.0, холст «Торгана — меню и код из письма», версия 3): открытый раздел — синий
// шарик над панелью, под ним в панели плавный вырез. При переходе шарик с вырезом едут к другой иконке на пружине,
// на ходу шарик чуть сплющивается, значок в нём поворачивается, как у катящегося шара. Панель полупрозрачная.
// Разметка перерисовывается при каждом переходе (renderBottomNav из router.js), положение шарика живёт здесь.
import { $, $$, S, ava, html, raw } from './core.js';
import { ic } from './icons.js';

const H = 64; // высота панели
const spring = { x: null, v: 0, target: 0, depth: 0, dv: 0, dTarget: 0, raf: 0, last: 0 };
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Вырез под шариком: сверху плавно вниз и обратно (кривые с горизонтальными касательными — без изломов).
function notchPath(x, d, a) {
  return `M${x - a} -4 L${x - a} 0 C${x - a + 22} 0 ${x - 30} ${d} ${x} ${d} C${x + 30} ${d} ${x + a - 22} 0 ${x + a} 0 L${x + a} -4 Z`;
}
function edgePath(x, d, a) {
  return `M${x - a} .5 C${x - a + 22} .5 ${x - 30} ${d + 0.5} ${x} ${d + 0.5} C${x + 30} ${d + 0.5} ${x + a - 22} .5 ${x + a} .5`;
}

function paint() {
  const nav = $('#bottom-nav');
  if (!nav) return;
  const w = nav.clientWidth;
  if (!w) return; // на компьютере меню скрыто
  const s = Math.min(Math.abs(spring.v) / 2600, 0.14); // скорость → сплющивание
  const d = spring.depth * (1 - s * 1.05);
  const a = 52 + s * 30;
  const x = spring.x ?? w / 2;
  const svg = $('.bn-shape', nav);
  if (svg) {
    svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
    $('.bn-bg', svg).setAttribute('width', w - 1);
    $('.bn-clip rect', svg).setAttribute('width', w);
    $('.bn-mask rect', svg).setAttribute('width', w);
    $('.bn-notch', svg).setAttribute('d', notchPath(x, d, a));
    $('.bn-edge', svg).setAttribute('d', edgePath(x, d, a));
  }
  // Матовое стекло под панелью: тот же силуэт (скруглённый прямоугольник без выреза) — clip-path с evenodd.
  const glass = $('.bn-glass', nav);
  if (glass) {
    const R = H / 2;
    glass.style.clipPath = `path(evenodd, 'M${R} 0H${w - R}A${R} ${R} 0 0 1 ${w - R} ${H}H${R}A${R} ${R} 0 0 1 ${R} 0Z M${x - a} 0C${x - a + 22} 0 ${x - 30} ${d} ${x} ${d}C${x + 30} ${d} ${x + a - 22} 0 ${x + a} 0Z')`;
  }
  const bub = $('.bn-bubble', nav);
  if (bub) {
    const show = spring.depth / 38;
    bub.style.transform = `translate(${(x - 28).toFixed(1)}px, ${(-s * 16).toFixed(2)}px) scale(${((1 + s) * show).toFixed(3)}, ${((1 - s * 0.6) * show).toFixed(3)})`;
    bub.style.opacity = String(Math.min(1, show * 1.4));
    const icn = $('.bn-bub-i', bub);
    if (icn) icn.style.transform = `perspective(200px) rotateY(${Math.max(-75, Math.min(75, spring.v * 0.09)).toFixed(1)}deg)`;
  }
  // Иконки рядом с шариком гаснут и чуть уменьшаются — шарик «забирает» их место.
  $$('.bn-item', nav).forEach((el) => {
    const cx = el.offsetLeft + el.offsetWidth / 2;
    const near = spring.depth > 1 ? Math.min(1, Math.abs(x - cx) / 44) : 1;
    const i = $('.bn-i', el);
    if (i) { i.style.opacity = near.toFixed(3); i.style.transform = `scale(${(0.7 + 0.3 * near).toFixed(3)})`; }
  });
}

function step(t) {
  const dt = Math.min(0.032, (t - spring.last) / 1000);
  spring.last = t;
  const k = 340, c = 29; // быстро, с лёгким перелётом, без дрожи
  spring.v += (-k * (spring.x - spring.target) - c * spring.v) * dt;
  spring.x += spring.v * dt;
  spring.dv += (-260 * (spring.depth - spring.dTarget) - 30 * spring.dv) * dt;
  spring.depth += spring.dv * dt;
  const done = Math.abs(spring.v) < 3 && Math.abs(spring.x - spring.target) < 0.3 && Math.abs(spring.depth - spring.dTarget) < 0.2 && Math.abs(spring.dv) < 3;
  if (done) { spring.x = spring.target; spring.v = 0; spring.depth = spring.dTarget; spring.dv = 0; spring.raf = 0; paint(); return; }
  paint();
  spring.raf = requestAnimationFrame(step);
}

function moveTo(x, on) {
  spring.target = x;
  spring.dTarget = on ? 38 : 0;
  if (spring.x === null || reduce()) {
    spring.x = x; spring.v = 0; spring.depth = spring.dTarget; spring.dv = 0;
    paint();
    return;
  }
  if (!spring.raf) { spring.last = performance.now(); spring.raf = requestAnimationFrame(step); }
}

export function renderBottomNav() {
  const nav = $('#bottom-nav');
  if (!nav) return;
  const p = location.pathname;
  const me = S.user ? html`<span class="bn-ava-w">${ava(S.user, 'bn-ava')}</span>` : null;
  const items = [
    { href: '/', icon: 'home', label: 'Главная', on: p === '/' || p === '/search' },
    { href: '/favorites', icon: 'heart', label: 'Избранное', on: p === '/favorites' },
    { href: '/new', icon: 'plus', label: 'Разместить объявление', on: p === '/new' },
    { href: '/messages', icon: 'chat', label: 'Сообщения', on: p.startsWith('/messages'), badge: true },
    { href: S.user ? '/profile' : '/login', icon: 'user', label: 'Профиль', on: S.user ? p.startsWith('/profile') : p === '/login', me }
  ];
  const cur = items.find((i) => i.on);
  const glyph = (i, size, w) => (i.me ? i.me : i.icon === 'plus' ? ic('plusCircle', size, w) : ic(i.icon, size, w));
  nav.innerHTML = String(html`
    <span class="bn-glass" aria-hidden="true"></span>
    <svg class="bn-shape" aria-hidden="true" height="${H}" preserveAspectRatio="none">
      <defs>
        <mask class="bn-mask" id="bn-mask"><rect x="0" y="0" height="${H}" rx="${H / 2}" fill="#fff"/><path class="bn-notch" fill="#000"/></mask>
        <clipPath class="bn-clip" id="bn-clip"><rect x="0" y="0" height="${H}" rx="${H / 2}"/></clipPath>
      </defs>
      <rect class="bn-bg" x=".5" y=".5" height="${H - 1}" rx="${H / 2 - 0.5}" mask="url(#bn-mask)"/>
      <path class="bn-edge" fill="none" clip-path="url(#bn-clip)"/>
    </svg>
    ${items.map((i) => html`<a href="${i.href}" class="bn-item ${i.on ? 'on' : ''}" aria-label="${i.label}"${i.on ? raw(' aria-current="page"') : ''}><span class="bn-i">${glyph(i, 24, 1.9)}${i.badge ? html`<span class="badge ${S.unread ? '' : 'hidden'}" data-unread>${S.unread}</span>` : ''}</span></a>`)}
    <span class="bn-bubble" aria-hidden="true"><span class="bn-bub-i">${cur ? glyph(cur, 24, 2.1) : ''}</span></span>`);
  // Центр открытого раздела — после раскладки (ширина панели зависит от экрана).
  requestAnimationFrame(() => {
    const links = $$('.bn-item', nav);
    const k = items.findIndex((i) => i.on);
    const el = links[k >= 0 ? k : 0];
    if (!el) return;
    moveTo(el.offsetLeft + el.offsetWidth / 2, k >= 0);
    paint();
  });
}

// Поворот экрана или смена ширины — шарик встаёт над своей иконкой без анимации.
window.addEventListener('resize', () => { spring.x = null; renderBottomNav(); });
