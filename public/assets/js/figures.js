// Фигуры (26.12, выбор владельца «вместо щита — своя фигура на каждом экране»): человек, конверт, замок, ключ.
// Каждая нарисована в трёх цветах — синяя, зелёная (получилось), красная (не подошло); authcard.js плавно меняет цвет.
// Те же фигуры — в приложении (Design/Figures.swift): правите контур здесь — поправьте и там.
const rr = (x, y, w, h, r) => `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

// Сетка 80 × 92. d — контур, gloss — блик [x, y, rx, ry], cy — центр галочки и крестика, back — что позади, det — белые детали.
export const FIGURES = {
  user: { d: `${circle(40, 25, 20)}M6 80C6 62 21 51 40 51S74 62 74 80Q74 90 64 90H16Q6 90 6 80Z`, gloss: [30, 16, 30, 18], cy: 47 },
  mail: {
    d: rr(1, 27, 78, 59, 15), gloss: [30, 32, 50, 22], cy: 58,
    back: () => '<g class="ac-letter"><rect x="12" y="7" width="56" height="56" rx="8" fill="#eef2ff" stroke="#2a47c9" stroke-opacity=".22"/><path d="M22 17.5h24M22 25h36" stroke="#2a47c9" stroke-opacity=".42" stroke-width="3.4" stroke-linecap="round"/></g>',
    det: '<path d="M9 38l25.500 20.500a9 9 0 0 0 11 0L71 38" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'
  },
  lock: {
    d: rr(6, 38, 68, 52, 17), gloss: [28, 43, 44, 19], cy: 64,
    back: (c) => `<g class="ac-shackle"><path d="M21 46V25a19 19 0 0 1 38 0v21" fill="none" stroke="${c[1]}" stroke-width="10.5"/><path d="M18.5 44V25A21.5 21.5 0 0 1 36 4" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="2.6" stroke-linecap="round"/></g>`,
    det: '<path d="M40 54a7 7 0 0 1 3.5 13.1V74a3.5 3.5 0 0 1-7 0v-6.9A7 7 0 0 1 40 54Z" fill="#fff"/>'
  },
  // solid — в зелёном и красном цвете без отверстия: галочка и крестик встают в головку ключа (mark — их размер)
  key: { d: `M33 50A25 25 0 1 1 47 50V54H54Q57 54 57 57V61Q57 64 54 64H47V69H51Q54 69 54 72V76Q54 79 51 79H47V84Q47 91 40 91T33 84Z${circle(40, 22, 9.5)}`, gloss: [31, 13, 32, 20], cy: 22, mark: 0.78, solid: true }
};

// Зубчатый значок проверки
const badge = (n, R, q) => { let s = ''; for (let i = 0; i < n; i++) { const p = (t, r) => `${(40 + Math.sin(t) * r).toFixed(2)} ${(46 - Math.cos(t) * r).toFixed(2)}`; const w = 2 * Math.PI / n; s += `${i ? '' : `M${p((i - 0.5) * w, R)}`}Q${p(i * w, q)} ${p((i + 0.5) * w, R)}`; } return `${s}Z`; };
Object.assign(FIGURES, {
  net: { d: circle(40, 47, 39), gloss: [29, 28, 36, 24], cy: 47, det: '<g fill="none" stroke="#fff" stroke-opacity=".88" stroke-width="3.4"><path d="M3 47h74M8.500 27.500h63M8.500 66.500h63"/><ellipse class="fd-globe" cx="40" cy="47" rx="17" ry="38"/></g>' },
  star: { d: 'M40 6Q43.500 6 45.500 10L53.500 27.500Q54.500 29.500 57 30L74 32Q78 32.500 79 36T77 42.500L64.500 54.500Q62.500 56.500 63 59L66.500 76.500Q67 80.500 64 82.500T57 82.500L42.500 74.500Q40 73 37.500 74.500L23 82.500Q19 84.500 16 82.500T13.500 76.500L17 59Q17.500 56.500 15.500 54.500L3 42.500Q0 39.500 1 36T6 32L23 30Q25.500 29.500 26.500 27.500L34.500 10Q36.500 6 40 6Z', gloss: [30, 26, 30, 22], cy: 48, colors: ['#ffd766', '#f6b21b', '#d98a06'] },
  badge: { d: badge(12, 35.5, 43.5), gloss: [29, 26, 34, 22], cy: 46, det: '<g fill="#fff"><circle cx="40" cy="37.500" r="9"/><path d="M23.500 64c0-9 7.500-14 16.500-14s16.500 5 16.500 14c0 2-1.300 2.800-3 2.800h-27c-1.700 0-3-.8-3-2.800Z"/></g>' },
  card: { d: rr(0, 0, 80, 92, 20), gloss: [29, 12, 46, 26], cy: 46 }
});

const COLORS = [['#5f7cf0', '#2f4fd8', '#1f379f'], ['#5fd487', '#25b553', '#17833a'], ['#f0666e', '#dc3540', '#a51f2b']];

const skin = (k, i) => {
  const f = FIGURES[k]; const c = (i === 0 && f.colors) || COLORS[i]; const u = `${k}${i}`; const [x, y, rx, ry] = f.gloss; const d = f.solid && i ? f.d.slice(0, f.d.indexOf('Z') + 1) : f.d;
  return `<svg class="ac-skin" viewBox="0 0 80 92"><defs><linearGradient id="ag-${u}" x1=".25" y1="0" x2=".8" y2="1"><stop stop-color="${c[0]}"/><stop offset=".5" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>
    <linearGradient id="ah-${u}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></linearGradient>
    <radialGradient id="ar-${u}" cx=".5" cy="1" r=".5"><stop stop-color="#fff" stop-opacity=".36"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <clipPath id="ac-${u}"><path clip-rule="evenodd" d="${d}"/></clipPath></defs>${f.back ? f.back(c) : ''}<path fill-rule="evenodd" d="${d}" fill="url(#ag-${u})"/>
    <g clip-path="url(#ac-${u})"><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="url(#ah-${u})"/><rect width="80" height="92" fill="url(#ar-${u})"/></g><path d="${d}" fill="none" stroke="#fff" stroke-opacity=".3"/></svg>`;
};
export const figureHTML = (k) => `<div class="ac-figure" data-fig="${k}">${[0, 1, 2].map((i) => skin(k, i)).join('')}<svg class="ac-det" viewBox="0 0 80 92">${FIGURES[k].det || ''}</svg></div>`;
