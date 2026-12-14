// Вход и регистрация: пароль, код из письма, «Войти с Apple» в приложении (1.79.0: Яндекс ID и VK ID убраны).
import { $, $$, NATIVE, S, api, app, html, nativePost, raw } from './core.js';
import { MARK, MARK_VB, ic } from './icons.js';
import { openModal, toast } from './ui.js';
import { go, render, setCleanup, setTitle } from './router.js';
import { refreshMe, srcOf } from './main.js';
import { metrikaGoal } from './layout.js';
import { envelope, morph, pwRules, veil } from './authfx.js';
import { passwordMiss, pwField, swapLabel } from './pwfield.js';
import { codeForm, codeHead, verifiedPage } from './code.js';

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ================= код подтверждения почты ================= (клетки, кнопка и анимация — code.js)
export { codeForm };

// /confirm — после регистрации или входа с неподтверждённой почтой. Адрес — из sessionStorage (не в ссылке).
const CONFIRM_KEY = 'tg_confirm';
const confirmStart = (email, next) => { try { sessionStorage.setItem(CONFIRM_KEY, JSON.stringify({ email, next: next || '' })); } catch { /* приватный режим */ } go('/confirm', true); };
export async function viewConfirm() {
  if (S.user && S.user.emailVerified) { go('/', true); return; }
  setTitle('Подтверждение почты');
  let st = null;
  try { st = JSON.parse(sessionStorage.getItem(CONFIRM_KEY) || 'null'); } catch { /* нет хранилища */ }
  const finish = (email) => async (r) => {
    try { sessionStorage.removeItem(CONFIRM_KEY); } catch { /* нет хранилища */ }
    S.user = r.user;
    // 1.88.0 (по видео владельца): «Почта подтверждена» — две строки с галочками и «Продолжить»; затем «Входим…» со знаком.
    await verifiedPage(app, {
      email, name: r.user && r.user.name,
      onNext: async () => {
        const hide = veil('Входим', 'Готовим вашу ленту');
        await Promise.all([refreshMe(), pause(1100)]);
        go(st && st.next && st.next.startsWith('/') && !st.next.startsWith('//') ? st.next : '/', true);
        setTimeout(hide, 120);
      }
    });
  };
  const showCode = (email, wait) => {
    app.innerHTML = String(html`<div class="wrap"><div class="auth code-page">${codeHead()}<div id="cf"></div>
      <p class="alt">Ошиблись адресом? <a href="/register">Зарегистрироваться заново</a></p></div></div>`);
    setCleanup(codeForm($('#cf'), {
      email, wait,
      send: () => api('POST', '/api/auth/code/resend', { email }),
      verify: (code) => api('POST', '/api/auth/code', { email, code }),
      after: finish(email)
    }));
  };
  if (st && st.email) { showCode(st.email, 60); return; }
  // Открыли страницу заново без адреса — спросим его и пришлём код.
  authPage('Подтверждение почты', 'Укажите почту, на которую регистрировались, — пришлём код.', html`<form id="f" novalidate>
    <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" class="input" autocomplete="email" placeholder="name@mail.ru" required></div>
    <button class="btn btn-dark btn-lg btn-block" type="submit">Прислать код</button></form>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const email = e.target.email.value.trim().toLowerCase();
    try { const r = await api('POST', '/api/auth/code/resend', { email }); st = { email, next: '' }; try { sessionStorage.setItem(CONFIRM_KEY, JSON.stringify(st)); } catch { /* нет */ } showCode(email, r.wait); } catch (ex) { toast(ex.message, true); }
  };
}

// Из профиля: прислать код и ввести его в окне.
export async function verifyModal(done) {
  let r;
  try { r = await api('POST', '/api/me/verify'); } catch (e) { toast(e.message, true); return; }
  if (r.already) { await refreshMe(); done(); return; }
  openModal(String(html`<h2>Подтвердите почту</h2><div id="vm"></div><div class="modal-actions"><button class="btn btn-soft" data-x>Позже</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = close;
    const stop = codeForm($('#vm', m), {
      email: r.email, wait: r.wait,
      send: () => api('POST', '/api/me/verify'),
      verify: (code) => api('POST', '/api/auth/code', { email: r.email, code }),
      after: async () => { stop(); close(); await refreshMe(); toast('Почта подтверждена'); done(); }
    });
  });
}

// ================= вход и регистрация =================
export async function viewLogin(_, q) {
  if (S.user) { go(q.get('next') || '/', true); return; }
  setTitle('Вход');
  app.innerHTML = String(html`<div class="wrap"><div class="auth">
    ${authHead('Вход', 'Рады видеть вас снова — войдите, чтобы писать продавцам.')}
    ${oauthButtons()}
    <form id="f" novalidate>
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" class="input" autocomplete="email" placeholder="name@mail.ru" required></div>
      <div class="field"><label for="password">Пароль</label><input id="password" name="password" type="password" class="input" autocomplete="current-password" placeholder="Ваш пароль" required>
        ${S.config.mail ? html`<a class="help" href="/forgot" style="text-decoration:underline;justify-self:start">Забыли пароль?</a>` : ''}</div>
      <div class="form-error hidden" id="err" role="alert"></div>
      <button class="btn btn-dark btn-lg btn-block" type="submit">Войти</button>
    </form>
    <p class="alt">Нет аккаунта? <a href="/register${q.get('next') ? `?next=${encodeURIComponent(q.get('next'))}` : ''}">Зарегистрироваться</a></p>
  </div></div>`);
  bindAuthForm('/api/auth/login', q.get('next'), { pw: pwField($('#password'), 'login') });
  bindOauth(app, q.get('next'));
}

export async function viewRegister(_, q) {
  if (S.user) { go(q.get('next') || '/', true); return; }
  setTitle('Регистрация');
  app.innerHTML = String(html`<div class="wrap"><div class="auth">
    ${authHead('Регистрация', 'Объявления бесплатно и без лимитов.')}
    ${oauthButtons()}
    <form id="f" novalidate>
      <div class="field"><label for="name">Имя</label><input id="name" name="name" class="input" autocomplete="given-name" maxlength="60" placeholder="Как к вам обращаться" required></div>
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" class="input" autocomplete="email" placeholder="name@mail.ru" required></div>
      <div class="field"><label for="password">Пароль</label><input id="password" name="password" type="password" class="input" autocomplete="new-password" placeholder="Придумайте пароль" required><span class="help">Минимум 8 символов, заглавная буква и цифра</span></div>
      <label class="check"><input type="checkbox" name="consent" required><span>Даю <a href="/page/consent" target="_blank" style="text-decoration:underline">согласие на обработку персональных данных</a></span></label>
      <div class="form-error hidden" id="err" role="alert"></div>
      <button class="btn btn-dark btn-lg btn-block" type="submit">Создать аккаунт</button>
      <p class="muted" style="margin:0;font-size:13px">Регистрируясь, вы принимаете <a href="/page/terms" style="text-decoration:underline">пользовательское соглашение</a> и <a href="/page/rules" style="text-decoration:underline">правила размещения</a>. Как мы храним данные — в <a href="/page/privacy" style="text-decoration:underline">политике конфиденциальности</a>.</p>
    </form>
    <p class="alt">Уже есть аккаунт? <a href="/login${q.get('next') ? `?next=${encodeURIComponent(q.get('next'))}` : ''}">Войти</a></p>
  </div></div>`);
  bindAuthForm('/api/auth/register', q.get('next'), {
    pw: pwField($('#password'), 'signup'),
    extra: () => ({ consent: $('#f').consent.checked, src: srcOf() }),
    check: () => ($('#f').consent.checked ? '' : 'Отметьте согласие на обработку персональных данных — без него зарегистрироваться нельзя')
  });
  bindOauth(app, q.get('next'));
}

// Отправка формы #f. По умолчанию — вход: запоминаем пользователя и уходим на next.
// extra — поля сверх формы (объект или функция, вызываемая при отправке);
// check(body) может вернуть текст ошибки до отправки; done(r) — свой обработчик ответа.
// 1.56.0: в приложении для iPhone — первой кнопкой «Войти с Apple» (правило App Store 4.8). Значок Apple — символ
// системного шрифта iPhone (U+F8FF), кнопка чёрная, как требует Apple.
const appleButton = (label = 'Войти с Apple') => (NATIVE ? html`<button type="button" class="btn btn-lg btn-block oauth-btn oauth-apple" data-apple><span class="apple-glyph" aria-hidden="true">\uF8FF</span>${label}</button>` : '');
const oauthButtons = () => (NATIVE ? html`<div class="oauth">
    ${appleButton()}
    <p class="oauth-note">Продолжая, вы принимаете <a href="/page/terms" target="_blank">соглашение</a> и даёте <a href="/page/consent" target="_blank">согласие на обработку данных</a>.</p>
    <div class="or"><span>или<span class="or-mail"> по email</span></span></div></div>` : '');
// 1.89.0 (по видео владельца, в нашей палитре): шапка карточки — знак Торганы на белой плитке, справа заголовок и пояснение.
export const authHead = (title, sub) => html`<div class="auth-head"><span class="auth-ic"><svg viewBox="${MARK_VB}" width="24" height="28" aria-hidden="true">${raw(MARK)}</svg></span>
  <div><h1>${title}</h1><p class="sub">${sub}</p></div></div>`;

function bindOauth(root, next) {
  $$('[data-apple]', root).forEach((b) => { b.onclick = () => appleGo({ next: next || '/profile' }); });
}
// «Войти с Apple»: одноразовый nonce с сервера → системное окно Apple в приложении → токен на сервер.
export async function appleGo({ next = '/profile', link = false } = {}) {
  try {
    const { nonce } = await api('POST', '/api/auth/apple/nonce', { next, link, src: srcOf() });
    const wait = new Promise((res) => {
      const on = (e) => { const m = e.detail || {}; if (m.type === 'auth.apple' || m.type === 'auth.apple.error') { window.removeEventListener('torgana-native', on); res(m); } };
      window.addEventListener('torgana-native', on);
      setTimeout(() => { window.removeEventListener('torgana-native', on); res({ type: 'auth.apple.error', code: 'timeout' }); }, 180000);
    });
    if (!nativePost({ type: 'auth.apple', nonce })) throw new Error('Войти с Apple можно в приложении Торгана для iPhone');
    const m = await wait;
    if (m.type === 'auth.apple.error') { if (m.code !== 'canceled') toast('Apple не подтвердил вход — попробуйте ещё раз', true); return; }
    const r = await api('POST', '/api/auth/apple', { identityToken: m.identityToken, nonce, name: m.name || '', consent: !link });
    if (link) { toast('Apple ID привязан'); await refreshMe(); render(); return; }
    location.href = r.next || next; // полная загрузка — подтянуть вошедшего человека везде
  } catch (e) { toast(e.message, true); }
}

// 1.51.1: пустые и неверные поля ловим до запроса — подсвечиваем и говорим, что исправить.
function fieldProblem(f) {
  const label = (i) => (($(`label[for="${i.id}"]`, f) || {}).textContent || '').trim();
  const why = (i) => {
    const v = i.value.trim();
    if (i.required && !v) return 'empty';
    if (i.type === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'Проверьте email — например, name@mail.ru';
    if (i.minLength > 0 && v && i.value.length < i.minLength) return `${label(i)} — минимум ${i.minLength} символов`;
    return '';
  };
  const list = $$('input.input', f).map((i) => [i, why(i)]);
  list.forEach(([i, w]) => { if (w) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); i.oninput = () => i.removeAttribute('aria-invalid'); });
  const bad = list.filter(([, w]) => w);
  if (!bad.length) return '';
  bad[0][0].focus();
  const empty = bad.filter(([, w]) => w === 'empty').map(([i]) => `«${label(i)}»`);
  return empty.length ? `Заполните ${empty.length > 1 ? 'поля' : 'поле'} ${empty.join(' и ')}` : bad[0][1];
}
// pw — поле пароля с анимацией (authfx.js): неверный — точки скатываются; верный — галочка, затем «Входим…».
function bindAuthForm(url, next, { extra = {}, check, done, pw = null, morphing = false } = {}) {
  const f = $('#f');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#err');
    err.classList.add('hidden');
    const body = { ...Object.fromEntries(new FormData(f).entries()), ...(typeof extra === 'function' ? extra() : extra) };
    const strict = pw && url !== '/api/auth/login' && body.password ? passwordMiss(body.password) : '';
    const problem = fieldProblem(f) || (check && check(body)) || strict;
    if (problem) {
      // При регистрации причина видна под полем пароля — отдельной плашки не нужно (раскладка не прыгает).
      if (strict && problem === strict && pw && await pw.fail(problem)) return;
      err.textContent = problem; err.classList.remove('hidden'); return;
    }
    const btn = $('button[type=submit]', f);
    btn.disabled = true;
    const m = morphing ? morph(btn) : null; // 1.85.0: кнопка сжимается в круг со спиннером
    // 1.89.0 (по видео владельца): при регистрации подпись кнопки сменяется — «Создаём аккаунт» со спиннером,
    // затем «Аккаунт создан», точки пароля слетаются в зелёную галочку, и только потом — код из письма.
    const signup = url === '/api/auth/register' && pw;
    const login = url === '/api/auth/login' && pw;
    const label = btn.textContent;
    if (signup) swapLabel(btn, 'Создаём аккаунт', true);
    if (login) swapLabel(btn, 'Проверяем', true);
    try {
      const [r] = await Promise.all([api('POST', url, body), pause(signup ? 800 : 0)]);
      if (m) await m.ok();
      if (signup) { swapLabel(btn, 'Аккаунт создан'); await pw.win(); }
      if (login && !r.needCode) swapLabel(btn, 'Готово');
      if (url === '/api/auth/register') metrikaGoal('signup');
      if (r.needCode) { confirmStart(r.email, next); return; } // почта не подтверждена — сначала код из письма
      if (done) { done(r); return; }
      S.user = r.user;
      let hide = null;
      if (pw) { await pw.win(); hide = veil(); }
      await Promise.all([refreshMe(), pause(hide ? 1300 : 0)]);
      go(next && next.startsWith('/') && !next.startsWith('//') ? next : '/', true);
      if (hide) setTimeout(hide, 120);
    } catch (ex) {
      if (m) m.back();
      if (signup || login) swapLabel(btn, label);
      if (pw && (url === '/api/auth/login' || /пароль|пароле/i.test(ex.message))) await pw.fail();
      err.textContent = ex.message; err.classList.remove('hidden');
      btn.disabled = false;
    }
  };
}

export const authPage = (title, sub, form, alt = '') => {
  app.innerHTML = String(html`<div class="wrap"><div class="auth">${authHead(title, sub)}${form}${alt}</div></div>`);
};

export async function viewForgot() {
  setTitle('Восстановление пароля');
  authPage('Забыли пароль?', 'Пришлём на почту ссылку, по которой можно задать новый пароль.', html`<form id="f" novalidate>
      <div class="field"><label for="email">Email аккаунта</label><input id="email" name="email" type="email" class="input" autocomplete="email" placeholder="name@mail.ru" required></div>
      <div class="form-error hidden" id="err" role="alert"></div>
      <button class="btn btn-dark btn-lg btn-block" type="submit">Отправить ссылку</button>
    </form>`, html`<p class="alt">Вспомнили? <a href="/login">Войти</a></p>`);
  bindAuthForm('/api/auth/forgot', null, {
    morphing: true,
    // 1.85.0 (холст, «Забыли пароль»): конверт, из которого выезжает письмо.
    done: () => {
      authPage('Проверьте почту', 'Если такой аккаунт есть, мы отправили письмо со ссылкой для нового пароля.', html`<div class="env-wrap">${raw(envelope())}</div>
        <div class="mail-info"><span>${ic('clock', 18, 2)}Ссылка действует 1 час</span><span>${ic('folder', 18, 2)}Не видно письма? Загляните в «Спам»</span></div>
        <a class="btn btn-soft btn-lg btn-block" href="/login">Вернуться ко входу</a>`);
      $('.auth').classList.add('auth-mail');
    }
  });
}

export async function viewReset(_, q) {
  setTitle('Новый пароль');
  const token = q.get('token') || '';
  const { valid } = await api('GET', `/api/auth/reset?token=${encodeURIComponent(token)}`);
  if (!valid) {
    authPage('Ссылка устарела', 'Она действует 1 час и срабатывает один раз. Запросите новую — это займёт минуту.',
      html`<a class="btn btn-dark btn-lg btn-block" href="/forgot">Получить новую ссылку</a>`);
    return;
  }
  authPage('Новый пароль', 'Придумайте пароль — после смены мы выйдем из аккаунта на других устройствах.', html`<form id="f" novalidate>
      <div class="field"><label for="password">Новый пароль</label><input id="password" name="password" type="password" class="input" autocomplete="new-password" placeholder="Придумайте пароль" required><div id="pwr"></div></div>
      <div class="field"><label for="password2">Ещё раз</label><input id="password2" name="password2" type="password" class="input" autocomplete="new-password" required><span class="help" id="pwm"></span></div>
      <div class="form-error hidden" id="err" role="alert"></div>
      <button class="btn btn-dark btn-lg btn-block" type="submit">Сохранить и войти</button>
    </form>`);
  const pw = pwField($('#password'), 'login');
  pwRules($('#password'), $('#pwr'));
  const p2 = $('#password2'); const hint = $('#pwm');
  const match = () => { const a = $('#password').value; const b = p2.value; hint.textContent = !b ? '' : a === b ? 'Пароли совпадают' : b.length >= a.length ? 'Пароли не совпадают' : ''; hint.dataset.lv = a === b ? '3' : '1'; };
  p2.addEventListener('input', match); $('#password').addEventListener('input', match);
  bindAuthForm('/api/auth/reset', '/profile', {
    pw, morphing: true,
    extra: { token },
    check: (b) => (b.password !== b.password2 ? 'Пароли не совпадают' : ''),
    // 1.85.0: большая зелёная галочка «Пароль изменён», затем «Входим…» и лента.
    done: async (r) => {
      authPage('Пароль изменён', 'Вы уже вошли. На других устройствах мы вышли из аккаунта — там войдите с новым паролем.', html`<div class="big-ok" aria-hidden="true">${ic('check', 54, 2.8)}</div>`);
      $('.auth').classList.add('auth-done');
      S.user = r.user;
      await pause(1500);
      const hide = veil();
      await Promise.all([refreshMe(), pause(1300)]);
      go('/', true);
      setTimeout(hide, 250);
    }
  });
}

// Ссылки из писем: подтверждение email (срабатывает сразу) и отписка (по кнопке — почтовики иногда сами открывают ссылки).
export async function viewMailLink(kind, q) {
  const isVerify = kind === 'verify';
  setTitle(isVerify ? 'Подтверждение email' : 'Отписка от писем');
  const run = () => (isVerify ? api('POST', '/api/auth/verify', { token: q.get('token') }) : api('POST', '/api/unsubscribe', { t: q.get('t'), k: q.get('k') }));
  const fail = (e) => authPage('Не получилось', e.message, html`<a class="btn btn-dark btn-lg btn-block" href="${S.user ? '/profile' : '/'}">${S.user ? 'В профиль' : 'На главную'}</a>`);
  if (isVerify) {
    try { await run(); } catch (e) { fail(e); return; }
    if (S.user) await refreshMe();
    authPage('Email подтверждён', 'Спасибо! Теперь мы будем сообщать о новых сообщениях и сможем помочь восстановить доступ к аккаунту.',
      html`<a class="btn btn-dark btn-lg btn-block" href="/">На главную</a>`);
    return;
  }
  const isFollow = /^follow-\d+$/.test(q.get('k') || '');
  const what = isFollow ? 'о новых объявлениях этого продавца' : { messages: 'о новых сообщениях', moderation: 'о решениях модерации', digest: 'с подборкой за день', all: 'с уведомлениями' }[q.get('k')] || 'с уведомлениями';
  authPage(isFollow ? 'Отписаться от продавца?' : 'Отписаться?', isFollow ? 'Подписка на продавца будет отменена: не будем присылать его новые объявления. Подписаться снова можно в его профиле.' : `Больше не будем присылать письма ${what}. Включить их снова можно в профиле, в разделе «Настройки».`,
    html`<form id="f"><button class="btn btn-dark btn-lg btn-block" type="submit">Отписаться</button></form>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try { await run(); authPage('Готово', `Письма ${what} больше не придут.`, html`<a class="btn btn-soft btn-lg btn-block" href="/">На главную</a>`); } catch (ex) { fail(ex); }
  };
}
