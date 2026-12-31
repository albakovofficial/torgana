// 1.78.0: пульт модерации — одна лента «Ждут решения» (решение владельца 12 декабря, холст «Торгана — модерация»).
// Вместо семи очередей — все задачи вперемешку по срочности: позвали поддержку и споры, вопросы в поддержку,
// рассылки, жалобы на объявления, подозрительные сделки, проверка, апелляции, бизнес. Решение — прямо в ленте:
// две кнопки, третья — ссылкой («Открыть», «Чат»). Данные — из тех же запросов, что у разделов (ничего не считаем дважды).
import { $$, api, html, plural, price, raw } from './core.js';
import { ic } from './icons.js';
import { reasonModal, toast } from './ui.js';
import { render } from './router.js';
import { softIc } from './cover.js';
import { SOFT } from './admin-tiles.js';
import { salesTask } from './admin-sales.js';
import { declineModal, fixModal } from './admin.js';

// Вид задачи: [подпись, цвет плашки, значок, цвет значка, группа фильтра]
export const KIND = {
  help: ['Позвали поддержку', 'red', 'headset', 'red', 'support'],
  issue: ['Спор по сделке', 'red', 'handshake', 'red', 'deals'],
  support: ['Вопрос в поддержку', 'violet', 'chat', 'purple', 'support'],
  spam: ['Рассылка', 'amber', 'megaphone', 'yellow', 'support'],
  report: ['Жалоба', 'amber', 'flag', 'yellow', 'listings'],
  deal: ['Проверить сделку', 'amber', 'handshake', 'yellow', 'deals'],
  sales: ['Подозрительные продажи', 'amber', 'bag', 'yellow', 'deals'], // 31.12: счётчик «Продано на Торгане» (lib/sales.js)
  review: ['Отзыв', 'blue', 'star', 'yellow', 'deals'], // 21.12: отзывы о продавце и ответы продавцов — до публикации
  pending: ['Проверка', 'blue', 'inbox', 'blue', 'listings'],
  appeal: ['Апелляция', 'amber', 'reply', 'yellow', 'listings'],
  biz: ['Бизнес', 'violet', 'shield', 'purple', 'biz']
};
const ORDER = Object.keys(KIND);
const FILTERS = [['', 'Все'], ['listings', 'Объявления'], ['support', 'Поддержка'], ['deals', 'Сделки'], ['biz', 'Бизнес']];
const ROLE = { seller: 'продавца', buyer: 'покупателя' };

export const ago = (t) => {
  const m = Math.max(1, Math.round((Date.now() - t) / 60000));
  if (m < 60) return `${m} мин`;
  if (m < 1440) return `${Math.floor(m / 60)} ч`;
  return `${Math.floor(m / 1440)} д`;
};
const lmeta = (i, extra) => [price(i.price, i.priceUnit), i.city, i.user.name, extra].filter(Boolean).join(' · ');
const chatUrl = (id) => `/admin?status=chats&c=${id}`;

// Действие: href — ссылка; post — запрос сразу; modal — окно с причиной (reasonModal).
function tasks(d) {
  const out = [];
  const add = (kind, at, title, meta, a, extra = {}) => out.push({ kind, at, title, meta, a, ...extra });
  for (const c of d.chats.cases.filter((x) => x.status === 'open')) {
    if (c.kind === 'help') add('help', c.at, c.listing || 'Объявление удалено', `${c.author ? c.author.name : 'Участник'} → ${c.target ? c.target.name : ''} · диалог № ${c.conversationId}`,
      [{ t: 'Открыть чат', k: 'accent', href: chatUrl(c.conversationId) }, { t: 'Решено', k: 'soft', post: `/api/admin/chats/${c.conversationId}/close`, ok: 'Закрыто' }]);
    else add('spam', c.at, c.target ? c.target.name : 'Рассылка', c.reason,
      [{ t: 'Снять запрет', k: 'accent', post: `/api/admin/chats/cases/${c.id}`, body: { decision: 'approved' }, ok: 'Запрет снят' },
        { t: 'Оставить', k: 'soft', post: `/api/admin/chats/cases/${c.id}`, body: { decision: 'dismissed' }, ok: 'Запрет истечёт сам' }, { t: 'Чат', href: chatUrl(c.conversationId) }]);
  }
  for (const r of d.rep.issues) {
    add('issue', r.at, `«${r.reason}»`, `${r.author ? r.author.name : ''} → на ${ROLE[r.targetRole] || ''} ${r.target ? r.target.name : ''} · «${r.title}»`, [
      { t: 'Жалоба верна', k: 'danger', modal: { title: 'Подтвердить жалобу', hint: 'Коротко — что подтвердилось. Увидят обе стороны; жалоба будет видна в профиле год.', url: `/api/admin/issues/${r.id}`, extra: { decision: 'confirm' }, okLabel: 'Подтвердить', placeholder: 'Что подтвердилось' } },
      { t: 'Не подтвердилась', k: 'soft', modal: { title: 'Жалоба не подтвердилась', hint: 'Комментарий увидит автор жалобы — можно не писать.', url: `/api/admin/issues/${r.id}`, extra: { decision: 'dismiss' }, okLabel: 'Готово', minText: 0, danger: false, placeholder: 'Комментарий — необязательно' } },
      { t: 'Чат', href: chatUrl(r.conversationId) }
    ], { note: r.text ? `${r.text}${r.reply ? '' : ' — вторая сторона ещё не объяснилась'}` : '', quote: r.reply ? `Ответ: ${r.reply}` : '' });
  }
  for (const t of d.support.items.filter((x) => x.waiting)) {
    add('support', t.updatedAt, t.user.name, t.pro ? 'Магазин Про · ждёт ответа' : 'Ждёт ответа', [{ t: 'Ответить', k: 'accent', href: `/admin?status=support&t=${t.id}` }], { note: t.lastBody });
  }
  for (const i of d.reports.items) {
    add('report', i.updatedAt, i.title, lmeta(i, `${i.reports} ${plural(i.reports, 'жалоба', 'жалобы', 'жалоб')}`), [
      { t: 'На исправление', k: 'warn', modal: fixModal(i.id) },
      { t: 'Отклонить', k: 'danger', modal: declineModal(i.id) },
      { t: 'Нарушений нет', k: 'soft', modal: { title: 'Закрыть жалобы', hint: 'Объявление останется опубликованным. Комментарий видят только модераторы.', url: `/api/admin/listings/${i.id}/reports/dismiss`, okLabel: 'Закрыть жалобы', minText: 0, danger: false, placeholder: 'Например: проверили — нарушений нет' } },
      { t: 'Открыть', href: `/admin/l/${i.id}` }
    ], { lid: i.id });
  }
  for (const x of d.rep.deals) {
    add('deal', x.at, `«${x.title}»`, `${x.seller ? x.seller.name : ''} ← ${x.buyer ? x.buyer.name : ''}`, [
      { t: 'Засчитать', k: 'accent', post: `/api/admin/deals/${x.id}`, body: { decision: 'count' }, ok: 'Засчитана' },
      { t: 'Не засчитывать', k: 'soft', post: `/api/admin/deals/${x.id}`, body: { decision: 'drop' }, ok: 'Не засчитана' },
      { t: 'Чат', href: chatUrl(x.conversationId) }
    ], { flag: x.flagText, warn: true });
  }
  for (const x of d.rep.sales || []) add(...salesTask(x));
  for (const x of d.rep.reviews || []) {
    const reply = x.part === 'reply';
    add('review', x.at, reply ? `Ответ продавца ${x.seller ? x.seller.name : ''}` : `${'★'.repeat(x.stars)}${'☆'.repeat(5 - x.stars)} — о продавце ${x.seller ? x.seller.name : ''}`,
      reply ? `На отзыв ${x.author ? x.author.name : ''}` : `От ${x.author ? x.author.name : ''}${x.tags.length ? ` · ${x.tags.join(', ')}` : ''}`, [
        { t: 'Опубликовать', k: 'accent', post: `/api/admin/reviews/${x.id}`, body: { decision: 'ok' }, ok: 'Опубликовано' },
        { t: 'Отклонить', k: 'soft', modal: { title: reply ? 'Отклонить ответ' : 'Отклонить отзыв', hint: `Причину увидит ${reply ? 'продавец — он сможет ответить снова' : 'автор — он сможет исправить отзыв'}.`, url: `/api/admin/reviews/${x.id}`, extra: { decision: 'reject' }, okLabel: 'Отклонить',
          reasons: ['Телефон или ссылка в тексте', 'Оскорбления', 'Отзыв о товаре, а не о продавце', 'Не относится к сделке'], placeholder: 'Причина' } },
        { t: 'Чат', href: chatUrl(x.conversationId) }
      ], { quote: `«${reply ? x.reply : x.text}»` });
  }
  // 16.12, вариант B: «на проверке» — строкой с цветной полоской и тремя круглыми кнопками (pendCard).
  for (const i of d.pending.items) {
    add('pending', i.updatedAt, i.title, [i.user.name, i.city, ago(i.updatedAt)].filter(Boolean).join(' · '), [
      { t: 'Отклонить', k: 'danger', modal: declineModal(i.id) },
      { t: 'На исправление', k: 'warn', modal: fixModal(i.id) },
      { t: 'Опубликовать', k: 'accent', post: `/api/admin/listings/${i.id}/restore`, ok: 'Опубликовано' }
    ], { l: i, lid: i.id });
  }
  for (const i of d.appeals.items) {
    add('appeal', i.appealAt, i.title, `На исправлении: ${i.rejectReason ? `«${i.rejectReason}»` : 'причина не указана'}`, [
      { t: 'Одобрить', k: 'accent', post: `/api/admin/listings/${i.id}/restore`, ok: 'Опубликовано' },
      { t: 'Отказать', k: 'soft', modal: { title: 'Отказать по апелляции', hint: 'Ответ увидит автор.', url: `/api/admin/listings/${i.id}/appeal-deny`, okLabel: 'Отказать' } },
      { t: 'Открыть', href: `/admin/l/${i.id}` }
    ], { quote: i.appealText ? `«${i.appealText}»` : '', lid: i.id });
  }
  for (const u of d.biz.items) {
    add('biz', 0, u.name, [u.bizPending && 'Статус продавца', u.tmPending && 'Галочка бренда', u.shopPending && 'Витрина магазина'].filter(Boolean).join(' · '), [{ t: 'Проверить', k: 'accent', href: `/admin/u/${u.id}` }]);
  }
  // По срочности — вид задачи, внутри — кто дольше ждёт.
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.at - b.at);
}

const chip = (kind) => html`<span class="inb-kind ${KIND[kind][1]}">${KIND[kind][0]}</span>`;
const btn = (a, i, j) => (a.href ? html`<a class="inb-act ${a.k ? `btn btn-${a.k} btn-sm` : 'inb-link'}" href="${a.href}">${a.t}</a>`
  : html`<button type="button" class="inb-act btn btn-${a.k} btn-sm" data-act="${i}:${j}">${a.t}</button>`);
const card = (x, i) => html`<article class="inb-card">
  <span class="inb-ic">${softIc(KIND[x.kind][2], SOFT[KIND[x.kind][3]])}</span>
  <div class="inb-body">
    <div class="inb-top">${chip(x.kind)}${x.at ? html`<span class="muted">${ago(x.at)}</span>` : ''}</div>
    <div class="inb-main">
      <div class="inb-text"><b>${x.title}</b>${x.meta ? html`<small>${x.meta}</small>` : ''}
        ${x.flag ? html`<p class="inb-flag ${x.warn ? 'warn' : ''}">${ic('warn', 15, 2.3)}<span>${x.flag}</span></p>` : ''}
        ${x.note || x.quote ? html`<p class="inb-note">${x.note}${x.note && x.quote ? html`<br>` : ''}${x.quote}</p>` : ''}</div>
      <div class="inb-acts">${x.a.map((a, j) => btn(a, i, j))}</div>
    </div>
  </div></article>`;

// Риск объявления на проверке: bad — похоже на запрещённое, warn — замечания автопроверки, ok — чисто.
export function riskOf(i) {
  const f = String(i.flags || '').trim();
  if (f) return ['bad', `Похоже на запрещённое: ${f}`];
  const c = (i.checks || []).map((x) => x.text).filter(Boolean);
  return c.length ? ['warn', c.join(' · ')] : ['ok', 'Автопроверка ничего не нашла'];
}
// Строка «на проверке» (вариант B 16.12): фото, название, цена, кто и откуда, причина, «Открыть ›» и ✕ / ✎ / ✓.
// acts — индексы действий для data-act (пульт: «i:j»; раздел «Объявления»: свои data-*).
export const pendCard = (i, meta, acts) => {
  const [risk, why] = riskOf(i);
  return html`<article class="inb-pend r-${risk}">
    <a class="ip-main" href="/admin/l/${i.id}"><span class="ip-ph">${i.photo ? html`<img src="${i.photo}" alt="" loading="lazy">` : ic('image', 24, 1.6)}</span>
      <span class="ip-txt"><b>${i.title}</b><strong>${price(i.price, i.priceUnit)}</strong><small>${meta}</small></span><span class="ip-go">Открыть${ic('right', 15, 2.2)}</span></a>
    <p class="ip-why">${ic(risk === 'ok' ? 'check' : 'warn', 14, 2.4)}<span>${why}</span></p>
    ${i.edited ? html`<p class="ip-edit"><span class="ip-chip">${ic('edit', 12, 2.4)}Изменено</span><span>${i.edited}</span></p>` : ''}
    <div class="mod-dec"><button type="button" class="md-ok" ${raw(acts[2])}>${ic('check', 17, 2.6)}Опубликовать</button>
      <button type="button" class="md-fix" ${raw(acts[1])}>На исправление</button><button type="button" class="md-no" ${raw(acts[0])}>Отклонить</button></div>
  </article>`;
};

// 1.106.0: пачка от одного автора (видео владельца 17.12) — от 3 объявлений на проверке. Карточка перед первым из них:
// «Дмитрий — 12 на проверке» и одно решение на все: на исправление или отклонить. Сами объявления остаются в списке.
export const BATCH_MIN = 3;
export function batchesOf(pending) {
  const by = new Map();
  for (const l of pending) { const b = by.get(l.user.id) || { user: l.user, n: 0, first: l.id }; b.n++; by.set(l.user.id, b); }
  return new Map([...by].filter(([, b]) => b.n >= BATCH_MIN).map(([, b]) => [b.first, b]));
}
export const batchCard = (b) => html`<article class="inb-batch">
  <div class="ib-top"><span class="ib-ic" aria-hidden="true">${ic('copy', 18, 2.2)}</span><div><b>${b.user.name} — ${b.n} ${plural(b.n, 'объявление', 'объявления', 'объявлений')} на проверке</b>
    <p>Много сразу от одного автора — можно решить все одним действием. Автор получит уведомление по каждому.</p></div></div>
  <div class="ib-acts"><button type="button" class="btn btn-soft btn-sm" data-batch-fix="${b.user.id}" data-batch-n="${b.n}">${ic('edit', 15, 2.2)}Все на исправление</button>
    <button type="button" class="btn btn-line btn-sm danger-t" data-batch-decline="${b.user.id}" data-batch-n="${b.n}">${ic('close', 15, 2.4)}Отклонить все</button></div></article>`;
export function bindBatches(root, done = () => render()) {
  $$('[data-batch-fix]', root).forEach((b) => { b.onclick = () => reasonModal({ ...fixModal(0), title: `На исправление — все ${b.dataset.batchN}`, hint: 'Все объявления автора на проверке скроются с показа. Он получит уведомление с причиной и сможет исправить каждое.', url: `/api/admin/users/${b.dataset.batchFix}/pending`, extra: { final: false }, okLabel: 'Отправить все', done }); });
  $$('[data-batch-decline]', root).forEach((b) => { b.onclick = () => reasonModal({ ...declineModal(0), title: `Отклонить все ${b.dataset.batchN}`, hint: 'Все объявления автора на проверке снимутся насовсем: исправить или снова опубликовать их будет нельзя.', url: `/api/admin/users/${b.dataset.batchDecline}/pending`, extra: { final: true }, okLabel: 'Отклонить все', done }); });
}

/** Все задачи по срочности — для ленты и для стопки «Разобрать» (admin-stack.js). */
export async function loadTasks() {
  const L = (s) => api('GET', `/api/admin/listings?status=${s}`);
  const [chats, rep, support, reports, pending, appeals, biz] = await Promise.all([
    api('GET', '/api/admin/chats'), api('GET', '/api/admin/trades'), api('GET', '/api/admin/support'),
    L('reports'), L('pending'), L('appeals'), api('GET', '/api/admin/users?f=biz')]);
  return tasks({ chats, rep, support, reports, pending, appeals, biz });
}

// Лента. short — на пульте телефона: только первая задача и ссылка на весь список.
export async function renderInbox(box, q, { short = false, home = false } = {}) {
  const f = q.get('f') === 'people' ? 'deals' : q.get('f') || ''; // people — ссылка из push об отзыве
  const all = await loadTasks();
  const n = (g) => (g ? all.filter((x) => KIND[x.kind][4] === g).length : all.length);
  const list = short ? all.slice(0, 1) : all.filter((x) => !f || KIND[x.kind][4] === f);
  if ((short || home) && !all.length) { box.innerHTML = ''; return 0; }
  const batches = batchesOf(list.filter((x) => x.l).map((x) => x.l));
  box.innerHTML = String(html`${short ? html`<div class="at-first"><h2>Самое срочное</h2>${all.length > 1 ? html`<a href="/admin?status=tasks">Все ${all.length} списком</a>` : ''}</div>` : html`${home ? html`<div class="at-first"><h2>Все задачи</h2></div>` : html`<div class="adm-head inb-head"><h1>Ждут решения <span>${all.length || ''}</span></h1></div>
    <p class="muted inb-sub">Сначала споры и вызовы поддержки, потом объявления и бизнес</p>`}
    <nav class="inb-filters" aria-label="Что показать">${FILTERS.map(([k, t]) => html`<a class="${k === f ? 'on' : ''}" href="/admin?status=tasks${k ? `&f=${k}` : ''}"${k === f ? raw(' aria-current="page"') : ''}>${t}<b>${n(k)}</b></a>`)}</nav>`}
    <div class="inb-list">${list.length ? list.map((x, i) => (x.l ? html`${batches.has(x.l.id) ? batchCard(batches.get(x.l.id)) : ''}${pendCard(x.l, x.meta, [0, 1, 2].map((j) => `data-act="${i}:${j}"`))}` : card(x, i))) : html`<div class="empty inb-empty">${ic('check', 28, 2.2)}<h3>Всё разобрано</h3><p>Новые задачи появятся здесь сами.</p></div>`}</div>`);
  bindBatches(box);
  $$('[data-act]', box).forEach((b) => {
    b.onclick = async () => {
      const [i, j] = b.dataset.act.split(':').map(Number);
      const a = list[i].a[j];
      if (a.modal) { reasonModal(a.modal); return; } // после решения reasonModal перерисует пульт (и счётчик в меню)
      b.disabled = true;
      try { await api('POST', a.post, a.body || {}); toast(a.ok); render(); } catch (e) { toast(e.message, true); b.disabled = false; }
    };
  });
  return all.length;
}
