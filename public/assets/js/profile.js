// Профиль: карточка, меню, «Мои объявления», своя репутация, статистика, бизнес и товарный знак.
import { $, $$, NATIVE, NF, PAY, S, api, app, ava, dateLong, esc, html, nativePost, plural, price, raw, when } from './core.js';
import { pageCover, tileIc } from './cover.js';
import { MARK, MARK_VB, P, ic, logo, svg } from './icons.js';
import { confirmModal, openModal, toast } from './ui.js';
import { resizeImage } from './photos.js';
import { renderHeader, setUnread } from './layout.js';
import { go, requireAuth, setTitle } from './router.js';
import { renderFollowing } from './search.js';
import { verifyModal } from './auth.js';
import { paintMyDeals, repCard, repHowLink, repLine, repTasks, repWhy } from './reputation.js';
import { nameSeal, planBadge, trustBadges, verifiedSeal } from './badges.js';
import { viewSettings } from './settings.js';
import { renderBusinessHub } from './business.js';
import { openNotices } from './layout.js';
import { refreshMe } from './main.js';
import { renderMyListings } from './mylist.js';
import { airHero, bindTools, dayMonth, infoCard, navTiles, planPill, toolsBlock, whiteBtn } from './air.js';

const canPinNow = () => !!(S.user && S.user.shop && (S.user.shop.official || S.user.shop.plan === 'pro'));

// ================= профиль =================
export const MY_STATUS = { active: 'Активные', scheduled: 'Запланированы', pending: 'На проверке', rejected: 'На исправлении', sold: 'Проданные', archived: 'Сняты' };
export const MY_TAG = { active: ['ok', 'Опубликовано'], scheduled: ['wait', 'Запланировано'], pending: ['wait', 'На проверке'], rejected: ['bad', 'Нужно исправить'], sold: ['dark', 'Продано'], archived: ['off', 'Снято'] };
export const isExpired = (i) => i.status === 'archived' && i.expiresAt && i.expiresAt <= Date.now(); // прошло 30 дней
export const atTime = (ts) => new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });

// Насколько заполнен профиль: имя есть всегда, дальше фото и (если есть почта) подтверждённый email.
// 1.49.0: с тарифом — и витрина. Каждый пункт — [готово, что, действие, ключ]; ключ ведёт туда, где это заполнить.
function profileTodo(u) {
  const sh = u.shop; // витрина — при тарифе или у официального аккаунта
  const todo = [
    [!!u.avatar, 'Фото профиля', 'Добавить', 'avatar'],
    ...(S.config.mail ? [[u.emailVerified, 'Почта', 'Подтвердить', 'verify']] : []),
    ...(sh ? [[!!sh.cover, 'Обложка витрины', 'Загрузить', 'cover'], [!!sh.about, 'Описание магазина', 'Написать', 'about'], [!!sh.hours, 'Часы работы', 'Указать', 'hours'],
      [!!sh.address, 'Адрес', 'Указать', 'addr'], [!!sh.delivery, 'Доставка', 'Указать', 'delivery'], [!!sh.site, 'Сайт', 'Указать', 'site']] : [])
  ];
  return { todo: todo.filter((t) => !t[0]), pct: Math.round(((todo.filter((t) => t[0]).length + 1) / (todo.length + 1)) * 100) };
}
// Своя карточка слева в профиле и настройках: фото с камерой, имя, отметка проверки, цифры, что ещё заполнить.
// 1.49.0: имя и галочка бренда — в одну строку, из отметок — только проверка ИП/компании и телефона;
// у магазина — своя обложка и две плитки: «Статистика» и «Настройка витрины».
export function idCard(u, stats = []) {
  const { todo, pct } = profileTodo(u);
  const sh = u.shop; // витрина — при тарифе или у официального аккаунта
  // 1.50.1: на обложке плашек нет — тариф (или «Официальный аккаунт» вместо «Владелец») стоит первой плашкой; это не ссылка.
  const badges = html`${planBadge(sh, u.plan, true)}${trustBadges(u.badges && { ...u.badges, shop: false, tm: null })}${u.isAdmin && !(sh && sh.official) ? html`<span class="pf-badge">${ic('shield', 13, 2)} ${u.isOwner ? 'Владелец' : 'Модератор'}</span>` : ''}`;
  return html`<div class="pf-card ${sh ? `shop ${sh.plan}` : ''}">
    ${sh ? html`<a class="pf-cover ${sh.cover ? 'has' : ''}" href="/profile/business/shop" aria-label="Обложка витрины"${sh.cover ? raw(` style="--cv:url('${esc(sh.cover)}')"`) : ''}></a>` : ''}
    <div class="pf-who">
      <div class="pf-ava">${ava(u, 'lg')}<button class="pf-cam" type="button" data-ava-pick aria-label="${u.avatar ? 'Сменить фото профиля' : 'Добавить фото профиля'}">${ic('camera', 15, 2)}</button></div>
      <div class="pf-who-txt">
        <div class="pf-name">${nameSeal(u.name, u.badges)}</div>
        ${u.rep && !(sh && sh.official) ? repLine(u.rep, '/profile/reputation', { shop: !!sh, first: u.badges && u.badges.first, kind: 'me' }) : ''}
      </div>
      <a class="icon-btn pf-gear" href="/profile/settings" aria-label="Настройки">${ic('gear', 20)}</a>
      <span class="pf-mtools">${html`<button type="button" class="icon-btn" data-bell-p aria-label="Уведомления">${ic('bell', 21, 1.8)}<span class="badge ${S.notices ? '' : 'hidden'}" data-notices>${S.notices || 0}</span></button><button type="button" class="icon-btn" data-menu-p aria-label="Меню">${ic('menu', 21, 2)}</button>`}</span>
    </div>
    ${String(badges).trim() ? html`<div class="pf-badges">${badges}</div>` : ''}
    ${sh && sh.about ? html`<div class="pf-about"><p data-about>${sh.about}</p><div class="pf-about-acts"><button type="button" class="pf-about-more" data-about-more hidden>Ещё</button><a href="/profile/business/shop#sh-about">${ic('edit', 14, 2.2)}Изменить</a></div></div>` : ''}
    ${sh ? '' : PAY ? html`<a class="pf-lockcov" href="/business">${ic('lock', 16, 2.2)}<span>Обложка и витрина — с тарифом «Магазин»</span><b>Открыть</b></a>`
    : html`<div class="pf-lockcov">${ic('lock', 16, 2.2)}<span>Обложка и витрина — с тарифом «Магазин»</span></div>`}
    ${stats.length ? html`<div class="pf-nums">${stats.map(([n, k, href]) => html`<a class="pf-num" href="${href}"><b>${NF.format(n)}</b><span>${k}</span></a>`)}</div>` : ''}
    ${sh ? html`<div class="pf-tools">
      <a class="pft" href="/profile/business/stats"><span class="pft-ic">${ic('chart', 19, 2.2)}</span><b>Статистика</b><small>Показы и переходы</small><span class="pft-go">${ic('right', 16, 2.4)}</span></a>
      <a class="pft" href="/profile/business/shop"><span class="pft-ic">${ic('store', 19, 2.2)}</span><b>Настройка витрины</b><small>Обложка и описание</small><span class="pft-go">${ic('right', 16, 2.4)}</span></a>
    </div>` : ''}
    ${pct < 100 ? html`<div class="pf-progress ${todoClosed() ? 'closed' : ''}">
      <button type="button" class="pf-progress-head" data-todo-toggle aria-expanded="${todoClosed() ? 'false' : 'true'}" aria-label="${todoClosed() ? 'Показать, что ещё заполнить' : 'Скрыть список'}"><span>Профиль заполнен</span><b>${pct}%</b>${ic('down', 16, 2.4)}</button>
      <div class="pf-bar"><i style="width:${pct}%"></i></div>
      <div class="pf-todo">${todo.map((t) => html`<button type="button" class="pf-todo-row" data-todo="${t[3]}"><i aria-hidden="true"></i><span>${t[1]}</span><b>${t[2]}</b></button>`)}</div>
    </div>` : ''}
  </div>`;
}
// 1.50.3: список «Что ещё заполнить» можно свернуть — нажатием на «Профиль заполнен»; запоминается на устройстве.
const TODO_KEY = 'tg-todo-closed';
const todoClosed = () => { try { return localStorage.getItem(TODO_KEY) === '1'; } catch { return false; } };
// «Что ещё заполнить»: фото — сразу выбор файла, город — настройки, почта — письмо с кодом, витрина — нужное поле.
export function bindIdCard(again) {
  $('[data-ava-pick]').onclick = () => pickAvatar(again);
  // 9.12: на телефоне шапки нет — колокольчик и меню ≡ в карточке профиля, как в приложении
  { const b = $('[data-bell-p]'); if (b) b.onclick = openNotices; const m = $('[data-menu-p]'); if (m) m.onclick = openMenu; }
  { const sh = $('[data-share-me]'); if (sh) sh.onclick = async () => { // как «Поделиться» в приложении: ссылка на свою страницу продавца
    const url = `${location.origin}/u/${S.user.id}`;
    try { if (navigator.share) await navigator.share({ title: S.user.name, url }); else { await navigator.clipboard.writeText(url); toast('Ссылка скопирована'); } } catch { /* отменили */ }
  }; }
  // 1.50.4: своё описание магазина — первые строки и «Ещё», если текст длиннее.
  const ab = $('[data-about]'); const more = $('[data-about-more]');
  if (ab && more) {
    more.hidden = ab.scrollHeight <= ab.clientHeight + 1;
    more.onclick = () => { const open = ab.classList.toggle('open'); more.textContent = open ? 'Свернуть' : 'Ещё'; };
  }
  const tg = $('[data-todo-toggle]');
  if (tg) tg.onclick = () => {
    const closed = tg.parentElement.classList.toggle('closed');
    tg.setAttribute('aria-expanded', closed ? 'false' : 'true');
    tg.setAttribute('aria-label', closed ? 'Показать, что ещё заполнить' : 'Скрыть список');
    try { localStorage.setItem(TODO_KEY, closed ? '1' : '0'); } catch { /* без памяти — просто на этой странице */ }
  };
  $$('[data-todo]').forEach((b) => {
    b.onclick = () => {
      const t = b.dataset.todo;
      if (t === 'avatar') pickAvatar(again);
      else if (t === 'verify') verifyModal(again);
      else go(`/profile/business/shop#sh-${t}`);
    };
  });
}
// Какая плитка разделов подсвечена (navTiles в air.js).
function navKey() {
  const p = location.pathname;
  if (p === '/profile' || p.startsWith('/profile/listings') || p.startsWith('/profile/stats')) return 'listings';
  if (p.startsWith('/profile/reputation')) return 'rep';
  if (p.startsWith('/profile/')) return p.split('/')[2];
  return p;
}
// Пункт меню со значком — один для меню профиля, панели ≡ и меню модерации.
export const navLink = (href, icon, label, on, right = '', key = '') => html`<a href="${href}" class="${on ? 'on' : ''}"${on ? raw(' aria-current="page"') : ''}${key ? raw(` data-k="${key}"`) : ''}>${ic(icon, 20)}<span class="lbl">${label}</span>${right}</a>`;
// Панель ≡ справа — вариант A «Плитки» (выбор владельца 27.11, как в приложении): вы, модерация (модераторам),
// шесть плиток — подписки, уведомления, бизнес, профиль, оформление, чёрный список; помощь; «Выйти».
// Без повторов: «Мои объявления» и «Репутация» — в профиле, сообщения и избранное — в шапке и в нижнем меню.
const MENU_TILES = [['/profile/following', 'users', 'purple', 'Подписки', 'Продавцы и новинки'], ['/profile/settings#sn', 'bell', 'red', 'Уведомления', 'Push и письма'],
  ['/profile/business', 'store', 'yellow', 'Для бизнеса', 'Витрина, статистика'], ['/profile/settings#sf', 'user', 'blue', 'Профиль', 'Фото, имя, вход'],
  ['/profile/settings#s-look', 'moon', 'purple', 'Оформление', 'Светлое, тёмное, авто'], ['/profile/settings#s-block', 'ban', 'gray', 'Чёрный список', 'Кому нельзя писать']];
export function openMenu() {
  const u = S.user;
  const tiles = MENU_TILES.filter(([href]) => PAY || href !== '/profile/business');
  const fresh = S.fresh && S.fresh.follow;
  openModal(String(html`<div class="menu-top">
      ${u ? html`<a class="menu-me" href="/profile">${ava(u, 'lg')}<span class="menu-me-txt"><b>${u.name}</b><small>Мой профиль</small></span>${ic('right', 18, 2)}</a>` : html`<span class="menu-logo">${logo()}</span>`}
      <button type="button" class="icon-btn" data-x aria-label="Закрыть меню">${ic('close', 20, 2)}</button>
    </div>
    ${u ? '' : html`<section class="menu-login"><span class="menu-login-mark"><svg viewBox="${MARK_VB}" width="36" height="42" aria-hidden="true">${raw(MARK)}</svg></span><h2>Найдётся всё — и все</h2>
      <p>Войдите, чтобы писать продавцам, сохранять избранное и размещать объявления</p>
      <a class="btn btn-accent btn-lg btn-block" href="/login">Войти</a><a class="btn btn-line btn-lg btn-block" href="/register">Создать аккаунт</a></section>`}
    ${u && u.isAdmin ? html`<a class="menu-mod" href="/admin"><span class="menu-mod-ic">${ic('shield', 20, 2)}</span><span class="menu-me-txt"><b>Модерация</b><small data-mod-sub>Загружаем…</small></span><em data-mod-n hidden></em></a>` : ''}
    ${u ? html`<nav class="menu-tiles" aria-label="Разделы">${tiles.map(([href, icon, tone, t, sub]) => html`<a class="menu-tile" href="${href}">${tileIc(icon, tone, 18)}<b>${t}</b><small>${href === '/profile/following' && fresh ? `${fresh} ${plural(fresh, 'новое', 'новых', 'новых')}` : sub}</small></a>`)}</nav>` : html`<span class="menu-cap">Начать</span><nav class="menu-tiles g2"><a class="menu-tile" href="/new">${tileIc('plus', 'blue', 18)}<b>Разместить</b><small>Бесплатно</small></a><a class="menu-tile" href="/page/search">${tileIc('search', 'red', 18)}<b>Как искать</b><small>Советы</small></a></nav>`}
    ${u ? '' : html`<span class="menu-cap">Помощь</span>`}
    <div class="menu-help">${[['/messages/support', 'headset', 'blue', 'Поддержка', 'Отвечают люди, а не боты'], ['/page/help', 'shield', 'green', 'Помощь и безопасность', 'Как не попасться мошенникам'], ['/page/rules', 'doc', 'gray', 'Правила и документы', 'Условия, конфиденциальность']].map(([href, icon, tone, t, sub]) => html`<a href="${href}">${tileIc(icon, tone, 16)}<span class="menu-me-txt"><b>${t}</b><small>${sub}</small></span>${ic('right', 16, 2)}</a>`)}</div>
    ${u ? html`<button type="button" class="btn btn-line menu-out" data-logout>${ic('logout', 18, 2)}Выйти</button>` : ''}`), (m, close) => {
    m.classList.add('drawer'); m.parentElement.classList.add('drawer-back'); m.setAttribute('aria-label', 'Меню');
    if (!u) { m.classList.add('guest'); m.parentElement.classList.add('guest-back'); } // 1.100.0: гостю на компьютере — выпадает под шапкой
    $('[data-x]', m).onclick = close;
    m.addEventListener('click', (e) => { if (e.target.closest('a[href], [data-logout]')) close(); });
    // Модераторам — что ждёт решения (те же счётчики, что на пульте модерации).
    if (u && u.isAdmin) api('GET', '/api/admin/stats').then((st) => {
      const total = st.inbox || 0;
      const sub = $('[data-mod-sub]', m); if (sub) sub.textContent = total ? `${total} ${plural(total, 'ждёт', 'ждут', 'ждут')} решения` : 'Всё разобрано';
      const n = $('[data-mod-n]', m); if (n && total) { n.textContent = total; n.hidden = false; }
    }).catch(() => {});
  });
}

async function logout() {
  await api('POST', '/api/auth/logout').catch(() => {});
  S.user = null; setUnread(0);
  toast('Вы вышли из аккаунта');
  go('/', true);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-logout]')) logout(); });

// Загрузка фото профиля: квадрат 512×512 → /api/uploads → PATCH /api/me.
export function pickAvatar(done) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
  inp.onchange = async () => {
    const file = inp.files[0];
    if (!file) return;
    toast('Загружаем фото…');
    try {
      const up = await api('POST', '/api/uploads', await resizeImage(file, 512, true));
      const r = await api('PATCH', '/api/me', { avatar: up.file });
      S.user = r.user; renderHeader(); toast('Фото профиля обновлено'); done();
    } catch (e) { toast(e.message, true); }
  };
  inp.click();
}
export async function removeAvatar(done) {
  if (!(await confirmModal('Убрать фото профиля?', 'Вместо фото будет первая буква имени.', 'Убрать', true))) return;
  try { const r = await api('PATCH', '/api/me', { avatar: '' }); S.user = r.user; renderHeader(); toast('Фото убрано'); done(); } catch (e) { toast(e.message, true); }
}

export async function shareLink(url, title) {
  if (NATIVE && nativePost({ type: 'share', url, text: title })) return; // системное «Поделиться» iPhone
  if (navigator.share) { try { await navigator.share({ title, url }); return; } catch { /* отмена */ } }
  try { await navigator.clipboard.writeText(url); toast('Ссылка скопирована'); } catch { toast(url); }
}

// /profile (= /profile/listings) — карточка и «Мои объявления»; на компьютере слева ещё меню разделов.
// Репутация, настройки, статистика — разделы; на телефоне без карточки, со ссылкой «Профиль». Всё меню — в ≡.
export async function viewProfile(section, q) {
  if (!requireAuth()) return;
  if (!section && q.get('tab') === 'settings') { go(`/profile/settings${location.hash}`, true); return; }
  if (section === 'settings') { viewSettings(); return; }
  if (section === 'reviews') { go('/profile/reputation', true); return; } // 1.47.2: отзывов нет, старые ссылки — на репутацию
  const hub = !section || section === 'listings';
  const statId = section && section.startsWith('stats/') ? section.slice(6) : null;
  const bizSub = section && section.startsWith('business') ? section.split('/')[1] || '' : null;
  const sec = statId ? 'stats' : bizSub !== null ? 'business' : section || 'listings';
  // значок и цвет обложки раздела — как в приложении (BizSection.tone)
  const BIZ_COVER = { '': ['store', 'yellow'], shop: ['store', 'blue'], stats: ['chart', 'purple'], staff: ['users', 'green'], replies: ['bolt', 'teal'] };
  const BIZ_TITLE = { '': 'Для бизнеса', shop: 'Настройка витрины', stats: 'Статистика магазина', staff: 'Сотрудники', replies: 'Быстрые ответы' };
  setTitle(sec === 'business' ? BIZ_TITLE[bizSub] : { stats: 'Статистика', reputation: 'Репутация', following: 'Подписки' }[sec] || 'Профиль');
  const u = S.user;
  const { items } = await api('GET', '/api/my/listings');
  const count = (st) => items.filter((i) => i.status === st).length;
  const fix = items.filter((i) => i.status === 'rejected' && !i.rejectFinal); // отклонённое насовсем исправить нельзя
  const attention = fix.length ? html`<div class="pf-attn">
      <span class="pf-attn-ic">${ic('warn', 20, 2)}</span>
      <div class="pf-attn-txt"><strong>${fix.length === 1 ? '1 объявление нужно исправить' : `${fix.length} ${plural(fix.length, 'объявление', 'объявления', 'объявлений')} нужно исправить`}</strong>
        <span>«${fix[0].title}» — ${fix[0].rejectReason || 'причина не указана'}</span></div>
      <a class="btn btn-dark btn-sm" href="/edit/${fix[0].id}">Исправить</a>
    </div>` : '';
  const days = ['7', '30', '0'].includes(q.get('days')) ? q.get('days') : '30';
  const bizDays = ['7', '30', '90'].includes(q.get('days')) ? q.get('days') : '30';
  // 27.11: шапка раздела — общая обложка (cover.js); «‹» ведёт на уровень выше, вкладки периода — под заголовком.
  const seg = (opts, cur, href) => html`<div class="seg" role="tablist">${opts.map(([v, t]) => html`<a role="tab" aria-selected="${v === cur ? 'true' : 'false'}" class="${v === cur ? 'on' : ''}" href="${href(v)}">${t}</a>`)}</div>`;
  const nActive = count('active');
  const head = sec === 'business'
    ? pageCover({ title: BIZ_TITLE[bizSub], back: bizSub ? '/profile/business' : '/profile', icon: (BIZ_COVER[bizSub] || BIZ_COVER.shop)[0], tone: (BIZ_COVER[bizSub] || BIZ_COVER.shop)[1],
      below: bizSub === 'stats' ? seg([['7', '7 дней'], ['30', '30 дней'], ['90', '90 дней']], bizDays, (v) => `/profile/business/stats?days=${v}`) : '',
      side: bizSub === '' ? html`<a class="btn btn-soft" href="/business">${ic('tag', 18, 2)}<span>Тарифы и цены</span></a>` : '' })
    : sec === 'stats'
    ? pageCover({ title: 'Статистика', back: '/profile', icon: 'chart', tone: 'teal', below: seg([['7', '7 дней'], ['30', '30 дней'], ['0', 'Всё время']], days, (v) => `/profile/stats/${statId}?days=${v}`) })
    : sec === 'following'
    ? pageCover({ title: 'Подписки', back: '/profile', icon: 'users', tone: 'purple' })
    : sec === 'reputation'
    ? pageCover({ title: 'Репутация', back: '/profile', icon: 'handshake', tone: 'yellow' })
    : '';
  const sh = u.shop;
  const nSold = count('sold');
  const followers = u.followers || 0;
  // 1.100.0 «Воздух»: «Мои объявления» — шапка с обложкой, слева карточка с цифрами и уровнем и плитки разделов,
  // справа инструменты тарифа и объявления. Разделы (репутация, статистика, бизнес…) — своя шапка, слева те же плитки.
  app.innerHTML = String(hub ? html`<div class="wrap air air-me">
    ${airHero({ u, sh, name: sh ? sh.name : u.name, chips: planPill(sh), lock: !sh && PAY && !NATIVE, cam: true,
    corner: html`<button type="button" class="air-circ" data-bell-p aria-label="Уведомления">${ic('bell', 19, 1.9)}<span class="badge ${S.notices ? '' : 'hidden'}" data-notices>${S.notices || 0}</span></button><button type="button" class="air-circ" data-menu-p aria-label="Меню">${ic('menu', 19, 2)}</button>`,
    actions: html`${whiteBtn('share', 'Поделиться', '', 'data-share-me')}${whiteBtn('edit', sh ? 'Изменить витрину' : 'Изменить профиль', sh ? '/profile/business/shop' : '/profile/settings')}` })}
    <div class="air-cols">
      <aside class="air-side">
        ${infoCard({ sh, rep: sh && sh.official ? null : u.rep, repHref: '/profile/reputation',
    nums: [[nActive, plural(nActive, 'активное', 'активных', 'активных'), '/profile?status=active'], [nSold, 'продано', '/profile?status=sold'], [followers, plural(followers, 'подписчик', 'подписчика', 'подписчиков')]],
    tail: u.plan ? html`Тариф «${u.plan.name}» ${u.plan.trial ? 'бесплатно ' : ''}до ${dayMonth(u.plan.until)}${PAY && !NATIVE ? html` · <a href="/business">Продлить</a>` : ''}` : '' })}
        ${navTiles('listings')}
      </aside>
      <section class="air-main">
        ${toolsBlock(u.plan)}
        ${attention}
        <div class="air-mhead"><h2>Мои объявления</h2>${sh && canPinNow() ? html`<span class="air-pins">${tileIc('pushpin', 'green', 12)}Закреплено ${(sh.pins || []).length} из 3</span>` : ''}<a class="air-pill tint" href="/new">${ic('plus', 17, 2.4)}Разместить</a></div>
        <div id="box"></div>
      </section>
    </div>
  </div>` : html`<div class="wrap pf2 is-section">
    <aside class="pf-side">${navTiles(navKey())}</aside>
    <section class="pf-main">
      ${head}
      <div id="box"></div>
    </section>
  </div>`);
  const again = () => viewProfile(section, q);
  if (hub) { bindIdCard(again); bindTools(); }
  if (sec === 'stats') return renderStats(statId, days);
  if (sec === 'business') return renderBusinessHub(bizSub, bizDays, again);
  if (sec === 'reputation') return renderMyRep(again);
  if (sec === 'following') return renderFollowing(again);
  return renderMyListings(items, q.get('status') || 'active', again);
}

// 1.46.0: своя репутация — как её видят другие, жалобы на меня (можно объясниться) и мои жалобы.
const ISSUE_ST = { open: ['wait', 'У модератора'], confirmed: ['bad', 'Подтверждена'], dismissed: ['ok', 'Не подтвердилась'] };
async function renderMyRep(reload) {
  const d = await api('GET', '/api/my/reputation');
  const row = (x, mine) => html`<div class="rep-issue"><span class="ml-tag ${ISSUE_ST[x.status][0]}"><i></i>${ISSUE_ST[x.status][1]}</span>
    <b>${mine ? 'Вы пожаловались' : 'На вас пожаловались'}: ${x.reason}</b><small>«${x.title}» · ${when(x.at)}${x.note ? ` · ${x.note}` : ''}</small>
    ${x.reply ? html`<small>Ваше объяснение: ${x.reply}</small>` : ''}
    ${x.canReply ? html`<button type="button" class="btn btn-soft btn-sm" data-issue-reply="${x.id}">Объяснить модератору</button>` : ''}</div>`;
  const reset = d.reset ? html`<section class="rep-reset" role="status"><div class="rr-head"><span class="rr-ic">${ic('warn', 22, 2.2)}</span><span><b>Уровень сброшен до «Новичка»</b><small>до ${dateLong(d.reset.until)}</small></span></div>
    <p>${d.reset.note}${d.reset.dropped ? ` Модератор не засчитал ${d.reset.dropped} ${plural(d.reset.dropped, 'сделку', 'сделки', 'сделок')}, а уровень полгода не растёт.` : ' Уровень полгода не растёт.'}</p>
    <p class="rr-only">${ic('eye', 16, 2)}Видите только вы — покупатели видят просто «Новичок»</p>
    <div class="rr-acts"><a class="btn btn-soft" href="#my-deals">Какие сделки</a><a class="btn btn-soft" href="/messages/support">Не согласен</a></div></section>` : '';
  $('#box').innerHTML = String(html`<div class="rep-page">
    ${reset}${repCard(d.rep)}${d.reset ? '' : repTasks(d.next)}${repWhy(d.rep)}${repHowLink()}<section class="rep-deals" id="my-deals"></section>
    ${d.against.length || d.mine.length ? html`<section class="rep-issues"><h2>Жалобы по сделкам</h2>${d.against.map((x) => row(x, false))}${d.mine.map((x) => row(x, true))}</section>` : ''}
  </div>`);
  paintMyDeals($('#my-deals')).catch(() => {});
  $$('[data-issue-reply]').forEach((b) => {
    b.onclick = () => openModal(String(html`<h2>Ваше объяснение</h2><p class="muted" style="margin:0 0 12px">Увидит только модератор. Ответить можно один раз.</p>
      <label class="sr" for="ir-text">Объяснение</label><textarea id="ir-text" class="textarea" maxlength="1000" placeholder="Как всё было"></textarea>
      <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-dark" data-ok>Отправить</button></div>`), (m, close) => {
      $('[data-x]', m).onclick = close;
      $('[data-ok]', m).onclick = async () => { try { await api('POST', `/api/issues/${b.dataset.issueReply}/reply`, { text: $('#ir-text', m).value.trim() }); close(); toast('Отправлено модератору'); reload(); } catch (e) { toast(e.message, true); } };
    });
  });
}

// Статистика объявления: цифры, переходы по дням, путь покупателя, источники, подсказка.
const SHORT_M = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
export const dayLabel = (d) => `${Number(d.slice(8, 10))} ${SHORT_M[Number(d.slice(5, 7)) - 1]}`;
const STAT_SRC = [['search', 'search', 'Поиск'], ['home', 'home', 'Главная лента'], ['category', 'tag', 'Категории'], ['ad', 'megaphone', 'Блок «Реклама»'], ['external', 'share', 'Прямые заходы и ссылки извне'], ['other', 'right', 'Другие страницы Торганы']];
// Переходы из выдачи — только с тех страниц, где считаются показы. Прямые ссылки, чаты и профиль показов не дают.
const listViews = (s) => (s.search || 0) + (s.home || 0) + (s.category || 0) + (s.ad || 0);
export const ctrOf = (imp, s) => (imp ? Math.min(100, (listViews(s) / imp) * 100) : null);
export const pct1 = (x) => (Math.round(x * 10) / 10).toLocaleString('ru-RU');
// Доли в процентах, которые в сумме дают ровно 100 (метод наибольшего остатка).
function shares(vals) {
  const total = vals.reduce((a, b) => a + b, 0);
  if (!total) return vals.map(() => 0);
  const raw = vals.map((v) => (v * 100) / total);
  const out = raw.map(Math.floor);
  let rest = 100 - out.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [r - out[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (rest > 0 && vals[i]) { out[i] += 1; rest -= 1; } });
  return out;
}
export const srcRows = (sources, keep) => {
  const rows = STAT_SRC.filter(([k]) => sources[k] || keep(k));
  const p = shares(rows.map(([k]) => sources[k] || 0));
  return rows.map(([, icn, label], i) => html`<div class="st-src"><span class="st-src-ic">${ic(icn, 17)}</span><div><div class="st-step-h"><span>${label}</span><b>${p[i]}%</b></div><div class="st-track dark"><i style="width:${p[i]}%"></i></div></div></div>`);
};
// 1.61.1: сравнение с прошлым периодом — зелёная стрелка вверх или красная вниз, процент и «было N за прошлую неделю»
// (так же в приложении). Плитка статистики объявления и магазина — одна.
const PAST = { 7: 'за прошлую неделю', 30: 'за прошлые 30 дней', 90: 'за прошлые 90 дней' };
export const trend = (a, b, period) => {
  const was = html`<span class="t-was">было ${NF.format(b)} ${PAST[period] || `за прошлые ${period} дн.`}</span>`;
  if (a === b) return html`<span class="t-row"><span class="t-pill same">${ic('flat', 13, 2.6)}0%</span>${was}</span>`;
  const up = a > b;
  return html`<span class="t-row"><span class="t-pill ${up ? 'up' : 'down'}">${ic(up ? 'rise' : 'fall', 13, 2.6)}${b ? `${Math.abs(Math.round(((a - b) / b) * 100))}%` : 'новое'}</span>${was}</span>`;
};
export const kpi = (n, label, sub, note, accent) => html`<div class="st-kpi ${accent ? 'accent' : ''}"><span class="k">${label}</span><b>${n}</b>${note ? html`<span class="d">${note}</span>` : ''}<span class="s">${sub}</span></div>`;
async function renderStats(id, days) {
  const d = await api('GET', `/api/my/listings/${id}/stats?days=${days}`);
  const { totals: t, prev: pv, listing: l } = d;
  const ctr = ctrOf(t.impressions, d.sources);
  const fromList = listViews(d.sources);
  const delta = (a, b) => (pv ? trend(a, b, d.period) : '');
  const mx = Math.max(1, ...d.daily.map((x) => x.views));
  const n = d.daily.length;
  const labels = n > 1 ? [0, Math.floor((n - 1) / 2), n - 1] : [0];
  const srcTotal = Object.values(d.sources).reduce((a, b) => a + b, 0);
  const bar = (w) => Math.min(100, Math.max(w > 0 ? 3 : 0, Math.round(w)));
  $('#box').innerHTML = String(html`<div class="st">
    <div class="st-item">
      <a class="st-img" href="/l/${l.id}" tabindex="-1" aria-hidden="true">${l.photo ? html`<img src="${l.photo}" alt="" loading="lazy">` : svg(P.image, 24, 1.4)}</a>
      <div class="st-item-txt"><span class="ml-tag ${(MY_TAG[l.status] || MY_TAG.archived)[0]}"><i></i>${(MY_TAG[l.status] || MY_TAG.archived)[1]}</span>
        <a class="st-title" href="/l/${l.id}">${l.title}</a><span class="st-price">${price(l.price, l.priceUnit)}</span></div>
      <div class="st-item-act"><a class="btn btn-soft btn-sm" href="/edit/${l.id}">Изменить</a><a class="btn btn-dark btn-sm" href="/l/${l.id}">Открыть</a></div>
    </div>
    <div class="st-kpis">
      ${kpi(NF.format(t.impressions), 'Показы', 'в поиске, ленте и категориях', delta(t.impressions, pv && pv.impressions))}
      ${kpi(NF.format(t.views), 'Переходы', `сегодня ${NF.format(d.today.views)}`, delta(t.views, pv && pv.views), true)}
      ${kpi(ctr === null ? '—' : `${pct1(ctr)}%`, 'Из показа в переход', ctr === null ? 'появится после первых показов' : 'доля открывших карточку', '')}
      ${kpi(NF.format(t.favs), 'В избранное', `сейчас в избранном у ${NF.format(d.favNow)}`, delta(t.favs, pv && pv.favs))}
    </div>
    <section class="st-card">
      <div class="st-card-head"><h2>Переходы по дням</h2>
        <div class="st-legend"><span><i class="b"></i>Переходы</span><span><i class="f"></i>Добавляли в избранное</span></div></div>
      <div class="st-chart" role="img" aria-label="Переходы по дням">
        ${d.daily.map((x, i) => html`<div class="st-col" title="${dayLabel(x.day)}: переходов ${x.views}, показов ${x.impressions}, в избранное ${x.favs}">
          <div class="st-bar ${i === n - 1 ? 'now' : ''}" style="height:${x.views ? Math.max(4, Math.round((x.views / mx) * 100)) : 0}%">${x.favs ? html`<i class="st-dot"></i>` : ''}</div></div>`)}
      </div>
      <div class="st-axis">${labels.map((i) => html`<span>${dayLabel(d.daily[i].day)}</span>`)}</div>
      ${t.views ? '' : html`<p class="muted st-empty">За этот период переходов ещё не было.</p>`}
    </section>
    <div class="st-row">
      <section class="st-card"><h2>Путь покупателя</h2>
        ${[['Показы в поиске, ленте и категориях', t.impressions, t.impressions ? 100 : 0, ''], ['Открыли карточку из выдачи', fromList, ctr || 0, ctr === null ? '' : `${pct1(ctr)}% от показов`], ['Добавили в избранное', t.favs, t.impressions ? (t.favs / t.impressions) * 100 : 0, t.views ? `${pct1(Math.min(100, (t.favs / t.views) * 100))}% от переходов` : '']]
  .map(([k, v, w, sub]) => html`<div class="st-step"><div class="st-step-h"><span>${k}</span><span><b>${NF.format(v)}</b>${sub ? html` <small>· ${sub}</small>` : ''}</span></div><div class="st-track"><i style="width:${bar(w)}%"></i></div></div>`)}
      </section>
      <section class="st-card"><h2>Откуда переходили</h2>
        ${srcTotal ? srcRows(d.sources, (k) => !['other', 'ad'].includes(k)) : html`<p class="muted" style="margin:0">Появится после первых переходов.</p>`}
      </section>
    </div>
    ${d.tip ? html`<div class="st-tip"><span>${ic('sparkle', 20)}</span><div><strong>Подсказка.</strong> ${d.tip}</div></div>` : ''}
    <p class="st-note">Показ — карточку увидели в поиске, ленте или категории не меньше секунды. Переход — объявление открыли откуда угодно, в том числе по прямой ссылке; в долю «из показа в переход» идут только переходы из выдачи. Каждый считается один раз в сутки на человека; ваши собственные просмотры, модераторы и роботы не учитываются. Статистику видите только вы. Всего просмотров с публикации — ${NF.format(l.viewsAll)}.</p>
  </div>`);
}

// Уведомления таблицей: событие, пояснение, поле push и поле письма (null — такого канала у события нет).
export const NOTIFY_ROWS = [
  ['Сообщения', 'Чаты с покупателями и продавцами, ответы поддержки. Письмо — если не прочитали за 5 минут', 'pushMessages', 'notifyMessages'],
  ['Мои объявления', 'Проверка модератором, апелляции, срок публикации', 'pushModeration', 'notifyModeration'],
  ['Сделки и репутация', 'Подтверждение сделок, отметки, уровень, жалобы', 'pushDeals', null],
  ['Бизнес и оплата', 'Оплаты и возвраты, тариф, продвижение, проверка бизнеса', 'pushMoney', null],
  ['Подписки', 'Новые объявления продавцов, на которых вы подписаны', 'pushSearches', null],
  ['Снижение цены', 'Подешевело то, что у вас в избранном', 'pushPrices', null],
  ['Подборка за день', 'Новое у продавцов и снижение цен — одним письмом', null, 'notifyDigest']
];
// 1.79.0: как в приложении — у каждого события подписанные переключатели «Push» и «Почта» (раньше — таблица с колонками).
export const notifyCell = (u, k, title, kind) => html`<label class="mini-switch ntf-t"><span>${kind}</span><input type="checkbox" name="${k}" aria-label="${kind} — ${title}" ${u[k] ? raw('checked') : ''}><span class="track"></span></label>`;

// Для бизнеса (1.45.0; 1.61.0 — без переключателя «Бизнес-аккаунт»): проверка ИП и получение галочки —
// объёмного значка «Проверенный бренд». Галочка — только правообладателю товарного знака из реестра Роспатента:
// шаг 1 — компания или ИП (ИНН, ОГРН/ОГРНИП, сверка с ЕГРЮЛ/ЕГРИП, даёт плашку «ИП/Компания проверена»),
// шаг 2 — номер свидетельства на товарный знак (модератор сверяет запись в реестре ФИПС), шаг 3 — галочка у имени.
const TM_REGISTRY = 'https://fips.ru/registers-web/';
const dateIn = (ts) => (ts ? new Date(ts).toISOString().slice(0, 10) : '');
// 1.61.0: без переключателя «Бизнес-аккаунт» и без шагов «1 2 3» — две строки со статусом словами.
export const bizState = (b) => (!b ? ['off', 'Не начато'] : { verified: ['ok', 'Готово'], pending: ['wait', 'На проверке'], rejected: ['bad', 'Исправить'] }[b.status] || ['off', 'Не начато']);
export const tmState = (b, tm) => (tm && tm.live ? ['ok', 'Готово'] : tm && tm.status === 'pending' ? ['wait', 'На проверке'] : tm && tm.status === 'rejected' ? ['bad', 'Исправить']
  : b && ['pending', 'verified'].includes(b.status) ? ['off', 'Не начато'] : ['off', 'После ИП']);
export const trustRow = (icon, t, sub, [cls, word], href) => html`<${href ? 'a' : 'div'} class="trust-row"${href ? raw(` href="${href}"`) : ''}><span class="tr-ic">${icon}</span><span class="tr-txt"><b>${t}</b><small>${sub}</small></span><span class="ml-tag ${cls}"><i></i>${word}</span></${href ? 'a' : 'div'}>`;
export function bizBlock(b, tm) {
  const bizDone = b && b.status === 'verified';
  const bizSent = b && ['pending', 'verified'].includes(b.status);
  const head = html`<div class="trust-rows">
      ${trustRow(ic('shield', 20, 2), bizDone && b.kind !== 'ip' ? 'Компания проверена' : 'ИП или компания', 'Значок у имени · сверим с ЕГРЮЛ/ЕГРИП', bizState(b))}
      ${trustRow(verifiedSeal(20), 'Галочка бренда', 'Для владельцев товарного знака из реестра Роспатента', tmState(b, tm))}
    </div>`;
  // Шаг 1 — данные компании (как раньше, отдельная плашка «ИП проверен / Компания проверена»).
  const bizStatus = bizDone ? html`<div class="biz-ok">${ic('shield', 22, 2)}<span><b>${b.name} — ${b.kind === 'ip' ? 'ИП проверен' : 'компания проверена'}</b><span>ИНН ${b.inn} · ${b.kind === 'ip' ? 'ОГРНИП' : 'ОГРН'} ${b.ogrn}</span></span><button type="button" class="btn btn-line btn-sm" data-biz-del>Убрать</button></div>`
    : b && b.status === 'pending' ? html`<div class="banner warn"><strong>${b.name}</strong> — данные на проверке с ${when(b.at)}, обычно в течение дня. <button type="button" class="link-btn" data-biz-del>Отозвать</button></div>` : '';
  const bizForm = html`${b && b.status === 'rejected' ? html`<div class="banner danger"><strong>Проверка не пройдена:</strong> ${b.note}</div>` : ''}
    <form id="bf" class="biz-form" novalidate>
      <div class="field"><label for="b-name">Название</label><input id="b-name" name="name" class="input" maxlength="120" value="${(b && b.name) || ''}" placeholder="ИП Иванов И. И. или ООО «Ромашка»"></div>
      <div class="row">
        <div class="field" style="flex:1"><label for="b-inn">ИНН</label><input id="b-inn" name="inn" class="input" inputmode="numeric" maxlength="12" value="${(b && b.inn) || ''}" placeholder="10 или 12 цифр"></div>
        <div class="field" style="flex:1"><label for="b-ogrn">ОГРН или ОГРНИП</label><input id="b-ogrn" name="ogrn" class="input" inputmode="numeric" maxlength="15" value="${(b && b.ogrn) || ''}" placeholder="13 или 15 цифр"></div>
      </div>
      <p class="muted" style="margin:0;font-size:13px">Название и ИНН — те же, что у правообладателя товарного знака. ИНН видит только модератор.</p>
      <div class="set-btns"><button class="btn btn-dark" type="submit">Отправить на проверку</button>${b ? html`<button type="button" class="btn btn-soft" data-biz-del>Отозвать</button>` : ''}</div>
    </form>`;
  // Шаг 2 — товарный знак с документами: грузится отдельно (renderTmBox), нужен код заявки и список файлов.
  return html`${head}
    ${bizSent ? bizStatus : bizForm}
    ${bizSent ? html`<div id="tm-box" class="tm-box"><div class="loader"></div></div>` : ''}`;
}
const TM_STATUS = { pending: ['wait', 'На проверке'], rejected: ['bad', 'Нужно исправить'], verified: ['ok', 'Подтверждено'] };
const fileData = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Не удалось прочитать файл')); r.readAsDataURL(f); });
const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`);
async function renderTmBox(reload) {
  const box = $('#tm-box');
  if (!box) return;
  const d = await api('GET', '/api/me/trademark');
  const tm = d.trademark; const b = S.user.business;
  const st = tm && (tm.status === 'verified' && !tm.live ? ['bad', 'Срок истёк'] : TM_STATUS[tm.status]);
  const lock = tm && tm.status === 'pending';
  const has = (k) => d.docs.some((x) => x.kind === k);
  const letter = d.letter; // текст письма — с сервера (1.61.0), тот же в приложении
  const docRow = (x) => html`<div class="tm-doc"><span class="tm-doc-ic">${ic(x.mime === 'application/pdf' ? 'list' : 'image', 18, 2)}</span><span><b>${x.kindName}</b><small>${x.name || 'файл'} · ${fmtSize(x.size)}</small></span>
    <a class="btn btn-soft btn-sm" href="/api/me/verify-docs/${x.id}" target="_blank" rel="noopener">Открыть</a>${lock ? '' : html`<button type="button" class="btn btn-line btn-sm" data-doc-del="${x.id}">Удалить</button>`}</div>`;
  box.innerHTML = String(html`
    <div class="tm-head"><b>Товарный знак</b>${st ? html`<span class="ml-tag ${st[0]}"><i></i>${st[1]}</span>` : ''}</div>
    ${tm && tm.live ? html`<div class="biz-ok tm-ok">${verifiedSeal(30)}<span><b>«${tm.name}» — бренд подтверждён</b><span>Свидетельство № ${tm.number} · действует до ${dateLong(tm.until)}. Галочка видна рядом с вашим именем.</span></span><button type="button" class="btn btn-line btn-sm" data-tm-del>Убрать</button></div>` : ''}
    ${lock ? html`<div class="banner warn"><strong>«${tm.name}», № ${tm.number} — на проверке</strong> с ${when(tm.at)}. Модератор сверит реестр Роспатента и документы. Пока заявка на проверке, её нельзя менять. <button type="button" class="link-btn" data-tm-del>Отозвать</button></div>` : ''}
    ${tm && tm.status === 'rejected' ? html`<div class="banner danger"><strong>Нужно исправить:</strong> ${tm.note}</div>` : ''}
    ${tm && tm.status === 'verified' && !tm.live ? html`<div class="banner danger">Срок регистрации «${tm.name}» истёк — галочка снята. Продлите регистрацию в Роспатенте и отправьте заявку снова.</div>` : ''}
    ${tm && tm.live ? '' : html`
    <form id="tmf" class="biz-form" novalidate>
      <div class="row stack-m">
        <div class="field" style="flex:1"><label for="tm-num">Номер свидетельства</label><input id="tm-num" name="number" class="input" inputmode="numeric" maxlength="9" value="${(tm && tm.number) || ''}" placeholder="Например, 912345" ${lock ? raw('disabled') : ''}></div>
        <div class="field" style="flex:1.4"><label for="tm-name">Обозначение</label><input id="tm-name" name="name" class="input" maxlength="100" value="${(tm && tm.name) || ''}" placeholder="Название бренда, как в свидетельстве" ${lock ? raw('disabled') : ''}></div>
      </div>
      <div class="field"><label for="tm-until">Срок действия — до</label><input id="tm-until" name="until" type="date" class="input" value="${dateIn(tm && tm.until)}" ${lock ? raw('disabled') : ''}><span class="help">Есть в свидетельстве и в <a href="${TM_REGISTRY}" target="_blank" rel="noopener" style="text-decoration:underline">открытом реестре Роспатента</a> (ФИПС, «Товарные знаки»).</span></div>
      <div class="tm-docs">
        <b class="tm-sub">Документы <span class="muted">— видят только вы и модератор</span></b>
        <ol class="tm-need">
          <li class="${has('cert') ? 'done' : ''}">${ic(has('cert') ? 'check' : 'image', 16, 2.2)}<span><b>Свидетельство на товарный знак</b> или выписка из реестра Роспатента</span></li>
          <li class="${has('letter') ? 'done' : ''}">${ic(has('letter') ? 'check' : 'edit', 16, 2.2)}<span><b>Письмо-подтверждение с кодом ${d.code}</b> — текст ниже, подпись ${b.kind === 'ip' ? 'ИП' : 'руководителя'}${b.kind === 'ip' ? '' : ' и печать, если есть'}</span></li>
          ${b.kind === 'ip' ? '' : html`<li class="${has('power') ? 'done' : ''}">${ic(has('power') ? 'check' : 'list', 16, 2.2)}<span><b>Доверенность</b> — только если письмо подписал не руководитель</span></li>`}
        </ol>
        <details class="tm-letter"><summary>Текст письма-подтверждения</summary><pre>${letter}</pre><button type="button" class="btn btn-soft btn-sm" data-copy-letter>Скопировать текст</button></details>
        ${d.docs.length ? html`<div class="tm-doc-list">${d.docs.map(docRow)}</div>` : ''}
        ${lock ? '' : html`<div class="row stack-m tm-up">
          <div class="field" style="flex:1"><label for="doc-kind">Что загружаете</label><select id="doc-kind" class="select">${Object.entries(d.kinds).filter(([k]) => k !== 'power' || b.kind !== 'ip').map(([k, t]) => html`<option value="${k}" ${!has('cert') ? (k === 'cert' ? raw('selected') : '') : !has('letter') && k === 'letter' ? raw('selected') : ''}>${t}</option>`)}</select></div>
          <label class="btn btn-soft tm-file">${ic('plus', 16, 2)}Загрузить файл<input type="file" id="doc-file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden></label></div>
          <p class="muted" style="margin:0;font-size:13px">PDF, JPG, PNG или WebP до 8 МБ. Скан или чёткое фото, весь документ целиком.</p>`}
      </div>
      <p class="muted" style="margin:0;font-size:13px">Правообладателем в реестре должна быть ${b.name}${/\.$/.test(b.name) ? '' : '.'} Лицензиатов и знаки, которые ещё не зарегистрированы, не подтверждаем. Галочку выдаёт только модератор после проверки.</p>
      ${lock ? '' : html`<div class="set-btns"><button class="btn btn-dark" type="submit">Отправить на проверку</button></div>`}
    </form>`}`);
  const tf = $('#tmf', box);
  if (tf) {
    tf.onsubmit = async (e) => {
      e.preventDefault();
      try { await api('POST', '/api/me/trademark', Object.fromEntries(new FormData(tf).entries())); toast('Заявка отправлена — статус «На проверке»'); await refreshMe(); reload(); } catch (ex) { toast(ex.message, true); }
    };
  }
  const fi = $('#doc-file', box);
  if (fi) {
    fi.onchange = async () => {
      const f = fi.files[0]; if (!f) return;
      if (f.size > 8 * 1024 * 1024) { toast('Файл больше 8 МБ', true); return; }
      try { await api('POST', '/api/me/verify-docs', { kind: $('#doc-kind', box).value, name: f.name, data: await fileData(f) }); toast('Документ загружен'); renderTmBox(reload); } catch (ex) { toast(ex.message, true); }
    };
  }
  $$('[data-doc-del]', box).forEach((x) => { x.onclick = async () => { try { await api('DELETE', `/api/me/verify-docs/${x.dataset.docDel}`); renderTmBox(reload); } catch (ex) { toast(ex.message, true); } }; });
  const cl = $('[data-copy-letter]', box);
  if (cl) cl.onclick = async () => { try { await navigator.clipboard.writeText(letter); toast('Текст скопирован'); } catch { toast('Не удалось скопировать — выделите текст вручную', true); } };
  $$('[data-tm-del]', box).forEach((x) => {
    x.onclick = async () => {
      if (!(await confirmModal(tm && tm.live ? 'Убрать галочку?' : 'Отозвать заявку?', 'Данные знака и загруженные документы удалятся. Отправить заявку можно будет заново.', tm && tm.live ? 'Убрать' : 'Отозвать', true))) return;
      try { await api('DELETE', '/api/me/trademark'); toast('Готово'); await refreshMe(); reload(); } catch (ex) { toast(ex.message, true); }
    };
  });
}
export function bindBizForm(reload) {
  const f = $('#bf');
  if (f) {
    f.onsubmit = async (e) => {
      e.preventDefault();
      try { await api('POST', '/api/me/business', Object.fromEntries(new FormData(f).entries())); toast('Заявка отправлена модератору'); await refreshMe(); reload(); } catch (ex) { toast(ex.message, true); }
    };
  }
  renderTmBox(reload).catch((ex) => { const x = $('#tm-box'); if (x) x.innerHTML = String(html`<div class="banner danger">${ex.message}</div>`); });
  $$('[data-biz-del]').forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmModal('Убрать данные бизнеса?', 'Плашка проверенного бизнеса и галочка бренда пропадут. Бизнес-аккаунт и тариф останутся. Отправить заявку можно будет заново.', 'Убрать', true))) return;
      try { await api('DELETE', '/api/me/business'); toast('Данные убраны'); await refreshMe(); reload(); } catch (ex) { toast(ex.message, true); }
    };
  });
}
