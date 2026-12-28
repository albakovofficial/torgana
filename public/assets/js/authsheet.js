// Карточка входа поверх настроек (26.12): смена пароля и подтверждение почты. Телефон — снизу, компьютер — по центру.
import { $, S, api, html } from './core.js';
import { toast } from './ui.js';
import { refreshMe } from './main.js';
import { codeHelp } from './guest-support.js';
import { authCard, codeNote, strong } from './authcard.js';
import { badCode } from './authflow.js';

function openSheet(opts) {
  const back = document.createElement('div'); back.className = 'ac-sheet';
  back.innerHTML = '<div class="ac-sheet-box" role="dialog" aria-modal="true"></div>';
  document.body.append(back); document.documentElement.classList.add('modal-open');
  const prev = document.activeElement;
  const card = authCard($('.ac-sheet-box', back), opts);
  let open = true;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const close = (force = false) => {
    if (!open || (card.busy && !force)) return;
    open = false; back.classList.remove('on'); document.removeEventListener('keydown', onKey); window.removeEventListener('torgana:route', leave);
    if (vv) { vv.removeEventListener('resize', lift); vv.removeEventListener('scroll', lift); }
    document.documentElement.classList.remove('modal-open'); if (prev && prev.isConnected) prev.focus({ preventScroll: true });
    setTimeout(() => { card.destroy(); back.remove(); }, 380);
  };
  const leave = () => close(true);
  // iPhone рисует клавиатуру поверх страницы — поднимаем карточку на её высоту.
  const vv = window.visualViewport;
  const lift = () => { back.style.paddingBottom = vv && window.innerHeight - vv.height > 80 ? `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 12}px` : ''; };
  if (vv) { vv.addEventListener('resize', lift); vv.addEventListener('scroll', lift); }
  back.onclick = (e) => { if (e.target === back) close(); };
  document.addEventListener('keydown', onKey); window.addEventListener('torgana:route', leave);
  card.focus(); void back.offsetWidth; back.classList.add('on');
  return () => close(true);
}

// Смена пароля: текущий (сразу проверяем) → новый; остальные устройства выходят из аккаунта.
export function passwordSheet(done) {
  let current = '';
  const close = openSheet({ start: 'now', steps: {
    now: { fig: 'lock', kind: 'password', name: 'password', label: 'Текущий пароль', ac: 'current-password', user: () => S.user.email, title: 'Текущий пароль', sub: 'Подтвердите, что это вы.', note: S.config.mail ? '<a href="/forgot">Забыли пароль?</a>' : '', cta: 'Продолжить', busy: 'Проверяем пароль…', ok: (t) => t.length > 0, dots: [1, 2],
      submit: async (t) => {
        try { await api('POST', '/api/me/password/check', { current: t }); } catch (e) { if (e.status === 400) e.bad = { title: 'Неверный пароль', sub: 'Проверьте раскладку и буквы.', note: `Не подошёл.${S.config.mail ? ' <a href="/forgot">Забыли пароль?</a>' : ''}` }; throw e; }
        current = t; return { to: 'fresh', mid: 'Пароль верный' };
      } },
    fresh: { fig: 'lock', shut: true, kind: 'password', name: 'password', label: 'Новый пароль', ac: 'new-password', user: () => S.user.email, title: 'Новый пароль', sub: 'Придумайте новый пароль.', rules: true, cta: 'Сменить пароль', busy: 'Сохраняем пароль…', ok: strong, dots: [2, 2],
      submit: async (password) => {
        const r = await api('POST', '/api/me/password', { current, password });
        return { done: { title: 'Пароль изменён', sub: 'На других устройствах войдите заново.', pill: 'Новый пароль сохранён', safe: 'Аккаунт защищён', then: () => { close(); if (r.signedOut) toast(`Вышли на других устройствах: ${r.signedOut}`); if (done) done(); } } };
      } }
  } });
}

// Подтверждение почты из профиля: письмо с кодом уже отправлено.
export async function verifyModal(done) {
  let r;
  try { r = await api('POST', '/api/me/verify'); } catch (e) { toast(e.message, true); return; }
  if (r.already) { await refreshMe(); done(); return; }
  let until = Date.now() + (r.wait || 60) * 1000;
  const close = openSheet({ start: 'code', steps: {
    code: { fig: 'mail', kind: 'code', title: 'Подтвердите почту', sub: String(html`<span class="ac-mail">${r.email}</span>`), note: () => codeNote(until), cta: 'Подтвердить', busy: 'Проверяем код…', ok: (t) => t.length === 6, ...codeHelp(() => r.email, () => S.user.name, () => close()),
      resend: async () => { const x = await api('POST', '/api/me/verify'); until = Date.now() + (x.wait || 60) * 1000; },
      submit: (code) => api('POST', '/api/auth/code', { email: r.email, code }).then(() => ({ done: { title: 'Почта подтверждена', sub: 'Важные письма придут на неё.', pill: 'Код принят', safe: 'Аккаунт защищён', then: async () => { close(); await refreshMe(); done(); } } }), badCode) }
  } });
}
