// Удаление аккаунта (28.12, порядок «как в Инстаграме» — владелец): скрыть на время или удалить — причина, пароль, точная дата;
// 30 дней можно войти и передумать. Здесь же экран «аккаунт скрыт или удалён» после входа. Сервер — lib/account.js,
// в приложении — Screens/Settings/LeaveSheet.swift и DeactivatedView.swift.
import { $, $$, S, api, app, dateLong, dateShort, html, plural, raw } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';
import { go, setTitle } from './router.js';
import { tileIc } from './cover.js';
import { deskChat } from './guest-support.js';
import { refreshMe } from './main.js';

const KEEP = 30 * 86400000;
const left = (t) => Math.max(0, Math.ceil((t - Date.now()) / 86400000));
/** Листок календаря: день, когда аккаунт сотрётся. */
const dayTile = (t) => { const [d, m] = dateShort(t).split(' '); return html`<div class="acc-day" aria-hidden="true"><b>${d}</b><span>${m}</span></div>`; };
/** Строка-выбор: плитка, название, пояснение. Она же — в удалении модератором (admin-user-card.js). */
export const pickRow = (attr, icon, tone, title, sub, cls = '') => html`<button type="button" class="uc-del ${cls}" ${raw(attr)}>${icon ? tileIc(icon, tone, 19) : ''}<span><b>${title}</b>${sub ? html`<small>${sub}</small>` : ''}</span>${ic('right', 16, 2.4)}</button>`;

// «Напишите УДАЛИТЬ» — модератор стирает аккаунт навсегда.
export function eraseModal(title, text, onOk) {
  openModal(String(html`<h2>${title}</h2><p class="muted" style="margin:0">${text}</p>
    <div class="field" style="margin-top:14px"><label for="er-word">Напишите <b>УДАЛИТЬ</b>, чтобы подтвердить</label><input id="er-word" class="input" autocomplete="off" autocapitalize="characters"></div>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-danger" data-ok disabled>Стереть навсегда</button></div>`), (m, close) => {
    const inp = $('#er-word', m); const ok = $('[data-ok]', m);
    inp.oninput = () => { ok.disabled = inp.value.trim().toUpperCase() !== 'УДАЛИТЬ'; };
    $('[data-x]', m).onclick = close;
    ok.onclick = async () => { ok.disabled = true; try { await onOk(inp.value.trim()); close(); } catch (e) { ok.disabled = false; toast(e.message, true); } };
    setTimeout(() => inp.focus(), 50);
  });
}

/** Весь путь в одном окне. step: pick — с начала, why — сразу удаление (профиль уже скрыт). */
export function leaveModal(step = 'pick') {
  const u = S.user; const at = Date.now() + KEEP; const day = dateShort(at);
  const word = u.oauth.includes('apple'); // вход через Apple: пароля может не быть — подтверждает словом
  let reason = '';
  openModal('', (m, close) => {
    const act = async (path, body, then) => { const b = $('[data-ok]', m); b.disabled = true; try { const r = await api('POST', path, body); close(); S.user = null; go('/', true); then(r); } catch (e) { b.disabled = false; toast(e.message, true); } };
    const show = {
      pick: () => {
        paint(html`<h2>Скрыть или удалить?</h2><div class="uc-dels">
          ${pickRow('data-hide', 'eyeOff', 'gray', 'Скрыть на время', 'Профиль и объявления никто не увидит. Вернётесь — всё будет как было')}
          ${pickRow('data-go', 'trash', 'red', 'Удалить аккаунт', 'Скроется сразу, через 30 дней сотрётся навсегда. До этого можно передумать', 'red')}</div>
          <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button></div>`);
        $('[data-hide]', m).onclick = show.hide; $('[data-go]', m).onclick = show.why;
      },
      hide: () => {
        paint(html`<h2>Скрыть профиль?</h2><p class="muted" style="margin:0">Профиль и объявления исчезнут для других, вы выйдете на всех устройствах. Вернуться можно в любой день: войдите и нажмите «Вернуть профиль».</p>
          <div class="modal-actions"><button class="btn btn-soft" data-back>Назад</button><button class="btn btn-dark" data-ok>Скрыть</button></div>`);
        $('[data-ok]', m).onclick = () => act('/api/me/deactivate', {}, () => toast('Профиль скрыт. Чтобы вернуться — просто войдите'));
      },
      why: () => {
        paint(html`<h2>Почему уходите?</h2><p class="muted" style="margin:0 0 12px">Ответ увидит только команда Торганы.</p>
          <div class="uc-dels acc-why">${(S.config.leaveReasons || []).map((r) => pickRow('data-why', '', '', r, ''))}</div>
          <div class="modal-actions"><button class="btn btn-soft" ${raw(step === 'pick' ? 'data-back' : 'data-x')}>${step === 'pick' ? 'Назад' : 'Отмена'}</button></div>`);
        $$('[data-why]', m).forEach((b) => { b.onclick = () => { reason = b.textContent.trim(); show.sure(); }; });
      },
      sure: () => {
        paint(html`<div class="acc-date">${dayTile(at)}<div><h2>Удалится ${day}</h2><p class="muted">Есть 30 дней, чтобы передумать</p></div></div>
          <ul class="acc-facts"><li>${ic('eyeOff', 19, 2)}<span>Профиль и объявления исчезнут сразу</span></li><li>${ic('refresh', 19, 2)}<span>До ${day} можно войти и отменить — всё вернётся</span></li>
            <li>${ic('trash', 19, 2)}<span>Потом сотрутся объявления, фото, избранное и данные профиля${u.plan && !u.plan.trial ? `, а тариф «${u.plan.name}» закончится` : ''}</span></li></ul>
          <form data-f><div class="field"><label for="ac-sure">${word ? html`Напишите <b>УДАЛИТЬ</b>` : 'Пароль от аккаунта'}</label>
            <input class="ac-user" type="text" name="username" autocomplete="username" value="${u.email}" tabindex="-1" aria-hidden="true" readonly>
            <input id="ac-sure" class="input" type="${word ? 'text' : 'password'}" autocomplete="${word ? 'off' : 'current-password'}"${word ? raw(' autocapitalize="characters"') : ''}>
            ${!word && S.config.mail ? html`<a class="acc-forgot" href="/forgot">Забыли пароль?</a>` : ''}</div>
          <div class="modal-actions"><button type="button" class="btn btn-soft" data-back>Назад</button><button class="btn btn-danger" data-ok disabled>Удалить аккаунт</button></div></form>`);
        const inp = $('#ac-sure', m); const ok = $('[data-ok]', m);
        inp.oninput = () => { ok.disabled = word ? inp.value.trim().toUpperCase() !== 'УДАЛИТЬ' : !inp.value; };
        const f = $('.acc-forgot', m); if (f) f.onclick = close;
        $('[data-f]', m).onsubmit = (e) => { e.preventDefault(); if (!ok.disabled) act('/api/me/erase', { reason, ...(word ? { confirm: inp.value.trim() } : { password: inp.value }) }, (r) => doneModal(r.deleteAt)); };
      }
    };
    const prev = { hide: 'pick', why: 'pick', sure: 'why' }; let now = step;
    function paint(body) {
      m.innerHTML = String(body);
      const x = $('[data-x]', m); if (x) x.onclick = close;
      const b = $('[data-back]', m); if (b) b.onclick = () => show[prev[now]]();
      const f = $('input:not(.ac-user)', m) || $('button', m); if (f) f.focus({ preventScroll: true });
    }
    for (const k of Object.keys(show)) { const fn = show[k]; show[k] = () => { now = k; fn(); }; }
    show[step]();
  });
}
function doneModal(at) {
  openModal(String(html`<div class="acc-date">${dayTile(at)}<div><h2>Аккаунт удалится ${dateShort(at)}</h2><p class="muted">Его уже никто не видит</p></div></div>
    <p style="margin:0">Передумаете — войдите до этого дня и нажмите «Отменить удаление». Дату отправили и на почту.</p>
    <div class="modal-actions"><button class="btn btn-dark" data-x>Понятно</button></div>`), (m, close) => { $('[data-x]', m).onclick = close; });
}

// После входа в скрытый или удалённый аккаунт открыт только этот экран.
export function viewDeactivated() {
  const u = S.user; const off = u.off || { by: 'self', reason: '', deleteAt: null }; const mod = off.by === 'moderator'; const at = off.deleteAt;
  const n = at ? left(at) : 0;
  const title = mod ? 'Аккаунт удалён модератором' : at ? `Аккаунт удалится ${dateShort(at)}` : 'Профиль скрыт';
  setTitle(title);
  app.innerHTML = String(html`<div class="wrap"><div class="acc-gone">
    ${at ? dayTile(at) : html`<span class="acc-gone-ic${mod ? ' bad' : ''}">${ic(mod ? 'trash' : 'eyeOff', 30, 1.9)}</span>`}
    <h1>${title}</h1>
    <p>${mod ? 'Профиль и объявления никто не видит. Считаете это ошибкой — напишите в поддержку, вам ответит человек.'
      : at ? html`${n > 0 ? html`${plural(n, 'Остался', 'Осталось', 'Осталось')} <b>${n} ${plural(n, 'день', 'дня', 'дней')}</b>, чтобы передумать.` : 'Сегодня последний день, чтобы передумать.'} Отмените удаление — профиль и объявления вернутся, как были.`
        : `Вы скрыли профиль ${dateLong(u.deactivatedAt)}. Вернётесь — профиль и объявления снова увидят все.`}</p>
    ${mod && off.reason ? html`<div class="acc-reason"><small>Причина</small>${off.reason}</div>` : ''}
    <div class="acc-gone-act">${mod ? html`<button class="btn btn-accent btn-lg" data-desk>${ic('chat', 19, 2)}Написать в поддержку</button>` : html`<button class="btn btn-accent btn-lg" data-restore>${at ? 'Отменить удаление' : 'Вернуть профиль'}</button>`}<button class="btn btn-soft btn-lg" data-logout>Выйти</button></div>
    ${mod || at ? '' : html`<button type="button" class="acc-gone-erase" data-leave>Удалить аккаунт</button>`}
  </div></div>`);
  const desk = $('[data-desk]'); if (desk) desk.onclick = deskChat;
  const l = $('[data-leave]'); if (l) l.onclick = () => leaveModal('why');
  const back = $('[data-restore]');
  if (back) {
    back.onclick = async () => {
      back.disabled = true;
      try { const r = await api('POST', '/api/me/restore'); await refreshMe(); toast(r.listings ? `С возвращением! Вернули ${r.listings} ${plural(r.listings, 'объявление', 'объявления', 'объявлений')}` : 'С возвращением!'); go('/profile', true); } catch (e) { back.disabled = false; toast(e.message, true); }
    };
  }
}
