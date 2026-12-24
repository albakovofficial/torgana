// Нижнее меню на телефоне (1.83.0, холст «Торгана — меню и код из письма», версия 3; 1.87.0 — движение по видео
// владельца, сверено кадр в кадр): открытый раздел — синий шарик над стеклянной панелью, под ним плавный вырез.
// При переходе значок в шарике сразу гаснет, пустой шарик с вырезом быстро и мягко (≈0,1–0,2 с, без перелёта)
// едет к новой иконке, по прибытии в нём «распускается» новый значок с лёгким перелётом. Иконка, с которой шарик
// уехал, проявляется в панели; та, к которой он подъезжает, гаснет под ним. Без сплющивания и поворотов.
// Разметка перерисовывается при каждом переходе (renderBottomNav из router.js), положение шарика живёт здесь.
import { $, $$, S, ava, html, raw } from './core.js';
import { ic } from './icons.js';

const H = 64; // высота панели
const D = 38; // глубина выреза
const m = { x: null, from: 0, to: 0, t0: 0, dur: 0, depth: 0, dFrom: 0, dTo: 0, pop: -1, raf: 0 };
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const outCubic = (t) => 1 - Math.pow(1 - t, 3);
const outQuint = (t) => 1 - Math.pow(1 - t, 5);
// Значок в шарике: из 0,45 в 1 с перелётом ≈7%.
const popBack = (t) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

// Вырез под шариком: сверху плавно вниз и обратно (кривые с горизонтальными касательными — без изломов).
function notchPath(x, d, a) {
  return `M${x - a} -4 L${x - a} 0 C${x - a + 24} 0 ${x - 31} ${d} ${x} ${d} C${x + 31} ${d} ${x + a - 24} 0 ${x + a} 0 L${x + a} -4 Z`;
}
function edgePath(x, d, a) {
  return `M${x - a} .75 C${x - a + 24} .75 ${x - 31} ${d + 0.75} ${x} ${d + 0.75} C${x + 31} ${d + 0.75} ${x + a - 24} .75 ${x + a} .75`;
}

function paint(now = performance.now()) {
  const nav = $('#bottom-nav');
  if (!nav) return;
  const w = nav.clientWidth;
  if (!w) return; // на компьютере меню скрыто
  const d = m.depth, a = 54;
  const x = m.x ?? w / 2;
  const svg = $('.bn-shape', nav);
  if (svg) {
    svg.setAttribute('viewBox', `0 0 ${w} ${H}`);
    $('.bn-bg', svg).setAttribute('width', w - 1);
    $('.bn-rim', svg).setAttribute('width', w - 3);
    $('.bn-clip rect', svg).setAttribute('width', w);
    $('.bn-mask rect', svg).setAttribute('width', w);
    $('.bn-notch', svg).setAttribute('d', notchPath(x, d, a));
    $('.bn-edge', svg).setAttribute('d', edgePath(x, d, a));
  }
  // Матовое стекло под панелью: снаружи — скруглённая панель, внутри — «всё, кроме выреза». Два clip-path
  // пересекаются, поэтому у крайних иконок вырез не выходит за край панели (раньше там проступал кусок стекла).
  const glass = $('.bn-glass', nav);
  if (glass) {
    const R = H / 2;
    glass.style.clipPath = `path('M${R} 0H${w - R}A${R} ${R} 0 0 1 ${w - R} ${H}H${R}A${R} ${R} 0 0 1 ${R} 0Z')`;
    const inner = glass.firstElementChild;
    if (inner) inner.style.clipPath = `path(evenodd, 'M-80 -10H${w + 80}V${H + 10}H-80Z M${x - a} 0C${x - a + 24} 0 ${x - 31} ${d} ${x} ${d}C${x + 31} ${d} ${x + a - 24} 0 ${x + a} 0Z')`;
  }
  const bub = $('.bn-bubble', nav);
  if (bub) {
    const show = d / D;
    bub.style.transform = `translate(${(x - 26).toFixed(1)}px, 0) scale(${show.toFixed(3)})`;
    bub.style.opacity = String(Math.min(1, show * 1.4));
    const icn = $('.bn-bub-i', bub);
    if (icn) {
      const t = m.pop < 0 ? 1 : Math.max(0, Math.min(1, (now - m.pop) / 150));
      icn.style.opacity = Math.min(1, t * 2.2).toFixed(3);
      icn.style.transform = `scale(${(0.45 + 0.55 * popBack(t)).toFixed(3)})`;
    }
  }
  // Иконка под шариком гаснет; с которой шарик уехал — проявляется по мере того, как он отъезжает.
  $$('.bn-item', nav).forEach((el) => {
    const cx = el.offsetLeft + el.offsetWidth / 2;
    const near = d > 1 ? Math.min(1, Math.max(0, (Math.abs(x - cx) - 8) / 40)) : 1;
    const i = $('.bn-i', el);
    if (i) { i.style.opacity = near.toFixed(3); i.style.transform = `scale(${(0.82 + 0.18 * near).toFixed(3)})`; }
  });
}

function step(now) {
  const t = Math.min(1, (now - m.t0) / m.dur);
  m.x = m.from + (m.to - m.from) * outQuint(t);
  m.depth = m.dFrom + (m.dTo - m.dFrom) * outCubic(Math.min(1, (now - m.t0) / 200));
  paint(now);
  if (now < m.t0 + Math.max(m.dur, 200) || (m.pop >= 0 && now < m.pop + 160)) { m.raf = requestAnimationFrame(step); return; }
  m.x = m.to; m.depth = m.dTo; m.pop = -1; m.raf = 0;
  paint(now);
}

function moveTo(x, on) {
  const now = performance.now();
  const dTo = on ? D : 0;
  if (m.x === null || reduce()) {
    m.x = x; m.depth = dTo; m.pop = -1;
    paint(now);
    return;
  }
  const moving = Math.abs(x - m.x) > 0.5;
  m.from = m.x; m.to = x; m.dFrom = m.depth; m.dTo = dTo; m.t0 = now;
  m.dur = 105 + Math.min(120, Math.abs(x - m.x) * 0.3);
  // Новый значок появляется, когда шарик почти доехал.
  m.pop = moving || m.depth < D ? now + (moving ? m.dur - 30 : 60) : -1;
  if (!m.raf) m.raf = requestAnimationFrame(step);
  paint(now);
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
    <span class="bn-glass" aria-hidden="true"><i></i></span>
    <svg class="bn-shape" aria-hidden="true" height="${H}" preserveAspectRatio="none">
      <defs>
        <mask class="bn-mask" id="bn-mask"><rect x="0" y="0" height="${H}" rx="${H / 2}" fill="#fff"/><path class="bn-notch" fill="#000"/></mask>
        <clipPath class="bn-clip" id="bn-clip"><rect x="0" y="0" height="${H}" rx="${H / 2}"/></clipPath>
      </defs>
      <rect class="bn-bg" x=".5" y=".5" height="${H - 1}" rx="${H / 2 - 0.5}" mask="url(#bn-mask)"/>
      <rect class="bn-rim" x="1.5" y="1.5" height="${H - 3}" rx="${H / 2 - 1.5}" mask="url(#bn-mask)"/>
      <path class="bn-edge" fill="none" clip-path="url(#bn-clip)"/>
    </svg>
    ${items.map((i) => html`<a href="${i.href}" class="bn-item ${i.on ? 'on' : ''}" aria-label="${i.label}"${i.on ? raw(' aria-current="page"') : ''}><span class="bn-i">${glyph(i, 23, 1.7)}${i.badge ? html`<span class="badge ${S.unread ? '' : 'hidden'}" data-unread>${S.unread}</span>` : ''}</span></a>`)}
    <span class="bn-bubble" aria-hidden="true"><span class="bn-bub-i">${cur ? glyph(cur, 24, 2) : ''}</span></span>`);
  // Центр открытого раздела — после раскладки (ширина панели зависит от экрана).
  requestAnimationFrame(() => {
    const links = $$('.bn-item', nav);
    const k = items.findIndex((i) => i.on);
    const el = links[k >= 0 ? k : 0];
    if (!el) return;
    moveTo(el.offsetLeft + el.offsetWidth / 2, k >= 0);
  });
}

// Поворот экрана или смена ширины — шарик встаёт над своей иконкой без анимации.
// 24.12: только при смене ширины. В Safari на iPhone «resize» идёт всё время, пока при прокрутке раскрывается
// и прячется адресная строка (меняется высота) — панель перерисовывалась заново и мигала (видео владельца).
let navW = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === navW) return;
  navW = window.innerWidth; m.x = null; renderBottomNav();
});
