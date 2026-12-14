// Поле пароля (1.89.0 — по видео владельца, сверено кадр в кадр).
// Вместо букв — точки; только что набранный символ виден мгновение и становится точкой. Под полем — линия:
// при регистрации она показывает надёжность — слабый пароль: красная, провисает дугой; надёжный: зелёная, ровная.
// Неверный (слабый) пароль: линия вспыхивает, распрямляется и наклоняется, точки краснеют, падают на неё и плавно
// скатываются вправо, собираются у края и тают, поле очищается. Верный: точки пробегают волной, зеленеют и слетаются в одну
// светящуюся точку, она раскрывается в зелёный круг с галочкой и кольцом.
import { $, $$, html } from './core.js';
import { ic } from './icons.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// Правило пароля — как на сервере (lib/session.js, checkPassword).
export function passwordMiss(pw) {
  if (pw.length < 8) return 'Нужно не меньше 8 символов, заглавная буква и цифра';
  const m = [!/[A-ZА-ЯЁ]/.test(pw) && 'заглавная буква', !/\d/.test(pw) && 'цифра'].filter(Boolean);
  return m.length ? `Нужна ${m.join(' и ')}` : '';
}

const SAG = [0, 7, 3, 0]; // провисание линии по уровню: пусто, слабый, средний, надёжный

// mode: 'signup' — линия и подсказка о надёжности; 'login' — линия нейтральная.
// Отступ точек слева берём из стилей (1.96.0: у поля входа слева значок — точки сдвинуты).
const dx = (dots) => parseFloat(getComputedStyle(dots).left) || 16;

export function pwField(input, mode = 'login') {
  const wrap = document.createElement('div');
  wrap.className = 'pwfx';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  wrap.insertAdjacentHTML('beforeend', String(html`<span class="pwfx-dots" aria-hidden="true"></span><span class="pwfx-caret" aria-hidden="true"></span>
    <svg class="pwfx-line" aria-hidden="true"><path/></svg>
    <span class="pwfx-ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path pathLength="1" d="M6 12.5l4 4 8-8.5"/></svg></span>
    <button type="button" class="pwfx-eye" aria-label="Показать пароль">${ic('eye', 20, 2)}</button>`));
  input.classList.add('pwfx-in');
  const dots = $('.pwfx-dots', wrap);
  const caret = $('.pwfx-caret', wrap);
  const svg = $('.pwfx-line', wrap);
  const path = $('path', svg);
  const eye = $('.pwfx-eye', wrap);
  const help = mode === 'signup' ? $('.help', wrap.parentNode) : null;
  let busy = false;
  let reveal = 0; // таймер: последний символ виден до…
  const level = (pw) => (!pw ? 0 : passwordMiss(pw) ? 1 : pw.length < 12 ? 2 : 3);

  // Линия: провисание (sag) и наклон (tilt, на сколько опущен правый конец) плавно идут к цели.
  const L = { sag: 0, tilt: 0, to: { sag: 0, tilt: 0 }, from: null, t0: 0, dur: 0, raf: 0 };
  const shape = () => {
    const w = wrap.clientWidth;
    if (!w) return;
    svg.setAttribute('viewBox', `0 -20 ${w} 60`);
    path.setAttribute('d', `M2 0 Q${w / 2} ${(L.sag * 2 + L.tilt / 2).toFixed(2)} ${w - 2} ${L.tilt.toFixed(2)}`);
  };
  const lineTo = (sag, tilt, dur = 380) => {
    L.from = { sag: L.sag, tilt: L.tilt }; L.to = { sag, tilt }; L.t0 = performance.now(); L.dur = dur;
    if (reduce() || !dur) { L.sag = sag; L.tilt = tilt; shape(); return; }
    const step = (now) => {
      const k = Math.min(1, (now - L.t0) / L.dur), e = ease(k);
      L.sag = L.from.sag + (L.to.sag - L.from.sag) * e;
      L.tilt = L.from.tilt + (L.to.tilt - L.from.tilt) * e;
      shape();
      L.raf = k < 1 ? requestAnimationFrame(step) : 0;
    };
    cancelAnimationFrame(L.raf);
    L.raf = requestAnimationFrame(step);
  };
  
  const draw = (typed = false) => {
    const pw = input.value;
    const n = Math.min(pw.length, 24);
    const ds = $$('i', dots);
    if (ds.length > n) ds.slice(n).forEach((d) => d.remove());
    for (let k = ds.length; k < n; k++) dots.insertAdjacentHTML('beforeend', '<i></i>');
    // Только что набранный символ — буквой на мгновение.
    $$('i.ch', dots).forEach((d) => { d.classList.remove('ch'); d.textContent = ''; });
    if (typed && n && pw.length <= 24 && !reduce()) {
      const last = dots.lastElementChild;
      last.classList.add('ch'); last.textContent = pw[pw.length - 1];
      clearTimeout(reveal);
      reveal = setTimeout(() => { last.classList.remove('ch'); last.textContent = ''; draw(); }, 450);
    }
    wrap.classList.toggle('shown', input.type === 'text');
    // Свой курсор — сразу после точек (системный стоял бы под невидимыми буквами, не там, где точки).
    const lastEl = dots.lastElementChild;
    caret.style.left = `${lastEl ? dx(dots) + lastEl.offsetLeft + lastEl.offsetWidth + 3 : dx(dots)}px`;
    if (mode === 'signup') {
      const lv = level(pw);
      wrap.dataset.lv = String(lv);
      if (L.to.sag !== SAG[lv] && !busy) lineTo(SAG[lv], 0, 420);
      if (help) {
        help.textContent = ['Минимум 8 символов, заглавная буква и цифра', passwordMiss(pw), 'Неплохо. Ещё пара символов — будет надёжнее', 'Надёжный пароль'][lv];
        help.dataset.lv = String(lv);
      }
    }
  };
  input.addEventListener('input', (e) => { if (!busy) { wrap.classList.remove('bad'); draw(e.inputType !== 'deleteContentBackward'); } });
  eye.onclick = () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    eye.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
    eye.innerHTML = ic(show ? 'eyeOff' : 'eye', 20, 2);
    draw();
  };
  window.addEventListener('resize', shape);
  requestAnimationFrame(shape);
  draw();

  return {
    // Слабый или неверный пароль: линия вспыхивает и наклоняется, точки краснеют, падают с ускорением на линию
    // и скатываются по ней вправо, у края встают кучкой и тают. Каждый кадр считается по времени (как PasswordFall
    // в приложении) — без рывков между фазами. reason — причина для подсказки (при регистрации); вернёт true,
    // если показала её там.
    async fail(reason = '') {
      const said = () => {
        if (!help || !reason) return false;
        help.textContent = reason; help.dataset.lv = '1';
        return true;
      };
      if (reduce()) { input.value = ''; draw(); wrap.classList.add('bad'); return said(); }
      busy = true;
      input.type = 'password'; draw();
      cancelAnimationFrame(L.raf);
      const w = wrap.clientWidth;
      const ds = $$('i', dots);
      ds.forEach((d) => { d.classList.remove('ch'); d.textContent = ''; });
      const half = input.offsetHeight / 2;
      const x0 = ds.map((d) => dx(dots) + d.offsetLeft + 4);
      const n = ds.length;
      const G = 1600, A = 700, DROP = 0.25, SLOPE = Math.tan(4 * Math.PI / 180);
      const e3 = (x) => { x = Math.min(1, Math.max(0, x)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
      const tiltDeg = (t) => (t < 0.07 ? 0 : t < 0.2 ? 11 * e3((t - 0.07) / 0.13) : 11 - 7 * e3((t - 0.2) / 0.22));
      const land = x0.map((x, i) => DROP + i * 0.008 + Math.sqrt(2 * (x * SLOPE - 4 + half) / G));
      const end = x0.map((x, i) => w - 14 - Math.min(n - 1 - i, 5) * 6);
      const last = Math.max(0, ...x0.map((x, i) => land[i] + Math.sqrt(2 * Math.max(0, end[i] - x) / A))) + 0.1;
      if (help) help.classList.add('pwfx-hide');
      wrap.classList.add('bad', 'flash', 'falling');
      ds.forEach((d) => { d.style.transition = 'none'; });
      await new Promise((done) => {
        const t0 = performance.now();
        const frame = (now) => {
          const t = (now - t0) / 1000;
          wrap.classList.toggle('flash', t < 0.07);
          L.sag = 0; L.tilt = Math.tan(tiltDeg(t) * Math.PI / 180) * w; shape();
          const fade = Math.max(0, Math.min(1, (t - last) / 0.25));
          ds.forEach((d, i) => {
            const start = DROP + i * 0.008;
            let x = x0[i], y = -half;
            if (t >= start && t < land[i]) { const dt = t - start; y = -half + G * dt * dt / 2; }
            else if (t >= land[i]) { const dt = t - land[i]; x = Math.min(end[i], x0[i] + A * dt * dt / 2); y = x * SLOPE - 4; }
            d.style.transform = `translate(${(x - x0[i]).toFixed(2)}px, ${(y + half).toFixed(2)}px)`;
            d.style.opacity = String(1 - fade);
          });
          if (t < last + 0.25) requestAnimationFrame(frame); else done();
        };
        requestAnimationFrame(frame);
      });
      wrap.classList.remove('falling', 'flash');
      input.value = ''; dots.innerHTML = '';
      lineTo(0, 0, 420);
      busy = false; draw();
      if (help) help.classList.remove('pwfx-hide');
      input.focus();
      return said();
    },
    // Верный: волна, точки зеленеют и слетаются в одну, она раскрывается в круг с галочкой.
    async win() {
      busy = true;
      input.type = 'password'; draw();
      wrap.classList.add('won');
      lineTo(0, 0, 300);
      if (reduce()) { wrap.classList.add('ok'); return; }
      const ds = $$('i', dots);
      ds.forEach((d, i) => { d.style.animation = `pwfx-wave .32s ease-in-out ${i * 22}ms`; });
      await wait(320 + ds.length * 22);
      const mid = wrap.clientWidth / 2 - 4 - 16;
      ds.forEach((d, i) => {
        d.style.animation = '';
        d.style.transition = `transform .36s cubic-bezier(.5, 0, .3, 1) ${i * 16}ms, background-color .2s ease ${i * 16}ms, box-shadow .2s ease ${i * 16}ms`;
        d.style.transform = `translateX(${(mid - d.offsetLeft).toFixed(1)}px)`;
        d.classList.add('g');
      });
      await wait(380 + ds.length * 16);
      wrap.classList.add('gather');
      ds.forEach((d) => { d.style.opacity = '0'; });
      await wait(260);
      wrap.classList.add('ok');
      await wait(520);
    },
    reset() { busy = false; wrap.classList.remove('won', 'ok', 'gather', 'bad'); draw(); }
  };
}

// Подпись кнопки сменяется: старая уезжает вверх и тает, новая въезжает снизу. spin — со спиннером.
export function swapLabel(btn, text, spin = false) {
  if (!btn.querySelector('.bl')) btn.innerHTML = `<span class="bl">${btn.innerHTML}</span>`;
  const old = btn.querySelector('.bl:not(.out)');
  const neo = document.createElement('span');
  neo.className = 'bl in';
  neo.innerHTML = String(html`${spin ? html`<span class="bl-spin" aria-hidden="true"></span>` : ''}${text}`);
  btn.appendChild(neo);
  if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 300); }
  requestAnimationFrame(() => requestAnimationFrame(() => neo.classList.remove('in')));
}
