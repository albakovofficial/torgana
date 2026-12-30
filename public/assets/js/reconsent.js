// 1.156.0 (владелец 30 декабря): кто регистрировался раньше, давал согласие по тексту, где Apple прямо не названа.
// После входа — окно с новым; «Позже» — напомним через три дня. Пока не принято, уведомления на iPhone не отправляем (lib/apns.js).
// То же в приложении — ConsentSheet.swift.
import { $, S, api, html } from './core.js';
import { openModal, toast } from './ui.js';
import { line } from './service-docs.js';

const KEY = 'tg_consent_later'; const WAIT = 3 * 24 * 3600 * 1000;
const later = () => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < WAIT; } catch { return false; } };
// Документы и вход окном не закрываем: согласие как раз читают.
const busy = () => /^\/(page|login|register|confirm|forgot|reset)/.test(location.pathname) || $('.modal-back');
let timer = 0;

export function askConsent() {
  clearTimeout(timer);
  if (!S.user || !S.user.askConsent || S.user.off || later()) return;
  timer = setTimeout(() => { if (S.user && S.user.askConsent && !busy()) show(); }, 1200);
}

function show() {
  openModal(String(html`<h2>Мы обновили согласие</h2>
    <p class="muted" style="margin:0 0 14px">Дописали про приложение для iPhone: уведомления и карта в нём работают через компанию Apple (США).</p>
    <ul class="dv-list">${line('Что получает Apple', 'Адрес устройства, номер чата или объявления, участок карты и запрос адреса')}${line('Чего не получает', 'Имени, фото и текста сообщений')}</ul>
    <p class="muted rc-docs">Полный текст: <a href="/page/consent" target="_blank" rel="noopener">согласие на обработку данных</a> и <a href="/page/privacy" target="_blank" rel="noopener">политика</a>. Можно отложить: всё будет работать как раньше, только уведомления на iPhone не придут.</p>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Позже</button><button class="btn btn-dark" data-ok>Принимаю</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* приватный режим */ } close(); };
    $('[data-ok]', m).onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { S.user = (await api('POST', '/api/me/consent', { consent: true })).user; close(); toast('Спасибо, приняли'); } catch (ex) { toast(ex.message, true); b.disabled = false; }
    };
  });
}
