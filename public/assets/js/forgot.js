// «Забыли пароль?» (1.91.0 — дизайн по видео владельца, палитра Торганы): три шага с полосками сверху.
// 1) Почта: когда адрес похож на почту — в поле галочка и кнопка «Продолжить» оживает; нажали — кнопка сжимается
//    в кружок с прыгающими точками, затем зелёная галочка, и экран мягко сменяется вторым шагом.
// 2) «Проверьте почту»: конверт, из которого выезжает письмо, адрес со звёздочками, сколько действует ссылка,
//    «Отправить ещё раз через 0:30».
// 3) Новый пароль (по ссылке из письма): полоска надёжности со словом, условия с галочками, «Пароли совпадают»,
//    кнопка оживает, когда всё выполнено; затем «Пароль изменён» — круг с рисующейся галочкой и «Продолжить».
import { $, $$, S, api, app, html, raw } from './core.js';
import { ic } from './icons.js';
import { go, setCleanup, setTitle } from './router.js';
import { refreshMe } from './main.js';
import { authHead, authPage } from './auth.js';
import { envelope, veil } from './authfx.js';
import { pwField } from './pwfield.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const looksLikeMail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
const steps = (n) => html`<div class="fg-steps" role="img" aria-label="Шаг ${n} из 3">${[1, 2, 3].map((i) => html`<i class="${i === n ? 'on' : i < n ? 'done' : ''}"></i>`)}</div>`;
// d•••••i@gmail.com — адрес не целиком, как в письмах банков.
const masked = (email) => { const [u, d] = email.split('@'); return u.length <= 2 ? `${u[0]}•@${d}` : `${u[0]}${'•'.repeat(Math.min(6, u.length - 2))}${u[u.length - 1]}@${d}`; };

// Кнопка сжимается в кружок с прыгающими точками; ok() — кружок зеленеет с галочкой; back() — как была.
function morphDots(btn) {
  if (reduce()) return { ok: async () => {}, back: () => {} };
  const w = btn.offsetWidth;
  btn.style.width = `${w}px`;
  btn.classList.add('fg-morphing');
  void btn.offsetWidth;
  btn.classList.add('fg-morph');
  btn.style.width = '56px';
  return {
    async ok() { await wait(200); btn.classList.add('fg-morph-ok'); await wait(650); },
    back() { btn.classList.remove('fg-morph', 'fg-morph-ok'); btn.style.width = `${w}px`; setTimeout(() => { btn.classList.remove('fg-morphing'); btn.style.width = ''; }, 450); }
  };
}
const morphInner = () => '<span class="fg-dots" aria-hidden="true"><i></i><i></i><i></i></span><svg class="fg-tick" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M6 12.5l4 4 8-8.5"/></svg>';

// Смена шага: старое содержимое карточки тает и чуть уезжает вверх, новое проявляется снизу.
async function swap(card, markup, cls) {
  if (!reduce()) { card.classList.add('fg-out'); await wait(220); }
  card.innerHTML = markup;
  card.classList.add(cls);
  card.classList.remove('fg-out');
  card.classList.add('fg-in');
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.remove('fg-in')));
}

export async function viewForgot() {
  setTitle('Восстановление пароля');
  app.innerHTML = String(html`<div class="wrap"><div class="auth fg">
    ${steps(1)}${authHead('Забыли пароль?', 'Не страшно. Укажите почту аккаунта — пришлём ссылку для нового пароля.')}
    <form id="f" novalidate>
      <div class="field"><label for="email">Почта аккаунта</label>
        <div class="fg-in-wrap"><input id="email" name="email" type="email" class="input" autocomplete="email" placeholder="name@mail.ru" required><span class="fg-ok" aria-hidden="true">${ic('check', 16, 2.6)}</span></div></div>
      <div class="form-error hidden" id="err" role="alert"></div>
      <button class="btn btn-dark btn-lg btn-block fg-go" type="submit" disabled><span class="fg-label">Продолжить</span>${raw(morphInner())}</button>
    </form>
    <p class="alt">Вспомнили? <a href="/login">Войти</a></p></div></div>`);
  const card = $('.auth');
  const f = $('#f'); const email = $('#email'); const btn = $('.fg-go', f);
  const paint = () => { const ok = looksLikeMail(email.value); card.classList.toggle('fg-valid', ok); btn.disabled = !ok; };
  email.addEventListener('input', () => { $('#err').classList.add('hidden'); paint(); });
  paint();
  setTimeout(() => email.focus(), 60);
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!looksLikeMail(email.value)) return;
    const addr = email.value.trim().toLowerCase();
    btn.disabled = true;
    const m = morphDots(btn);
    try {
      await Promise.all([api('POST', '/api/auth/forgot', { email: addr }), wait(reduce() ? 0 : 900)]);
      await m.ok();
      await sent(card, addr);
    } catch (ex) {
      m.back();
      $('#err').textContent = ex.message; $('#err').classList.remove('hidden');
      btn.disabled = false;
    }
  };
}

// Шаг 2 — «Проверьте почту». Повторная отправка — не раньше чем через 30 секунд.
async function sent(card, addr) {
  await swap(card, String(html`${steps(2)}<div class="env-wrap">${raw(envelope())}</div>
    <h1>Проверьте почту</h1><p class="sub">Отправили ссылку для нового пароля на <b>${masked(addr)}</b></p>
    <div class="mail-info"><span>${ic('clock', 18, 2)}Ссылка действует 1 час</span><span>${ic('folder', 18, 2)}Не видно письма? Загляните в «Спам»</span></div>
    <a class="btn btn-dark btn-lg btn-block" href="/login">Вернуться ко входу</a>
    <div class="code-again"><span class="muted">Не пришло письмо?</span><button type="button" class="code-again-b" data-again disabled></button></div>`), 'fg-mail');
  const again = $('[data-again]', card);
  let left = 30; let timer = null;
  const tick = () => {
    again.disabled = left > 0;
    again.innerHTML = String(html`${ic('refresh', 14, 2.2)}${left > 0 ? `Отправить ещё раз через 0:${String(left).padStart(2, '0')}` : 'Отправить ещё раз'}`);
    if (left-- > 0) timer = setTimeout(tick, 1000);
  };
  again.onclick = async () => {
    again.disabled = true;
    try { await api('POST', '/api/auth/forgot', { email: addr }); left = 30; } catch { left = 0; }
    clearTimeout(timer); tick();
  };
  tick();
  setCleanup(() => clearTimeout(timer));
}

// Шаг 3 — новый пароль по ссылке из письма.
const RULES = [['Не меньше 8 символов', (p) => p.length >= 8], ['Заглавная буква', (p) => /[A-ZА-ЯЁ]/.test(p)], ['Цифра', (p) => /\d/.test(p)], ['Спецсимвол — желательно', (p) => /[^A-Za-zА-Яа-яЁё0-9]/.test(p)]];
const STRENGTH = ['', 'Слабый', 'Средний', 'Хороший', 'Надёжный'];

export async function viewReset(_, q) {
  setTitle('Новый пароль');
  const token = q.get('token') || '';
  const { valid } = await api('GET', `/api/auth/reset?token=${encodeURIComponent(token)}`);
  if (!valid) {
    authPage('Ссылка устарела', 'Она действует 1 час и срабатывает один раз. Запросите новую — это займёт минуту.',
      html`<a class="btn btn-dark btn-lg btn-block" href="/forgot">Получить новую ссылку</a>`);
    return;
  }
  app.innerHTML = String(html`<div class="wrap"><div class="auth fg">
    ${steps(3)}${authHead('Новый пароль', 'Придумайте надёжный пароль. После смены мы выйдем из аккаунта на других устройствах.')}
    <form id="f" novalidate>
      <div class="field"><label for="password">Новый пароль</label><input id="password" name="password" type="password" class="input" autocomplete="new-password" placeholder="Придумайте пароль" required>
        <div class="fg-meter" data-n="0"><div class="pw-segs" aria-hidden="true"><i></i><i></i><i></i><i></i></div><span class="fg-word"></span></div>
        <ul class="pw-rules">${RULES.map(([t]) => html`<li><span class="pw-tick" aria-hidden="true">${ic('check', 14, 3)}</span>${t}</li>`)}</ul></div>
      <div class="field"><label for="password2">Ещё раз</label><input id="password2" name="password2" type="password" class="input" autocomplete="new-password" placeholder="Повторите пароль" required>
        <span class="fg-match" aria-live="polite"></span></div>
      <div class="form-error hidden" id="err" role="alert"></div>
      <button class="btn btn-dark btn-lg btn-block fg-go" type="submit" disabled><span class="fg-label">Сохранить пароль</span>${raw(morphInner())}</button>
    </form></div></div>`);
  const card = $('.auth');
  const p1 = $('#password'); const p2 = $('#password2');
  const pw = pwField(p1, 'login');
  pwField(p2, 'login');
  const meter = $('.fg-meter', card); const word = $('.fg-word', card); const hint = $('.fg-match', card); const btn = $('.fg-go', card);
  const paint = () => {
    const a = p1.value; const b = p2.value;
    const met = RULES.map(([, t]) => t(a));
    const n = a ? met.filter(Boolean).length : 0;
    meter.dataset.n = String(n); word.textContent = STRENGTH[n];
    $$('.pw-rules li', card).forEach((li, i) => li.classList.toggle('on', met[i]));
    $$('.pw-segs i', card).forEach((s, i) => s.classList.toggle('on', i < n));
    const same = b && a === b;
    hint.innerHTML = !b ? '' : same ? String(html`${ic('check', 14, 2.6)}Пароли совпадают`) : b.length >= a.length ? 'Пароли не совпадают' : '';
    hint.dataset.ok = same ? '1' : '0';
    btn.disabled = !(met[0] && met[1] && met[2] && same);
  };
  p1.addEventListener('input', paint); p2.addEventListener('input', paint);
  paint();
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    btn.disabled = true;
    const m = morphDots(btn);
    try {
      const [r] = await Promise.all([api('POST', '/api/auth/reset', { token, password: p1.value }), wait(reduce() ? 0 : 900)]);
      await m.ok();
      S.user = r.user;
      await done(card);
    } catch (ex) {
      m.back();
      if (/пароль|пароле/i.test(ex.message)) await pw.fail();
      $('#err').textContent = ex.message; $('#err').classList.remove('hidden');
      btn.disabled = false;
    }
  };
}

// «Пароль изменён»: круг с рисующейся галочкой; «Продолжить» — «Входим…» со знаком и лента (человек уже вошёл).
async function done(card) {
  await swap(card, String(html`<div class="fg-big" aria-hidden="true"><svg viewBox="0 0 24 24"><path pathLength="1" d="M6 12.5l4 4 8-8.5"/></svg></div>
    <h1>Пароль изменён</h1><p class="sub">Вы уже вошли с новым паролем. На других устройствах мы вышли из аккаунта — там войдите заново.</p>
    <button type="button" class="btn btn-dark btn-lg btn-block" data-next>Продолжить</button>`), 'fg-done');
  $('[data-next]', card).onclick = async (e) => {
    e.currentTarget.disabled = true;
    const hide = veil();
    await Promise.all([refreshMe(), wait(1100)]);
    go('/', true);
    setTimeout(hide, 120);
  };
}
