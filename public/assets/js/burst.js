// Вспышка успеха (authcard.js): три кольца и частицы расходятся от фигуры. Рисуется на canvas под содержимым карточки.
let seed = 7;
const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
const DOTS = [...Array(34)].map((_, i) => ({
  a: i * 2.399 + rnd() * 0.5, r: 78 + rnd() * 108, s: 2 + rnd() * 2.6, d: 70 + rnd() * 170,
  k: i % 6 === 1 ? 'star' : i % 9 === 4 ? 'ring' : 'dot', c: ['#1f9d49', '#37c46a', '#6fe59a', '#27c08f', '#178238'][i % 5]
}));
const RINGS = [[0, 5, 200, 0.5], [110, 2.4, 192, 0.75], [230, 1.6, 184, 0.6]]; // начало, толщина, до какого радиуса, яркость
const SIZE = 460, LAST = 1750;
const out = (t, k) => 1 - (1 - t) ** k;
const unit = (x) => Math.max(0, Math.min(1, x));

export function burst(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const g = canvas.getContext('2d'); const t0 = performance.now();
  canvas.width = canvas.height = SIZE * dpr;
  const draw = (now) => {
    if (!canvas.isConnected) return;
    const t = now - t0;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, SIZE, SIZE);
    if (t > LAST) return;
    g.translate(SIZE / 2, SIZE / 2);
    const glow = unit(t / 160) * (1 - unit((t - 260) / 620));
    if (glow > 0) {
      const R = 70 + 80 * out(unit(t / 700), 3); const G = g.createRadialGradient(0, 0, 10, 0, 0, R);
      G.addColorStop(0, `rgba(70,205,115,${0.42 * glow})`); G.addColorStop(1, 'rgba(70,205,115,0)');
      g.fillStyle = G; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
    }
    for (const [from, w, max, al] of RINGS) {
      const u = unit((t - from) / 1250);
      if (u <= 0 || u >= 1) continue;
      const o = unit(u * 9) * (1 - u) ** 1.25 * al;
      g.beginPath(); g.arc(0, 0, 34 + (max - 34) * out(u, 2.6), 0, 7);
      g.strokeStyle = `rgba(52,196,104,${o * 0.22})`; g.lineWidth = w * 4.5; g.stroke();
      g.strokeStyle = `rgba(43,186,94,${o})`; g.lineWidth = w * (1 - u * 0.3); g.stroke();
    }
    for (const p of DOTS) {
      const u = unit((t - p.d) / 1350);
      if (u <= 0 || u >= 1) continue;
      const r = 30 + (p.r - 30) * out(u, 3.2); const x = Math.cos(p.a) * r; const y = Math.sin(p.a) * r + u * u * 10;
      const s = p.s * (1 - 0.45 * unit((u - 0.4) / 0.6));
      g.globalAlpha = unit(u * 8) * (1 - unit((u - 0.45) / 0.55)); g.fillStyle = g.strokeStyle = p.c; g.beginPath();
      if (p.k === 'star') {
        const q = s * 2.1;
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, b = a + Math.PI / 2; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, y + Math.sin(a) * q); g.quadraticCurveTo(x, y, x + Math.cos(b) * q, y + Math.sin(b) * q); }
        g.fill();
      } else if (p.k === 'ring') { g.lineWidth = 1.7; g.arc(x, y, s * 1.15, 0, 7); g.stroke(); } else {
        g.arc(x, y, s, 0, 7); g.fill();
        g.fillStyle = '#ffffffa6'; g.beginPath(); g.arc(x - s * 0.3, y - s * 0.35, s * 0.36, 0, 7); g.fill();
      }
      g.globalAlpha = 1;
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
