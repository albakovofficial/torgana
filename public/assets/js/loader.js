// Загрузка Торганы (1.98.0, выбор владельца 15 декабря; вместо шара-монеты): серый знак «т» закрашивается своими
// цветами слева направо ровно вместе с полоской под ним (полоска шириной со знак), затем серый догоняет цвет —
// по кругу, пока данных нет. Данные пришли (done) — загрузка исчезает только после полной заливки знака: во время
// заливки знак докрашивается в том же темпе; во время «сереет» шаг доходит до конца и идёт новая заливка —
// никогда не разворачивается назад. Без свечения. Раскадровка — та же, что LoaderTimeline в приложении.
// «Уменьшение движения» — знак закрашен и неподвижен, только появляется и тает.

const FILL = 1000, HOLD = 200, BACK = 600, PER = FILL + HOLD + BACK;
const APPEAR = 180, REST = 220, FADE = 330;
const ease = (x) => { const v = Math.min(1, Math.max(0, x)); return (1 - Math.cos(Math.PI * v)) / 2; };

// Первый момент (мс от появления), начиная с done, когда знак закрашен целиком.
export function fullAfter(done) {
  const u = done % PER;
  if (u < FILL) return done - u + FILL;      // идёт заливка — докрашиваем в том же темпе
  if (u < FILL + HOLD) return done;          // уже целиком
  return done - u + PER + FILL;              // сереет — шаг до конца и новая заливка
}
export const loaderEnd = (done, reduced) => (reduced ? done + FADE : fullAfter(done) + REST + FADE);

// Кадр: head/tail — докуда и откуда цвет (доля ширины знака), appear — проявилась, out — растаяла.
export function loaderFrame(t, done, reduced) {
  const appear = ease(t / APPEAR);
  if (reduced) return { head: 1, tail: 0, appear, out: done == null ? 0 : ease((t - done) / FADE) };
  const u = Math.max(0, t) % PER;
  const cycle = { head: u < FILL ? ease(u / FILL) : 1, tail: u < FILL + HOLD ? 0 : ease((u - FILL - HOLD) / BACK), appear, out: 0 };
  if (done == null) return cycle;
  const full = fullAfter(done);
  if (t < full) return cycle;
  return { head: 1, tail: 0, appear, out: ease((t - full - REST) / FADE) };
}

// Знак по сетке 73 × 86,5 (как Brand.swift): перекладина, ножка, улыбка средней линией.
const mark = (blue, smile) => `<svg viewBox="0 0 73 86.5" aria-hidden="true"><rect x="27" y="0" width="19" height="54" rx="9.5" fill="${blue}"/><rect x="2.5" y="0" width="68" height="19.5" rx="9.75" fill="${blue}"/><path d="M6.5 66Q36.5 94 66.5 66" fill="none" stroke="${smile}" stroke-width="13" stroke-linecap="round"/></svg>`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Загрузка в элементе host (сам host тает вместе с ней — у вуали это размытый фон).
// Возвращает done(): «данные пришли» → обещание, которое исполнится, когда загрузка растаяла.
export function brandLoader(host, text) {
  host.insertAdjacentHTML('beforeend', `<div class="ldr" role="status" aria-label="${esc(text)}"><div class="ldr-b">`
    + `<span class="ldr-m"><span class="ldr-g">${mark('currentColor', 'currentColor')}</span><span class="ldr-c">${mark('#2F6BFF', '#FF5A4E')}</span></span>`
    + `<span class="ldr-l"><i></i></span></div><span class="ldr-t">${esc(text)}</span></div>`);
  const box = host.lastElementChild;
  const color = box.querySelector('.ldr-c'), bar = box.querySelector('.ldr-l i'), body = box.querySelector('.ldr-b');
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = performance.now();
  let doneAt = null, resolve = null;
  const finished = new Promise((r) => { resolve = r; });
  const tick = () => {
    const t = performance.now() - start;   // одни часы с done() (у requestAnimationFrame своё время кадра)
    const f = loaderFrame(t, doneAt, reduced);
    const clip = `inset(0 ${((1 - f.head) * 100).toFixed(2)}% 0 ${(f.tail * 100).toFixed(2)}%`;
    color.style.clipPath = `${clip})`;
    bar.style.clipPath = f.head - f.tail > 0.001 ? `${clip} round 2px)` : 'inset(0 100% 0 0)';   // концы полоски круглые
    body.style.transform = f.out ? `scale(${(1 - 0.035 * f.out).toFixed(4)})` : '';
    host.style.opacity = (f.appear * (1 - f.out)).toFixed(3);
    if (doneAt != null && t >= loaderEnd(doneAt, reduced)) { resolve(); return; }
    requestAnimationFrame(tick);
  };
  host.style.opacity = '0';
  requestAnimationFrame(tick);
  return () => {
    if (doneAt == null) doneAt = performance.now() - start;
    return finished;
  };
}
