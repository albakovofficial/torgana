// Модерация Торганы — отдельные модули: грузятся только при заходе в /admin, покупатели и продавцы их не скачивают.
// Этот — вход: меню и разделы, очередь проверки, сводка, воронка продавцов.
import { $, $$, MONTHS, NF, S, api, app, ava, catName, html, isNarrow, plural, price, raw, when } from './core.js';
import { P, ic, svg } from './icons.js';
import { confirmModal, reasonModal, toast } from './ui.js';
import { go, render, requireAuth, setTitle, viewNotFound } from './router.js';
import { navLink } from './profile.js';
import { offBadge, verifiedSeal } from './badges.js';
import { pageCover } from './cover.js';
import { renderAdsAdmin, renderUsersAdmin } from './admin-users.js';
import { renderChatsAdmin } from './admin-chats.js';
import { renderAudienceAdmin } from './admin-audience.js';
import { batchCard, batchesOf, bindBatches, loadTasks, pendCard, renderInbox } from './admin-inbox.js';
import { bindSettings, greeting, healthText, homeHero, homeTiles, loadTiles, settingsTiles } from './admin-tiles.js';
import { renderStack } from './admin-stack.js';
import { bindSearch, renderSalesAdmin, searchField } from './admin-sales.js';
import { renderLogAdmin, renderModPane, renderRepAdmin, renderSiteAdmin } from './admin-content.js';
import { renderSupportAdmin } from './admin-support.js';
import { renderNewsAdmin } from './admin-news.js';
import { renderApnsAdmin, renderBackupAdmin, renderDemoAdmin, renderSeoAdmin, renderSourcesAdmin } from './admin-settings.js';
import { renderBillingAdmin, renderPaymentsAdmin } from './admin-money.js';
import { renderMailAdmin, renderNotifyAdmin } from './admin-notify.js';

// ================= модерация =================
// 1.79.0: «Отклонить» → «На исправление» (макет «Торгана — фото и исправление в модерации»): причина обязательна.
export const REASONS = ['Нужны свои фото товара, не из интернета', 'Нужны качественные фото: чёткие и светлые', 'Укажите цену', 'Контакты или QR-код на фото', 'Контакты или ссылки в тексте', 'Фото не соответствует описанию', 'Неверный раздел', 'Неполное описание', 'Неверная цена', 'Повторное объявление', 'Запрещённый товар или услуга'];
let textsLoad = null; // официальные тексты — с сервера (lib/reason-texts.js), один раз за заход
export const reasonTexts = () => { textsLoad = textsLoad || api('GET', '/api/admin/reason-texts'); return textsLoad.catch((e) => { textsLoad = null; throw e; }); };
export const fixModal = (id) => ({ texts: () => reasonTexts().then((r) => r.fix), title: 'Отправить на исправление', hint: 'Объявление скроется с показа. Автор получит уведомление с причиной и кнопку «Исправить», после правки оно снова придёт на проверку.', url: `/api/admin/listings/${id}/reject`, okLabel: 'Отправить', reasons: REASONS, minText: 3, placeholder: 'Что исправить — увидит автор', danger: false });
// 1.82.0: «Отклонить» (решение владельца 14 декабря) — насовсем: автор не сможет исправить или обжаловать, только удалить.
export const DECLINE_REASONS = ['Запрещённый товар или услуга', 'Мошенничество', 'Чужие фото или подделка', 'Повторное объявление', 'Не товар и не услуга'];
export const declineModal = (id) => ({ title: 'Отклонить объявление', hint: 'Объявление снимется насовсем: автор не сможет его исправить или снова опубликовать — только удалить. Причину он увидит в уведомлении.', url: `/api/admin/listings/${id}/reject`, extra: { final: true }, okLabel: 'Отклонить', reasons: DECLINE_REASONS, minText: 3, placeholder: 'Причина — увидит автор' });
export const BLOCK_REASONS = ['Мошенничество', 'Продажа запрещённого', 'Спам и повторные объявления', 'Чужие фото и подделки', 'Оскорбления'];

// Кнопки модератора — одни обработчики для очереди и страницы проверки. after — что делать после решения.
export function bindModActions(root, after = () => render()) {
  const mailNote = S.config.mail ? ' и получит письмом' : '';
  $$('[data-ava-remove]', root).forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmModal('Убрать фото профиля?', 'Фото удалится, вместо него будет буква имени. Пользователь сможет загрузить другое.', 'Убрать', true))) return;
      try { await api('POST', `/api/admin/users/${b.dataset.avaRemove}/avatar/remove`); toast('Фото убрано'); render(); } catch (e) { toast(e.message, true); }
    };
  });
  $$('[data-reject]', root).forEach((b) => { b.onclick = () => reasonModal({ ...fixModal(b.dataset.reject), done: after }); });
  $$('[data-decline]', root).forEach((b) => { b.onclick = () => reasonModal({ ...declineModal(b.dataset.decline), done: after }); });
  $$('[data-deny]', root).forEach((b) => { b.onclick = () => reasonModal({ title: 'Отказать по апелляции', hint: `Ответ увидит автор${mailNote}.`, url: `/api/admin/listings/${b.dataset.deny}/appeal-deny`, okLabel: 'Отказать', done: after }); });
  $$('[data-dismiss]', root).forEach((b) => { b.onclick = () => reasonModal({ title: 'Закрыть жалобы', hint: 'Объявление останется опубликованным. Комментарий видят только модераторы.', url: `/api/admin/listings/${b.dataset.dismiss}/reports/dismiss`, okLabel: 'Закрыть жалобы', minText: 0, placeholder: 'Например: проверили — нарушений нет', danger: false, done: after }); });
  $$('[data-restore]', root).forEach((b) => {
    b.onclick = async () => { try { await api('POST', `/api/admin/listings/${b.dataset.restore}/restore`); toast('Опубликовано'); after(); } catch (e) { toast(e.message, true); } };
  });
  // Блокировка — с причиной (уйдёт человеку письмом), разблокировка — с подтверждением.
  $$('[data-block]', root).forEach((b) => {
    const url = `/api/admin/users/${b.dataset.block}/block`;
    b.onclick = async () => {
      if (!b.dataset.blocked) {
        reasonModal({ title: 'Заблокировать пользователя', hint: `Объявления скроются из поиска, войти он не сможет. Причину увидит пользователь${mailNote}.`, url, okLabel: 'Заблокировать', reasons: BLOCK_REASONS, extra: { blocked: true }, placeholder: 'Причина для пользователя' });
        return;
      }
      if (!(await confirmModal('Разблокировать?', `Объявления снова будут видны, войти можно будет как обычно${mailNote ? '. Пользователь получит письмо' : ''}.`, 'Разблокировать'))) return;
      try { await api('POST', url, { blocked: false }); toast('Разблокирован'); render(); } catch (e) { toast(e.message, true); }
    };
  });
}

// Кнопки решения для объявления в зависимости от состояния. Цвета везде одни, как в очереди: исправить — жёлтая, отклонить — красная.
export const modButtons = (i) => html`
  ${i.status === 'pending' ? html`<button class="btn btn-accent btn-sm" data-restore="${i.id}">Опубликовать</button><button class="btn btn-warn btn-sm" data-reject="${i.id}">На исправление</button><button class="btn btn-danger btn-sm" data-decline="${i.id}">Отклонить</button>` : ''}
  ${i.status === 'rejected' ? html`<button class="btn btn-accent btn-sm" data-restore="${i.id}">${i.appealAt ? 'Одобрить апелляцию' : 'Опубликовать'}</button>${i.rejectFinal ? html`<button class="btn btn-warn btn-sm" data-reject="${i.id}">На исправление</button>`
    : html`<button class="btn btn-danger btn-sm" data-decline="${i.id}">Отклонить насовсем</button>`}` : ''}
  ${i.appealAt ? html`<button class="btn btn-line btn-sm" data-deny="${i.id}">Отказать по апелляции</button>` : ''}
  ${['active', 'sold', 'archived'].includes(i.status) ? html`<button class="btn btn-warn btn-sm" data-reject="${i.id}">На исправление</button><button class="btn btn-danger btn-sm" data-decline="${i.id}">Отклонить</button>` : ''}
  ${i.reports ? html`<button class="btn btn-soft btn-sm" data-dismiss="${i.id}">Нарушений нет</button>` : ''}`;
export const STATUS_LABEL = { pending: 'На проверке', scheduled: 'Запланировано', active: 'Опубликовано', rejected: 'На исправлении', sold: 'Продано', archived: 'Снято', deleted: 'Удалено автором' };
export const statusLabel = (l) => (l.status === 'rejected' && l.rejectFinal ? 'Отклонено' : STATUS_LABEL[l.status] || l.status);

// ---------- оболочка модерации (1.78.0 — холст «Торгана — модерация», решение владельца 12 декабря) ----------
// Меню из пяти пунктов: «Ждут решения» (лента всех задач по срочности, admin-inbox.js), «Объявления», «Люди»,
// «Статистика», «Настройки». Внутри раздела — вкладки; число «ждут решения» одно (stats.inbox), как в меню сайта и приложения.
// Телефон: меню нет — сверху обложка раздела со «‹», на пульте под лентой — разделы списком.
// [ключ, значок, название, счётчик из /api/admin/stats, подпись на телефоне]
const NAV = [['home', 'inbox', 'Ждут решения', 'inbox', ''], ['pending', 'tag', 'Объявления', '', 'проверка, жалобы, апелляции, все статусы'],
  ['users', 'users', 'Люди', '', 'поиск, блокировка, сделки, чаты, поддержка'], ['dash', 'chart', 'Статистика', '', 'сводка, продажи, посещаемость, откуда приходят'],
  ['settings', 'gear', 'Настройки', '', 'деньги, журнал, почта, приложение']];
// Вкладки разделов: [ключ, название, счётчик]
const TABS = {
  pending: [['pending', 'На проверке', 'pending'], ['reports', 'Жалобы', 'reports'], ['appeals', 'Апелляции', 'appeals'], ['active', 'Опубликованные'], ['nodocs', 'Без документов', 'nodocs'], ['rejected', 'На исправлении'], ['declined', 'Отклонённые', 'declined'], ['sold', 'Проданные'], ['archived', 'Снятые']],
  users: [['users', 'Люди'], ['chats', 'Чаты', 'chats'], ['support', 'Поддержка', 'support'], ['rep', 'Сделки и отзывы', 'rep'], ['biz', 'Бизнес', 'biz']],
  dash: [['dash', 'Сводка'], ['sales', 'Продажи'], ['audience', 'Посещаемость'], ['sources', 'Откуда приходят']],
  money: [['payments', 'Платежи'], ['ads', 'Реклама'], ['billing', 'Настройки оплаты']]
};
const ADMIN_SETTINGS = [['payments', 'card', 'Деньги', 'Платежи, реклама, настройки оплаты'], ['log', 'list', 'Журнал действий', 'Кто и что сделал в модерации'],
  ['notify', 'bell', 'Уведомления', 'Push модератору, тексты, пробные'], ['mail', 'mail', 'Почта', 'Отправка писем, коды, очередь'], ['apns', 'phone', 'Приложение iPhone', 'Push через Apple, ссылки в приложение'],
  ['seo', 'search', 'Поиск и статистика', 'Вебмастер, Метрика, карта сайта'], ['backup', 'shield', 'Копии и защита', 'Резервные копии базы, защита входа'], ['demo', 'image', 'Примеры объявлений', 'Добавить или удалить 50 примеров'], ['news', 'megaphone', 'Новости Торганы', 'Что нового — в колокольчике у всех'],
  ['site', 'refresh', 'Версия сайта', 'Обновления и откат']];
// Раздел → пункт меню, который подсвечивается.
const ADMIN_PARENT = Object.fromEntries([...TABS.pending.map(([k]) => [k, 'pending']), ...TABS.users.map(([k]) => [k, 'users']), ...TABS.dash.map(([k]) => [k, 'dash']),
  ...TABS.money.map(([k]) => [k, 'settings']), ...ADMIN_SETTINGS.map(([k]) => [k, 'settings']), ['tasks', 'home'], ['do', 'home']]);
const SUB_LABEL = { tasks: 'Ждут решения', do: 'Разобрать', ads: 'Реклама', billing: 'Настройки оплаты' };
const adminLabel = (k) => { const x = NAV.find(([key]) => key === k) || ADMIN_SETTINGS.find(([key]) => key === k); return x ? x[2] : SUB_LABEL[k] || 'Модерация'; };
const LISTING_TABS = TABS.pending.map(([k]) => k);
const QUEUES = ['pending', 'reports', 'appeals'];
// Как у телефона в вёрстке модерации (app.css, max-width: 900px).
export function adminShell(active, stats, body, { title = '', back = '' } = {}) {
  const on = ADMIN_PARENT[active] || active;
  // Обложка на телефоне: у настроек «‹» ведёт к их списку, у остального — на пульт; у пульта — в профиль.
  const inSettings = on === 'settings' && active !== 'settings';
  const label = title || (active === 'home' ? 'Модерация' : SUB_LABEL[active] && on === 'home' ? SUB_LABEL[active] : inSettings ? adminLabel(TABS.money.some(([k]) => k === active) ? 'payments' : active) : adminLabel(on));
  const cover = pageCover({ title: label, sub: active === 'tasks' ? (stats.inbox ? 'Сначала самые срочные' : 'Всё разобрано') : active === 'home' ? greeting() : active === 'settings' ? '\u00a0' : '', back: back || (active === 'home' ? '/profile' : inSettings ? '/admin?status=settings' : '/admin'),
    cls: 'adm-cover' }); // 31.12: без значка — одна спокойная шапка на весь блок модерации
  return html`<div class="wrap adm">
    <aside class="adm-side">
      <nav class="pf-nav adm-nav" aria-label="Разделы модерации">${NAV.map(([k, icon, t, cnt]) => navLink(k === 'home' ? '/admin' : `/admin?status=${k}`, icon, t, k === on, cnt && stats[cnt] ? html`<span class="badge">${stats[cnt]}</span>` : ''))}</nav>
    </aside>
    <section class="adm-main">${cover}${body}</section>
  </div>`;
}
// Пульт: «живые плитки» (admin-tiles.js), под ними — лента; на телефоне от неё только самая срочная задача, остальное — «Разобрать» или списком.
async function renderAdminHome(box, q, stats) {
  const d = await loadTiles();
  box.innerHTML = String(html`<div class="adm-head at-head"><h1>Модерация</h1><p>${greeting()}</p></div>${searchField()}${homeHero(stats)}${homeTiles(d)}<div class="at-feed"></div>`);
  bindSearch(box, statusLabel);
  await renderInbox($('.at-feed', box), q, { short: isNarrow(), home: true });
}
// Раздел «Настройки» — те же плитки; внутри каждой настройки — ссылка назад.
async function renderSettingsHub(box) {
  const d = await loadTiles(); const text = healthText(d);
  const sub = $('.adm-cover .pc-sub'); if (sub) sub.textContent = text;
  box.innerHTML = String(html`<div class="adm-head at-head"><h1>Настройки</h1><p>${text}</p></div>${settingsTiles(d)}`);
  bindSettings(box, d, () => renderSettingsHub(box));
}
// Вкладки раздела — под заголовком (у очереди с объявлением рядом заголовок свой — тогда сверху).
function adminSubNav(box, status, stats) {
  const set = Object.values(TABS).find((list) => list.some(([k]) => k === status));
  if (!set) return;
  const nav = html`<nav class="seg adm-tabs ${set.length <= 5 ? 'is-wrap' : ''}" aria-label="Подразделы">${set.map(([k, t, cnt]) => html`<a href="/admin?status=${k}" class="${k === status ? 'on' : ''}"${k === status ? raw(' aria-current="page"') : ''}>${t}${cnt && stats[cnt] ? html`<b>${stats[cnt]}</b>` : ''}</a>`)}</nav>`;
  const headEl = $('.adm-head', box);
  if (headEl) headEl.insertAdjacentHTML('afterend', String(nav)); else box.insertAdjacentHTML('afterbegin', String(nav));
  const bar = $('.adm-tabs', box); const on = $('.on', bar); // телефон: выбранная вкладка не прячется за краем
  if (on) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
}
// Длительность по-человечески: «40 мин», «3 ч 20 мин», «2 дн 4 ч».
function fmtDur(ms) {
  if (ms === null || ms === undefined) return '—';
  const m = Math.round(ms / 60000);
  if (m < 1) return '< 1 мин';
  if (m < 60) return `${m} мин`;
  const hrs = Math.floor(m / 60);
  if (hrs < 24) return `${hrs} ч${m % 60 ? ` ${m % 60} мин` : ''}`;
  return `${Math.floor(hrs / 24)} дн${hrs % 24 ? ` ${hrs % 24} ч` : ''}`;
}

export async function viewAdmin(_, q) {
  if (!requireAuth()) return;
  if (!S.user.isAdmin) { viewNotFound(); return; }
  // Без раздела — пульт (и на телефоне, и на компьютере).
  let status = q.get('status') || (q.get('f') ? 'tasks' : 'home'); // /admin?f=people — ссылка из push об отзыве
  if (status === 'listings') { go('/admin?status=active', true); return; }
  const [stats, dev] = await Promise.all([api('GET', '/api/admin/stats'), api('GET', '/api/admin/device').catch(() => null)]);
  setTitle(status === 'home' ? 'Модерация' : `${adminLabel(status)} — модерация`);
  const arm = dev && dev.required && !dev.armed ? html`<div class="banner warn adm-arm">${ic('shield', 20, 2)}<div><b>Защита входа в модерацию не включена.</b> Подтвердите это устройство кодом из письма — после этого на новых устройствах модерация будет открываться только по коду.</div><a class="btn btn-dark btn-sm" href="/admin/device">Включить</a></div>` : '';
  app.innerHTML = String(adminShell(status, stats, html`${arm}<div id="adm-box" class="adm-box"><div class="loader"></div></div>`));
  const box = $('#adm-box');
  const extraUrl = { mail: '/api/admin/mail', site: '/api/admin/update' }[status];
  const extra = extraUrl ? await api('GET', extraUrl) : null;
  const head = (h1, right = '') => html`<div class="adm-head"><h1>${h1}</h1>${right}</div>`;
  const R = {
    home: () => renderAdminHome(box, q, stats),
    tasks: () => renderInbox(box, q),
    do: async () => renderStack(box, await loadTasks()),
    dash: () => renderDashboard(box),
    users: () => renderUsersAdmin(box, q),
    biz: () => renderUsersAdmin(box, new URLSearchParams({ f: 'biz', q: q.get('q') || '' }), 'Проверка бизнеса'),
    apns: () => renderApnsAdmin(box),
    sales: () => renderSalesAdmin(box),
    audience: () => renderAudienceAdmin(box, q),
    sources: () => renderSourcesAdmin(box, q),
    seo: () => renderSeoAdmin(box),
    backup: () => renderBackupAdmin(box),
    demo: () => renderDemoAdmin(box),
    news: () => renderNewsAdmin(box),
    payments: () => renderPaymentsAdmin(box, q),
    billing: () => renderBillingAdmin(box),
    ads: () => renderAdsAdmin(box, q),
    log: () => renderLogAdmin(box, q),
    notify: () => renderNotifyAdmin(box),
    mail: () => { box.innerHTML = String(head('Почта')); box.insertAdjacentHTML('beforeend', '<div id="special-box"></div>'); renderMailAdmin($('#special-box'), extra); },
    site: () => { box.innerHTML = String(head('Версия сайта')); box.insertAdjacentHTML('beforeend', '<div id="special-box"></div>'); renderSiteAdmin($('#special-box'), extra.update); },
    support: async () => { box.innerHTML = String(head('Поддержка')); box.insertAdjacentHTML('beforeend', '<div id="special-box"></div>'); await renderSupportAdmin($('#special-box'), q); },
    rep: () => renderRepAdmin(box),
    chats: () => renderChatsAdmin(box, q),
    settings: () => renderSettingsHub(box),
  };
  if (R[status]) { await R[status](); adminSubNav(box, status, stats); return; }
  if (!LISTING_TABS.includes(status)) { go('/admin', true); return; }
  await renderListingsAdmin(box, status, q, head('Объявления'));
  adminSubNav(box, status, stats);
}

// Замечания автопроверки и «похоже на запрещённое» — плашками в очереди и на странице проверки.
export const CHECK_ICON = { duplicate: 'refresh', photo: 'image', price: 'tag', contacts: 'chat' };
export const checkChips = (i) => (i.flags || (i.checks && i.checks.length) ? html`<div class="chk-list">
  ${i.flags ? html`<span class="chk danger">${ic('warn', 15, 2)}Похоже на запрещённое: ${i.flags}</span>` : ''}
  ${(i.checks || []).map((c) => html`<span class="chk">${ic(CHECK_ICON[c.kind] || 'warn', 15, 2)}${c.text}</span>`)}</div>` : '');

// Объявления раздела. Очереди на компьютере — как в почте: список слева, выбранное объявление справа (renderModPane).
async function renderListingsAdmin(box, status, q, head) {
  const search = q.get('q') || '';
  const { items } = await api('GET', `/api/admin/listings?${new URLSearchParams({ status, q: search })}`);
  const split = QUEUES.includes(status) && !isNarrow() && items.length;
  const empty = html`<div class="empty"><h3>${status === 'pending' ? 'Очередь пуста' : 'Здесь пусто'}</h3><p>${status === 'pending' ? 'Все объявления проверены.' : 'Нет объявлений в этом разделе.'}</p></div>`;
  const searchForm = html`<form id="as" class="search adm-search">${ic('search', 18)}<label class="sr" for="aq">Поиск</label><input id="aq" name="q" placeholder="Текст объявления или email автора" value="${search}"></form>`;
  if (split) {
    const cur = items.find((i) => String(i.id) === q.get('l')) || items[0];
    const link = (i) => `/admin?${new URLSearchParams({ status, ...(search ? { q: search } : {}), l: i.id })}`;
    box.innerHTML = String(html`${head}<div class="adm-split">
      <div class="adm-q">
        ${searchForm}
        <div class="adm-q-list">${items.map((i) => html`<a class="adm-q-row ${i === cur ? 'on' : ''}" href="${link(i)}"${i === cur ? raw(' aria-current="true"') : ''}>
          <span class="adm-q-img">${i.photo ? html`<img src="${i.photo}" alt="" loading="lazy">` : svg(P.image, 22, 1.3)}</span>
          <span class="adm-q-t"><b>${i.title}</b><small>${price(i.price, i.priceUnit)} · ${i.city} · ${i.user.name}</small>
            ${i.flags || (i.checks && i.checks.length) || i.reports || i.appealAt ? html`<span class="adm-q-tags">${i.flags ? html`<i class="bad">Похоже на запрещённое</i>` : ''}${(i.checks || []).slice(0, 2).map((c) => html`<i>${c.text}</i>`)}${i.reports ? html`<i class="bad">Жалоб: ${i.reports}</i>` : ''}${i.appealAt ? html`<i>Апелляция</i>` : ''}</span>` : ''}</span>
          <span class="adm-q-tm">${shortAgo(i.updatedAt)}</span></a>`)}</div>
      </div>
      <div class="adm-pane" id="adm-pane"><div class="loader"></div></div>
    </div>`);
    const idx = items.indexOf(cur);
    const nextItem = items[idx + 1] || items[idx - 1];
    renderModPane($('#adm-pane', box), cur.id, () => go(nextItem ? link(nextItem) : `/admin?status=${status}`, true));
  } else {
    const batches = batchesOf(items.filter((i) => i.status === 'pending' && !i.reports && !i.appealAt)); // 1.106.0: пачка автора
    box.innerHTML = String(html`${head}${searchForm}
    ${items.length ? items.map((i) => (i.status === 'pending' && !i.reports && !i.appealAt // 16.12, вариант B — как в пульте
    ? html`${batches.has(i.id) ? batchCard(batches.get(i.id)) : ''}${pendCard(i, [i.user.name, i.city, shortAgo(i.updatedAt)].filter(Boolean).join(' · '), [`data-decline="${i.id}"`, `data-reject="${i.id}"`, `data-restore="${i.id}"`])}`
    : html`<div class="my-row">
      <a href="/admin/l/${i.id}" class="my-img" tabindex="-1" aria-hidden="true">${i.photo ? html`<img src="${i.photo}" alt="" loading="lazy">` : svg(P.image, 26, 1.3)}</a>
      <div class="my-info">
        <a href="/admin/l/${i.id}" class="t" style="display:block">${i.title}</a>
        <div class="p">${price(i.price, i.priceUnit)} <span class="muted" style="font-weight:500;font-size:14px">· ${catName(i.category)} · ${i.city}</span></div>
        <div class="m"><a href="/admin/u/${i.user.id}">${i.user.name}</a> (${i.user.email})${i.user.blocked ? ' · заблокирован' : ''} · ${when(i.updatedAt)}</div>
        ${i.status === 'rejected' && i.rejectReason ? html`<div class="m"><b>${i.rejectFinal ? 'Причина отказа' : 'Что исправить'}:</b> ${i.rejectReason}</div>` : ''}
        ${checkChips(i)}
        ${i.reports ? html`<div class="banner warn" style="margin-top:8px;padding:8px 12px;font-size:14px"><strong>Жалоб:</strong> ${i.reports}</div>` : ''}
        ${i.appealAt ? html`<div class="banner warn" style="margin-top:8px;padding:8px 12px;font-size:14px"><strong>Апелляция:</strong> ${i.appealText}</div>` : ''}
      </div>
      <div class="my-actions">${modButtons(i)}<a class="mod-open" href="/admin/l/${i.id}">Открыть</a></div>
    </div>`)) : empty}`);
    bindModActions(box); bindBatches(box);
  }
  $('#as').onsubmit = (e) => { e.preventDefault(); go(`/admin?${new URLSearchParams({ status, q: e.target.q.value.trim() })}`); };
}
// «25 мин», «3 ч», «2 дн» — сколько ждёт объявление в очереди.
const shortAgo = (t) => fmtDur(Date.now() - t).replace(/^(\d+ (?:ч|дн)) \d+ (?:мин|ч)$/, '$1');

// Столбики за 30 дней: подсказка с числом по наведению и по фокусу (на телефоне — по нажатию).
function barChart(days, key, label) {
  const max = Math.max(1, ...days.map((d) => d[key]));
  const dm = (d) => { const [, m, dd] = d.split('-'); return `${Number(dd)} ${MONTHS[Number(m) - 1].slice(0, 3)}`; };
  return html`<div class="bars" role="img" aria-label="${label}: за 30 дней ${days.reduce((a, d) => a + d[key], 0)}, максимум за день ${max}">
      <span class="bars-max">${max}</span>
      ${days.map((d, i) => html`<button type="button" class="bar ${i > 23 ? 'r' : i < 6 ? 'l' : ''}" style="--h:${((d[key] / max) * 100).toFixed(1)}%" data-tip="${dm(d.day)}: ${d[key]}" aria-label="${dm(d.day)}: ${d[key]}"><i></i></button>`)}
    </div>
    <div class="bars-axis"><span>${dm(days[0].day)}</span><span>${dm(days[15].day)}</span><span>сегодня</span></div>`;
}

async function renderDashboard(box) {
  const d = await api('GET', '/api/admin/dashboard');
  const tile = (href, n, k, sub = '') => html`<a class="dash-tile" href="${href}"><b>${n}</b><span>${k}</span>${sub ? html`<small>${sub}</small>` : ''}</a>`;
  const CHARTS = [['listings', 'Подано'], ['users', 'Пользователи'], ['approved', 'Одобрено'], ['rejected', 'Отклонено']];
  box.innerHTML = String(html`<div class="adm-head"><h1>Сводка</h1><span class="muted">${new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' })}</span></div>
    <div class="dash-tiles">
      ${tile('/admin?status=log', fmtDur(d.speed.median), 'время проверки', d.speed.count ? `медиана за 7 дней · среднее ${fmtDur(d.speed.avg)}` : 'за 7 дней решений не было')}
      ${tile('/admin?status=active', NF.format(d.totals.active), 'опубликовано сейчас', `подано за сутки: ${d.today.listings} · одобрено: ${d.today.approved}`)}
      ${tile('/admin?status=users', NF.format(d.totals.users), 'пользователей', `новых за сутки: ${d.today.users}${d.totals.blocked ? ` · заблокировано: ${d.totals.blocked}` : ''}`)}
    </div>
    <div class="dash-grid">
      <section class="panel dash-chart">
        <div class="dash-chart-head"><h2 class="h2">За 30 дней</h2>
          <div class="seg" role="tablist">${CHARTS.map(([k, t], i) => html`<a role="tab" href="#" data-chart="${k}" class="${i ? '' : 'on'}" aria-selected="${i ? 'false' : 'true'}">${t}</a>`)}</div></div>
        <div id="chart">${barChart(d.days, 'listings', 'Подано')}</div>
      </section>
      <section class="panel dash-mods"><h2 class="h2">Модераторы за 7 дней</h2>
        ${d.moderators.map((m) => html`<a class="dash-mod" href="/admin?status=log&admin=${m.id}">${ava(m, 'sm')}<span>${m.name}${m.me ? html` <small class="muted">(вы)</small>` : ''}</span><b>${NF.format(m.actions)}</b></a>`)}
        <p class="muted" style="margin:6px 0 0;font-size:13px">Число действий: решения по объявлениям, блокировки, ответы в поддержке.</p>
      </section>
    </div>
    <section class="panel dash-funnel" id="funnel" aria-label="Воронка продавцов"></section>`);
  renderFunnel($('#funnel', box), 30);
  $$('[data-chart]', box).forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      $$('[data-chart]', box).forEach((x) => { x.classList.toggle('on', x === a); x.setAttribute('aria-selected', x === a ? 'true' : 'false'); });
      $('#chart', box).innerHTML = String(barChart(d.days, a.dataset.chart, a.textContent));
    };
  });
}

// 1.54.0: воронка продавцов — где теряются люди (lib/admin.js /api/admin/funnel). Шаги — по тем, кто зарегистрировался
// за период; первый шаг — новые посетители. Самый большой провал подсвечен, рядом — что с ним делать.
const FUNNEL_TIPS = {
  signups: 'Заходят, но не регистрируются — проверьте, понятно ли на главной, зачем регистрироваться и что это бесплатно.',
  sellers: 'Регистрируются, но не размещают — напомните, что размещение бесплатное и занимает пару минут.',
  approved: 'Объявления не проходят проверку — посмотрите частые причины отказа в «Журнале действий» и поправьте подсказки.',
  contacted: 'Покупатели не пишут — нужен поток покупателей: посты, реклама, понятные фото и цены в объявлениях.',
  sold: 'Пишут, но не продают — подскажите продавцам про торг, встречную цену и быстрые ответы.'
};
const FUNNEL_DAYS = [[7, '7 дней'], [30, '30 дней'], [90, '90 дней'], [0, 'Всё время']];
async function renderFunnel(el, days) {
  if (!el) return;
  let f;
  try { f = await api('GET', `/api/admin/funnel?days=${days}`); } catch (e) { el.innerHTML = String(html`<p class="muted">${e.message}</p>`); return; }
  const max = Math.max(1, ...f.steps.map((x) => x.n));
  const conv = f.steps.map((x, i) => (i && f.steps[i - 1].n ? Math.round((x.n / f.steps[i - 1].n) * 100) : null));
  let worst = -1;
  conv.forEach((c, i) => { if (c !== null && f.steps[i - 1].n >= 3 && (worst < 0 || c < conv[worst])) worst = i; });
  el.innerHTML = String(html`<div class="dash-chart-head"><h2 class="h2">Воронка продавцов</h2>
      <div class="seg" role="tablist">${FUNNEL_DAYS.map(([d, t]) => html`<a role="tab" href="#" data-fd="${d}" class="${d === f.days ? 'on' : ''}" aria-selected="${d === f.days ? 'true' : 'false'}">${t}</a>`)}</div></div>
    <ol class="fn">${f.steps.map((x, i) => html`<li class="fn-row ${i === worst ? 'worst' : ''}">
      <span class="fn-l">${x.label}</span>
      <span class="fn-bar"><i style="--w:${Math.max(x.n ? 2 : 0, (x.n / max) * 100).toFixed(1)}%"></i><b>${NF.format(x.n)}</b></span>
      <span class="fn-c">${conv[i] === null ? '' : html`${ic('right', 14, 2.4)}${conv[i]}%`}</span></li>`)}</ol>
    ${worst > 0 ? html`<div class="fn-tip">${ic('info', 18, 2)}<div><b>Больше всего теряем на шаге «${f.steps[worst].label}» — доходит ${conv[worst]}%.</b> ${FUNNEL_TIPS[f.steps[worst].key]}</div></div>` : ''}
    <p class="fn-note muted">Шаги считаются по тем, кто зарегистрировался ${f.days ? `за ${f.days} ${plural(f.days, 'день', 'дня', 'дней')}` : 'за всё время'} (без модераторов); посетители — браузеры, впервые открывшие сайт.${f.toFirst !== null ? ` От регистрации до первого объявления — обычно ${fmtDur(f.toFirst)}.` : ''}</p>`);
  $$('[data-fd]', el).forEach((a) => { a.onclick = (e) => { e.preventDefault(); renderFunnel(el, Number(a.dataset.fd)); }; });
}

// ---------- пользователи ----------
export const userBadges = (u) => html`${offBadge(u)}${u.isAdmin ? html`<span class="pf-badge">${ic('shield', 13, 2)} ${u.isOwner ? 'Владелец' : 'Модератор'}</span>` : ''}
  ${u.blocked ? html`<span class="pf-badge bad">${ic('lock', 13, 2)} Заблокирован</span>` : ''}
  ${u.reports ? html`<span class="pf-badge warn">${ic('flag', 13, 2)} Жалоб: ${u.reports}</span>` : ''}
  ${u.bizPending ? html`<span class="pf-badge warn">${ic('shield', 13, 2)} Заявка бизнеса</span>` : ''}${u.tmPending ? html`<span class="pf-badge warn">${verifiedSeal(13)} Заявка на бренд</span>` : ''}${u.shopPending ? html`<span class="pf-badge warn">${ic('store', 13, 2)} Витрина на проверке</span>` : ''}
  ${S.config.mail && !u.emailVerified ? html`<span class="pf-badge">Почта не подтверждена</span>` : ''}`;

// Страницы модерации из других файлов — для router.js, который подключает только этот.
export { viewAdminUser } from './admin-users.js';
export { viewDevice } from './admin-settings.js';
export { viewAdminListing } from './admin-content.js';
