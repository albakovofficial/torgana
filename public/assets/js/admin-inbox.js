// 1.78.0: пульт модерации — одна лента «Ждут решения» (решение владельца 12 декабря, холст «Торгана — модерация»).
// Вместо семи очередей — все задачи вперемешку по срочности: позвали поддержку и споры, вопросы в поддержку,
// рассылки, жалобы на объявления, подозрительные сделки, проверка, апелляции, бизнес. Решение — прямо в ленте:
// две кнопки, третья — ссылкой («Открыть», «Чат»). Данные — из тех же запросов, что у разделов (ничего не считаем дважды).
import { $$, api, html, plural, price, raw } from './core.js';
import { ic } from './icons.js';
import { reasonModal, toast } from './ui.js';
import { render } from './router.js';
import { tileIc } from './cover.js';
import { REASONS } from './admin.js';

// Вид задачи: [подпись, цвет плашки, значок, цвет значка, группа фильтра]
const KIND = {
  help: ['Позвали поддержку', 'red', 'headset', 'red', 'people'],
  issue: ['Спор по сделке', 'red', 'handshake', 'red', 'people'],
  support: ['Вопрос в поддержку', 'violet', 'chat', 'purple', 'people'],
  spam: ['Рассылка', 'amber', 'megaphone', 'yellow', 'people'],
  report: ['Жалоба', 'amber', 'flag', 'yellow', 'listings'],
  deal: ['Проверить сделку', 'amber', 'handshake', 'yellow', 'people'],
  pending: ['Проверка', 'blue', 'inbox', 'blue', 'listings'],
  appeal: ['Апелляция', 'amber', 'reply', 'yellow', 'listings'],
  biz: ['Бизнес', 'violet', 'shield', 'purple', 'biz']
};
const ORDER = Object.keys(KIND);
const FILTERS = [['', 'Все'], ['people', 'Люди'], ['listings', 'Объявления'], ['biz', 'Бизнес']];
const ROLE = { seller: 'продавца', buyer: 'покупателя' };

const ago = (t) => {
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
      { t: 'Подтвердить', k: 'danger', modal: { title: 'Подтвердить жалобу', hint: 'Коротко — что подтвердилось. Увидят обе стороны; уровень второй стороны снизится на 90 дней.', url: `/api/admin/issues/${r.id}`, extra: { decision: 'confirm' }, okLabel: 'Подтвердить', placeholder: 'Что подтвердилось' } },
      { t: 'Не подтвердилась', k: 'soft', modal: { title: 'Жалоба не подтвердилась', hint: 'Комментарий увидит автор жалобы — можно не писать.', url: `/api/admin/issues/${r.id}`, extra: { decision: 'dismiss' }, okLabel: 'Готово', minText: 0, danger: false, placeholder: 'Комментарий — необязательно' } },
      { t: 'Чат', href: chatUrl(r.conversationId) }
    ], { note: r.text ? `${r.text}${r.reply ? '' : ' — вторая сторона ещё не объяснилась'}` : '', quote: r.reply ? `Ответ: ${r.reply}` : '' });
  }
  for (const t of d.support.items.filter((x) => x.waiting)) {
    add('support', t.updatedAt, t.user.name, t.pro ? 'Магазин Про · ждёт ответа' : 'Ждёт ответа', [{ t: 'Ответить', k: 'accent', href: `/admin?status=support&t=${t.id}` }], { note: t.lastBody });
  }
  for (const i of d.reports.items) {
    add('report', i.updatedAt, i.title, lmeta(i, `${i.reports} ${plural(i.reports, 'жалоба', 'жалобы', 'жалоб')}`), [
      { t: 'Снять с публикации', k: 'danger', modal: { title: 'Снять с публикации', hint: 'Причину увидит автор.', url: `/api/admin/listings/${i.id}/reject`, okLabel: 'Снять', reasons: REASONS, minText: 0, placeholder: 'Причина для автора — необязательно' } },
      { t: 'Нарушений нет', k: 'soft', modal: { title: 'Закрыть жалобы', hint: 'Объявление останется опубликованным. Комментарий видят только модераторы.', url: `/api/admin/listings/${i.id}/reports/dismiss`, okLabel: 'Закрыть жалобы', minText: 0, danger: false, placeholder: 'Например: проверили — нарушений нет' } },
      { t: 'Открыть', href: `/admin/l/${i.id}` }
    ]);
  }
  for (const x of d.rep.deals) {
    add('deal', x.at, `«${x.title}»`, `${x.seller ? x.seller.name : ''} ← ${x.buyer ? x.buyer.name : ''}`, [
      { t: 'Засчитать', k: 'accent', post: `/api/admin/deals/${x.id}`, body: { decision: 'count' }, ok: 'Засчитана' },
      { t: 'Не засчитывать', k: 'soft', post: `/api/admin/deals/${x.id}`, body: { decision: 'drop' }, ok: 'Не засчитана' },
      { t: 'Чат', href: chatUrl(x.conversationId) }
    ], { flag: x.flagText, warn: true });
  }
  for (const i of d.pending.items) {
    add('pending', i.updatedAt, i.title, lmeta(i), [
      { t: 'Опубликовать', k: 'accent', post: `/api/admin/listings/${i.id}/restore`, ok: 'Опубликовано' },
      { t: 'Отклонить', k: 'danger', modal: { title: 'Отклонить объявление', hint: 'Причину увидит автор. Её можно не писать — тогда автор увидит «Причина не указана».', url: `/api/admin/listings/${i.id}/reject`, okLabel: 'Отклонить', reasons: REASONS, minText: 0, placeholder: 'Причина для автора — необязательно' } },
      { t: 'Открыть', href: `/admin/l/${i.id}` }
    ], { flag: i.flags ? `Похоже на запрещённое: ${i.flags}` : (i.checks || []).map((c) => c.text).join(' · '), warn: !i.flags });
  }
  for (const i of d.appeals.items) {
    add('appeal', i.appealAt, i.title, `Отклонено: ${i.rejectReason ? `«${i.rejectReason}»` : 'причина не указана'}`, [
      { t: 'Одобрить', k: 'accent', post: `/api/admin/listings/${i.id}/restore`, ok: 'Опубликовано' },
      { t: 'Отказать', k: 'soft', modal: { title: 'Отказать по апелляции', hint: 'Ответ увидит автор.', url: `/api/admin/listings/${i.id}/appeal-deny`, okLabel: 'Отказать' } },
      { t: 'Открыть', href: `/admin/l/${i.id}` }
    ], { quote: i.appealText ? `«${i.appealText}»` : '' });
  }
  for (const u of d.biz.items) {
    add('biz', 0, u.name, [u.bizPending && 'Проверка ИП или компании', u.tmPending && 'Галочка бренда'].filter(Boolean).join(' · '), [{ t: 'Проверить', k: 'accent', href: `/admin/u/${u.id}` }]);
  }
  // По срочности — вид задачи, внутри — кто дольше ждёт.
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.at - b.at);
}

const chip = (kind) => html`<span class="inb-kind ${KIND[kind][1]}">${KIND[kind][0]}</span>`;
const btn = (a, i, j) => (a.href ? html`<a class="inb-act ${a.k ? `btn btn-${a.k} btn-sm` : 'inb-link'}" href="${a.href}">${a.t}</a>`
  : html`<button type="button" class="inb-act btn btn-${a.k} btn-sm" data-act="${i}:${j}">${a.t}</button>`);
const card = (x, i) => html`<article class="inb-card">
  <span class="inb-ic">${tileIc(KIND[x.kind][2], KIND[x.kind][3], 20)}</span>
  <div class="inb-body">
    <div class="inb-top">${chip(x.kind)}${x.at ? html`<span class="muted">${ago(x.at)}</span>` : ''}</div>
    <div class="inb-main">
      <div class="inb-text"><b>${x.title}</b>${x.meta ? html`<small>${x.meta}</small>` : ''}
        ${x.flag ? html`<p class="inb-flag ${x.warn ? 'warn' : ''}">${ic('warn', 15, 2.3)}<span>${x.flag}</span></p>` : ''}
        ${x.note || x.quote ? html`<p class="inb-note">${x.note}${x.note && x.quote ? html`<br>` : ''}${x.quote}</p>` : ''}</div>
      <div class="inb-acts">${x.a.map((a, j) => btn(a, i, j))}</div>
    </div>
  </div></article>`;

export async function renderInbox(box, q) {
  const f = q.get('f') || '';
  const L = (s) => api('GET', `/api/admin/listings?status=${s}`);
  const [chats, rep, support, reports, pending, appeals, biz] = await Promise.all([
    api('GET', '/api/admin/chats'), api('GET', '/api/admin/reputation'), api('GET', '/api/admin/support'),
    L('reports'), L('pending'), L('appeals'), api('GET', '/api/admin/users?f=biz')]);
  const all = tasks({ chats, rep, support, reports, pending, appeals, biz });
  const n = (g) => (g ? all.filter((x) => KIND[x.kind][4] === g).length : all.length);
  const list = all.filter((x) => !f || KIND[x.kind][4] === f);
  box.innerHTML = String(html`<div class="adm-head inb-head"><h1>Ждут решения <span>${all.length || ''}</span></h1></div>
    <p class="muted inb-sub">Сначала споры и вызовы поддержки, потом объявления и бизнес</p>
    <nav class="inb-filters" aria-label="Что показать">${FILTERS.map(([k, t]) => html`<a class="${k === f ? 'on' : ''}" href="/admin${k ? `?f=${k}` : ''}"${k === f ? raw(' aria-current="page"') : ''}>${t}<b>${n(k)}</b></a>`)}</nav>
    <div class="inb-list">${list.length ? list.map(card) : html`<div class="empty inb-empty">${ic('check', 28, 2.2)}<h3>Всё разобрано</h3><p>Новые задачи появятся здесь сами.</p></div>`}</div>`);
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
