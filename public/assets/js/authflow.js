// Вход и регистрация (23.12, как в приложении 2.2 сборка 189 — выбор владельца по видео «The Softest Login UI»):
// мягкая карточка, «Вход / Регистрация», кольцо вокруг знака с крутящейся оранжевой полосой, одно поле за раз,
// круглая кнопка «дальше» с крутилкой, пока ждём сервер, точки шагов. Вход: почта → пароль (→ код, если почта не
// подтверждена). Регистрация: имя → почта → пароль с согласием → код из письма. Успех — полоса замыкается, галочка,
// «Вы вошли»; через секунду загрузка «Открываем Торгану» (вуаль, authfx.js) — и открывается главная (или ?next).
import { $, $$, NATIVE, S, api, app, html, raw } from './core.js';
import { MARK, MARK_VB, ic } from './icons.js';
import { go, setCleanup, setTitle } from './router.js';
import { refreshMe, srcOf } from './main.js';
import { metrikaGoal, themeSet } from './layout.js';
import { veil } from './authfx.js';
import { passwordMiss } from './pwfield.js';
import { appleGo } from './auth.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KINDS = { in: ['email', 'password'], inCode: ['email', 'password', 'code'], up: ['name', 'email', 'password', 'code'] };
const FIELDS = {
  name: { icon: 'user', label: 'Как вас зовут', ph: 'Имя', type: 'text', ac: 'given-name' },
  email: { icon: 'mail', label: 'Почта', ph: 'name@mail.ru', type: 'email', ac: 'username' },
  password: { icon: 'lock', type: 'password' }
};
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const darkNow = () => document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);

export const viewLogin = (_, q) => authFlow(false, q);
export const viewRegister = (_, q) => authFlow(true, q);

function authFlow(register, q) {
  const next = q.get('next') || '';
  if (S.user) { go(next.startsWith('/') && !next.startsWith('//') ? next : '/', true); return; }
  const st = { up: register, step: 0, needCode: false, v: { name: '', email: '', password: '', code: '' }, consent: false, busy: false, done: false, resendAt: 0 };
  const kinds = () => (st.up ? KINDS.up : st.needCode ? KINDS.inCode : KINDS.in);
  const kind = () => kinds()[Math.min(st.step, kinds().length - 1)];
  setTitle(register ? 'Регистрация' : 'Вход');
  app.innerHTML = String(html`<div class="af">
    <div class="af-top"><button type="button" class="af-ib" data-af-back aria-label="Назад">${ic('left', 20, 2.4)}</button>
      <div class="af-tt" role="group" aria-label="Тема"><button type="button" data-th="light" aria-label="Светлая тема">${ic('sun', 17, 2.2)}</button><button type="button" data-th="dark" aria-label="Тёмная тема">${ic('moon', 16, 2.2)}</button></div></div>
    <div class="af-card" id="af-card">
      <div class="af-seg ${register ? 'up' : ''}" id="af-seg"><i></i><button type="button" data-mode="in" class="${register ? '' : 'on'}">Вход</button><button type="button" data-mode="up" class="${register ? 'on' : ''}">Регистрация</button></div>
      <div class="af-ring" id="af-ring"><span class="af-trk"></span><canvas width="296" height="296" id="af-rc"></canvas>
        <span class="af-disc"><span class="af-mark"><svg viewBox="${MARK_VB}" width="50" height="60" aria-hidden="true">${raw(MARK)}</svg></span>
        <svg class="af-ok" width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span></div>
      <div class="af-tw" id="af-tw" aria-live="polite"></div>
      <form class="af-stage" id="af-stage" novalidate autocomplete="on"></form>
      <div class="af-ex" id="af-ex"><div class="af-exi" id="af-exi"></div></div>
      <div class="af-dots" id="af-dots" aria-hidden="true"></div>
      <button type="button" class="af-go" id="af-go" aria-label="Дальше"><canvas width="176" height="176" id="af-gc"></canvas>${ic('arrowRight', 24, 2.4)}</button>
    </div>
    ${NATIVE ? html`<div class="af-alt" id="af-alt"><small>или</small><button type="button" class="af-apple" data-apple><span class="apple-glyph" aria-hidden="true">\uF8FF</span>Войти с Apple</button></div>` : ''}
  </div>`);
  const card = $('#af-card');

  // Кольцо и крутилка кнопки — на canvas, 60 кадров в секунду; успех — полоса замедляется и замыкается в круг.
  const R = { a: -Math.PI / 2, len: 0.25, doneAt: null, errAt: -1e9, last: 0 };
  const G = { on: false, a: 0, show: 0 };
  const SPEED = reduced() ? 0 : (2 * Math.PI) / 1.5;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let raf = 0;
  const frame = (t) => {
    const dt = Math.min(0.05, (t - (R.last || t)) / 1000); R.last = t;
    let sp = SPEED; let len = 0.25;
    if (R.doneAt != null) { const k = 1 - (1 - Math.min(1, (t - R.doneAt) / 900)) ** 3; sp = SPEED * (1 - k); len = 0.25 + 0.75 * k; }
    R.a += sp * dt; R.len += (len - R.len) * Math.min(1, dt * 14);
    const c = $('#af-rc'); const g = $('#af-gc');
    if (!c || !g) return;
    const x = c.getContext('2d'); x.clearRect(0, 0, 296, 296);
    const err = Math.max(0, 1 - (t - R.errAt) / 700);
    x.lineWidth = 9; x.lineCap = 'round';
    const arc = () => { x.beginPath(); if (R.len > 0.995) x.arc(148, 148, 132, 0, Math.PI * 2); else x.arc(148, 148, 132, R.a, R.a + R.len * Math.PI * 2); x.stroke(); };
    x.strokeStyle = css('--orange'); arc();
    if (err > 0) { x.globalAlpha = err; x.strokeStyle = css('--hot'); arc(); x.globalAlpha = 1; }
    G.show += ((G.on ? 1 : 0) - G.show) * Math.min(1, dt * 10); G.a += dt * (2 * Math.PI) / 0.8;
    const y = g.getContext('2d'); y.clearRect(0, 0, 176, 176);
    if (G.show > 0.01) { y.globalAlpha = G.show; y.strokeStyle = css('--orange'); y.lineWidth = 7; y.lineCap = 'round'; y.beginPath(); y.arc(88, 88, 80, G.a, G.a + Math.PI * 0.55); y.stroke(); y.globalAlpha = 1; }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  const tick = setInterval(() => { if (kind() === 'code' && !st.done) paintExtra(false); }, 1000);

  // Заголовок меняется плавно: старый уезжает вверх, новый поднимается снизу.
  const head = () => {
    if (st.done) return st.up ? ['Готово!', 'Аккаунт создан'] : ['Вы вошли', 'Вход защищён'];
    if (kind() === 'code') return [st.up ? 'Создать аккаунт' : 'Подтвердите почту', `Отправили код на ${st.v.email}`];
    return st.up ? ['Создать аккаунт', 'Это займёт полминуты'] : ['С возвращением', 'Войдите в Торгану'];
  };
  const paintTitle = (instant) => {
    const [h, s] = head(); const tw = $('#af-tw'); const old = tw.firstElementChild;
    if (old && old.dataset.k === h + s) return;
    const n = document.createElement('div'); n.dataset.k = h + s;
    n.innerHTML = String(html`<h1>${h}</h1><p>${s}</p>`);
    if (instant || !old) { tw.innerHTML = ''; tw.appendChild(n); return; }
    n.className = 'come'; tw.appendChild(n);
    requestAnimationFrame(() => requestAnimationFrame(() => { old.className = 'gone'; n.className = ''; }));
    setTimeout(() => old.remove(), 520);
  };

  const cells = (v) => [0, 1, 2, 3, 4, 5].map((i) => `<span class="${i === v.length ? 'cur' : ''}">${v[i] ? `<b>${v[i]}</b>` : ''}</span>`).join('');
  const fieldHTML = (k) => {
    if (k === 'code') {
      return html`<div class="af-fld af-codew"><label class="sr" for="af-in">Код из письма</label><input id="af-in" class="af-in af-code-in" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${st.v.code}"><div class="af-code">${raw(cells(st.v.code))}</div></div>`;
    }
    const f = FIELDS[k];
    const label = k === 'password' ? (st.up ? 'Придумайте пароль' : 'Пароль') : f.label;
    const ph = k === 'password' ? (st.up ? 'Не короче 8 символов' : 'Ваш пароль') : f.ph;
    // Пароль с почтой рядом — менеджер паролей предложит сохранить и подставит его.
    return html`<div class="af-fld">${k === 'password' ? html`<input type="email" name="username" autocomplete="username" value="${st.v.email}" class="af-user" tabindex="-1" aria-hidden="true">` : ''}${ic(f.icon, 20, 2.2)}
      <label><small>${label}</small><input id="af-in" class="af-in" name="${k === 'password' ? 'password' : k}" type="${f.type}" autocomplete="${k === 'password' ? (st.up ? 'new-password' : 'current-password') : f.ac}" placeholder="${ph}" value="${st.v[k]}" enterkeyhint="next" ${k === 'name' ? raw('maxlength="60"') : ''}></label>
      ${k === 'password' ? html`<button type="button" class="af-eye" data-eye aria-label="Показать пароль">${ic('eye', 20, 2.2)}</button>` : ''}</div>`;
  };
  const rules = (p) => [[p.length >= 8, '8 символов'], [/[A-ZА-ЯЁ]/.test(p), 'Заглавная'], [/\d/.test(p), 'Цифра']];
  const extraHTML = () => {
    const k = kind();
    if (st.done) return '';
    if (k === 'password' && st.up) {
      return html`<div class="af-rules">${rules(st.v.password).map(([ok, t]) => html`<span class="${ok ? 'on' : ''}">${t}</span>`)}</div>
        <div class="af-consent ${st.consent ? 'on' : ''}"><button type="button" class="af-box" data-consent aria-pressed="${st.consent}" aria-label="Согласен с правилами и на обработку персональных данных">${ic('check', 14, 3)}</button>
        <span>Согласен с <a href="/page/rules" target="_blank">правилами</a> и на <a href="/page/consent" target="_blank">обработку персональных данных</a></span></div>`;
    }
    if (k === 'password') return S.config.mail ? html`<a href="/forgot">Забыли пароль?</a>` : '';
    if (k === 'code') {
      const left = Math.max(0, Math.ceil((st.resendAt - Date.now()) / 1000));
      return left ? html`<span class="af-faint">Отправить ещё раз через ${left} с</span>` : html`<a href="#" data-resend>Отправить код ещё раз</a>`;
    }
    return '';
  };
  let errText = '';
  // Блок под полем меняет высоту плавно — карточка не прыгает.
  const paintExtra = (animate = true) => {
    const ex = $('#af-ex'); const i = $('#af-exi');
    const h = `${errText ? `<div class="af-err" role="alert">${html`${errText}`}</div>` : ''}${String(extraHTML())}`;
    if (i.dataset.h === h) return;
    i.dataset.h = h;
    if (!animate) { i.innerHTML = h; bindExtra(); return; }
    const from = ex.offsetHeight; i.innerHTML = h; bindExtra();
    const to = i.offsetHeight; ex.style.height = `${from}px`; void ex.offsetHeight; ex.style.height = `${to}px`;
    setTimeout(() => { ex.style.height = ''; }, 460);
  };
  const bindExtra = () => {
    const box = $('[data-consent]', card);
    if (box) box.onclick = () => { st.consent = !st.consent; box.setAttribute('aria-pressed', String(st.consent)); box.parentNode.classList.toggle('on', st.consent); };
    const rs = $('[data-resend]', card);
    if (rs) rs.onclick = async (e) => { e.preventDefault(); try { const r = await api('POST', '/api/auth/code/resend', { email: st.v.email }); st.resendAt = Date.now() + (r.wait || 60) * 1000; paintExtra(false); } catch (ex) { fail(ex.message); } };
  };
  const paintDots = () => {
    const d = $('#af-dots'); const n = kinds().length;
    if (d.children.length !== n) d.innerHTML = '<b></b>'.repeat(n);
    [...d.children].forEach((b, k) => { b.className = k === st.step ? 'on' : k < st.step ? 'past' : ''; });
  };
  const current = () => [...$$('.af-fld', $('#af-stage'))].pop();
  const focusSoon = (ms) => setTimeout(() => { const i = $('#af-in'); if (i && !st.done) i.focus({ preventScroll: true }); keepGoVisible(); }, ms);
  // Телефон: открылась клавиатура — карточку приподнимаем, чтобы поле, подсказки и кнопка были над ней.
  const keepGoVisible = () => {
    const vv = window.visualViewport; if (!vv || vv.height > window.innerHeight - 80) return;
    const r = $('#af-go').getBoundingClientRect();
    if (r.bottom > vv.height - 8) window.scrollBy({ top: r.bottom - vv.height + 16, behavior: reduced() ? 'auto' : 'smooth' });
  };
  const vv = window.visualViewport; const onVv = () => keepGoVisible();
  if (vv) vv.addEventListener('resize', onVv);
  setCleanup(() => { cancelAnimationFrame(raf); clearInterval(tick); if (vv) vv.removeEventListener('resize', onVv); });

  const bindField = (n) => {
    const i = $('.af-in', n); const k = kind();
    i.oninput = () => {
      if (k === 'code') {
        i.value = i.value.replace(/\D/g, '').slice(0, 6); st.v.code = i.value; $('.af-code', n).innerHTML = cells(i.value);
        if (i.value.length === 6) setTimeout(advance, 180);
        return;
      }
      st.v[k] = i.value;
      if (errText) { errText = ''; paintExtra(); }
      if (k === 'password' && st.up) $$('.af-rules span', card).forEach((s, j) => s.classList.toggle('on', rules(i.value)[j][0]));
    };
    i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); advance(); } };
    const eye = $('[data-eye]', n);
    if (eye) eye.onclick = () => { i.type = i.type === 'password' ? 'text' : 'password'; eye.setAttribute('aria-label', i.type === 'password' ? 'Показать пароль' : 'Скрыть пароль'); };
    const cw = $('.af-code', n); if (cw) cw.onclick = () => i.focus();
  };
  // Поле уходит влево, новое приходит справа (назад — наоборот).
  const paint = (dir, instant) => {
    paintTitle(instant);
    const stage = $('#af-stage'); const old = current();
    const w = document.createElement('div'); w.innerHTML = String(fieldHTML(kind())); const n = w.firstElementChild;
    if (old) { const oi = $('.af-in', old); oi.removeAttribute('id'); oi.oninput = null; oi.onkeydown = null; }
    if (old && dir && !instant && !reduced()) {
      n.classList.add(dir > 0 ? 'out-r' : 'out-l'); stage.appendChild(n);
      requestAnimationFrame(() => requestAnimationFrame(() => { old.classList.add(dir > 0 ? 'out-l' : 'out-r'); n.classList.remove('out-r', 'out-l'); }));
      setTimeout(() => old.remove(), 560);
    } else { stage.innerHTML = ''; stage.appendChild(n); }
    paintExtra(!instant); paintDots(); bindField(n);
    if (!instant) focusSoon(dir ? 420 : 60);
  };
  const fail = (text) => {
    const f = current(); if (f) { f.classList.remove('err'); void f.offsetWidth; f.classList.add('err'); }
    R.errAt = performance.now(); errText = text; paintExtra();
    if (navigator.vibrate) navigator.vibrate(30);
  };
  const move = (dir, change) => { errText = ''; change(); paint(dir); };
  const setUrl = () => history.replaceState(history.state, '', `/${st.up ? 'register' : 'login'}${next ? `?next=${encodeURIComponent(next)}` : ''}`);

  async function call(url, body) {
    st.busy = true; G.on = true; $('#af-go').classList.add('busy');
    const t0 = Date.now();
    try {
      const r = await api('POST', url, body);
      if (Date.now() - t0 < 700) await pause(700 - (Date.now() - t0));   // крутилка видна хотя бы мгновение
      if (url === '/api/auth/register') metrikaGoal('signup');
      st.busy = false; G.on = false; $('#af-go').classList.remove('busy');
      if (r.needCode) {
        if (r.email) st.v.email = r.email;
        st.resendAt = Date.now() + 60000; st.v.code = '';
        move(1, () => { st.needCode = true; st.step = kinds().indexOf('code'); });
        return;
      }
      await succeed();
    } catch (ex) {
      st.busy = false; G.on = false; $('#af-go').classList.remove('busy');
      if (kind() === 'code') { st.v.code = ''; const n = current(); $('.af-in', n).value = ''; $('.af-code', n).innerHTML = cells(''); }
      fail(ex.message);
    }
  }
  // Успех: полоса замыкается, галочка, «Вы вошли»; через секунду — «Открываем Торгану» и главная (или next).
  async function succeed() {
    st.done = true; R.doneAt = performance.now();
    card.classList.add('done'); errText = ''; paintTitle(); paintExtra();
    const alt = $('#af-alt'); if (alt) alt.classList.add('hide');
    const i = $('#af-in'); if (i) i.blur();
    await pause(1250);
    const hide = veil('Открываем Торгану');
    await refreshMe();
    go(next.startsWith('/') && !next.startsWith('//') ? next : '/', true);
    await hide();
  }
  async function advance() {
    if (st.busy || st.done) return;
    const k = kind();
    if (k === 'name') { if (st.v.name.trim().length < 2) { fail('Укажите имя'); return; } move(1, () => { st.step += 1; }); return; }
    if (k === 'email') { st.v.email = st.v.email.trim().toLowerCase(); if (!EMAIL.test(st.v.email)) { fail('Проверьте почту — например, name@mail.ru'); return; } move(1, () => { st.step += 1; }); return; }
    if (k === 'password') {
      const p = st.v.password;
      if (st.up) {
        const miss = passwordMiss(p);
        if (miss) { fail(miss); return; }
        if (!st.consent) { fail('Отметьте согласие с правилами и обработкой данных'); return; }
        await call('/api/auth/register', { name: st.v.name.trim(), email: st.v.email, password: p, consent: true, src: srcOf() });
      } else {
        if (!p) { fail('Введите пароль'); return; }
        await call('/api/auth/login', { email: st.v.email, password: p });
      }
      return;
    }
    if (st.v.code.length !== 6) { fail('Введите 6 цифр из письма'); return; }
    await call('/api/auth/code', { email: st.v.email, code: st.v.code });
  }

  $('#af-go').onclick = advance;
  $('#af-stage').onsubmit = (e) => { e.preventDefault(); advance(); };
  $$('[data-mode]', card).forEach((b) => {
    b.onclick = () => {
      const up = b.dataset.mode === 'up';
      if (up === st.up || st.busy || st.done) return;
      $('#af-seg').classList.toggle('up', up);
      $$('[data-mode]', card).forEach((x) => x.classList.toggle('on', x === b));
      setTitle(up ? 'Регистрация' : 'Вход');
      move(up ? 1 : -1, () => { st.up = up; st.step = 0; st.needCode = false; st.v.code = ''; });
      setUrl();
    };
  });
  $('[data-af-back]').onclick = () => {
    if (st.done || st.busy) return;
    if (st.step > 0) move(-1, () => { st.step -= 1; }); else if (history.length > 1) history.back(); else go('/', true);
  };
  const paintTheme = () => $$('[data-th]').forEach((b) => b.classList.toggle('on', (b.dataset.th === 'dark') === darkNow()));
  $$('[data-th]').forEach((b) => { b.onclick = () => { themeSet(b.dataset.th); paintTheme(); }; });
  paintTheme();
  const ap = $('[data-apple]'); if (ap) ap.onclick = () => appleGo({ next: next || '/profile' });
  paint(0, true);
}
