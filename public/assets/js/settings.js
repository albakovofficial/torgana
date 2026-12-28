// Настройки: фото, имя и город, уведомления, пароль, удаление аккаунта (account-delete.js).
import { $, $$, NATIVE, PAY, S, api, app, ava, dateLong, dateShort, html } from './core.js';
import { pageCover } from './cover.js';
import { ic } from './icons.js';
import { confirmModal, openModal, toast } from './ui.js';
import { THEMES, renderHeader, themeGet, themeSet } from './layout.js';
import { blockFlow } from './messages.js';
import { go, setTitle } from './router.js';
import { appleGo } from './auth.js';
import { leaveModal } from './account-delete.js';
import { passwordSheet, verifyModal } from './authsheet.js';
import { bindStatus, statusBlock } from './seller-status.js';
import { NOTIFY_ROWS, bindBrand, bindIdCard, brandBlock, idCard, notifyCell, pickAvatar, removeAvatar } from './profile.js';
import { refreshMe } from './main.js';
import { renderDocs } from './settings-docs.js';

// ================= настройки =================
// Слева карточка и пять разделов, справа открыт один. Раздел — в #якоре, старая ссылка #s-photo ведёт в «Профиль».
// На телефоне без якоря — карточка и список разделов; раздел открывается своим экраном со ссылкой «Настройки».
export const SET_SECTIONS = [['sf', 'user', 'Профиль'], ['sn', 'bell', 'Уведомления'], ['sp', 'lock', 'Пароль и вход'], ['s-look', 'moon', 'Оформление'], ['s-biz', 'shield', 'Статус продавца'], ['s-docs', 'doc', 'Документы'], ['s-block', 'ban', 'Чёрный список'], ['s-acc', 'mail', 'Аккаунт']];
const SET_ALIAS = { 's-photo': 'sf' };
const SET_TONE = { sf: 'blue', sn: 'red', sp: 'gray', 's-look': 'purple', 's-docs': 'green', 's-block': 'gray', 's-biz': 'blue', 's-acc': 'blue' };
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
    's-biz': b ? { verified: b.title, pending: 'Заявка на проверке', rejected: 'Не подтверждён' }[b.status] : 'Самозанятый, ИП или компания',
    's-look': { auto: 'Как на устройстве', light: 'Светлое', dark: 'Тёмное' }[themeGet()],
    's-docs': 'Лицензии на услуги',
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
      </form>`,
    sn: () => html`${head('Уведомления', 'О чём сообщать и куда. Переключатели сохраняются сразу')}
      <div class="ntf" id="sn">${NOTIFY_ROWS.filter(([, , p]) => p || S.config.mail).map(([t, sub, p, m]) => html`<div class="ntf-row"><b>${t}</b><small>${sub}</small>
        <div class="ntf-sw">${p ? notifyCell(u, p, t, 'Push') : ''}${S.config.mail && m ? notifyCell(u, m, t, 'Почта') : ''}</div></div>`)}</div>
      <p class="set-small">Push приходят в приложение Торгана на iPhone — включите уведомления в нём.${S.config.mail ? ` Письма — на ${u.email}.` : ''}</p>`,
    sp: () => html`${head('Пароль и вход', NATIVE ? 'Входите по паролю или с Apple' : 'Пароль для входа на Торгану')}
      ${NATIVE || u.oauth.includes('apple') ? html`<div class="set-block"><h3>Apple ID</h3><div class="set-list"><div class="set-row oauth-apple"><span class="oauth-mark" aria-hidden="true"><span class="apple-glyph">\uF8FF</span></span><div><span class="set-v">Войти с Apple</span><span class="set-k">${u.oauth.includes('apple') ? 'Привязан' : 'Не привязан'}</span></div>
        ${u.oauth.includes('apple') ? html`<button type="button" class="btn btn-line btn-sm" data-unlink="apple">Отвязать</button>` : NATIVE ? html`<button type="button" class="btn btn-soft btn-sm" data-link-apple>Привязать</button>` : ''}</div></div></div>` : ''}
      <div class="set-block" id="sp"><h3>Пароль</h3><div class="set-list">${row('lock', 'Пароль', '••••••••', html`<button type="button" class="btn btn-soft btn-sm" data-password>Сменить</button>`)}</div></div>`,
    's-biz': () => html`${head('Статус продавца', 'Кто вы как продавец. Это увидят в профиле и объявлениях')}${statusBlock(u.business, u.status)}${brandBlock(u.business, u.trademark)}${PAY ? html`<a class="trust-row shop-link" href="/profile/business"><span class="tr-ic">${ic('store', 20, 2)}</span><span class="tr-txt"><b>Мой магазин</b><small>Тариф, витрина, статистика, продвижение и платежи</small></span>${ic('right', 18, 2)}</a>` : ''}`,
    's-look': () => html`${head('Оформление', 'Светлое, тёмное или как на устройстве. Сохраняется на этом устройстве')}
      <div class="look" role="radiogroup" aria-label="Оформление">${THEMES.map(([v, icon, t, sub]) => html`<button type="button" role="radio" class="look-it${themeGet() === v ? ' on' : ''}" aria-checked="${themeGet() === v ? 'true' : 'false'}" data-theme-set="${v}">
        <span class="look-pv lp-${v}" aria-hidden="true"><i></i><i></i><i></i></span><span class="look-t">${ic(icon, 18, 2)}<b>${t}</b></span><small>${sub}</small></button>`)}</div>`,
    's-docs': () => html`${head('Документы', 'Лицензии на услуги — одна на все объявления этого вида')}<div id="docs-box"><div class="loader"></div></div>`,
    's-block': () => html`${head('Чёрный список', 'Заблокированные не могут писать вам и предлагать цену, их объявлений нет в вашей ленте и поиске')}<div id="blocks" class="set-list"><div class="loader"></div></div>`,
    's-acc': () => html`${head('Аккаунт', 'Почта для входа и писем от Торганы')}
      <div class="set-list">
        ${row('mail', 'Почта', u.email, S.config.mail ? (u.emailVerified ? html`<span class="pf-badge ok">${ic('check', 14, 2.4)} Подтверждена</span>` : html`<button type="button" class="btn btn-soft btn-sm" id="verify-again">Подтвердить</button>`) : '')}
        ${row('logout', 'Выйти из аккаунта', 'На этом устройстве', html`<button type="button" class="btn btn-soft btn-sm" data-logout>Выйти</button>`)}
      </div>
      ${u.isOwner ? '' : html`<div class="acc-del">
        <div class="acc-del-row"><span class="acc-del-ic">${ic('trash', 20, 2)}</span><span class="acc-del-txt"><b>Скрыть или удалить аккаунт</b><span>Скрыть можно на любое время. После удаления есть 30 дней, чтобы передумать.</span></span><button type="button" class="btn btn-line btn-sm" data-leave>Выбрать</button></div>
      </div>`}`
  };
  $('#box').innerHTML = String(body[sec]());
  // Пришли по ссылке на фото (#s-photo) — покажем его.
  const to = location.hash.length > 1 && location.hash.slice(1) !== sec && document.getElementById(location.hash.slice(1));
  if (to) { const field = to.matches('input'); to.scrollIntoView({ block: 'center' }); if (field) to.focus(); }
  const lv = $('[data-leave]'); if (lv) lv.onclick = () => leaveModal();
  if (sec === 's-look') $$('[data-theme-set]').forEach((b) => { b.onclick = () => { themeSet(b.dataset.themeSet); renderSettings(sec, reload); const h = $('[data-sec="s-look"] small'); if (h) h.textContent = { auto: 'Как на устройстве', light: 'Светлое', dark: 'Тёмное' }[themeGet()]; }; });
  if (sec === 's-docs') renderDocs();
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
    const del = $('[data-ava-del]'); if (del) del.onclick = () => removeAvatar(reload);
    $('#sf').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const r = await api('PATCH', '/api/me', { name: f.name.value, phone: f.phone.value });
        const b0 = u.business; const b1 = r.user.business; S.user = r.user;
        toast(b0 && b0.status === 'verified' && b1.status === 'pending' ? 'Сохранено. Имя не совпало со справкой, статус снова на проверке' : 'Сохранено'); renderHeader(); reload();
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
    $('[data-password]').onclick = () => passwordSheet();
  }
  if (sec === 's-biz') { bindStatus(reload); bindBrand(reload); }
  const va = $('#verify-again');
  if (va) va.onclick = () => verifyModal(reload);
}

