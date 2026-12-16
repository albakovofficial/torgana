// Настройки: фото, имя и город, уведомления, пароль, удаление профиля.
import { $, $$, NATIVE, PAY, S, api, app, ava, dateLong, dateShort, html } from './core.js';
import { pageCover } from './cover.js';
import { ic } from './icons.js';
import { confirmModal, openModal, toast } from './ui.js';
import { THEMES, renderHeader, themeGet, themeSet } from './layout.js';
import { blockFlow } from './messages.js';
import { go, setTitle } from './router.js';
import { appleGo, verifyModal } from './auth.js';
import { NOTIFY_ROWS, bindBizForm, bindIdCard, bizBlock, idCard, notifyCell, pickAvatar, removeAvatar } from './profile.js';
import { firstMedal, firstName } from './badges.js';
import { refreshMe } from './main.js';

// ================= удаление профиля (1.39) =================
// «Напишите УДАЛИТЬ» — общее окно для пользователя и модератора.
export function eraseModal(title, text, onOk) {
  openModal(String(html`<h2>${title}</h2><p class="muted" style="margin:0">${text}</p>
    <div class="field" style="margin-top:14px"><label for="er-word">Напишите <b>УДАЛИТЬ</b>, чтобы подтвердить</label><input id="er-word" class="input" autocomplete="off" autocapitalize="characters"></div>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-danger" data-ok disabled>Удалить навсегда</button></div>`), (m, close) => {
    const inp = $('#er-word', m); const ok = $('[data-ok]', m);
    inp.oninput = () => { ok.disabled = inp.value.trim().toUpperCase() !== 'УДАЛИТЬ'; };
    $('[data-x]', m).onclick = close;
    ok.onclick = async () => { ok.disabled = true; try { await onOk(inp.value.trim()); close(); } catch (e) { ok.disabled = false; toast(e.message, true); } };
    setTimeout(() => inp.focus(), 50);
  });
}
function bindAccountDelete() {
  const off = $('[data-acc-off]');
  if (off) {
    off.onclick = async () => {
      if (!(await confirmModal('Удалить профиль временно?', 'Профиль и объявления скроются, вы выйдете на всех устройствах. Вернуться можно в любой момент: войдите и нажмите «Восстановить».', 'Удалить временно', true))) return;
      try { await api('POST', '/api/me/deactivate'); S.user = null; go('/', true); toast('Профиль удалён временно. Чтобы вернуться — просто войдите'); } catch (e) { toast(e.message, true); }
    };
  }
  const er = $('[data-acc-erase]');
  if (er) er.onclick = () => eraseModal('Удалить профиль навсегда?', 'Объявления, фото, избранное, подписки и данные профиля удалятся. Восстановить их будет нельзя.', async (word) => {
    await api('POST', '/api/me/erase', { confirm: word }); S.user = null; go('/', true); toast('Профиль удалён');
  });
}
// После входа во временно удалённый профиль: вернуть или удалить навсегда.
export function viewDeactivated() {
  setTitle('Профиль удалён');
  app.innerHTML = String(html`<div class="wrap"><div class="acc-gone">
    <span class="acc-gone-ic">${ic('user', 30, 1.9)}</span>
    <h1>Профиль временно удалён</h1>
    <p>${dateLong(S.user.deactivatedAt)} вы удалили профиль. Его и ваши объявления никто не видит. Восстановите профиль — объявления будут ждать в архиве, их можно опубликовать снова.</p>
    <div class="acc-gone-act"><button class="btn btn-accent btn-lg" data-restore>Восстановить профиль</button><button class="btn btn-soft btn-lg" data-logout>Выйти</button></div>
    <button type="button" class="acc-gone-erase" data-acc-erase>Удалить навсегда</button>
  </div></div>`);
  $('[data-restore]').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try { await api('POST', '/api/me/restore'); await refreshMe(); toast('С возвращением! Объявления — в архиве «Моих объявлений»'); go('/profile?status=archived', true); } catch (ex) { e.currentTarget.disabled = false; toast(ex.message, true); }
  };
  bindAccountDelete();
}

// ================= настройки =================
// Слева карточка и пять разделов, справа открыт один. Раздел — в #якоре, старая ссылка #s-photo ведёт в «Профиль».
// На телефоне без якоря — карточка и список разделов; раздел открывается своим экраном со ссылкой «Настройки».
export const SET_SECTIONS = [['sf', 'user', 'Профиль'], ['sn', 'bell', 'Уведомления'], ['sp', 'lock', 'Пароль и вход'], ['s-look', 'moon', 'Оформление'], ['s-block', 'ban', 'Чёрный список'], ['s-biz', 'shield', 'Для бизнеса'], ['s-acc', 'mail', 'Аккаунт']];
const SET_ALIAS = { 's-photo': 'sf' };
const SET_TONE = { sf: 'blue', sn: 'red', sp: 'gray', 's-look': 'purple', 's-block': 'gray', 's-biz': 'green', 's-acc': 'blue' };
export function viewSettings() {
  setTitle('Настройки');
  const u = S.user;
  const hash = location.hash.slice(1);
  const cur = SET_ALIAS[hash] || (SET_SECTIONS.some(([id]) => id === hash) ? hash : '');
  const mailOn = (k) => k && S.config.mail;
  const nAll = NOTIFY_ROWS.reduce((n, [, , p, m]) => n + (p ? 1 : 0) + (mailOn(m) ? 1 : 0), 0);
  const nOn = NOTIFY_ROWS.reduce((n, [, , p, m]) => n + (p && u[p] ? 1 : 0) + (mailOn(m) && u[m] ? 1 : 0), 0);
  const b = u.business;
  const hint = {
    sf: 'Фото, имя, город, телефон',
    sn: `Включено ${nOn} из ${nAll}`,
    sp: u.oauth.includes('apple') ? 'Пароль, Apple' : 'Пароль',
    's-biz': b ? { verified: b.kind === 'ip' ? 'ИП проверен' : 'Компания проверена', pending: 'Заявка на проверке', rejected: 'Проверка не пройдена' }[b.status] : 'Значок «ИП проверен»',
    's-look': { auto: 'Как на устройстве', light: 'Светлое', dark: 'Тёмное' }[themeGet()],
    's-block': 'Кому нельзя вам писать',
    's-acc': u.email
  };
  app.innerHTML = String(html`<div class="wrap setx ${cur ? 'has-sec' : ''}">
    ${pageCover({ title: 'Настройки', sub: 'Профиль и как Торгана с вами связывается', back: '/profile', icon: 'gear', tone: 'gray', cls: 'setx-head' })}
    <aside class="setx-side">
      ${idCard(u)}
      <nav class="setx-nav" aria-label="Разделы настроек">${SET_SECTIONS.map(([id, icon, label]) => html`<a href="/profile/settings#${id}" data-sec="${id}"><span class="setx-ic">${ic(icon, 20)}</span><span class="setx-t"><b>${label}</b><small>${hint[id]}</small></span>${ic('right', 18, 2)}</a>`)}</nav>
      <div class="setx-m"><a class="btn btn-soft" href="/profile">Мой профиль</a><button type="button" class="btn btn-soft" data-logout>Выйти</button></div>
    </aside>
    <section class="setx-main"><a class="setx-back" href="/profile/settings">${ic('left', 18, 2)}Настройки</a><div id="box" class="setx-panel"></div></section>
  </div>`);
  const again = () => viewSettings();
  bindIdCard(again);
  const open = (id) => {
    $$('[data-sec]').forEach((a) => { const on = a.dataset.sec === id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    renderSettings(id, again);
  };
  // Разделы переключаются без перезагрузки страницы; «Назад» в браузере вернёт прошлый раздел.
  $('.setx-nav').addEventListener('click', (e) => {
    const a = e.target.closest('[data-sec]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    history.pushState({}, '', a.getAttribute('href'));
    $('.setx').classList.add('has-sec');
    open(a.dataset.sec);
    if (window.matchMedia('(max-width: 600px)').matches) window.scrollTo(0, 0);
  });
  open(cur || 'sf');
}

function renderSettings(sec, reload) {
  const u = S.user;
  // 9.12: на телефоне раздел открывается с обложкой «‹ Заголовок · значок», как в приложении; на компьютере — простой заголовок
  const [, sIcon] = SET_SECTIONS.find(([id]) => id === sec) || [];
  const head = (t, sub) => html`<div class="set-h"><h2>${t}</h2><p>${sub}</p></div>${pageCover({ title: t, sub, back: '/profile/settings', icon: sIcon || 'gear', tone: SET_TONE[sec] || 'blue', cls: 'set-mcover' })}`;
  const row = (icon, label, value, action = '') => html`<div class="set-row"><span class="set-ic">${ic(icon, 20)}</span><div><span class="set-k">${label}</span><span class="set-v">${value}</span></div>${action}</div>`;
  // 1.79.0: подтвердить телефон было можно только входом через Яндекс ID или VK ID — их убрали; подтверждённые остаются.
  const phoneNote = u.phoneVia
    ? html`<div class="set-note ok">${ic('shield', 18, 2)}<span>Подтверждён через ${u.phoneVia === 'vk' ? 'VK ID' : 'Яндекс ID'} — у объявлений значок «Телефон подтверждён». Другим пользователям номер не показывается.</span></div>`
    : html`<span class="help">Другим пользователям не показывается</span>`;
  const body = {
    sf: () => html`${head('Профиль', 'Покупатели видят это в объявлениях и в чате')}
      <div class="set-ava" id="s-photo">${u.avatar ? ava(u, 'xl') : html`<span class="set-ava-empty">${ic('camera', 28, 1.8)}</span>`}
        <div class="set-ava-t"><b>Фото профиля</b><span>С фото вам чаще пишут. JPG, PNG или WebP — обрежем по кругу</span></div>
        <div class="set-btns"><button type="button" class="btn btn-accent" data-ava-set>${ic('camera', 18, 2)}${u.avatar ? 'Заменить' : 'Загрузить фото'}</button>${u.avatar ? html`<button type="button" class="btn btn-soft" data-ava-del>Убрать</button>` : ''}</div>
      </div>
      <form id="sf" class="set-form">
        <div class="set-fields">
          <div class="field"><label for="s-name">Имя</label><input id="s-name" name="name" class="input" maxlength="60" value="${u.name}" required autocomplete="name"></div>
          <div class="field wide"><label for="s-phone">Телефон</label><input id="s-phone" name="phone" class="input" type="tel" inputmode="tel" maxlength="30" value="${u.phone || ''}" placeholder="+7" autocomplete="tel">${phoneNote}</div>
        </div>
        <div class="set-foot"><span>Имя и фото сразу обновятся во всех ваших объявлениях</span><button type="reset" class="btn btn-soft">Отменить</button><button class="btn btn-accent" type="submit">Сохранить</button></div>
      </form>
      ${u.badges && u.badges.first ? html`<div class="set-medal">${firstMedal(46, u.badges.first.no)}<div class="set-medal-t"><b>Медаль № ${u.badges.first.no}</b>
        <span>Вы в первой тысяче продавцов Торганы — медаль видна в профиле и в ваших объявлениях. Как её подписать:</span>
        <div class="seg" role="radiogroup" aria-label="Подпись медали">${['m', 'f'].map((v) => html`<button type="button" role="radio" class="${u.badges.first.form === v ? 'on' : ''}" aria-checked="${u.badges.first.form === v ? 'true' : 'false'}" data-medal-form="${v}">${firstName(v)}</button>`)}</div></div></div>` : ''}`,
    sn: () => html`${head('Уведомления', 'О чём сообщать и куда. Переключатели сохраняются сразу')}
      <div class="ntf" id="sn">${NOTIFY_ROWS.filter(([, , p]) => p || S.config.mail).map(([t, sub, p, m]) => html`<div class="ntf-row"><b>${t}</b><small>${sub}</small>
        <div class="ntf-sw">${p ? notifyCell(u, p, t, 'Push') : ''}${S.config.mail && m ? notifyCell(u, m, t, 'Почта') : ''}</div></div>`)}</div>
      <p class="set-small">Push приходят в приложение Торгана на iPhone — включите уведомления в нём.${S.config.mail ? ` Письма — на ${u.email}.` : ''}</p>`,
    sp: () => html`${head('Пароль и вход', NATIVE ? 'Входите по паролю или с Apple' : 'Пароль для входа на Торгану')}
      ${NATIVE || u.oauth.includes('apple') ? html`<div class="set-block"><h3>Apple ID</h3><div class="set-list"><div class="set-row oauth-apple"><span class="oauth-mark" aria-hidden="true"><span class="apple-glyph">\uF8FF</span></span><div><span class="set-v">Войти с Apple</span><span class="set-k">${u.oauth.includes('apple') ? 'Привязан' : 'Не привязан'}</span></div>
        ${u.oauth.includes('apple') ? html`<button type="button" class="btn btn-line btn-sm" data-unlink="apple">Отвязать</button>` : NATIVE ? html`<button type="button" class="btn btn-soft btn-sm" data-link-apple>Привязать</button>` : ''}</div></div></div>` : ''}
      <form class="set-block set-form" id="sp" autocomplete="on">
        <h3>Сменить пароль</h3>
        <input type="email" name="username" value="${u.email}" autocomplete="username" hidden>
        <div class="set-fields">
          <div class="field"><label for="p-cur">Текущий пароль</label><input id="p-cur" name="current" class="input" type="password" autocomplete="current-password" required></div>
          <div class="field"><label for="p-new">Новый пароль</label><input id="p-new" name="password" class="input" type="password" minlength="8" autocomplete="new-password" required></div>
        </div>
        <div class="set-foot"><span>Минимум 8 символов, заглавная буква и цифра. На других устройствах потребуется войти заново</span><button class="btn btn-accent" type="submit">Сменить пароль</button></div>
      </form>`,
    's-biz': () => html`${head('Для бизнеса', 'Значки доверия у имени — бесплатно и без тарифа')}${PAY ? html`<a class="trust-row shop-link" href="/profile/business"><span class="tr-ic">${ic('store', 20, 2)}</span><span class="tr-txt"><b>Мой магазин</b><small>Тариф, витрина, статистика, продвижение и платежи</small></span>${ic('right', 18, 2)}</a>` : ''}${bizBlock(u.business, u.trademark)}`,
    's-look': () => html`${head('Оформление', 'Светлое, тёмное или как на устройстве. Сохраняется на этом устройстве')}
      <div class="look" role="radiogroup" aria-label="Оформление">${THEMES.map(([v, icon, t, sub]) => html`<button type="button" role="radio" class="look-it${themeGet() === v ? ' on' : ''}" aria-checked="${themeGet() === v ? 'true' : 'false'}" data-theme-set="${v}">
        <span class="look-pv lp-${v}" aria-hidden="true"><i></i><i></i><i></i></span><span class="look-t">${ic(icon, 18, 2)}<b>${t}</b></span><small>${sub}</small></button>`)}</div>`,
    's-block': () => html`${head('Чёрный список', 'Заблокированные не могут писать вам и предлагать цену, их объявлений нет в вашей ленте и поиске')}<div id="blocks" class="set-list"><div class="loader"></div></div>`,
    's-acc': () => html`${head('Аккаунт', 'Почта для входа и писем от Торганы')}
      <div class="set-list">
        ${row('mail', 'Почта', u.email, S.config.mail ? (u.emailVerified ? html`<span class="pf-badge ok">${ic('check', 14, 2.4)} Подтверждена</span>` : html`<button type="button" class="btn btn-soft btn-sm" id="verify-again">Подтвердить</button>`) : '')}
        ${row('logout', 'Выйти из аккаунта', 'На этом устройстве', html`<button type="button" class="btn btn-soft btn-sm" data-logout>Выйти</button>`)}
      </div>
      ${u.isOwner ? '' : html`<div class="acc-del">
        <h3>Удаление профиля</h3>
        <div class="acc-del-row"><span class="acc-del-ic">${ic('clock', 20, 2)}</span><span class="acc-del-txt"><b>Удалить временно</b><span>Профиль и объявления скроются. Чтобы вернуться, войдите и нажмите «Восстановить» — объявления будут ждать в архиве.</span></span><button type="button" class="btn btn-line btn-sm" data-acc-off>Удалить временно</button></div>
        <div class="acc-del-row danger"><span class="acc-del-ic">${ic('trash', 20, 2)}</span><span class="acc-del-txt"><b>Удалить навсегда</b><span>Объявления, фото, избранное, подписки и данные профиля удалятся без возможности восстановления.</span></span><button type="button" class="btn btn-danger btn-sm" data-acc-erase>Удалить навсегда</button></div>
      </div>`}`
  };
  $('#box').innerHTML = String(body[sec]());
  // Пришли по ссылке на фото (#s-photo) — покажем его.
  const to = location.hash.length > 1 && location.hash.slice(1) !== sec && document.getElementById(location.hash.slice(1));
  if (to) { const field = to.matches('input'); to.scrollIntoView({ block: 'center' }); if (field) to.focus(); }
  if (sec === 's-acc') bindAccountDelete();
  if (sec === 's-look') $$('[data-theme-set]').forEach((b) => { b.onclick = () => { themeSet(b.dataset.themeSet); renderSettings(sec, reload); const h = $('[data-sec="s-look"] small'); if (h) h.textContent = { auto: 'Как на устройстве', light: 'Светлое', dark: 'Тёмное' }[themeGet()]; }; });
  if (sec === 's-block') {
    const paint = async () => {
      const box = $('#blocks'); if (!box) return;
      try {
        const { items } = await api('GET', '/api/blocks');
        box.innerHTML = items.length ? String(html`${items.map((x) => html`<div class="set-row bl-row">${ava(x, 'sm')}<div><span class="set-v">${x.name}</span><span class="set-k">Заблокирован ${dateShort(x.at)}</span></div><button type="button" class="btn btn-soft btn-sm" data-unb="${x.id}">Разблокировать</button></div>`)}`)
          : String(html`<div class="bl-empty">${ic('ban', 28, 1.8)}<b>Никого нет</b><span>Заблокировать можно в чате или в профиле человека — кнопка «…»</span></div>`);
        $$('[data-unb]', box).forEach((b) => { b.onclick = async () => { const x = items.find((i) => String(i.id) === b.dataset.unb); const r = await blockFlow(x, true); if (r === false) paint(); }; });
      } catch (e) { box.innerHTML = String(html`<p class="muted">${e.message}</p>`); }
    };
    paint();
  }
  if (sec === 'sf') {
    $('[data-ava-set]').onclick = () => pickAvatar(reload);
    $$('[data-medal-form]').forEach((b) => { b.onclick = async () => {
      if (b.classList.contains('on')) return;
      try { S.user = (await api('PATCH', '/api/me', { medalForm: b.dataset.medalForm })).user; toast(`Подпись медали: «${firstName(b.dataset.medalForm)}»`); reload(); } catch (e) { toast(e.message, true); }
    }; });
    const del = $('[data-ava-del]'); if (del) del.onclick = () => removeAvatar(reload);
    $('#sf').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const r = await api('PATCH', '/api/me', { name: f.name.value, phone: f.phone.value });
        S.user = r.user; toast('Сохранено'); renderHeader(); reload();
      } catch (ex) { toast(ex.message, true); }
    };
  }
  if (sec === 'sn') {
    $$('#sn input[name]').forEach((inp) => {
      inp.onchange = async () => {
        try { const r = await api('PATCH', '/api/me', { [inp.name]: inp.checked }); S.user = r.user; toast(inp.checked ? 'Включено' : 'Выключено'); } catch (ex) { inp.checked = !inp.checked; toast(ex.message, true); }
      };
    });
  }
  if (sec === 'sp') {
    $$('[data-link-apple]').forEach((b) => { b.onclick = () => appleGo({ link: true }); });
    $$('[data-unlink]').forEach((b) => {
      b.onclick = async () => { try { await api('POST', `/api/auth/oauth/${b.dataset.unlink}/unlink`); toast('Отвязано'); await refreshMe(); reload(); } catch (e) { toast(e.message, true); } };
    });
    $('#sp').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target; const btn = $('button[type=submit]', f); btn.disabled = true;
      try {
        const r = await api('POST', '/api/me/password', { current: f.current.value, password: f.password.value });
        f.reset();
        toast(r.signedOut ? `Пароль изменён. Вышли на других устройствах: ${r.signedOut}` : 'Пароль изменён');
      } catch (ex) { toast(ex.message, true); }
      btn.disabled = false;
    };
  }
  if (sec === 's-biz') bindBizForm(reload);
  const va = $('#verify-again');
  if (va) va.onclick = () => verifyModal(reload);
}

