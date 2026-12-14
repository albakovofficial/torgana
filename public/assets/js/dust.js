// Тарифы свайпом (видео владельца «Carousel Animation V20»): карточка в центре — целая, соседняя — облако цветной
// пыли. Тянете — уходящая карточка рассыпается с дальнего края, приходящая собирается из пыли. Пыль — точки той же
// карточки: её снимок рисуется на холсте один раз (фоны, плитки, строки текста — по их местам и цветам), потом
// каждый кадр рассыпается настолько, насколько карточка ушла от центра. Целая часть — сама карточка (маска).
const STEP = 3;            // шаг сетки точек, CSS px
const DOT = 2;             // размер точки, CSS px
const clamp = (u) => Math.max(0, Math.min(1, u));
const TONES = { blue: '#3D7BFF', red: '#E2564A', purple: '#7E6BE8', yellow: '#EBA83A', teal: '#2FA898', green: '#43A464', gray: '#6A7693' };

// Снимок карточки: что где и какого цвета — простыми прямоугольниками.
function snapshot(card) {
  const r = card.getBoundingClientRect();
  const w = Math.ceil(r.width); const h = Math.ceil(r.height);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const box = (el, color, rad) => {
    const b = el.getBoundingClientRect();
    g.fillStyle = color; g.beginPath(); g.roundRect(b.left - r.left, b.top - r.top, b.width, b.height, rad); g.fill();
  };
  const cs = getComputedStyle(card);
  // Фон карточки в пыли — с оттенком синего логотипа: белая пыль на белой странице не видна.
  box(card, `color-mix(in srgb, ${cs.backgroundColor} 78%, #2F6BFF)`, parseFloat(cs.borderTopLeftRadius) || 0);
  card.querySelectorAll('*').forEach((el) => {
    const s = getComputedStyle(el);
    const tone = [...el.classList].find((x) => x.startsWith('t-'));
    if (el.classList.contains('tile-ic') && tone) box(el, TONES[tone.slice(2)] || TONES.gray, parseFloat(s.borderTopLeftRadius) || 6);
    else if (s.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(s.backgroundColor)) box(el, s.backgroundColor, parseFloat(s.borderTopLeftRadius) || 0);
  });
  // Текст — полосками своего цвета по строкам.
  const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent.trim() || !n.parentElement) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    g.fillStyle = getComputedStyle(n.parentElement).color; g.globalAlpha = 0.55;
    for (const q of range.getClientRects()) g.fillRect(q.left - r.left, q.top - r.top + q.height * 0.22, q.width, q.height * 0.56);
    g.globalAlpha = 1;
  }
  const px = g.getImageData(0, 0, w, h).data;
  const pts = [];
  for (let y = 0; y < h; y += STEP) {
    for (let x = 0; x < w; x += STEP) {
      const i = (y * w + x) * 4;
      if (px[i + 3] < 40) continue;
      pts.push({ x, y, r: px[i], g: px[i + 1], b: px[i + 2], k1: Math.random(), k2: Math.random(), k3: Math.random() });
    }
  }
  return { w, h, pts };
}

/** Пыль для карточек в wrap: track — лента со свайпом, canvas — холст поверх. */
export function dust(wrap, track, canvas) {
  const cards = [...track.children];
  const g = canvas.getContext('2d');
  let maps = []; let raf = 0; let dpr = 1;
  const build = () => {
    cards.forEach((c) => { c.style.webkitMaskImage = ''; c.style.maskImage = ''; });
    maps = cards.map(snapshot);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const b = canvas.getBoundingClientRect();
    canvas.width = Math.round(b.width * dpr); canvas.height = Math.round(b.height * dpr);
  };
  const draw = () => {
    raf = 0;
    const cb = canvas.getBoundingClientRect();
    const img = g.createImageData(canvas.width, canvas.height); const out = img.data;
    const CW = canvas.width; const CH = canvas.height; const D = Math.max(1, Math.round(DOT * dpr));
    cards.forEach((card, ci) => {
      const r = card.getBoundingClientRect();
      // где карточка: 0 — на своём месте в центре, ±1 — соседняя (по прокрутке ленты, без погрешности вёрстки)
      const step = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : 1;
      const d = (ci * step - track.scrollLeft) / step;
      const p = clamp((Math.abs(d) - 0.03) * 1.35);               // сколько рассыпалось
      const v = clamp(1 - p / 0.85);                              // целая часть — от ближнего к центру края
      const mask = p <= 0 ? '' : `linear-gradient(${d > 0 ? 'to right' : 'to left'}, #000 ${(v * 112 - 12).toFixed(1)}%, transparent ${(v * 112).toFixed(1)}%)`;
      card.style.webkitMaskImage = mask; card.style.maskImage = mask;
      if (p <= 0) return;
      const m = maps[ci]; if (!m) return;
      const sx = r.width / m.w; const sy = r.height / m.h;
      const cx = m.w / 2; const cy = m.h / 2; const dir = d > 0 ? 1 : -1;
      for (const q of m.pts) {
        const u = d > 0 ? q.x / m.w : 1 - q.x / m.w;              // 0 — ближний к центру край, 1 — дальний
        const th = (1 - u) * 0.85 + q.k1 * 0.15;
        if (p <= th) continue;
        const f = clamp((p - th) / 0.3);
        let x = q.x + dir * f * (14 + q.k2 * 56) + (q.k3 - 0.5) * f * 26;
        let y = q.y + (q.k2 - 0.5) * f * 64 + (q.k1 - 0.5) * f * 18;
        x = cx + (x - cx) * (1 + 0.24 * f); y = cy + (y - cy) * (1 + 0.14 * f);   // облако больше карточки, как на видео
        const X = Math.round(((r.left - cb.left) + x * sx) * dpr); const Y = Math.round(((r.top - cb.top) + y * sy) * dpr);
        if (X < 0 || Y < 0 || X + D > CW || Y + D > CH) continue;
        const a = Math.round(255 * (0.9 - 0.35 * f * q.k3));
        for (let yy = 0; yy < D; yy++) {
          let o = ((Y + yy) * CW + X) * 4;
          for (let xx = 0; xx < D; xx++, o += 4) { out[o] = q.r; out[o + 1] = q.g; out[o + 2] = q.b; out[o + 3] = a; }
        }
      }
    });
    g.putImageData(img, 0, 0);
  };
  const frame = () => { if (!raf) raf = requestAnimationFrame(draw); };
  track.addEventListener('scroll', frame, { passive: true });
  const onResize = () => { if (!wrap.isConnected) { window.removeEventListener('resize', onResize); return; } build(); draw(); };
  window.addEventListener('resize', onResize);
  build(); draw();
  return { redraw: () => { build(); draw(); }, frame };
}
