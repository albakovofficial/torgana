// 1.156.0 (владелец 30 декабря): кто регистрировался раньше, давал согласие по тексту, где Apple прямо не названа.
// После входа — окно с новым; «Позже» — напомним через три дня. Пока не принято, уведомления на iPhone не отправляем (lib/apns.js).
// То же в приложении — ConsentSheet.swift.
import { $, S, api, html } from './core.js';
import { openModal, toast } from './ui.js';

const KEY = 'tg_consent_later'; const WAIT = 3 * 24 * 3600 * 1000;
const later = () => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < WAIT; } catch { return false; } };
// Документы и вход окном не закрываем: согласие как раз читают.
const busy = () => /^\/(page|login|register|confirm|forgot|reset)/.test(location.pathname) || $('.modal-back, .greet');
let timer = 0;

export function askConsent() {
  clearTimeout(timer);
  if (!S.user || !S.user.askConsent || S.user.off || later()) return;
  timer = setTimeout(() => { if (S.user && S.user.askConsent && !busy()) show(); }, 1200);
}

function show() {
  const t = S.config.consentAsk;
  openModal(String(html`<h2>${t.title}</h2>
    <p>${t.text} <a class="rc-more" href="/page/consent" target="_blank" rel="noopener">Подробнее</a></p>
    <p class="muted rc-note">${t.note}</p>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Позже</button><button class="btn btn-dark" data-ok>Принимаю</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* приватный режим */ } close(); };
    $('[data-ok]', m).onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { S.user = (await api('POST', '/api/me/consent', { consent: true })).user; close(); toast('Спасибо, приняли'); } catch (ex) { toast(ex.message, true); b.disabled = false; }
    };
  });
}
