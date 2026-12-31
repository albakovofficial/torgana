// «Вход и безопасность» (1 января 2027, макет «Вход и безопасность»): почта, пароль и активные сеансы; смена почты — код на текущую,
// новый адрес с паролем, код на новую. Сервер — lib/sign-in.js, в приложении — Screens/Settings/SignIn*.swift.
import { $, $$, S, api, dateLong, dateShort, hm, html, mmss, plural } from './core.js';
import { ic } from './icons.js';
import { confirmModal, openModal, toast } from './ui.js';
import { codeBoxes } from './code.js';
import { softIc } from './cover.js';
import { passwordSheet, verifyModal } from './authsheet.js';
import { authPage } from './auth.js';
import { refreshMe } from './main.js';
import { go, setTitle } from './router.js';

/** «сегодня в 12:52», «вчера в 9:10», «28 декабря». */
function day(ts) {
  const d = new Date(ts).toDateString(); const t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  return d === t.toDateString() ? `сегодня в ${hm(ts)}` : d === y.toDateString() ? `вчера в ${hm(ts)}` : new Date(ts).getFullYear() === t.getFullYear() || Date.now() - ts < 120 * 86400000 ? dateShort(ts) : dateLong(ts);
}
const APP = 'Приложение Торгана';

/** Раздел настроек. box — куда рисовать, reload — перерисовать настройки после смены почты. */
export async function mountSecurity(box, reload) {
  let d;
  try { d = await api('GET', '/api/me/security'); } catch (e) { box.innerHTML = String(html`<p class="muted">${e.message}</p>`); return; }
  if (!box.isConnected) return;
  const again = () => mountSecurity(box, reload);
  const noPass = S.user.oauth.includes('apple'); const others = d.sessions.filter((s) => !s.current);
  const mail = d.emailFixed ? html`<div class="sec-row"><span><b>Электронная почта</b><small>${d.email}</small><small>Почта модератора задана в настройках сервера</small></span></div>`
    : html`<button type="button" class="sec-row" data-mail><span><b>Электронная почта</b><small>${d.email}${d.mail ? (d.emailVerified ? ', подтверждена' : ', не подтверждена') : ''}</small></span>${ic('right', 17, 2.4)}</button>`;
  const sess = (s) => { const body = html`<i class="sec-dv ${s.current ? 'on' : ''}">${ic(s.phone ? 'phone' : 'screen', 22, 1.8)}</i><span><b>${s.device}</b><small>${s.current ? (s.app ? APP : 'Сайт torgana.ru') : `Был активен ${day(s.seenAt)}`}</small></span>`;
    return s.current ? html`<div class="sec-row">${body}<em class="sec-now">Этот сеанс</em></div>` : html`<button type="button" class="sec-row" data-s="${s.id}">${body}${ic('right', 17, 2.4)}</button>`; };
  box.innerHTML = String(html`<section><h3>Данные для входа</h3><div class="sec-list">${mail}
      ${noPass ? html`<a class="sec-row" href="/forgot"><span><b>Пароль</b><small>Задать пароль для входа</small></span>${ic('right', 17, 2.4)}</a>` : html`<button type="button" class="sec-row" data-password><span><b>Пароль</b><small>Изменить пароль для входа</small></span>${ic('right', 17, 2.4)}</button>`}</div></section>
    <section><h3>Активные сеансы</h3><div class="sec-list">${d.sessions.map(sess)}${others.length ? html`<button type="button" class="sec-end" data-end>Завершить все другие сеансы</button>` : ''}</div>
      ${d.mail ? html`<p class="sec-ft">О входе с нового устройства сообщим письмом на вашу электронную почту.</p>` : ''}</section>`);
  const on = (sel, fn) => { const el = $(sel, box); if (el) el.onclick = fn; };
  on('[data-password]', () => passwordSheet(again));
  on('[data-mail]', () => {
    if (!d.mail) { toast('Отправка писем временно не работает. Попробуйте позже.', true); return; }
    if (!d.emailVerified) { verifyModal(reload); return; }
    if (noPass) { toast('Сначала задайте пароль для входа', true); return; }
    changeMail(reload);
  });
  $$('[data-s]', box).forEach((b) => { b.onclick = () => sessionSheet(d.sessions.find((s) => s.id === b.dataset.s), again); });
  on('[data-end]', async () => {
    if (!await confirmModal('Завершить все другие сеансы?', 'На всех устройствах, кроме этого, нужно будет войти заново.', 'Завершить')) return;
    try { const r = await api('POST', '/api/me/sessions/end-others'); toast(r.ended ? `${plural(r.ended, 'Завершён', 'Завершено', 'Завершено')} ${r.ended} ${plural(r.ended, 'сеанс', 'сеанса', 'сеансов')}` : 'Других сеансов нет'); } catch (e) { toast(e.message, true); }
    again();
  });
}

/** Шторка раздела: та же, что у «Почему снимаете?» (20-remove-sheet.css). */
function sheet(fill) {
  return openModal('<div data-sec></div>', (m, close) => { m.classList.add('sheet', 'rm-sheet', 'sec-sheet'); m.parentElement.classList.add('sheet-back'); fill($('[data-sec]', m), close); });
}

function sessionSheet(s, done) {
  sheet((box, close) => {
    box.innerHTML = String(html`<h2>${s.device}</h2><p class="rm-sub">${s.app ? APP : 'Сеанс на другом устройстве'}</p>
      <dl class="rm-list sec-kv"><div><dt>Вход выполнен</dt><dd>${dateLong(s.createdAt)}, ${hm(s.createdAt)}</dd></div><div><dt>Последняя активность</dt><dd>${day(s.seenAt)}</dd></div></dl>
      <p class="rm-note"><span>Не узнаёте это устройство? Завершите сеанс и измените пароль.</span></p>
      <div class="rm-acts"><button type="button" class="btn btn-lg btn-block sec-red" data-ok>Завершить сеанс</button><button type="button" class="rm-quiet" data-x>Отмена</button></div>`);
    $('[data-x]', box).onclick = close;
    $('[data-ok]', box).onclick = async (e) => { e.target.disabled = true; try { await api('DELETE', `/api/me/sessions/${s.id}`); toast('Сеанс завершён'); } catch (x) { toast(x.message, true); } close(); done(); };
  });
}

// ---------- смена почты ----------
function changeMail(done) {
  const was = S.user.email; let next = ''; let timer = 0; let until = 0; let ok = false;
  sheet((box, close) => {
    const steps = (n) => html`<div class="sec-step"><i class="on"></i><i class="${n > 1 ? 'on' : ''}"></i><i class="${n > 2 ? 'on' : ''}"></i><span>Шаг ${n} из 3</span></div>`;
    const paint = (h) => { clearInterval(timer); box.innerHTML = String(h); box.parentElement.scrollTop = 0; $$('[data-x]', box).forEach((b) => { b.onclick = close; }); };
    const err = (t) => { const e = $('.sec-err', box); if (e) e.textContent = t || ''; };
    const busy = (b, on) => { b.disabled = on; b.classList.toggle('is-busy', on); };
    // Подтверждение текущей почты устарело — начинаем заново, а не оставляем человека на шаге, где ничего не выйдет.
    const oops = (e) => { if (e.data && e.data.restart) { toast(e.message, true); old(); } else err(e.message); };

    /** Шаг с кодом: шесть клеток, «Отправить повторно» с обратным отсчётом. */
    function code({ n, title, to, cta, check, resend, below = '' }) {
      paint(html`${steps(n)}<h2>${title}</h2><p class="rm-sub">${n === 1 ? 'Чтобы изменить адрес, введите код из письма, отправленного на ' : 'Введите код из письма, отправленного на '}<b>${to}</b>. Код действует 15 минут.</p>
        <div class="code-stage" data-code></div><p class="sec-err" role="alert"></p>
        <div class="rm-acts"><button type="button" class="btn btn-accent btn-lg btn-block" data-ok disabled>${cta}</button><button type="button" class="rm-quiet" data-re></button>${below}</div>`);
      const b = $('[data-ok]', box); const re = $('[data-re]', box); const stage = $('[data-code]', box);
      const send = async () => { if (b.classList.contains('is-busy')) return; err(''); busy(b, true); cells.lock(true); try { await check(cells.value()); } catch (e) { if (!stage.isConnected) return; busy(b, false); b.disabled = true; cells.lock(false); cells.fail(); oops(e); } };
      const cells = codeBoxes(stage, send);
      stage.addEventListener('input', () => { b.disabled = cells.value().length < 6; });
      b.onclick = send;
      const tick = () => { const left = Math.ceil((until - Date.now()) / 1000); re.disabled = left > 0; re.textContent = left > 0 ? `Отправить код повторно через ${mmss(left)}` : 'Отправить код повторно'; };
      re.onclick = async () => { re.disabled = true; try { const r = await resend(); until = Date.now() + r.wait * 1000; toast('Отправили новый код'); err(''); cells.focus(); } catch (e) { oops(e); } if (re.isConnected) tick(); };
      tick(); timer = setInterval(() => { if (re.isConnected) tick(); else clearInterval(timer); }, 1000); setTimeout(() => cells.focus(), 60);
    }

    async function old() {
      paint(html`${steps(1)}<h2>Подтвердите текущую почту</h2><p class="rm-sub">Отправляем код на ${was}…</p><div class="loader"></div>`);
      const send = () => api('POST', '/api/me/email/start');
      try { const r = await send(); until = Date.now() + r.wait * 1000; } catch (e) { toast(e.message, true); close(); return; }
      if (!box.isConnected) return;
      code({ n: 1, title: 'Подтвердите текущую почту', to: was, cta: 'Продолжить', resend: send, below: html`<button type="button" class="rm-quiet sec-link" data-lost>Нет доступа к этой почте</button>`,
        check: async (c) => { await api('POST', '/api/me/email/confirm', { code: c }); fresh(); } });
      $('[data-lost]', box).onclick = lost;
    }
    function fresh() {
      paint(html`${steps(2)}<h2>Укажите новую почту</h2><p class="rm-sub">Текущая почта подтверждена. На новый адрес придёт ещё один код.</p>
        <form data-f novalidate><div class="field"><label for="sec-mail">Новый адрес</label><input id="sec-mail" class="input" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="120" value="${next}"></div>
          <div class="field"><label for="sec-pass">Пароль от аккаунта</label><div class="sec-pass"><input id="sec-pass" class="input" type="password" autocomplete="current-password" maxlength="200"><button type="button" data-eye aria-label="Показать пароль" aria-pressed="false">${ic('eye', 21, 2)}</button></div></div>
          <p class="sec-err" role="alert"></p><div class="rm-acts"><button class="btn btn-accent btn-lg btn-block" data-ok disabled>Получить код</button><button type="button" class="rm-quiet" data-x>Отмена</button></div></form>`);
      const m = $('#sec-mail', box); const p = $('#sec-pass', box); const b = $('[data-ok]', box); const eye = $('[data-eye]', box);
      const can = () => { b.disabled = !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m.value.trim()) || !p.value; err(''); };
      m.oninput = can; p.oninput = can; m.focus();
      eye.onclick = () => { const on = p.type === 'password'; p.type = on ? 'text' : 'password'; eye.setAttribute('aria-pressed', on ? 'true' : 'false'); eye.innerHTML = String(ic(on ? 'eyeOff' : 'eye', 21, 2)); p.focus(); };
      $('[data-f]', box).onsubmit = async (e) => {
        e.preventDefault(); if (b.disabled) return; busy(b, true); err('');
        try { const r = await api('POST', '/api/me/email/new', { email: m.value.trim(), password: p.value }); next = r.email; until = Date.now() + r.wait * 1000; if (box.isConnected) confirmNew(); } catch (x) { if (b.isConnected) { busy(b, false); oops(x); } }
      };
    }
    function confirmNew() {
      code({ n: 3, title: 'Подтвердите новую почту', to: next, cta: 'Изменить почту', resend: () => api('POST', '/api/me/email/new', { again: true }), below: html`<button type="button" class="rm-quiet sec-link" data-other>Указать другой адрес</button>`,
        check: async (c) => { await api('POST', '/api/me/email/finish', { code: c }); ok = true; await refreshMe(); finish(); } });
      $('[data-other]', box).onclick = fresh;
    }
    function finish() {
      paint(html`<div class="sec-done">${softIc('check', 'mint', 44)}<h2>Электронная почта изменена</h2><p>Для входа используйте адрес <b>${next}</b>. Пароль остался прежним. На прежний адрес отправлено уведомление.</p></div>
        <div class="rm-acts"><button type="button" class="btn btn-accent btn-lg btn-block" data-x>Готово</button></div>`);
      $('[data-x]', box).focus();
      new MutationObserver((_, o) => { if (!box.isConnected) { o.disconnect(); if (ok) done(); } }).observe(document.body, { childList: true });
    }
    function lost() {
      paint(html`<h2>Нет доступа к текущей почте</h2><p class="rm-sub">Без подтверждения изменить адрес нельзя: так аккаунт защищён от посторонних.</p>
        <p class="rm-note"><span>Обратитесь в поддержку Торганы. Сотрудник убедится, что аккаунт принадлежит вам, и поможет изменить адрес.</span></p>
        <div class="rm-acts"><button type="button" class="btn btn-accent btn-lg btn-block" data-help>Написать в поддержку</button><button type="button" class="rm-quiet" data-b>Назад</button></div>`);
      $('[data-help]', box).onclick = () => { close(); go('/messages/support?new=1&say=mail'); };
      $('[data-b]', box).onclick = old;
    }
    old();
  });
}

/** /email?token=… — кнопка из письма, когда почту меняет администратор. Меняем по нажатию: почтовые проверки сами открывают ссылки. */
export async function viewEmailLink(_, q) {
  setTitle('Подтверждение почты');
  const token = q.get('token') || '';
  if (token) history.replaceState(history.state, '', location.pathname);
  const bad = (t) => authPage('Не получилось', t, html`<a class="btn btn-dark btn-lg btn-block" href="/messages/support">Написать в поддержку</a>`, '', ['mail', 'no']);
  const { email } = await api('GET', `/api/auth/email?token=${encodeURIComponent(token)}`);
  if (!email) { bad('Ссылка устарела или уже использована.'); return; }
  authPage('Подтвердите новую почту', html`Адрес <b>${email}</b> станет почтой для входа в ваш аккаунт.`, html`<form id="f"><button class="btn btn-dark btn-lg btn-block" type="submit">Подтвердить почту</button></form>`, '', ['mail', '']);
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); $('#f button').disabled = true;
    try { await api('POST', '/api/auth/email', { token }); } catch (x) { bad(x.message); return; }
    if (S.user) await refreshMe();
    authPage('Почта изменена', html`Для входа используйте адрес <b>${email}</b>. Не помните пароль — нажмите «Забыли пароль?» при входе.`, html`<a class="btn btn-dark btn-lg btn-block" href="${S.user ? '/profile' : '/login'}">${S.user ? 'В профиль' : 'Войти'}</a>`, '', ['mail', 'ok']);
  };
}

// ---------- модерация: сменить почту человеку (только администратор) ----------
export function adminMail(u, done) {
  sheet((box, close) => {
    const p = u.emailPending;
    if (p) {
      box.innerHTML = String(html`<h2>Ждём подтверждения</h2><p class="rm-sub">Письмо с кнопкой отправлено на <b>${p.email}</b>. Ссылка действует до ${dateShort(p.until)}, ${hm(p.until)}.</p>
        <div class="rm-acts"><button type="button" class="btn btn-lg btn-block sec-red" data-off>Отменить изменение</button><button type="button" class="rm-quiet" data-x>Закрыть</button></div>`);
      $('[data-off]', box).onclick = async () => { try { await api('DELETE', `/api/admin/users/${u.id}/email`); toast('Изменение отменено'); close(); done(); } catch (e) { toast(e.message, true); } };
    } else {
      box.innerHTML = String(html`<h2>Изменить почту</h2><p class="rm-sub">${u.name}, сейчас <b>${u.email}</b></p>
        <p class="rm-note"><span>Сначала убедитесь, что аккаунт принадлежит этому человеку: спросите о его объявлениях, переписке или оплатах.</span></p>
        <form data-f novalidate><div class="field"><label for="sec-am">Новый адрес</label><input id="sec-am" class="input" type="email" inputmode="email" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="120"><span class="help">На новый адрес придёт письмо с кнопкой подтверждения, на прежний — предупреждение.</span></div>
          <p class="sec-err" role="alert"></p><div class="rm-acts"><button class="btn btn-accent btn-lg btn-block" data-ok>Отправить письмо</button><button type="button" class="rm-quiet" data-x>Отмена</button></div></form>`);
      $('[data-f]', box).onsubmit = async (e) => { e.preventDefault(); const b = $('[data-ok]', box); b.disabled = true; try { await api('POST', `/api/admin/users/${u.id}/email`, { email: $('#sec-am', box).value.trim() }); toast('Письмо отправлено'); close(); done(); } catch (x) { $('.sec-err', box).textContent = x.message; b.disabled = false; } };
    }
    $('[data-x]', box).onclick = close;
  });
}
