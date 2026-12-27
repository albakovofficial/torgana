// Код из письма, ссылки из писем, «Войти с Apple» в приложении. Экран входа и регистрации — authflow.js (23.12).
import { $, S, api, app, html, nativePost, raw } from './core.js';
import { MARK, MARK_VB } from './icons.js';
import { toast } from './ui.js';
import { go, render, setCleanup, setTitle } from './router.js';
import { refreshMe, srcOf } from './main.js';
import { metrikaGoal } from './layout.js';
import { codeHelp } from './guest-support.js';
import { figure } from './figdone.js';
import { authPageShell, badCode, bindBack, openTorgana } from './authflow.js';
import { authCard, codeNote, looksLikeMail, mailChip } from './authcard.js';

// /confirm — почта ещё не подтверждена. Адрес — из sessionStorage (не в ссылке); нет его — сначала спросим почту.
// /confirm?k=… — кнопка из письма-напоминания (28.12): сразу к коду, код — в том же письме.
const CONFIRM_KEY = 'tg_confirm';
export async function viewConfirm(_, q) {
  if (S.user && S.user.emailVerified) { go('/', true); return; }
  setTitle('Подтверждение почты');
  let st = null;
  try { st = JSON.parse(sessionStorage.getItem(CONFIRM_KEY) || 'null'); } catch { /* нет хранилища */ }
  const next = st && st.next && st.next.startsWith('/') && !st.next.startsWith('//') ? st.next : '/';
  let email = (st && st.email) || ''; let name = ''; let until = Date.now() + 60000;
  const k = q && q.get('k');
  if (k) {
    history.replaceState(history.state, '', location.pathname); // ключ — из адресной строки
    try { ({ email, name } = await api('POST', '/api/auth/pending', { k })); until = 0; } catch (e) { authPage('Ссылка устарела', e.message, html`<a class="btn btn-dark btn-lg btn-block" href="/register">Начать заново</a>`, '', ['mail', 'no']); return; }
  }
  const send = async () => { const r = await api('POST', '/api/auth/code/resend', { email }); until = Date.now() + (r.wait || 60) * 1000; };
  const card = authCard(authPageShell(), { start: email ? 'code' : 'mail', steps: {
    mail: { fig: 'mail', kind: 'email', name: 'email', label: 'Почта', ac: 'email', title: 'Подтвердите почту', sub: 'Пришлём на неё код из 6 цифр.', note: 'Та, на которую вы регистрировались', cta: 'Получить код', busy: 'Отправляем код…', ok: looksLikeMail, value: () => email,
      submit: async (t) => { email = t.trim().toLowerCase(); await send(); return { to: 'code', mid: 'Код отправлен' }; } },
    code: { fig: 'mail', kind: 'code', title: 'Код подтверждения', sub: () => mailChip(email), note: () => codeNote(until), cta: 'Подтвердить', busy: 'Проверяем код…', ok: (t) => t.length === 6, prev: 'mail', resend: send, ...codeHelp(() => email, () => name),
      submit: (code) => api('POST', '/api/auth/code', { email, code }).then((r) => {
        try { sessionStorage.removeItem(CONFIRM_KEY); } catch { /* нет хранилища */ }
        S.user = r.user; if (r.created) metrikaGoal('signup');
        return { done: { title: 'Почта подтверждена', sub: 'Добро пожаловать в Торгану.', pill: 'Код принят', safe: 'Аккаунт защищён', then: () => openTorgana(next) } };
      }, badCode) }
  } });
  bindBack(card);
  setCleanup(() => card.destroy());
}

// Вход и регистрация — authflow.js, смена пароля и код из профиля — authsheet.js.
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


// fig: [фигура, 'ok' | 'no' | ''] — вместо знака фигура, как на карточках входа: с галочкой, с крестиком или просто.
export const authPage = (title, sub, form, alt = '', fig = null) => {
  app.innerHTML = String(html`<div class="wrap"><div class="auth">${fig ? html`<div class="auth-head is-fig"><div data-auth-fig></div><div><h1>${title}</h1><p class="sub">${sub}</p></div></div>` : authHead(title, sub)}${form}${alt}</div></div>`);
  if (!fig) return;
  const f = figure($('[data-auth-fig]', app), fig[0]); f.pop();
  setTimeout(() => { if (!$('[data-auth-fig]', app)) return; if (fig[1] === 'ok') f.check(); else if (fig[1] === 'no') f.cross(true); }, 380);
};

// «Забыли пароль?» и новый пароль — forgot.js.

// Ссылки из писем: подтверждение email (срабатывает сразу) и отписка (по кнопке — почтовики иногда сами открывают ссылки).
export async function viewMailLink(kind, q) {
  const isVerify = kind === 'verify';
  setTitle(isVerify ? 'Подтверждение email' : 'Отписка от писем');
  const run = () => (isVerify ? api('POST', '/api/auth/verify', { token: q.get('token') }) : api('POST', '/api/unsubscribe', { t: q.get('t'), k: q.get('k') }));
  const fail = (e) => authPage('Не получилось', e.message, html`<a class="btn btn-dark btn-lg btn-block" href="${S.user ? '/profile' : '/'}">${S.user ? 'В профиль' : 'На главную'}</a>`, '', ['mail', 'no']);
  if (isVerify) {
    try { await run(); } catch (e) { fail(e); return; }
    if (S.user) await refreshMe();
    authPage('Почта подтверждена', 'Сообщим о новых сообщениях и поможем вернуть доступ к аккаунту.',
      html`<a class="btn btn-dark btn-lg btn-block" href="/">На главную</a>`, '', ['mail', 'ok']);
    return;
  }
  const isFollow = /^follow-\d+$/.test(q.get('k') || '');
  const what = isFollow ? 'о новых объявлениях этого продавца' : { messages: 'о новых сообщениях', moderation: 'о решениях модерации', digest: 'с подборкой за день', all: 'с уведомлениями' }[q.get('k')] || 'с уведомлениями';
  authPage(isFollow ? 'Отписаться от продавца?' : 'Отписаться?', isFollow ? 'Подписка на продавца будет отменена: не будем присылать его новые объявления. Подписаться снова можно в его профиле.' : `Больше не будем присылать письма ${what}. Включить их снова можно в профиле, в разделе «Настройки».`,
    html`<form id="f"><button class="btn btn-dark btn-lg btn-block" type="submit">Отписаться</button></form>`, '', ['mail', '']);
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try { await run(); authPage('Готово', `Письма ${what} больше не придут.`, html`<a class="btn btn-soft btn-lg btn-block" href="/">На главную</a>`, '', ['mail', 'ok']); } catch (ex) { fail(ex); }
  };
}
