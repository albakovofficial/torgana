// «Разобрать»: задачи стопкой, по одной (решение владельца 31 декабря, вариант В). Решили — сразу следующая, «Потом» — в конец стопки.
// Задачи и действия — те же, что в ленте пульта (admin-inbox.js); у объявлений карточка показывает фото и описание, чтобы решать не вслепую.
import { $, $$, api, html, plural, price } from './core.js';
import { ic } from './icons.js';
import { reasonModal, toast } from './ui.js';
import { photoViewer } from './photos.js';
import { KIND, ago, riskOf } from './admin-inbox.js';
import { softIc } from './cover.js';
import { SOFT } from './admin-tiles.js';

const RANK = { accent: 0, soft: 1, warn: 2, danger: 3 }; // три решения: спокойное — сверху во всю ширину, под ним «На исправление» и «Отклонить»
const look = (x, a) => (x.l && a.k === 'accent' ? `btn stk-ok${riskOf(x.l)[0] === 'bad' ? ' risky' : ''}` : `btn btn-${a.k || 'soft'}`);

function face(x, i, total) {
  const [label, , icon, tone] = KIND[x.kind];
  const [risk, why] = x.l ? riskOf(x.l) : ['', ''];
  const links = x.a.filter((a) => a.href && a.k !== 'accent'); const main = x.a.filter((a) => !links.includes(a)); if (main.length > 2) main.sort((a, b) => RANK[a.k] - RANK[b.k]);
  return html`<article class="stk-card" data-kind="${x.kind}">
    <header>${softIc(icon, SOFT[tone])}<div><b>${label}</b><small>${x.at ? `ждёт ${ago(x.at)}` : 'новая заявка'}</small></div><span class="stk-no">${i} из ${total}</span></header>
    ${x.lid ? html`<div class="stk-ph" data-ph></div>` : ''}
    <h2>${x.title}</h2>
    ${x.l ? html`<p class="stk-meta"><b>${price(x.l.price, x.l.priceUnit)}</b>${[x.l.user.name, x.l.city].filter(Boolean).join(' · ')}</p>` : x.meta ? html`<p class="stk-meta">${x.meta}</p>` : ''}
    ${x.l ? html`<p class="stk-why ${risk}">${ic(risk === 'ok' ? 'check' : 'warn', 17, 2.4)}<span>${why}</span></p>` : ''}
    ${x.flag ? html`<p class="stk-why ${x.warn ? 'warn' : 'bad'}">${ic('warn', 17, 2.4)}<span>${x.flag}</span></p>` : ''}
    ${x.note ? html`<p class="stk-say">${x.note}</p>` : ''}${x.quote ? html`<p class="stk-say">${x.quote}</p>` : ''}
    ${x.lid ? html`<div class="stk-more" data-more></div>` : ''}
    <footer><div class="stk-acts n${main.length}">${main.map((a) => (a.href ? html`<a class="${look(x, a)}" href="${a.href}">${a.t}</a>` : html`<button type="button" class="${look(x, a)}" data-act="${x.a.indexOf(a)}">${a.t}</button>`))}</div>
      <div class="stk-links">${links.map((a) => html`<a href="${a.href}">${a.t === 'Чат' ? 'Открыть чат' : a.t}</a>`)}${x.lid && !links.length ? html`<a href="/admin/l/${x.lid}">Открыть</a>` : ''}<button type="button" data-later>Потом</button></div></footer>
  </article>`;
}

// Фото и описание объявления: их нет в ленте, берём у страницы проверки.
async function fill(card, x) {
  let d; try { d = (await api('GET', `/api/admin/listings/${x.lid}`)); } catch { return; }
  if (!card.isConnected) return;
  const { photos, description } = d.listing; const ph = $('[data-ph]', card);
  if (!photos.length) ph.innerHTML = String(html`<span class="stk-none">${ic('image', 26, 1.6)}Без фото</span>`);
  else {
    ph.innerHTML = String(html`${photos.map((p, i) => html`<button type="button" data-i="${i}" aria-label="Фото ${i + 1} из ${photos.length}"><img src="${p}" alt=""></button>`)}`);
    $$('button', ph).forEach((b) => { b.onclick = () => photoViewer(photos, Number(b.dataset.i)); });
  }
  const open = d.reports.filter((r) => !r.resolvedAt);
  $('[data-more]', card).innerHTML = String(html`${open.map((r) => html`<p class="stk-say"><b>${r.reason}</b>${r.text ? html`<br>${r.text}` : ''}</p>`)}${description ? html`<details${description.length < 220 ? ' open' : ''}><summary>Описание</summary><p>${description}</p></details>` : ''}`);
}

export function renderStack(box, tasks) {
  const total = tasks.length; const left = [...tasks]; let done = 0;
  const badge = $('.adm-nav .badge');
  const finish = () => {
    box.innerHTML = String(html`<div class="stk-end"><span class="at-ok">${ic('check', 34, 2.6)}</span><h2>${total ? 'Всё разобрано' : 'Разбирать нечего'}</h2>
      <p>${total ? `${plural(total, 'Решена', 'Решены', 'Решено')} ${total} ${plural(total, 'задача', 'задачи', 'задач')}` : 'Новые задачи появятся сами'}</p><a class="btn btn-accent" href="/admin">К модерации</a></div>`);
  };
  const show = () => {
    const x = left[0];
    if (!x) { finish(); return; }
    box.innerHTML = String(html`<div class="stk"><div class="stk-bar" role="progressbar" aria-label="Разобрано" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}">${total <= 14 ? tasks.map((_, i) => html`<i class="${i < done ? 'on' : i === done ? 'now' : ''}"></i>`) : html`<i class="on" style="flex:${done}"></i><i style="flex:${total - done}"></i>`}</div>
      <div class="stk-pile p${Math.min(3, left.length)}">${face(x, done + 1, total)}</div>
      <a class="stk-all" href="/admin?status=tasks">Показать списком</a></div>`);
    const card = $('.stk-card', box);
    if (x.lid) fill(card, x);
    const next = () => { left.shift(); done++; if (badge) { const n = Number(badge.textContent) - 1; if (n > 0) badge.textContent = n; else badge.remove(); } show(); };
    $('[data-later]', card).onclick = () => { if (left.length === 1) { toast('Это последняя задача'); return; } left.push(left.shift()); show(); };
    $$('[data-act]', card).forEach((b) => {
      b.onclick = async () => {
        const a = x.a[Number(b.dataset.act)];
        if (a.modal) { reasonModal({ ...a.modal, done: next }); return; }
        const all = $$('button', card); all.forEach((y) => { y.disabled = true; });
        try { await api('POST', a.post, a.body || {}); toast(a.ok); next(); } catch (e) { toast(e.message, true); all.forEach((y) => { y.disabled = false; }); }
      };
    });
  };
  show();
}
