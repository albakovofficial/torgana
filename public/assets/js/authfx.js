// Анимации входа (1.84.0, холст «Торгана — меню и код из письма», версия 3):
// пароль точками с линией под полем (при регистрации линия показывает надёжность), неверный пароль — линия
// наклоняется, точки скатываются; верный — точки собираются в зелёную галочку; затем «Входим…» со знаком-монетой.
// Код из письма — цифры собираются в шестиугольник, линии, точка, зелёная плашка.
import { $, $$, html, raw } from './core.js';
import { ic } from './icons.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Правило пароля — как на сервере (lib/session.js, checkPassword).
export function passwordMiss(pw) {
  if (pw.length < 8) return 'Нужно не меньше 8 символов, заглавная буква и цифра';
  const m = [!/[A-ZА-ЯЁ]/.test(pw) && 'заглавная буква', !/\d/.test(pw) && 'цифра'].filter(Boolean);
  return m.length ? `Нужна ${m.join(' и ')}` : '';
}

// Поле пароля: точки поверх поля и линия под ним. mode: 'signup' — линия и подсказка о надёжности; 'login' — линия нейтральная.
export function pwField(input, mode = 'login') {
  const wrap = document.createElement('div');
  wrap.className = 'pwfx';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  wrap.insertAdjacentHTML('beforeend', String(html`<span class="pwfx-dots" aria-hidden="true"></span>
    <span class="pwfx-ok" aria-hidden="true">${ic('check', 18, 3)}</span>
    <button type="button" class="pwfx-eye" aria-label="Показать пароль">${ic('eye', 20, 2)}</button>
    <span class="pwfx-line" aria-hidden="true"></span>`));
  input.classList.add('pwfx-in');
  const dots = $('.pwfx-dots', wrap);
  const line = $('.pwfx-line', wrap);
  const eye = $('.pwfx-eye', wrap);
  const help = mode === 'signup' ? $('.help', wrap.parentNode) : null;
  let busy = false;
  const level = (pw) => (!pw ? 0 : passwordMiss(pw) ? 1 : pw.length < 12 ? 2 : 3);
  const draw = () => {
    const pw = input.value;
    const n = Math.min(pw.length, 22);
    if (dots.children.length !== n) dots.innerHTML = '<i></i>'.repeat(n);
    wrap.classList.toggle('shown', input.type === 'text');
    if (mode === 'signup') {
      const lv = level(pw);
      wrap.dataset.lv = String(lv);
      if (help) {
        help.textContent = ['Минимум 8 символов, заглавная буква и цифра', passwordMiss(pw), 'Неплохо. Ещё пара символов — будет надёжнее', 'Надёжный пароль'][lv];
        help.dataset.lv = String(lv);
      }
    }
  };
  input.addEventListener('input', () => { if (!busy) { wrap.classList.remove('bad'); draw(); } });
  eye.onclick = () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    eye.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
    eye.innerHTML = ic(show ? 'eyeOff' : 'eye', 20, 2);
    draw();
  };
  draw();
  const pos = () => $$('i', dots);
  return {
    // Неверный пароль: линия наклоняется, точки падают на неё и скатываются вправо, поле очищается. Линия остаётся красной.
    async fail() {
      if (reduce()) { input.value = ''; draw(); wrap.classList.add('bad'); return; }
      busy = true;
      input.type = 'password'; draw();
      const w = wrap.clientWidth;
      const slope = Math.tan(7 * Math.PI / 180);
      wrap.classList.add('falling', 'bad');
      const ds = pos();
      ds.forEach((d, i) => {
        const x0 = d.offsetLeft;
        d.style.transition = `transform .24s cubic-bezier(.5,0,.9,.5) ${i * 12}ms`;
        d.style.transform = `translate(0, ${(26 + x0 * slope).toFixed(1)}px)`;
      });
      await wait(270);
      ds.forEach((d, i) => {
        const x0 = d.offsetLeft;
        const k = ds.length - 1 - i;
        d.style.transition = `transform .75s cubic-bezier(.55,0,.85,.45) ${k * 22}ms, opacity .3s ease ${520 + k * 22}ms`;
        d.style.transform = `translate(${(w + 20 - x0).toFixed(1)}px, ${(26 + (w + 20) * slope).toFixed(1)}px)`;
        d.style.opacity = '0';
      });
      await wait(1000);
      wrap.classList.remove('falling');
      input.value = ''; dots.innerHTML = '';
      busy = false; draw();
      input.focus();
    },
    // Верный: точки справа налево собираются в одну зелёную и становятся галочкой.
    async win() {
      busy = true;
      input.type = 'password'; draw();
      wrap.classList.add('won');
      if (reduce()) return;
      const mid = wrap.clientWidth / 2 - 4;
      const ds = pos();
      ds.forEach((d, i) => {
        const k = ds.length - 1 - i;
        d.style.transition = `transform .5s cubic-bezier(.2,.9,.25,1) ${k * 18}ms, background-color .25s ease ${k * 18}ms, opacity .2s ease ${500 + ds.length * 18}ms`;
        d.style.transform = `translateX(${(mid - d.offsetLeft).toFixed(1)}px)`;
        d.classList.add('g');
      });
      await wait(520 + ds.length * 18);
      wrap.classList.add('ok');
      ds.forEach((d) => { d.style.opacity = '0'; });
      await wait(600);
    },
    reset() { busy = false; wrap.classList.remove('won', 'ok', 'bad'); draw(); }
  };
}

// Знак-монета: толщина из слоёв, две стороны, прыгает и вращается (тень сжимается в такт).
const LOGO = '<svg width="40" height="44" viewBox="250 210 524 620" fill="none" aria-hidden="true"><path d="M357 303H667M512 303V524" stroke="#316BFF" stroke-width="124" stroke-linecap="round"/><path d="M320 663C420 782 604 782 704 663" stroke="#FF5A4E" stroke-width="86" stroke-linecap="round"/></svg>';
export const coin = () => `<span class="coin-w"><span class="coin-sh"></span><span class="coin">${[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((z) => `<i style="transform:translateZ(${z}px)"></i>`).join('')}<b>${LOGO}</b><b class="back">${LOGO}</b></span></span>`;

// «Входим…» поверх размытого экрана; возвращает функцию, которая плавно убирает вуаль.
export function veil(title = 'Входим…', sub = 'Готовим вашу ленту') {
  const el = document.createElement('div');
  el.className = 'veil';
  el.setAttribute('role', 'status');
  el.innerHTML = String(html`${raw(coin())}<b class="veil-t">${title}</b><span class="veil-s">${sub}</span>`);
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  return async () => { el.classList.remove('on'); el.classList.add('off'); await wait(600); el.remove(); };
}

// Код из письма: шестиугольник → линии → точка → зелёная плашка. ok — проверка прошла; иначе цифры краснеют в ряд.
export async function codeFx(box, ok) {
  const host = $('.code-boxes', box);
  const cells = $$('.code-box', box);
  if (!host || !cells.length || reduce()) return ok;
  host.classList.add('fx'); // высота под шестиугольник; клетки остаются в ряд посередине
  const r = host.getBoundingClientRect();
  const cx = r.width / 2, cy = r.height / 2, R = 58;
  const base = cells.map((c) => { const b = c.getBoundingClientRect(); return [b.left - r.left + b.width / 2, b.top - r.top + b.height / 2]; });
  const to = (i, x, y, extra = '') => `translate(${(x - base[i][0]).toFixed(1)}px, ${(y - base[i][1]).toFixed(1)}px)${extra}`;
  const hex = cells.map((_, i) => { const a = (-90 + 60 * i) * Math.PI / 180; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
  cells.forEach((c, i) => {
    c.style.transition = `transform .62s cubic-bezier(.2,.9,.25,1) ${i * 35}ms, border-radius .5s ease, background-color .3s ease, color .3s ease, opacity .35s ease`;
    c.style.transform = to(i, hex[i][0], hex[i][1], ' scale(.86) rotateY(360deg)');
  });
  host.classList.add('round');
  await wait(700);
  if (!ok) {
    cells.forEach((c) => { c.style.transform = ''; });
    host.classList.remove('round');
    await wait(650);
    host.classList.remove('fx');
    cells.forEach((c) => { c.style.transition = ''; });
    return false;
  }
  host.insertAdjacentHTML('beforeend', `<svg class="code-lines" viewBox="0 0 ${r.width} ${r.height}" aria-hidden="true">${[0, 1, 2].map((i) => `<line pathLength="1" x1="${hex[i][0]}" y1="${hex[i][1]}" x2="${hex[i + 3][0]}" y2="${hex[i + 3][1]}" style="transition-delay:${i * 90}ms"/>`).join('')}<circle cx="${cx}" cy="${cy}" r="4.5"/></svg>`);
  requestAnimationFrame(() => requestAnimationFrame(() => host.classList.add('link')));
  await wait(650);
  cells.forEach((c, i) => {
    c.style.transition = `transform .45s cubic-bezier(.5,0,.75,0) ${(5 - i) * 25}ms, opacity .35s ease ${(5 - i) * 25}ms`;
    c.style.transform = to(i, cx, cy, ' scale(.1)');
    c.style.opacity = '0';
  });
  host.classList.add('collapse');
  await wait(400);
  host.insertAdjacentHTML('beforeend', `<span class="code-win" style="left:${cx - 34}px;top:${cy - 34}px">${ic('check', 34, 2.8)}</span>`);
  requestAnimationFrame(() => requestAnimationFrame(() => host.classList.add('win')));
  await wait(900);
  return true;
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
