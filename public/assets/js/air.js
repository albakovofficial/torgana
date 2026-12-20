// 1.100.0 — дизайн «Воздух» (утверждён владельцем на холсте 16.12): общие части профиля и страницы продавца.
// Шапка с обложкой, карточка «О магазине» с цифрами и уровнем, плитки разделов, инструменты тарифа, меню «⋯».
// Один и тот же вид на компьютере и телефоне — отличается только раскладка (стили .air-*).
import { NF, PAY, S, ava, esc, html, plural, raw } from './core.js';
import { ic } from './icons.js';
import { tileIc } from './cover.js';
import { levelMedal } from './reputation.js';
import { nameSeal } from './badges.js';

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const msk = (ts) => new Date(ts + 3 * 3600 * 1000);
// «На Торгане с ноября 2026»
export const sinceLine = (ts) => (ts ? `На Торгане с ${MONTHS[msk(ts).getUTCMonth()]} ${msk(ts).getUTCFullYear()}` : '');
export const dayMonth = (ts) => `${msk(ts).getUTCDate()} ${MONTHS[msk(ts).getUTCMonth()]}`;
export { MONTHS_IN };

// Плашка тарифа на обложке: «Магазин» (жёлтый значок) или «Магазин Про» (фиолетовая корона).
export const planPill = (sh) => (!sh ? '' : sh.official ? html`<span class="air-plan">${tileIc('shield', 'blue', 12)}Официальный аккаунт</span>`
  : html`<span class="air-plan">${tileIc(sh.plan === 'pro' ? 'crown' : 'store', sh.plan === 'pro' ? 'purple' : 'yellow', 12)}${sh.plan === 'pro' ? 'Магазин Про' : 'Магазин'}</span>`);

// Коралловая «+ Подписаться» у имени; после нажатия — «✓ Вы подписаны» (обработчик — [data-follow] в messages.js).
export const followChip = (id, on) => html`<button type="button" class="air-follow ${on ? 'on' : ''}" data-follow="${id}" data-follow-chip aria-pressed="${on ? 'true' : 'false'}">${ic(on ? 'check' : 'plus', 15, 2.6)}<span>${on ? 'Вы подписаны' : 'Подписаться'}</span></button>`;

// Белые кнопки на обложке: круг «⋯» и «Написать продавцу» с синим кружком.
export const moreBtn = (attr = 'data-air-more') => html`<button type="button" class="air-circ" ${raw(attr)} aria-label="Ещё" aria-haspopup="menu">${ic('more', 20, 2.2)}</button>`;
export const writeBtn = (label, attr = 'data-pub-write') => html`<button type="button" class="air-write" ${raw(attr)}><span class="air-write-ic">${ic('chat', 17, 2)}</span>${label}</button>`;
export const whiteBtn = (icon, label, href = '', attr = '') => (href
  ? html`<a class="air-wbtn" href="${href}">${ic(icon, 17, 2)}<span>${label}</span></a>`
  : html`<button type="button" class="air-wbtn" ${raw(attr)}>${ic(icon, 17, 2)}<span>${label}</span></button>`);

// Шапка: обложка (у магазина — своя картинка, иначе мягкий градиент), фото, имя, тариф, подписка; справа — кнопки.
// lock — у своего профиля без тарифа: «Своя обложка — с тарифом «Магазин»» (только на сайте, в приложении не продаём).
export function airHero({ u, sh, name, chips = '', actions = '', corner = '', lock = false, cam = false }) {
  const cover = sh && sh.cover;
  return html`<section class="air-hero ${sh ? 'is-shop' : ''} ${cover ? 'has-cover' : ''}"${cover ? raw(` style="--cv:url('${esc(cover)}')"`) : ''}>
    ${lock ? html`<a class="air-lock" href="/business"><span class="air-lock-ic">${ic('lock', 16, 2.2)}</span><span><b>Своя обложка — с тарифом «Магазин»</b><small>Подключить →</small></span></a>` : ''}
    ${corner ? html`<div class="air-corner">${corner}</div>` : ''}
    <div class="air-hero-row">
      <div class="air-ava">${ava(u, 'xl')}${cam ? html`<button class="pf-cam" type="button" data-ava-pick aria-label="${u.avatar ? 'Сменить фото профиля' : 'Добавить фото профиля'}">${ic('camera', 15, 2)}</button>` : ''}</div>
      <div class="air-who"><h1>${nameSeal(name, u.badges)}</h1>${chips ? html`<div class="air-chips">${chips}</div>` : ''}</div>
      ${actions ? html`<div class="air-acts">${actions}</div>` : ''}
    </div>
  </section>`;
}

// Карточка слева: «О магазине» (описание, адрес и часы, сайт), три числа, уровень, строка под ним.
export function infoCard({ sh = null, nums = [], rep = null, repHref = '', tail = '' }) {
  const about = sh && (sh.about || sh.address || sh.hours || sh.delivery || sh.site) ? html`<div class="air-about">
      <span class="air-cap">${sh.official ? 'О Торгане' : 'О магазине'}</span>
      ${sh.about ? html`<p class="air-about-txt" data-about>${sh.about}</p><button type="button" class="air-more-txt hidden" data-about-more aria-expanded="false">Ещё</button>` : ''}
      ${sh.address ? html`<a class="air-meta" href="https://yandex.ru/maps/?text=${encodeURIComponent(sh.address)}" target="_blank" rel="noopener">${ic('pin', 15, 2)}<span>${sh.address}</span></a>` : ''}
      ${sh.hours ? html`<span class="air-meta">${ic('clock', 15, 2)}<span>${sh.hours}</span></span>` : ''}
      ${sh.delivery ? html`<span class="air-meta">${ic('truck', 15, 2)}<span>${sh.delivery}</span></span>` : ''}
      ${sh.site ? html`<a class="air-meta link" href="${/^https?:/i.test(sh.site) ? sh.site : `https://${sh.site}`}" target="_blank" rel="nofollow noopener ugc">${ic('link', 15, 2)}<span>${sh.site.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}</span></a>` : ''}
    </div>` : '';
  return html`<section class="air-card air-info">
    ${about}
    ${nums.length ? html`<div class="air-nums">${nums.map(([n, label, href]) => (href
    ? html`<a class="air-num" href="${href}"><b>${NF.format(n)}</b><span>${label}</span></a>`
    : html`<div class="air-num"><b>${NF.format(n)}</b><span>${label}</span></div>`))}</div>` : ''}
    ${rep && (rep.level || (sh && !sh.official)) ? html`<a class="air-level l${rep.level}" href="${repHref}">${levelMedal(rep.level, 40)}<b>${sh && !sh.official && !rep.level ? 'Новый магазин' : rep.levelName}</b>${ic('right', 16, 2.4)}</a>` : ''}
    ${tail ? html`<span class="air-tail">${tail}</span>` : ''}
  </section>`;
}
export const numWord = (n, one, few, many) => plural(n, one, few, many);

// 16.12: длинное описание магазина — свёрнуто до 4 строк, «Ещё» / «Свернуть» (только когда текст не помещается).
export function bindAbout(root = document) {
  const p = root.querySelector('[data-about]');
  const b = root.querySelector('[data-about-more]');
  if (!p || !b) return;
  b.classList.toggle('hidden', p.scrollHeight <= p.clientHeight + 2);
  b.onclick = () => {
    const open = p.classList.toggle('open');
    b.textContent = open ? 'Свернуть' : 'Ещё';
    b.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
}

// Плитки разделов профиля — как в приложении: группы «Продажи» и «Аккаунт», значки-плитки, полные названия.
export function navTiles(active = 'listings', { accounts = false } = {}) {
  const t = (key, href, icon, tone, label, badge = '') => html`<a class="air-tile ${active === key ? 'on' : ''}" href="${href}"${active === key ? raw(' aria-current="page"') : ''}>${tileIc(icon, tone, 18)}<span>${label}</span>${badge}</a>`;
  const fresh = S.fresh && S.fresh.follow;
  return html`<nav class="air-card air-nav" aria-label="Разделы профиля">
    <span class="air-cap">Продажи</span>
    <div class="air-tiles">
      ${t('listings', '/profile', 'tag', 'blue', 'Мои объявления')}
      ${t('deals', '/profile/reputation#my-deals', 'list', 'green', 'Мои сделки')}
      ${t('rep', '/profile/reputation', 'badge', 'teal', 'Репутация')}
      ${PAY ? t('business', '/profile/business', 'store', 'yellow', 'Для бизнеса') : ''}
    </div>
    <span class="air-cap">Аккаунт</span>
    <div class="air-tiles">
      ${t('following', '/profile/following', 'users', 'purple', 'Подписки', fresh ? html`<em class="air-badge">${fresh}</em>` : '')}
      ${t('block', '/profile/settings#s-block', 'ban', 'red', 'Чёрный список')}
      ${t('settings', '/profile/settings', 'gear', 'gray', 'Настройки')}
      ${t('support', '/messages/support', 'headset', 'blue', 'Поддержка')}
      ${S.user && S.user.isAdmin ? t('admin', '/admin', 'shield', 'purple', 'Модерация') : ''}
    </div>
    <div class="air-links">
      <a href="/page/help"><span>Помощь и безопасность</span>${ic('right', 16, 2)}</a>
      <a href="/page/rules"><span>Правила и документы</span>${ic('right', 16, 2)}</a>
    </div>
    <div class="air-out">
      ${accounts ? html`<button type="button" class="air-pill" data-accounts>${ic('repeat', 17, 2)}Сменить аккаунт</button>` : ''}
      <button type="button" class="air-pill danger" data-logout>${ic('logout', 17, 2)}Выйти</button>
    </div>
  </nav>`;
}

// Инструменты тарифа. «Про» включает всё из «Магазина» — его инструменты тоже здесь, отдельной группой.
// На компьютере — плитками; на телефоне — одной строкой со стрелкой, по ней раскрываются (запоминается).
const SHOP_T = [['/profile/business/stats', 'trend', 'green', 'Статистика', 'и выгрузка в Excel'], ['/profile/business/replies', 'chat', 'purple', 'Шаблоны ответов', 'до 30 в чатах'],
  ['/profile', 'sale', 'red', 'Скидки на товары', 'на любой товар и срок']];
const PRO_T = [['/profile/business/staff', 'users', 'purple', 'Сотрудники', 'до 3 в чатах'], ['/profile/business/replies', 'moon', 'teal', 'Автоответ', 'когда магазин закрыт'],
  ['/profile/business/stats', 'trend', 'blue', 'Путь покупателя', 'просмотры → сделки'], ['/profile', 'pushpin', 'green', 'Закреплённые', 'до 3 на витрине']];
const TOOLS_KEY = 'tg-tools-open';
export const toolsOpen = () => { try { return localStorage.getItem(TOOLS_KEY) === '1'; } catch { return false; } };
export function toolsBlock(plan) {
  if (!plan) return '';
  const pro = plan.id === 'pro';
  const cell = ([href, icon, tone, t, sub]) => html`<a class="air-tool" href="${href}">${tileIc(icon, tone, 17)}<span><b>${t}</b><small>${sub}</small></span></a>`;
  const shopCap = html`<span class="air-tcap shop">${tileIc('store', 'yellow', 12)}${pro ? 'Тоже ваши — из «Магазина»' : 'Инструменты «Магазина»'}</span>`;
  const budget = html`<a class="air-tool budget" href="/profile/business">${tileIc('wallet', 'yellow', 17)}<span><b>Бюджет</b><small>на продвижение · каждый месяц</small></span></a>`;
  const body = pro
    ? html`<div class="air-tgrid pro">${budget}${PRO_T.map(cell)}</div>${shopCap}<div class="air-tgrid">${SHOP_T.map(cell)}</div>`
    : html`<div class="air-tgrid">${SHOP_T.map(cell)}</div>${PAY ? html`<a class="air-tmore" href="/business">Ещё больше — в «Магазин Про» →</a>` : ''}`;
  const sum = pro ? '8 инструментов: бюджет, сотрудники, статистика…' : 'Статистика, шаблоны ответов, скидки';
  return html`<section class="air-tools ${toolsOpen() ? 'open' : ''}" data-tools>
    <button type="button" class="air-thead" data-tools-toggle aria-expanded="${toolsOpen() ? 'true' : 'false'}">
      ${tileIc(pro ? 'crown' : 'store', pro ? 'purple' : 'yellow', 18)}
      <span class="air-ttl"><b>${pro ? 'Инструменты «Про»' : 'Инструменты «Магазина»'}</b><small>${sum}</small></span>
      <span class="air-tside">Поддержка ${pro ? 'отвечает первыми' : 'на связи'}</span>
      <span class="air-tchev" aria-hidden="true">${ic('down', 18, 2.4)}</span>
    </button>
    <div class="air-tbody">${body}</div>
  </section>`;
}
export function bindTools(root = document) {
  const t = root.querySelector('[data-tools-toggle]');
  if (!t) return;
  t.onclick = () => {
    const box = t.closest('[data-tools]');
    const open = box.classList.toggle('open');
    t.setAttribute('aria-expanded', open ? 'true' : 'false');
    try { localStorage.setItem(TOOLS_KEY, open ? '1' : '0'); } catch { /* без памяти */ }
  };
}

// Меню «⋯» продавца (16.12, вариант C «Капсулы»): стеклянная карточка под кнопкой — сверху круглые действия
// (поделиться, ссылка, написать), ниже красные капсулы (пожаловаться, чёрный список); вокруг — затемнение.
export function capsMenu(anchor, { top = [], danger = [] }) {
  document.querySelectorAll('.air-caps, .air-caps-dim').forEach((m) => m.remove());
  const dim = document.createElement('div');
  dim.className = 'air-caps-dim';
  const m = document.createElement('div');
  m.className = 'air-caps';
  m.setAttribute('role', 'menu');
  m.innerHTML = String(html`<div class="air-caps-top">${top.map((it) => html`<button type="button" role="menuitem"><span class="air-caps-c ${it.tone}">${ic(it.icon, 21, 2)}</span>${it.label}</button>`)}</div>
    ${danger.length ? html`<div class="air-caps-d">${danger.map((it) => html`<button type="button" role="menuitem">${ic(it.icon, 18, 2.2)}<span>${it.label}</span></button>`)}</div>` : ''}`);
  const close = () => { m.remove(); dim.remove(); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') { close(); anchor.focus(); } };
  dim.onclick = close;
  const btns = [...m.querySelectorAll('button')];
  [...top, ...danger].forEach((it, i) => { btns[i].onclick = () => { close(); it.run(); }; });
  document.body.append(dim, m);
  const r = anchor.getBoundingClientRect();
  const w = Math.min(290, window.innerWidth - 24);
  m.style.width = `${w}px`;
  m.style.left = `${Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w))}px`;
  m.style.top = `${r.bottom + window.scrollY + 10}px`;
  document.addEventListener('keydown', esc_);
  if (btns[0]) btns[0].focus({ preventScroll: true });
}
