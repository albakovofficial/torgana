// 1.158.0 (владелец 31 декабря: поздравление при первом заходе; «на будущее — чтобы окна появлялись без обновления сборки»):
// новость окном. Какую и до какого времени — решает модератор («Новости Торганы»), сервер присылает её в /api/me (lib/news.js).
// Каждому один раз: у вошедших помнит сервер, у гостей — браузер. В приложении то же окно — GreetView.swift.
import { $, S, api, html } from './core.js';
import { openModal } from './ui.js';
import { askConsent } from './reconsent.js';

const KEY = 'tg_greet';
const seen = () => { try { return Number(localStorage.getItem(KEY) || 0); } catch { return 0; } };
// Вход, оплата, документы, подача и модерация — человек занят делом, подождём следующей страницы.
const typing = () => { const a = document.activeElement; return a && a.matches('input, textarea, [contenteditable]'); };
const busy = () => typing() || /^\/(page|login|register|confirm|forgot|reset|pay|new|edit|admin|business\/pay)/.test(location.pathname) || $('.modal-back');
let timer = 0; let last = 0; let wait = null;
const plan = () => { clearTimeout(timer); if (wait) timer = setTimeout(() => { if (wait && !busy()) show(wait); }, 700); };
window.addEventListener('torgana:route', plan);

export function greet(n) {
  wait = null;
  if (!n || n.id <= last) return;
  if (n.id <= seen()) { last = n.id; if (S.user) api('POST', '/api/popup/seen', { id: n.id }).catch(() => {}); return; } // видел до входа
  wait = n; plan();
}

function show(n) {
  last = n.id; wait = null;
  try { localStorage.setItem(KEY, String(n.id)); } catch { /* приватный режим */ }
  if (S.user) api('POST', '/api/popup/seen', { id: n.id }).catch(() => {});
  openNews(n, askConsent);
}

/** Новость окном: сама при входе или по нажатию в колокольчике. */
export function openNews(n, then = () => {}) {
  openModal(String(html`${n.image ? html`<img src="${n.image}" alt="">` : ''}<div class="greet-t"><h2>${n.title}</h2>${n.body ? html`<p>${n.body}</p>` : ''}<button class="btn btn-dark" data-ok>${n.button || 'Понятно'}</button></div>`), (m, close) => {
    m.classList.add('greet'); m.tabIndex = -1;
    queueMicrotask(() => m.focus()); // фокус — на окне: кнопка без синей обводки, пока не дошли до неё клавишей Tab
    $('[data-ok]', m).onclick = () => { close(); then(); };
  });
}
