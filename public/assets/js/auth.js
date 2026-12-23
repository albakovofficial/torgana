// Код из письма, ссылки из писем, «Войти с Apple» в приложении. Экран входа и регистрации — authflow.js (23.12).
import { $, S, api, app, html, nativePost, raw } from './core.js';
import { MARK, MARK_VB } from './icons.js';
import { openModal, toast } from './ui.js';
import { go, render, setCleanup, setTitle } from './router.js';
import { refreshMe, srcOf } from './main.js';
import { veil } from './authfx.js';
import { codeForm, codeHead, verifiedPage } from './code.js';


// ================= код подтверждения почты ================= (клетки, кнопка и анимация — code.js)
export { codeForm };

// /confirm — после регистрации или входа с неподтверждённой почтой. Адрес — из sessionStorage (не в ссылке).
const CONFIRM_KEY = 'tg_confirm';
export async function viewConfirm() {
  if (S.user && S.user.emailVerified) { go('/', true); return; }
  setTitle('Подтверждение почты');
  let st = null;
  try { st = JSON.parse(sessionStorage.getItem(CONFIRM_KEY) || 'null'); } catch { /* нет хранилища */ }
  const finish = (email) => async (r) => {
    try { sessionStorage.removeItem(CONFIRM_KEY); } catch { /* нет хранилища */ }
    S.user = r.user;
    // 1.88.0 (по видео владельца): «Почта подтверждена» — две строки с галочками и «Продолжить»; затем вуаль «Входим в аккаунт» (1.98.0).
    await verifiedPage(app, {
      email, name: r.user && r.user.name,
      onNext: async () => {
        const hide = veil();
        await refreshMe();
        go(st && st.next && st.next.startsWith('/') && !st.next.startsWith('//') ? st.next : '/', true);
        await hide();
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

// ================= вход и регистрация ================= (23.12: экран — authflow.js, как в приложении 2.2)
// 1.89.0 (по видео владельца, в нашей палитре): шапка карточки — знак Торганы на белой плитке, справа заголовок и пояснение.
export const authHead = (title, sub) => html`<div class="auth-head"><span class="auth-ic"><svg viewBox="${MARK_VB}" width="24" height="28" aria-hidden="true">${raw(MARK)}</svg></span>
  <div><h1>${title}</h1><p class="sub">${sub}</p></div></div>`;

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


export const authPage = (title, sub, form, alt = '') => {
  app.innerHTML = String(html`<div class="wrap"><div class="auth">${authHead(title, sub)}${form}${alt}</div></div>`);
};

// «Забыли пароль?» и новый пароль — forgot.js.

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
