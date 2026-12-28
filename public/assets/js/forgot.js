// «Забыли пароль?» (26.12, как вход, — authcard.js): почта → код из письма → новый пароль. Новый пароль вводят один раз,
// проверить его можно «глазом». Готово — замок защёлкивается, «Пароль изменён» и «Открываем Торгану» (человек уже вошёл).
// Запасная ссылка из письма (/reset?token=…) открывает сразу новый пароль.
import { $, S, api, html } from './core.js';
import { setCleanup, setTitle } from './router.js';
import { authPage } from './auth.js';
import { authPageShell, badCode, bindBack, openTorgana } from './authflow.js';
import { codeHelp } from './guest-support.js';
import { authCard, codeNote, looksLikeMail, mailChip, strong } from './authcard.js';

const freshPassword = (tokenOf, emailOf, dots) => ({
  fig: 'lock', shut: true, kind: 'password', name: 'password', label: 'Новый пароль', ac: 'new-password', user: emailOf, title: 'Новый пароль', sub: 'Придумайте новый пароль.', rules: true, cta: 'Сохранить пароль', busy: 'Сохраняем пароль…', ok: strong, dots,
  submit: async (password) => {
    const r = await api('POST', '/api/auth/reset', { token: tokenOf(), password });
    S.user = r.user;
    return { done: { title: 'Пароль изменён', sub: 'На других устройствах войдите заново.', pill: 'Новый пароль сохранён', safe: 'Вы уже вошли в Торгану', then: () => openTorgana() } };
  }
});

export async function viewForgot() {
  setTitle('Восстановление пароля');
  let email = '', token = '', until = 0;
  const send = async () => { const r = await api('POST', '/api/auth/forgot', { email }); until = Date.now() + (r.wait || 30) * 1000; };
  const card = authCard(authPageShell(), { start: 'mail', steps: {
    mail: { fig: 'key', kind: 'email', name: 'email', label: 'Почта аккаунта', ac: 'username', title: 'Забыли пароль?', sub: 'Пришлём код для нового пароля.', note: 'Вспомнили? <a href="/login">Войти</a>', cta: 'Получить код', busy: 'Отправляем код…', ok: looksLikeMail, dots: [1, 3], value: () => email,
      submit: async (t) => { email = t.trim().toLowerCase(); await send(); return { to: 'code', mid: 'Код отправлен' }; } },
    code: { fig: 'mail', kind: 'code', title: 'Введите код', sub: () => mailChip(email), note: () => codeNote(until), cta: 'Подтвердить', busy: 'Проверяем код…', ok: (t) => t.length === 6, dots: [2, 3], prev: 'mail', resend: send, ...codeHelp(() => email),
      submit: (code) => api('POST', '/api/auth/forgot/code', { email, code }).then((r) => { token = r.token; return { to: 'pass', mid: 'Код принят' }; }, badCode) },
    pass: freshPassword(() => token, () => email, [3, 3])
  } });
  bindBack(card);
  setCleanup(() => card.destroy());
}

export async function viewReset(_, q) {
  setTitle('Новый пароль');
  const token = q.get('token') || '';
  if (token) history.replaceState(history.state, '', location.pathname); // 1.111.0: ключ — из адресной строки (не попадёт в историю, ссылку и счётчик)
  const { valid } = await api('GET', `/api/auth/reset?token=${encodeURIComponent(token)}`);
  if (!valid) {
    authPage('Ссылка устарела', 'Она действует 1 час и срабатывает один раз.',
      html`<a class="btn btn-dark btn-lg btn-block" href="/forgot">Получить новый код</a>`, '', ['key', 'no']);
    return;
  }
  const card = authCard(authPageShell(), { start: 'pass', steps: { pass: freshPassword(() => token, null, null) } });
  bindBack(card);
  setCleanup(() => card.destroy());
}
