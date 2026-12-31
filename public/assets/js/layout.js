// Каркас страницы: шапка, меню, подвал, оформление (светлое и тёмное), колокольчик уведомлений, cookie и Метрика.
import { $, $$, NATIVE, S, api, ava, darkNow, html, nativePost, when } from './core.js';
import { P, ic, logo } from './icons.js';
import { openModal, toast } from './ui.js';
import { go } from './router.js';
import { tileIc } from './cover.js';
import { openMenu } from './profile.js';
import { loadNews, paintNews } from './news.js';
import { openNews } from './greet.js';

// 1.48.0: оформление — как на устройстве, светлое или тёмное (выбор хранится на этом устройстве; до отрисовки его ставит theme.js).
export const THEMES = [['auto', 'auto', 'Как на устройстве', 'Само переключится вместе с телефоном или компьютером'], ['light', 'sun', 'Светлое', 'Всегда светлое'], ['dark', 'moon', 'Тёмное', 'Бережёт глаза вечером']];
export const themeGet = () => { try { const t = localStorage.getItem('theme'); return t === 'light' || t === 'dark' ? t : 'auto'; } catch { return 'auto'; } };
const themeMeta = () => { const m = $('meta[name="theme-color"]'); if (m) m.setAttribute('content', darkNow() ? '#0F121B' : '#FFFFFF'); };
export function themeSet(t) {
  try { if (t === 'auto') localStorage.removeItem('theme'); else localStorage.setItem('theme', t); } catch { /* закрытое хранилище — до перезагрузки */ }
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  themeMeta();
}
try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeMeta); } catch { /* старый браузер */ }

// ================= каркас: шапка, меню, подвал =================
// Шапка (1.23, вариант B): всё в одну строку — логотип, поиск с городом внутри, избранное, сообщения,
// уведомления, «Разместить», меню. На телефоне поиск — второй строкой на главной (см. viewHome).
export function renderHeader() {
  const path = location.pathname;
  const q = path === '/search' ? new URLSearchParams(location.search).get('q') || '' : '';
  $('#header').innerHTML = String(html`<div class="wrap header-in">
    ${logo()}
    <form class="search header-search" role="search" data-search>
      ${ic('search', 18)}
      <label class="sr" for="hq">Поиск по объявлениям</label>
      <input id="hq" name="q" type="search" placeholder="Поиск по объявлениям" value="${q}" autocomplete="off" enterkeyhint="search">
      <button type="button" class="hs-city" data-city-btn aria-label="Город: ${S.city || 'Вся Россия'}">${ic('pin', 15, 2)}<span>${S.city || 'Вся Россия'}</span></button>
      <button class="btn btn-accent btn-sm" type="submit">Найти</button>
    </form>
    <nav class="header-nav" aria-label="Основное">
      <a href="/favorites" class="icon-btn hd-ic hide-m" aria-label="Избранное" title="Избранное">${ic('heart', 22, 1.8)}</a>
      <a href="/messages" class="icon-btn hd-ic hide-m" aria-label="Сообщения" title="Сообщения">${ic('chat', 22, 1.8)}<span class="badge ${S.unread ? '' : 'hidden'}" data-unread>${S.unread}</span></a>
      ${S.user && !S.user.deactivatedAt ? html`<button type="button" class="icon-btn hd-ic bell-btn" data-bell aria-label="Уведомления" title="Уведомления" aria-haspopup="dialog">${ic('bell', 22, 1.8)}<span class="badge ${S.notices ? '' : 'hidden'}" data-notices>${S.notices || 0}</span></button>` : ''}
      <a href="/new" class="btn btn-dark btn-sm hide-m hd-new">${ic('plus', 17, 2.4)}Разместить</a>
      ${S.user ? '' : html`<a href="/login" class="nav-link hide-m">Войти</a>`}
      <button type="button" class="menu-btn menu-pill" data-menu aria-label="${S.user ? 'Меню профиля' : 'Меню'}" aria-haspopup="dialog">${ic('menu', 18, 2)}${S.user ? ava(S.user, 'mp-ava') : html`<span class="mp-ava mp-guest">${ic('user', 17, 1.9)}</span>`}</button>
    </nav>
  </div>`);
  $('[data-menu]', $('#header')).onclick = openMenu;
  const bell = $('[data-bell]', $('#header'));
  if (bell) bell.onclick = openNotices;
}

// ================= уведомления (1.22) =================
// Колокольчик: решения модерации, оплата, продвижение, снижение цен. Панель справа, по дням.
// 1.56.0: в приложении — число на значке: непрочитанные сообщения и уведомления.
// 1.104.0: + S.badgeMore (у модератора «Ждут решения») — то же число, что сервер кладёт в push.
const appBadge = () => { if (NATIVE) nativePost({ type: 'badge', count: (S.unread || 0) + (S.notices || 0) + (S.badgeMore || 0) }); };
export function setNotices(n) {
  S.notices = n || 0;
  appBadge();
  $$('[data-notices]').forEach((el) => { el.textContent = S.notices > 99 ? '99+' : S.notices; el.classList.toggle('hidden', !S.notices); });
}
// Карточка уведомления: фото объявления с цветным значком или цветная плитка по смыслу события (как в приложении, NoticesView).
// Цвет: отказ — красный, цена — коралловый, опубликовано — зелёный, сроки — жёлтый, продвижение — фиолетовый, остальное — синий.
const NOTICE_TONE = { tag: 'red', down: 'red', clock: 'yellow', megaphone: 'purple', bolt: 'purple', store: 'yellow' };
const noticeTone = (n) => (n.tone === 'bad' ? 'red' : NOTICE_TONE[n.icon] || (n.tone === 'ok' ? 'green' : 'blue'));
const noticeCard = (n) => {
  const icon = P[n.icon] ? n.icon : 'bell'; const tone = noticeTone(n);
  const lid = n.kind === 'price' && /^\/l\/(\d+)/.exec(n.url || '');
  return html`<div class="nt-card${n.read ? '' : ' new'}"><a class="nt-it" href="${n.url || '#'}">
      ${n.photo ? html`<span class="nt-ph"><img src="${n.photo}" alt="" loading="lazy"><i class="nt-badge t-${tone}">${ic(icon, 11, 2.6)}</i></span>` : tileIc(icon, tone, 19)}
      <span class="nt-t"><b>${n.title}</b>${n.body ? html`<span>${n.body}</span>` : ''}<small>${when(n.at)}</small></span>${n.url && !lid ? ic('right', 16, 2.4) : ''}</a>
    ${lid ? html`<div class="nt-act"><button type="button" class="btn btn-accent" data-nt-write="${Number(lid[1])}">Написать продавцу</button><a class="btn btn-soft" href="${n.url}">Открыть</a></div>` : ''}</div>`;
};
// 1.112.0: две капсулы — «Мои» (уведомления) и «Торгана» (новости, lib/news.js); на «Торгане» точка, пока есть непрочитанное.
export async function openNotices() {
  openModal(String(html`<div class="nt-top"><h2>Уведомления</h2><button type="button" class="icon-btn" data-x aria-label="Закрыть">${ic('close', 20, 2)}</button></div>
    <div class="nt-caps" role="tablist" aria-label="Что показать"><button type="button" role="tab" class="on" aria-selected="true" data-nt="mine">Мои<i class="nt-n" hidden></i></button><button type="button" role="tab" aria-selected="false" data-nt="news">Торгана<i class="nt-dot" hidden></i></button></div>
    <div class="nt-body" id="nt-body"><div class="loader"></div></div><div class="nt-body" id="nw-body" hidden><div class="loader"></div></div>`), async (m, close) => {
    m.classList.add('drawer', 'nt-drawer'); m.parentElement.classList.add('drawer-back'); m.setAttribute('aria-label', 'Уведомления');
    $('[data-x]', m).onclick = close;
    const newsP = loadNews();
    m.addEventListener('click', async (e) => {
      const a = e.target.closest('a[href]'); if (!a) return;
      const id = Number((/^\/notices\?news=(\d+)/.exec(a.getAttribute('href')) || [])[1]);
      if (!id) { close(); return; }
      e.preventDefault(); e.stopPropagation(); // 1.158.1: поздравление из колокольчика открывается окном
      const n = (await newsP).items.find((x) => x.id === id); if (n) { close(); openNews(n); }
    }); const waits = S.notices;
    let newsPainted = false;
    const show = async (k) => {
      $$('[data-nt]', m).forEach((b) => { const on = b.dataset.nt === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      $('#nt-body', m).hidden = k !== 'mine'; $('#nw-body', m).hidden = k !== 'news';
      if (k === 'news' && !newsPainted) { newsPainted = true; paintNews($('#nw-body', m), await newsP); $('.nt-dot', m).hidden = true; }
    };
    $$('[data-nt]', m).forEach((b) => { b.onclick = () => show(b.dataset.nt); });
    newsP.then((nd) => { if (nd.fresh && !newsPainted) $('.nt-dot', m).hidden = false; });
    let d;
    try { d = await api('GET', '/api/notices'); } catch (e) { $('#nt-body', m).innerHTML = String(html`<p class="muted">${e.message}</p>`); return; }
    if (waits && !d.unread) newsP.then((nd) => { if (nd.fresh) show('news'); }); // 1.158.0: цифру дала новость — сразу её и открываем
    if (d.unread) { const n = $('.nt-n', m); n.textContent = d.unread; n.hidden = false; }
    // Карточками, как в приложении: новые — первыми, ниже «Прочитанные»; у «подешевело» — сразу «Написать продавцу».
    const fresh = d.items.filter((n) => !n.read); const seen = d.items.filter((n) => n.read);
    $('#nt-body', m).innerHTML = String(d.items.length ? html`${fresh.map(noticeCard)}${fresh.length && seen.length ? html`<div class="nt-day">Прочитанные</div>` : ''}${seen.map(noticeCard)}`
      : html`<div class="nt-empty"><span class="nt-empty-ic">${ic('bell', 30, 1.6)}</span><b>Здесь будут уведомления</b><p>Напишем, когда объявление опубликуют или подешевеет товар из избранного.</p></div>`);
    $$('[data-nt-write]', m).forEach((b) => { b.onclick = async () => {
      b.disabled = true;
      try { const { id } = await api('POST', '/api/conversations', { listingId: Number(b.dataset.ntWrite) }); close(); go(`/messages/${id}`); } catch (e) { toast(e.message, true); b.disabled = false; }
    }; });
    if (d.unread) { api('POST', '/api/notices/read', {}).then((r) => setNotices(r.unread)).catch(() => {}); }
  });
}

// 1.83.0: нижнее меню с шариком и вырезом — navbar.js.
export { renderBottomNav } from './navbar.js';

export function setUnread(n) {
  S.unread = n;
  appBadge();
  $$('[data-unread]').forEach((el) => { el.textContent = n; el.classList.toggle('hidden', !n); });
}
// Новое у продавцов, на которых подписан, — значок у пункта «Подписки».
export function setFresh(f) {
  S.fresh = f || { price: 0, follow: 0 };
  $$('[data-fresh-follow]').forEach((el) => { el.textContent = S.fresh.follow || 0; el.classList.toggle('hidden', !S.fresh.follow); });
}

// ================= cookie и Яндекс.Метрика =================
// Метрика загружается, только если модератор указал номер счётчика и человек нажал «Хорошо» в плашке cookie.
// Без счётчика плашки нет: сайт использует только необходимые cookie (вход, защита).
const COOKIE_KEY = 'tg_cookie';
const cookieChoice = () => { try { return localStorage.getItem(COOKIE_KEY) || ''; } catch { return 'necessary'; } };
let ymOn = false;
// 1.111.0 (аудит): ключи из писем (сброс пароля, отписка, коды) в адресе не уходят в счётчик
const SECRET_Q = /^(token|t|code|key|unsub|state|nonce)$/i;
const safeUrl = (href) => { try { const u = new URL(href, location.origin); [...u.searchParams.keys()].forEach((k) => { if (SECRET_Q.test(k)) u.searchParams.delete(k); }); return u.href; } catch { return location.origin; } };
let ymPrev = safeUrl(document.referrer || location.origin);
export function metrikaStart() {
  const id = Number(S.config.metrika);
  if (!id || ymOn || cookieChoice() !== 'all') return;
  ymOn = true;
  window.ym = window.ym || function ym() { (window.ym.a = window.ym.a || []).push(arguments); };
  window.ym.l = Date.now();
  const sc = document.createElement('script');
  sc.async = true; sc.src = 'https://mc.yandex.ru/metrika/tag.js';
  document.head.appendChild(sc);
  window.ym(id, 'init', { defer: true, clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: false, url: safeUrl(location.href), referrer: ymPrev });
}
// Цель Метрики (1.74.2): signup — регистрация по почте, listing_published — новое объявление отправлено.
// Цели заведены в счётчике (Метрика → Цели → «Целевое событие»); без согласия на cookie ничего не уходит.
export function metrikaGoal(name) {
  if (ymOn) window.ym(Number(S.config.metrika), 'reachGoal', name);
}
// Просмотр страницы — после каждого перехода внутри сайта.
export function metrikaHit() {
  if (!ymOn) return;
  window.ym(Number(S.config.metrika), 'hit', safeUrl(location.href), { title: document.title, referer: ymPrev });
  ymPrev = safeUrl(location.href);
}
export function cookieBar(force = false) {
  if (!Number(S.config.metrika) || (cookieChoice() && !force) || $('.cookie-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'cookie-bar';
  bar.setAttribute('role', 'dialog');
  bar.setAttribute('aria-label', 'Cookie');
  bar.innerHTML = String(html`<div class="cb-ic">${ic('shield', 20, 2)}</div>
    <p><b>Мы используем cookie.</b> Необходимые — для входа и защиты сайта. Статистические — Яндекс.Метрика: смотрим, что удобно, а что нет, без рекламы и без записи экрана. <a href="/page/privacy#cookie">Подробнее</a></p>
    <div class="cb-act"><button type="button" class="btn btn-soft btn-sm" data-c="necessary">Только необходимые</button><button type="button" class="btn btn-dark btn-sm" data-c="all">Хорошо</button></div>`);
  document.body.appendChild(bar);
  requestAnimationFrame(() => bar.classList.add('show'));
  $$('[data-c]', bar).forEach((b) => {
    b.onclick = () => {
      try { localStorage.setItem(COOKIE_KEY, b.dataset.c); } catch { /* приватный режим */ }
      bar.remove();
      if (b.dataset.c === 'all') { metrikaStart(); metrikaHit(); } else if (ymOn) location.reload(); // отказались — выключаем Метрику
    };
  });
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-cookie-settings]')) { e.preventDefault(); cookieBar(true); } });

// Разделы аккаунта и «Выйти» — одно меню для левой колонки профиля (на компьютере) и для панели ≡ (full).
// В панели вместо пункта «Настройки» — все группы настроек, публичный профиль и помощь.
