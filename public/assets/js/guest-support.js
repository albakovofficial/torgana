// Код не пришёл (28.12, владелец): под клетками кода — «Проверьте «Спам» и адрес» и «Написать в поддержку». Аккаунта ещё нет,
// поэтому переписка — своя, по метке браузера (/api/guest/support, lib/support.js); после регистрации она остаётся в «Сообщениях».
import { $, S, api, html } from './core.js';
import { ic } from './icons.js';
import { openModal } from './ui.js';
import { mountChat, supportAva, supportName, supportWelcome } from './chat-view.js';
import { go } from './router.js';

const TOPICS = ['Не приходит код', 'Ошибка в почте', 'Не могу войти'];
let wrote = false; let unread = false;
let problem = { email: '', text: '' }; // письмо вернулось: «Такого ящика нет — проверьте адрес»

// Для шага с кодом: строки помощи, место под них и что делать по нажатию. leave — закрыть окно, если карточка поверх страницы.
export const codeHelp = (email, name = () => '', leave = () => {}) => ({
  dy: 50,
  help: () => String(html`${problem.text && problem.email === email() ? html`<span class="ac-err">${problem.text}</span>` : html`<span>Проверьте «Спам» и адрес: нет ли опечатки</span>`}<button type="button" data-act="help" class="${unread ? 'new' : ''}">${ic('headset', 16, 2)}${unread ? 'Поддержка ответила' : wrote ? 'Открыть чат с поддержкой' : 'Написать в поддержку'}</button>`),
  onHelp: () => { if (S.user) { leave(); go('/messages/support'); return Promise.resolve(); } return guestChat(email(), name()); },
  // Пока человек на экране с кодом: не вернулось ли письмо и ответила ли поддержка. true — слова на экране пора обновить.
  peek: async () => {
    const was = `${unread}${problem.text}`; const mail = email();
    if (!S.user && problem.email !== mail) problem = { email: mail, text: '' };
    if (!S.user && !problem.text) problem.text = (await api('GET', `/api/auth/letter?email=${encodeURIComponent(mail)}`)).problem || '';
    if (wrote) unread = !!(await api('GET', '/api/guest/support?peek=1')).unread;
    return was !== `${unread}${problem.text}`;
  }
});

const guestChat = (email, name) => chatWindow({
  email, name, topics: TOPICS,
  load: async (after) => { const r = await api('GET', `/api/guest/support?after=${after}`); unread = false; if (r.messages.length) wrote = true; return r; },
  send: async ({ body }) => { const r = await api('POST', '/api/guest/support', { body, email, name }); wrote = true; return r.message; }
});
/** Аккаунт удалён модератором (account-delete.js): остальные страницы закрыты, но написать в свой чат поддержки можно. */
export const deskChat = () => chatWindow({
  email: S.user.email, name: S.user.name, topics: ['Почему удалили аккаунт?', 'Прошу вернуть аккаунт', 'Сотрите мои данные'],
  load: (after) => api('GET', `/api/support?after=${after}`), send: async ({ body }) => (await api('POST', '/api/support/messages', { body })).message
});

function chatWindow({ email, name, topics, load, send }) {
  return new Promise((done) => {
    let stop = () => {}; const vv = window.visualViewport;
    openModal('', (m, close) => {
      const back = m.parentElement; m.classList.add('gs', 'chat');
      // Телефон: окно живёт в видимой части экрана — над клавиатурой.
      const fit = () => { back.style.height = `${vv.height}px`; back.style.top = `${vv.offsetTop}px`; back.style.bottom = 'auto'; };
      if (vv) { fit(); vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
      stop = mountChat(m, {
        head: html`${supportAva(40)}<div class="gs-t"><div class="support-name">${supportName()}</div><small>Ответим здесь и на ${email}</small></div><button type="button" class="icon-btn" data-gs-x aria-label="Закрыть">${ic('close', 18, 2.4)}</button>`,
        load, send, empty: supportWelcome(topics, name), placeholder: 'Опишите, что случилось…', files: false
      });
      $('[data-gs-x]', m).onclick = close;
      // Окно закрывают крестиком, Esc или нажатием мимо — следим за самим окном.
      new MutationObserver((_, o) => { if (back.isConnected) return; o.disconnect(); stop(); if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); } done(); }).observe(document.body, { childList: true });
    });
  });
}
