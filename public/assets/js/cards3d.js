// 1.95.0: тарифы — карусель по видео владельца «Carousel Animation V20», один в один: в центре — карточка тарифа,
// по бокам — та же карточка, рассыпанная в облако цветной пыли, развёрнутая в глубину и чуть крупнее. Тянете —
// карточка уходит в сторону, поворачивается и рассыпается с дальнего края; соседняя собирается из пыли.
// Лента бесконечная (Магазин, Про, Магазин…): облако есть с обеих сторон, как на видео. Своё перетаскивание и пружина
// вместо прокрутки браузера — движение одинаково плавное везде. Точки пыли считаются по тому же 3D-преобразованию,
// что и CSS карточки (перспектива ленты, translateX → rotateY → scale), поэтому пыль ложится ровно на карточку.
const P = 900;            // перспектива ленты, px (как perspective в CSS .cz-stage)
const ANG = 30;           // поворот соседней карточки, градусы
const GROW = 0.22;        // соседняя крупнее на 22%
const GAP = 1.1;          // шаг ленты — в ширинах карточки: облако соседней вплотную, как на видео
const STEP = 2;           // шаг сетки пыли, px — пыль плотная, как на видео
const clamp = (u) => Math.max(0, Math.min(1, u));
const smooth = (u) => u * u * (3 - 2 * u);
const now = () => performance.now();

// Снимок карточки для пыли: градиент фона, график и строки текста — цветами самой карточки.
function snapshot(el, look) {
  const r = el.getBoundingClientRect();
  const w = Math.round(r.width); const h = Math.round(r.height);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, w * 0.35, h);
  look.colors.forEach((col, i) => grad.addColorStop(i / (look.colors.length - 1), col));
  g.fillStyle = grad; g.beginPath(); g.roundRect(0, 0, w, h, 22); g.fill();
  g.fillStyle = 'rgba(255,255,255,.85)';
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent.trim()) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const q of range.getClientRects()) g.fillRect(q.left - r.left, q.top - r.top + q.height * 0.2, q.width, q.height * 0.6);
  }
  el.querySelectorAll('.cz-chart rect, .cz-chart path').forEach((s) => {
    const b = s.getBoundingClientRect();
    g.fillStyle = 'rgba(255,255,255,.7)';
    if (s.tagName === 'rect') g.fillRect(b.left - r.left, b.top - r.top, b.width, b.height);
    else g.fillRect(b.left - r.left, b.top - r.top + b.height * 0.45, b.width, 2);
  });
  const px = g.getImageData(0, 0, w, h).data; const pts = [];
  for (let y = 0; y < h; y += STEP) for (let x = 0; x < w; x += STEP) {
    const i = (y * w + x) * 4; if (px[i + 3] < 40) continue;
    pts.push({ x: x - w / 2, y: y - h / 2, r: px[i], g: px[i + 1], b: px[i + 2], k1: Math.random(), k2: Math.random(), k3: Math.random() });
  }
  return { w, h, pts };
}

/**
 * Карусель в stage: looks — по одной на тариф { html, colors }; start — какая в центре; onSettle(i) — встала карточка i.
 * Возвращает { go(i) } — плавно перейти к тарифу i (кнопки, переключатель).
 */
export function carousel(stage, looks, { start = 0, onSettle }) {
  const n = looks.length;
  stage.innerHTML = '<canvas class="cz-dust" aria-hidden="true"></canvas>';
  const canvas = stage.firstElementChild; const g = canvas.getContext('2d');
  const pool = Array.from({ length: 4 }, () => { const d = document.createElement('div'); d.className = 'cz-slot'; stage.appendChild(d); return d; });
  const mod = (k) => ((k % n) + n) % n;
  let pos = start; let vel = 0; let target = start; let raf = 0; let maps = []; let dpr = 1; let cw = 200;
  let drag = null; let settled = start;

  const build = () => {
    // снимки — с карточек без поворота: первые n ячеек на время снимка стоят ровно
    pool.forEach((d, i) => { d.style.transform = ''; d.style.webkitMaskImage = d.style.maskImage = ''; if (i < n) d.innerHTML = looks[i].html; d.dataset.k = i < n ? String(i) : ''; });
    maps = looks.map((lk, i) => snapshot(pool[i].firstElementChild, lk));
    cw = pool[0].firstElementChild.getBoundingClientRect().width;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const b = stage.getBoundingClientRect();
    canvas.width = Math.round(b.width * dpr); canvas.height = Math.round(b.height * dpr);
    pool.forEach((d) => { d.dataset.k = ''; });
  };

  // Где точка карточки на экране: те же шаги, что у CSS (scale → rotateY → translateX, перспектива ленты).
  const project = (x, y, o, s, th, cx, cy) => {
    const xs = x * s; const ys = y * s;
    const x1 = xs * Math.cos(th); const z1 = -xs * Math.sin(th);
    const k = P / (P - z1); const X = o * cw * GAP;
    return [cx + (x1 + X) * k, cy + ys * k];
  };

  const draw = () => {
    const b = stage.getBoundingClientRect(); const cx = b.width / 2; const cy = b.height / 2;
    const img = g.createImageData(canvas.width, canvas.height); const out = img.data;
    const CW = canvas.width; const CH = canvas.height; const D = Math.max(1, Math.round(1.5 * dpr)); const t = now() / 1000;
    const base = Math.floor(pos);
    pool.forEach((d, j) => {
      const kk = base - 1 + j; const o = kk - pos; const li = mod(kk);
      if (d.dataset.k !== String(li)) { d.innerHTML = looks[li].html; d.dataset.k = String(li); }
      const a = Math.min(1, Math.abs(o));
      const th = (-Math.sign(o) * ANG * a * Math.PI) / 180; const s = 1 + GROW * a;
      d.style.transform = `translateX(${(o * cw * GAP).toFixed(2)}px) rotateY(${((th * 180) / Math.PI).toFixed(3)}deg) scale(${s.toFixed(4)})`;
      d.style.zIndex = String(10 - Math.round(Math.abs(o) * 4));
      const p = smooth(clamp((Math.abs(o) - 0.02) / 0.8));        // сколько рассыпалось
      const v = clamp(1 - p / 0.85);
      const mask = p <= 0 ? '' : `linear-gradient(${o > 0 ? 'to right' : 'to left'}, #000 ${(v * 112 - 12).toFixed(1)}%, transparent ${(v * 112).toFixed(1)}%)`;
      d.style.webkitMaskImage = mask; d.style.maskImage = mask;
      d.inert = Math.abs(o) > 0.5;
      if (p <= 0 || Math.abs(o) > 1.7) return;
      const m = maps[li]; const dir = o > 0 ? 1 : -1;
      for (const q of m.pts) {
        const u = o > 0 ? q.x / m.w + 0.5 : 0.5 - q.x / m.w;      // 0 — ближний к центру край, 1 — дальний
        const tr = (1 - u) * 0.85 + q.k1 * 0.15;
        if (p <= tr) continue;
        const f = clamp((p - tr) / 0.3);
        const x = q.x + dir * f * (6 + q.k2 * 30) + (q.k3 - 0.5) * f * 16 + Math.sin(t * 1.7 + q.k1 * 9) * f * 1.6;
        const y = q.y + (q.k2 - 0.5) * f * 26 + Math.cos(t * 1.3 + q.k2 * 9) * f * 1.6;
        const [sx, sy] = project(x, y, o, s, th, cx, cy);
        const X = Math.round(sx * dpr); const Y = Math.round(sy * dpr);
        if (X < 0 || Y < 0 || X + D > CW || Y + D > CH) continue;
        const al = Math.round(255 * (0.95 - 0.4 * f * q.k3));
        for (let yy = 0; yy < D; yy++) {
          let oo = ((Y + yy) * CW + X) * 4;
          for (let xx = 0; xx < D; xx++, oo += 4) { out[oo] = q.r; out[oo + 1] = q.g; out[oo + 2] = q.b; out[oo + 3] = al; }
        }
      }
    });
    g.putImageData(img, 0, 0);
  };

  // Пружина без перелёта: карточка мягко докатывается до места (ω = 11).
  let last = 0;
  const tick = () => {
    if (!stage.isConnected) return;
    const t = now(); const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
    if (!drag) {
      const w = 11; const acc = -w * w * (pos - target) - 2 * w * vel;
      vel += acc * dt; pos += vel * dt;
      if (Math.abs(pos - target) < 0.0005 && Math.abs(vel) < 0.001) { pos = target; vel = 0; }
      // карточка почти на месте — подпись под каруселью уже меняется, не дожидаясь последних долей пикселя
      if (Math.abs(pos - target) < 0.06) { const i = mod(target); if (i !== settled) { settled = i; if (onSettle) onSettle(i); } }
    }
    draw();
    const idle = !drag && pos === target && vel === 0;
    // облако чуть мерцает и в покое — кадры идут, но реже
    raf = idle ? setTimeout(() => { raf = requestAnimationFrame(tick); }, 60) : requestAnimationFrame(tick);
  };

  // Перетаскивание пальцем или мышью; вертикальная прокрутка страницы не мешает (touch-action: pan-y).
  stage.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, pos, t: now(), vx: 0, lx: e.clientX, lt: now(), moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 6) { drag.moved = true; try { stage.setPointerCapture(e.pointerId); } catch { /* уже отпущен */ } }
    if (!drag.moved) return;
    pos = drag.pos - dx / (cw * GAP);
    const t = now(); if (t > drag.lt) { drag.vx = (e.clientX - drag.lx) / (t - drag.lt); drag.lx = e.clientX; drag.lt = t; }
  });
  const end = (e) => {
    if (!drag) return;
    const d0 = drag; drag = null;
    if (!d0.moved) { // нажали на облако сбоку — к нему
      const b = stage.getBoundingClientRect(); const x = e.clientX - b.left - b.width / 2;
      if (Math.abs(x) > cw * 0.6) target = Math.round(pos) + Math.sign(x);
      return;
    }
    const flick = -d0.vx * 1000 / (cw * GAP);                     // карточек в секунду
    target = Math.round(pos + flick * 0.18);
    target = Math.max(Math.round(d0.pos) - 1, Math.min(Math.round(d0.pos) + 1, target));
    vel = flick * 0.6;
  };
  window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);

  const onResize = () => { if (!stage.isConnected) { window.removeEventListener('resize', onResize); return; } build(); };
  window.addEventListener('resize', onResize);
  build(); last = now(); tick();
  return {
    go(i) { const c = Math.round(pos); const diff = mod(i - mod(c)); target = c + (diff > n / 2 ? diff - n : diff); },
    stop() { cancelAnimationFrame(raf); clearTimeout(raf); }
  };
}
