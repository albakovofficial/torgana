// 1.108.0: витрина магазина на проверке (lib/shop-review.js) — в карточке пользователя у модератора: было → стало
// по каждому полю, ссылки открываются для проверки; «Одобрить» — покупатели увидят, «Вернуть» — с причиной для продавца.
import { $, api, html, when } from './core.js';
import { ic } from './icons.js';
import { reasonModal, toast } from './ui.js';
import { render } from './router.js';

const val = (x, v) => (x.key === 'cover' ? (v ? html`<img src="${v}" alt="" class="shr-cover">` : html`<i class="muted">нет</i>`)
  : x.key === 'site' && v ? html`<a href="${v}" target="_blank" rel="noopener nofollow">${v}</a>` : v ? html`<span class="shr-text">${v}</span>` : html`<i class="muted">пусто</i>`);

export function shopReviewBlock(u) {
  const r = u.shopReview;
  if (!r) return '';
  return html`<div class="adm-biz is-${r.status === 'pending' ? 'pending' : 'rejected'}" id="shop-review">
    <div class="adm-biz-head"><b>${ic('store', 16)} Витрина: изменения</b><span class="pf-badge ${r.status === 'pending' ? 'warn' : 'bad'}">${r.status === 'pending' ? 'на проверке' : 'возвращена на исправление'}</span></div>
    <p class="muted" style="margin:0;font-size:13px">Отправлено ${when(r.at)}. Покупатели видят прежнюю витрину, пока вы не одобрите. Проверьте ссылки, телефоны и адреса в тексте — нет ли перевода в мессенджеры, предоплаты по ссылке или чужого бренда.</p>
    <div class="shr-list">${r.diff.map((x) => html`<div class="shr-row"><b>${x.label}</b><div class="shr-was">${val(x, x.was)}</div><div class="shr-now">${val(x, x.now)}</div></div>`)}</div>
    ${r.note ? html`<div class="muted" style="font-size:14px">Причина возврата: ${r.note}</div>` : ''}
    ${r.status === 'pending' ? html`<div class="adm-person-act"><button class="btn btn-accent btn-sm" data-shop-ok>Одобрить витрину</button><button class="btn btn-line btn-sm" data-shop-no>Вернуть на исправление</button></div>` : ''}
  </div>`;
}

export function bindShopReview(u) {
  const ok = $('[data-shop-ok]'); const no = $('[data-shop-no]');
  if (ok) ok.onclick = async () => { ok.disabled = true; try { await api('POST', `/api/admin/users/${u.id}/shop/review`, { decision: 'approve' }); toast('Витрина одобрена — продавец получил уведомление'); render(); } catch (e) { toast(e.message, true); ok.disabled = false; } };
  if (no) no.onclick = () => reasonModal({ title: 'Вернуть витрину на исправление', hint: 'Причину увидит продавец. Покупатели так и будут видеть прежнюю витрину.', url: `/api/admin/users/${u.id}/shop/review`, okLabel: 'Вернуть', extra: { decision: 'reject' },
    reasons: ['Ссылка ведёт на сторонний сайт оплаты или мессенджер', 'В описании телефоны или просьба писать вне Торганы', 'Обложка не подходит: чужой бренд, реклама, текст', 'Описание вводит покупателей в заблуждение', 'Адрес или часы работы не похожи на настоящие'], placeholder: 'Что исправить — для продавца' });
}
