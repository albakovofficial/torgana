// «Живые плитки» модерации (решение владельца 31 декабря, холст «Торгана — модерация», вариант А1): вместо списков — сами данные,
// у каждого раздела свой значок и мягкий цвет. Пульт: сколько ждёт решения и разделы с числами. «Настройки»: новости, почта, копии,
// push, деньги — с одного взгляда. Числа — из /api/admin/tiles (lib/admin-tiles.js), «ждут решения» — из /api/admin/stats, как у меню.
import { $, MONTHS, NF, api, html, plural } from './core.js';
import { ic } from './icons.js';
import { pausePush } from './admin-settings.js';

export const loadTiles = () => api('GET', '/api/admin/tiles');
/** Значок раздела в мягком круге; те же значки — у задач в ленте и в стопке. SOFT — тона tileIc → мягкие. */
export const SOFT = { blue: 'blue', red: 'rose', purple: 'lav', yellow: 'sand', green: 'mint', teal: 'sky' };
export const softIc = (icon, tone = 'blue', size = 20) => html`<span class="sf sf-${tone}" aria-hidden="true">${ic(icon, size, 2)}</span>`;

export function greeting() { const h = new Date().getHours(); return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'; }
export function healthText({ checks }) { const ok = checks.filter((c) => c.ok).length; return ok === checks.length ? 'Всё в порядке' : `${ok} из ${checks.length} в порядке`; }

const WEEK = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const two = (n) => String(n).padStart(2, '0');
const clock = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const daysTo = (t) => { const a = new Date(t); const b = new Date(); return Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5); };
const dateShort = (t) => { const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };

/** Столбики за неделю: сегодня — синий. Цифры — в подсказке и для экранного диктора. */
function bars(week, label) {
  const max = Math.max(1, ...week); const now = new Date().getDay();
  const day = (i) => (i === 6 ? 'сегодня' : WEEK[(now + 1 + i) % 7]);
  return html`<span class="at-bars" role="img" aria-label="${label} за неделю: ${week.map((n, i) => `${day(i)} — ${n}`).join(', ')}">${week.map((n, i) => html`<i class="${i === 6 ? 'now' : ''}" style="--h:${Math.max(n ? 14 : 8, (n / max) * 100).toFixed(0)}%" title="${day(i)}: ${n}"></i>`)}</span>`;
}
const good = (text) => html`<span class="at-st ok">${ic('check', 15, 2.8)}${text}</span>`;
const bad = (text) => html`<span class="at-st warn">${text}</span>`;
const num = (n, below) => html`<span class="at-foot"><span class="at-n">${n}</span>${below}</span>`;
const small = (text) => html`<small>${text}</small>`;
const top = (icon, tone, title) => html`<span class="at-top">${softIc(icon, tone, 19)}<b>${title}</b></span>`;
const S = (k) => `/admin?status=${k}`;
const tile = (k, icon, tone, title, body, cls = '') => html`<a class="at-tile ${cls}" href="${S(k)}">${top(icon, tone, title)}${body}</a>`;

// ---------- пульт ----------
// Капсулы ведут в ленту с тем же отбором (FILTERS в admin-inbox.js).
const GROUPS = [['listings', 'Объявления', (s) => s.pending + s.reports + s.appeals], ['support', 'Поддержка', (s) => s.support + s.chats], ['deals', 'Сделки', (s) => s.rep], ['biz', 'Бизнес', (s) => s.biz]];
export function homeHero(stats) {
  if (!stats.inbox) return html`<section class="at-hero is-done">${softIc('check', 'mint', 26)}<div><b>Всё разобрано</b><p>Новые задачи появятся здесь сами</p></div></section>`;
  return html`<section class="at-hero">
    <div class="at-row"><p class="at-wait"><b>${NF.format(stats.inbox)}</b><span>${plural(stats.inbox, 'ждёт', 'ждут', 'ждут')}<br>решения</span></p><a class="btn btn-accent at-go" href="${S('do')}">Разобрать</a></div>
    <nav class="at-chips" aria-label="Только">${GROUPS.map(([k, t, n]) => [k, t, n(stats)]).filter(([, , n]) => n).map(([k, t, n]) => html`<a href="${S('tasks')}&f=${k}">${t}<b>${NF.format(n)}</b></a>`)}</nav>
  </section>`;
}
export function homeTiles(d) {
  const ok = d.checks.filter((c) => c.ok).length; const trouble = d.checks.find((c) => !c.ok);
  const today = (n, a, b, c) => small(n ? `${NF.format(n)} ${plural(n, a, b, c)} сегодня` : 'сегодня новых нет');
  return html`<nav class="at-grid at-home" aria-label="Разделы модерации">
    ${tile('pending', 'tag', 'blue', 'Объявления', num(NF.format(d.listings.active), today(d.listings.today, 'новое', 'новых', 'новых')))}
    ${tile('users', 'users', 'lav', 'Люди', num(NF.format(d.users.total), today(d.users.today, 'новый', 'новых', 'новых')))}
    ${tile('dash', 'chart', 'mint', 'Статистика', bars(d.listings.week, 'Подано объявлений'))}
    ${tile('settings', 'gear', 'sand', 'Настройки', num(`${ok} из ${d.checks.length}`, trouble ? bad(trouble.text) : good('всё в порядке')))}
  </nav>`;
}

// ---------- «Настройки» ----------
function newsHero({ next, last }) {
  const n = next || last; const days = n ? daysTo(n.at) : 0;
  const night = next && days === 1 && new Date(next.at).getHours() < 5;
  const big = !n ? '' : next && (days === 0 || night) ? clock(next.at) : dateShort(n.at);
  const text = !n ? 'Новостей пока нет' : next ? `«${next.title}» выйдет ${night ? 'ночью' : days === 0 ? 'сегодня' : days === 1 ? `завтра в ${clock(next.at)}` : `в ${clock(next.at)}`}` : `Последняя: «${last.title}»`;
  return html`<section class="at-hero at-news"><a class="at-newst" href="${S('news')}">${softIc('megaphone', 'white', 23)}<span><b>Новости Торганы</b><p>${text}</p></span></a>
    <div class="at-row">${big ? html`<span class="at-time">${big}</span>` : ''}<a class="btn btn-accent at-go" href="${S('news')}">Написать</a></div></section>`;
}
const MINE = { instant: 'сразу', hourly: 'раз в час', off: 'выключены' };
// Push: переключатель прямо на плитке. Включение и пауза — с вопросом (pausePush): они касаются всех и карты в приложении.
const pushTile = ({ iphone, mine }) => html`<div class="at-tile at-push"><a class="at-all" href="${S('notify')}" aria-label="Уведомления"></a>${top('bell', 'rose', 'Push')}
  <span class="at-rows">${iphone === 'none' ? html`<a href="${S('apns')}">iPhone${bad('нет ключа')}</a>` : html`<label class="switch at-sw"><span>iPhone</span><input type="checkbox" data-push ${iphone === 'on' ? 'checked' : ''}><i class="track"></i></label>`}
    <span>Мне${small(MINE[mine])}</span></span></div>`;
export function settingsTiles(d) {
  const { mail, backup, site, push, money, log } = d;
  const days = backup.at ? -daysTo(backup.at) : 0;
  const mini = (k, icon, tone, title, text, warn) => html`<a class="at-tile at-s" href="${S(k)}">${softIc(icon, tone)}<span><b>${title}</b>${warn ? bad(text) : small(text)}</span></a>`;
  const seo = d.checks.find((c) => c.key === 'seo').ok;
  return html`<div class="at-grid at-set">
    ${newsHero(d.news)}
    ${tile('mail', 'mail', 'blue', 'Почта', mail.on ? html`${bars(mail.week, 'Отправлено писем')}${num(NF.format(mail.month), mail.failed ? bad(`не дошло: ${mail.failed}`) : small(`${plural(mail.month, 'письмо', 'письма', 'писем')} за 30 дней`))}` : html`<span class="at-foot"><span class="at-word">Письма не уходят</span>${bad('не подключена')}</span>`, 'at-mail')}
    ${tile('backup', 'lock', 'mint', 'Копии', backup.at ? num(days ? dateShort(backup.at) : clock(backup.at), backup.fresh ? good('сделана') : bad('устарела')) : bad('копии ещё нет'))}
    ${tile('site', 'globe', 'sky', 'Версия', num(site.version, site.trouble ? bad(site.trouble) : good('работает')))}
    ${pushTile(push)}
    ${tile('payments', 'wallet', 'peach', 'Деньги', money.on || money.month ? num(NF.format(money.month), small(`${plural(money.month, 'платёж', 'платежа', 'платежей')} за 30 дней`)) : bad('не подключены'))}
    <a class="at-tile at-log" href="${S('log')}">${top('list', 'sand', 'Журнал')}${small(log.today ? `${NF.format(log.today)} ${plural(log.today, 'действие', 'действия', 'действий')} сегодня` : 'сегодня пусто')}${ic('right', 16, 2.4)}</a>
    ${mini('apns', 'phone', 'lav', 'iPhone', 'ключ и ссылки')}${mini('seo', 'search', 'sky', 'Поиск', seo ? 'подключён' : 'не подключён', !seo)}${mini('demo', 'image', 'mint', 'Примеры', d.demo ? `${NF.format(d.demo)} на сайте` : 'не добавлены')}
  </div>`;
}
export function bindSettings(box, d, redraw) {
  const sw = $('[data-push]', box);
  if (sw) sw.onchange = async () => { const on = sw.checked; if (await pausePush(!on)) redraw(); else sw.checked = !on; };
}
