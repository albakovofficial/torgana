// Продажи в модерации (решение владельца 31 декабря): страница «Продажи» в «Статистике», плитка и поиск на пульте. Числа — lib/sales.js,
// поиск — lib/admin-search.js. Правила счёта те же, что видит продавец в шторке «Почему снимаете?».
import { $, MONTHS, NF, api, ava, html, plural, price } from './core.js';
import { ic } from './icons.js';
import { softIc } from './cover.js';

const REASON = [['here', 'Продано на Торгане'], ['elsewhere', 'Продано в другом месте'], ['keep', 'Больше не продают'], ['pause', 'Сняли на время'], ['other', 'Другая причина']];
// Те же правила, что у продавца (WHY в lib/sales.js), словами для модератора.
const OFF = { young: 'Висело меньше 48 часов', nobody: 'Никто не переписывался в чате', again: 'То же объявление продано повторно', net: 'Продавец и покупатель из одной сети', limit: 'Больше 3 в день или 10 в месяц', denied: 'Покупатель ответил, что сделки не было', held: 'Продавцу засчитываем только подтверждённые', dropped: 'Снял модератор' };
const parts = (r) => { const all = REASON.map(([k, t], i) => [t, r[k] || 0, i]).filter(([, n]) => n); return [all, all.reduce((s, [, n]) => s + n, 0)]; };
const pct = (n, sum) => (sum ? Math.round((n / sum) * 100) : 0);
const split = (all) => html`<span class="sl-split" aria-hidden="true">${all.map(([, n, i]) => html`<i class="sl-c${i}" style="flex:${n}"></i>`)}</span>`;

/** Широкая плитка пульта: сколько продали за 30 дней и почему снимают. */
export function salesTile(s) {
  const [all] = parts(s.reasons); const short = ['на Торгане', 'в другом месте', 'передумали', 'на время', 'другое'];
  return html`<a class="at-tile at-sales" href="/admin?status=sales"><span class="at-top">${softIc('bag', 'mint', 19)}<b>Продажи</b><small>за 30 дней</small></span>
    ${all.length || s.total ? html`<span class="at-salen"><span class="at-n">${NF.format(s.total)}</span><small>на Торгане${s.confirmed ? `, ${NF.format(s.confirmed)} ${plural(s.confirmed, 'подтвердил покупатель', 'подтвердили покупатели', 'подтвердили покупатели')}` : ''}</small></span>` : html`<small>Продаж пока не было</small>`}
    ${all.length ? html`${split(all)}<span class="sl-leg">${all.map(([, n, i]) => html`<span><i class="sl-c${i}"></i>${short[i]} ${NF.format(n)}</span>`)}</span>` : ''}</a>`;
}

export async function renderSalesAdmin(box) {
  const d = await api('GET', '/api/admin/sales'); const [all, sum] = parts(d.reasons); const off = Object.entries(d.off).filter(([k]) => OFF[k]);
  const card = (n, t) => html`<div class="sl-num"><b>${n}</b><span>${t}</span></div>`; const max = Math.max(1, ...d.weeks.map((w) => w.n));
  const day = (t) => { const x = new Date(t); return `${x.getDate()} ${MONTHS[x.getMonth()].slice(0, 3)}`; };
  box.innerHTML = String(html`<div class="adm-head"><h1>Продажи за 30 дней</h1></div>
    <div class="sl-nums">${card(NF.format(d.total), plural(d.total, 'продажа на Торгане', 'продажи на Торгане', 'продаж на Торгане'))}${card(NF.format(d.confirmed), plural(d.confirmed, 'подтвердил покупатель', 'подтвердили покупатели', 'подтвердили покупатели'))}
      ${card(d.median === null ? '—' : NF.format(d.median), d.median === null ? 'дней до продажи' : `${plural(d.median, 'день', 'дня', 'дней')} обычно до продажи`)}${card(sum ? `${pct(d.reasons.here || 0, sum)}%` : '—', 'снятых объявлений проданы у нас')}</div>
    <div class="sl-grid"><section class="panel"><h2 class="h2">Почему снимают</h2>${sum ? html`${split(all)}<div class="sl-rows">${all.map(([t, n, i]) => html`<div><i class="sl-c${i}"></i><span>${t}</span><small>${NF.format(n)}</small><b>${pct(n, sum)}%</b></div>`)}</div>` : html`<p class="muted">За 30 дней никто не снимал объявления.</p>`}</section>
      <section class="panel"><h2 class="h2">По неделям</h2><div class="sl-weeks">${d.weeks.map((w) => html`<div><b>${NF.format(w.n)}</b><i style="--h:${Math.round((w.n / max) * 72)}%"></i><span>с ${day(w.from)}</span></div>`)}</div></section>
      ${off.length ? html`<section class="panel"><h2 class="h2">Не пошли в счёт</h2><div class="sl-rows">${off.map(([k, n]) => html`<div><span>${OFF[k]}</span><b>${NF.format(n)}</b></div>`)}</div></section>` : ''}
      ${d.texts.length ? html`<section class="panel"><h2 class="h2">Другие причины</h2><div class="sl-rows">${d.texts.map((x) => html`<div><span>${x.text}<br><small>${x.title}, ${day(x.at)}</small></span></div>`)}</div></section>` : ''}</div>`);
}

/** Карточка «Подозрительные продажи» — для ленты и стопки (admin-inbox.js). */
export const salesTask = (x) => ['sales', x.at, x.seller.name, `${NF.format(x.total)} ${plural(x.total, 'продажа', 'продажи', 'продаж')} в счёте, подтверждено ${NF.format(x.confirmed)}. За 30 дней отметок «Продано»: ${NF.format(x.month)}`, [
  { t: 'Всё в порядке', k: 'accent', post: `/api/admin/sales/${x.id}`, body: { decision: 'ok' }, ok: 'Продажи остаются' },
  { t: 'Не засчитывать', k: 'danger', post: `/api/admin/sales/${x.id}`, body: { decision: 'drop' }, ok: 'Остались только подтверждённые' },
  { t: 'Открыть', href: `/admin/u/${x.seller.id}` }], { flag: x.whyText, warn: true }];

// ---------- поиск на пульте ----------
export const searchField = () => html`<form class="at-find" role="search"><label>${ic('search', 20, 2.2)}<span class="sr">Поиск по Торгане</span><input name="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Номер, имя, телефон, объявление"></label><div class="at-found" aria-live="polite"></div></form>`;
export function bindSearch(box, statusLabel) {
  const form = $('.at-find', box); const input = $('input', form); const out = $('.at-found', form); let timer = 0; let last = '';
  const row = (href, face, title, sub) => html`<a class="rm-row" href="${href}">${face}<span><b>${title}</b><small class="one">${sub}</small></span>${ic('right', 16, 2.4)}</a>`;
  const find = async () => {
    const q = input.value.trim(); if (q === last) return; last = q;
    if (q.length < 2 && !/^\d$/.test(q)) { out.innerHTML = ''; return; }
    let d; try { d = await api('GET', `/api/admin/search?q=${encodeURIComponent(q)}`); } catch (e) { out.innerHTML = String(html`<p>${e.message}</p>`); last = ''; return; }
    if (q !== last) return; // пока искали, набрали другое
    const rows = [...d.threads.map((t) => row(`/admin?status=support&t=${t.id}`, softIc('chat', 'lav', 21), `Поддержка № ${t.no}`, t.name || 'Гость')),
      ...d.users.map((u) => row(`/admin/u/${u.id}`, ava(u), u.name, `№ ${u.id}, ${u.blocked ? 'заблокирован' : `${u.active} ${plural(u.active, 'объявление', 'объявления', 'объявлений')}`}`)),
      ...d.listings.map((l) => row(`/admin/l/${l.id}`, l.photo ? html`<img src="${l.photo}" alt="">` : softIc('tag', 'blue', 21), l.title, `№ ${l.id}, ${price(l.price, l.priceUnit)}, ${statusLabel(l).toLowerCase()}`))];
    out.innerHTML = String(rows.length ? html`${rows}` : html`<p>Ничего не нашли</p>`);
  };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(find, 250); };
  form.onsubmit = (e) => { e.preventDefault(); clearTimeout(timer); const a = $('a', out); if (a && input.value.trim() === last) a.click(); else find(); };
  form.onkeydown = (e) => { if (e.key === 'Escape') { input.value = ''; last = ''; out.innerHTML = ''; } };
}
