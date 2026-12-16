// «Мои объявления» — 1.100.0, дизайн «Воздух»: вкладки по статусам и крупные карточки. Под фото — цена, название,
// город; строка «просмотры · в избранном · до …», полоска «Продвинуть» и кнопки «Продано» / «Изменить».
// Остальное (статистика, скидка, закрепить, поделиться, удалить…) — в «⋯», как раньше.
import { $, $$, PAY, S, api, dateShort, esc, html, lpath, price, raw, rub, shortWhen, NF } from './core.js';
import { P, ic, svg } from './icons.js';
import { openModal, toast } from './ui.js';
import { reviewLine } from './messages.js';
import { appealModal } from './listing.js';
import { deleteListing } from './editor.js';
import { BOOST, boostBusy, boostOn, boostPrices, mlBoostRow } from './boost.js';
import { boostModal } from './boost-modal.js';
import { priceFrom } from './variants.js';
import { openSale, saleBadge, saleUntil, wasPrice } from './sale.js';
import { dayWord, daysLeft, setPin } from './business.js';
import { tileIc } from './cover.js';
import { MY_STATUS, MY_TAG, atTime, isExpired, shareLink } from './profile.js';

const pinnedIds = () => (S.user && S.user.shop ? S.user.shop.pins || [] : []);
const canPin = () => !!(S.user && S.user.shop && (S.user.shop.official || S.user.shop.plan === 'pro'));
// 1.95.0: скидки на товары — в тарифах «Магазин» и «Магазин Про».
const canSale = () => !!(S.user && S.user.plan);

// Меню действий: на телефоне выезжает снизу, на компьютере — окно по центру.
export function actionSheet(title, items) {
  openModal(String(html`<div class="sheet-title">${title}</div>
    <div class="sheet-list">${items.map((it, i) => (it.href
      ? html`<a class="sheet-item ${it.danger ? 'danger' : ''}" href="${it.href}">${ic(it.icon, 20)}<span>${it.label}</span></a>`
      : html`<button type="button" class="sheet-item ${it.danger ? 'danger' : ''}" data-i="${i}">${ic(it.icon, 20)}<span>${it.label}</span></button>`))}</div>
    <button type="button" class="btn btn-soft sheet-cancel" data-x>Отмена</button>`), (m, close) => {
    m.classList.add('sheet'); m.parentElement.classList.add('sheet-back');
    $('[data-x]', m).onclick = close;
    $$('.sheet-item', m).forEach((b) => { b.addEventListener('click', () => { close(); if (b.dataset.i !== undefined) items[Number(b.dataset.i)].run(); }); });
  });
}

function card(i) {
  const [tone, label] = isExpired(i) ? ['off', 'Срок истёк'] : i.rejectFinal ? ['bad', 'Отклонено'] : MY_TAG[i.status] || MY_TAG.archived;
  const busy = boostBusy(i.boost);
  const free = BOOST.filter(([k]) => !busy[k]);
  const canBoost = boostOn() && ['active', 'pending', 'scheduled'].includes(i.status) && !isExpired(i) && free.length;
  const pinned = i.status === 'active' && pinnedIds().includes(i.id);
  const stats = ['active', 'sold', 'archived'].includes(i.status);
  return html`<article class="air-lcard">
    <div class="air-lph">
      <a href="/l/${i.id}" class="air-limg${i.photo ? ' ph' : ''}" tabindex="-1" aria-hidden="true"${i.photo ? raw(` style="--ph:url('${esc(i.photo)}')"`) : ''}>${i.photo ? html`<img src="${i.photo}" alt="" loading="lazy">` : svg(P.image, 30, 1.3)}</a>
      <span class="air-lchips"><span class="air-lst ${tone}"><i></i>${label}</span>${pinned ? html`<span class="air-lst pin">${tileIc('pushpin', 'green', 11)}Закреплено</span>` : ''}</span>
      <span class="air-lbtns">${stats ? html`<a class="air-lbtn" href="/profile/stats/${i.id}" aria-label="Статистика объявления" title="Статистика">${ic('chart', 18, 2)}</a>` : ''}<button type="button" class="air-lbtn" data-more="${i.id}" aria-label="Действия с объявлением">${svg(P.more, 18, 2.2)}</button></span>
    </div>
    <div class="air-lbody">
      ${i.sale ? html`<div class="air-lprice is-sale">${price(i.sale.price, i.priceUnit)}${wasPrice(i.price, i.priceUnit, 'sm')}</div>` : html`<div class="air-lprice">${priceFrom(i.price, i.priceUnit, i.variants && i.variants.priceFrom)}</div>`}
      <a href="/l/${i.id}" class="air-ltitle">${i.title}</a>
      <span class="air-lmeta">${i.city} · ${shortWhen(i.createdAt)}</span>
      ${i.sale ? html`<span class="ml-promo sale">${saleBadge(i.sale)} до ${saleUntil(i.sale.until)}</span>` : ''}
      ${i.promo ? html`<span class="ml-promo ${i.promo.status}">${ic('megaphone', 13, 2)}${i.promo.status === 'active' ? `Реклама · ещё ${dayWord(Math.max(1, daysLeft(i.promo.endsAt)))}` : 'Реклама'}</span>` : ''}
      <div class="air-lstats"><span title="Просмотры">${svg(P.eye, 15, 1.8)}<b>${NF.format(i.views)}</b><em> просмотров</em></span><span title="В избранном">${svg(P.heart, 15, 1.8)}<b>${i.favCount}</b><em> в избранном</em></span>
        ${i.status === 'active' && i.expiresAt ? html`<span class="air-luntil" title="Объявление висит 30 дней, потом его можно бесплатно опубликовать снова">${ic('clock', 15, 1.8)}до ${dateShort(i.expiresAt)}</span>` : ''}</div>
      ${mlBoostRow(i.boost)}
      ${canBoost ? html`<button type="button" class="air-lboost" data-boost="${i.id}">${tileIc('bolt', 'blue', 17)}<span><b>${free.length < 3 ? 'Добавить продвижение' : 'Продвинуть'}</b><small>${free.length === 3 ? 'XL, рамка или метки' : free.map(([k]) => ({ xl: 'XL', frame: 'рамка', tags: 'метки' })[k]).join(', ')}</small></span><em>от ${rub(Math.min(...free.map(([k]) => boostPrices()[k])))}</em></button>` : ''}
      <div class="air-lacts">
        ${i.status === 'active' ? html`<button type="button" class="air-lact" data-sold="${i.id}">${ic('check', 16, 2.4)}Продано</button>` : ''}
        ${isExpired(i) ? html`<button type="button" class="air-lact accent" data-repost="${i.id}">${ic('refresh', 16, 2.2)}Опубликовать снова</button>` : ''}
        ${i.rejectFinal ? '' : html`<a class="air-lact ${i.status === 'rejected' ? 'accent' : ''}" href="/edit/${i.id}">${ic('edit', 16, 2)}${i.status === 'rejected' ? 'Исправить' : 'Изменить'}</a>`}
      </div>
      ${i.status === 'scheduled' ? html`<div class="ml-note ok">${ic('clock', 15, 2)} Проверено — опубликуем ${atTime(i.publishAt)} (мск). Видно только вам.</div>` : ''}
      ${isExpired(i) ? html`<div class="ml-note soft">Прошло 30 дней, объявление снято. Если ещё актуально — опубликуйте снова: бесплатно, окажется среди свежих.</div>` : ''}
      ${i.status === 'pending' ? html`<div class="ml-note warn">${i.flags ? `Проверяем внимательнее: похоже на «${i.flags}». ` : ''}${reviewLine(i.review)}</div>` : ''}
      ${i.rejectFinal ? html`<div class="ml-note bad"><strong>Отклонено модерацией:</strong> ${i.rejectReason || 'причина не указана'}. Исправить или опубликовать снова нельзя — только удалить. Не согласны — напишите в <a href="/messages/support">поддержку</a>.</div>` : ''}
      ${i.status === 'rejected' && !i.rejectFinal ? html`<div class="ml-note bad"><strong>Причина:</strong> ${i.rejectReason || 'не указана'}${i.appealAt ? ' · апелляция отправлена' : ''}${i.appealReply ? html`<br><strong>Ответ на апелляцию:</strong> ${i.appealReply}` : ''}</div>` : ''}
    </div>
  </article>`;
}

const EMPTY = { active: 'Нет опубликованных объявлений.', scheduled: 'Нет объявлений, ждущих выбранного времени.', pending: 'Сейчас ничего не ждёт проверки.', rejected: 'Нет объявлений, которые нужно исправить.', sold: 'Отметьте объявление «Продано», и оно появится здесь.', archived: 'Снятые с публикации объявления появятся здесь.' };
// 16.12, вариант A «Стопка»: пока объявлений нет — заготовки карточек веером, три шага и одна кнопка.
const ghost = (cls) => html`<span class="air-ghost ${cls}"><i></i><b></b><s></s></span>`;
const firstListing = () => html`<div class="air-card air-first">
    <div class="air-stack" aria-hidden="true">${ghost('l')}${ghost('r')}${ghost('c')}<span class="air-stack-plus">${ic('plus', 22, 2.6)}</span></div>
    <h3>Ваше первое объявление</h3>
    <p>Бесплатно и без лимитов. Модератор проверит за несколько часов.</p>
    <ol class="air-steps"><li><b>1</b>Фото</li><li><b>2</b>Цена и город</li><li><b>3</b>Готово</li></ol>
    <a class="air-cta" href="/new">${ic('plus', 19, 2.4)}Разместить объявление</a>
  </div>`;
const newTile = () => html`<a class="air-lnew" href="/new">${tileIc('plus', 'blue', 26)}<b>Новое объявление</b><small>Бесплатно, за пару минут</small></a>`;

export function renderMyListings(items, status, reload) {
  const groups = { active: [], scheduled: [], pending: [], rejected: [], sold: [], archived: [] };
  items.forEach((i) => (groups[i.status] || groups.archived).push(i));
  const list = groups[status] || [];
  $('#box').innerHTML = String(html`
    ${items.length ? html`<div class="air-tabs" role="tablist">${Object.keys(MY_STATUS).filter((k) => k !== 'scheduled' || groups.scheduled.length || status === k).map((k) => html`<a role="tab" aria-selected="${k === status ? 'true' : 'false'}" class="air-tab ${k === status ? 'on' : ''}" href="/profile?status=${k}">${MY_STATUS[k]}<span>${groups[k].length}</span></a>`)}</div>` : ''}
    ${list.length ? html`<div class="air-lgrid">${list.map(card)}${status === 'active' ? newTile() : ''}</div>`
    : status === 'active' && !items.length ? firstListing()
    : html`<div class="pf-empty sm"><h3>Здесь пусто</h3><p>${EMPTY[status]}</p></div>`}`);
  // Пока пусто — «Разместить» в заголовке не дублирует кнопку в карточке.
  const head = document.querySelector('.air-mhead [href="/new"]');
  if (head) head.classList.toggle('hidden', !items.length);
  const byId = Object.fromEntries(items.map((i) => [String(i.id), i]));
  const setStatus = async (i, st, msg) => { try { await api('PATCH', `/api/listings/${i.id}`, { status: st }); toast(msg); reload(); } catch (e) { toast(e.message, true); } };
  $$('[data-repost]').forEach((b) => { b.onclick = () => setStatus(byId[b.dataset.repost], 'active', 'Снова опубликовано — на 30 дней'); });
  $$('[data-sold]').forEach((b) => { b.onclick = () => setStatus(byId[b.dataset.sold], 'sold', 'Отмечено как проданное'); });
  $$('[data-boost]').forEach((b) => { b.onclick = () => { const i = byId[b.dataset.boost]; boostModal(i.id, i.title, i.promo); }; });
  $$('[data-more]').forEach((b) => {
    b.onclick = () => {
      const i = byId[b.dataset.more];
      const acts = [{ icon: 'eye', label: 'Открыть объявление', href: `/l/${i.id}` }, ...(i.rejectFinal ? [] : [{ icon: 'edit', label: i.status === 'rejected' ? 'Исправить' : 'Изменить', href: `/edit/${i.id}` }])];
      if (['active', 'sold', 'archived'].includes(i.status)) acts.splice(1, 0, { icon: 'chart', label: 'Статистика', href: `/profile/stats/${i.id}` });
      if (i.status === 'active') acts.push({ icon: 'check', label: 'Отметить «Продано»', run: () => setStatus(i, 'sold', 'Отмечено как проданное') }, { icon: 'pause', label: 'Снять с публикации', run: () => setStatus(i, 'archived', 'Снято с публикации') });
      if (i.status === 'sold' || i.status === 'archived') acts.push({ icon: 'refresh', label: 'Опубликовать снова', run: () => setStatus(i, 'active', 'Снова опубликовано') });
      if (i.status === 'scheduled') acts.push({ icon: 'refresh', label: 'Опубликовать сейчас', run: () => setStatus(i, 'active', 'Опубликовано') }, { icon: 'pause', label: 'Не публиковать', run: () => setStatus(i, 'archived', 'Публикация отменена') });
      if (i.status === 'rejected' && !i.appealAt && !i.appealReply) acts.push({ icon: 'chat', label: 'Подать апелляцию', run: () => appealModal(i.id, reload) });
      if (PAY && ['active', 'pending', 'scheduled'].includes(i.status) && (boostOn() || i.promo || (i.boost || []).length)) acts.splice(1, 0, { icon: 'trend', label: 'Продвинуть', run: () => boostModal(i.id, i.title, i.promo) });
      if (canSale() && i.price !== null && ['active', 'pending', 'scheduled', 'archived'].includes(i.status)) acts.splice(1, 0, { icon: 'sale', label: i.sale ? `Скидка −${i.sale.pct}%` : 'Поставить скидку', run: () => openSale(i, () => reload()) });
      if (i.status === 'active') acts.push({ icon: 'share', label: 'Поделиться', run: () => shareLink(`${location.origin}${lpath(i)}`, i.title) });
      // 1.49.0: «Магазин Про» — до 3 объявлений в начале витрины.
      if (i.status === 'active' && canPin()) {
        const on = pinnedIds().includes(i.id);
        acts.push({ icon: 'pushpin', label: on ? 'Открепить с витрины' : 'Закрепить на витрине', run: async () => { if (await setPin(i.id, !on)) reload(); } });
      }
      acts.push({ icon: 'trash', label: 'Удалить', danger: true, run: async () => { if (await deleteListing(i.id)) reload(); } });
      actionSheet(i.title, acts);
    };
  });
}
