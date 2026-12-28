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
import { MY_STATUS, MY_TAG, atTime, shareLink } from './profile.js';
import { ARCHIVE, archiveCard, archiveKind, autoSwitch, bindAuto, dayOf, deleteDraft, draftCard, repostSheet } from './myarchive.js';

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
  const [tone, label] = i.rejectFinal ? ['bad', 'Отклонено'] : MY_TAG[i.status] || MY_TAG.archived;
  const busy = boostBusy(i.boost);
  const free = BOOST.filter(([k]) => !busy[k]);
  const canBoost = boostOn() && ['active', 'pending', 'scheduled'].includes(i.status) && free.length;
  const pinned = i.status === 'active' && pinnedIds().includes(i.id);
  const live = i.status === 'active';
  return html`<article class="air-lcard">
    <div class="air-lph">
      <a href="/l/${i.id}" class="air-limg${i.photo ? ' ph' : ''}" tabindex="-1" aria-hidden="true"${i.photo ? raw(` style="--ph:url('${esc(i.photo)}')"`) : ''}>${i.photo ? html`<img src="${i.photo}" alt="" loading="lazy">` : svg(P.image, 30, 1.3)}</a>
      <span class="air-lchips"><span class="air-lst ${tone}"><i></i>${label}</span>${pinned ? html`<span class="air-lst pin">${tileIc('pushpin', 'green', 11)}Закреплено</span>` : ''}</span>
      <span class="air-lbtns">${live ? html`<a class="air-lbtn" href="/profile/stats/${i.id}" aria-label="Статистика объявления" title="Статистика">${ic('chart', 18, 2)}</a>` : ''}<button type="button" class="air-lbtn" data-more="${i.id}" aria-label="Действия с объявлением">${svg(P.more, 18, 2.2)}</button></span>
    </div>
    <div class="air-lbody">
      ${i.sale ? html`<div class="air-lprice is-sale">${price(i.sale.price, i.priceUnit)}${wasPrice(i.price, i.priceUnit, 'sm')}</div>` : html`<div class="air-lprice">${priceFrom(i.price, i.priceUnit, i.variants && i.variants.priceFrom)}</div>`}
      <a href="/l/${i.id}" class="air-ltitle">${i.title}</a>
      <div class="air-lstats"><span class="air-lcity">${i.city}${live ? '' : ` · ${shortWhen(i.createdAt)}`}</span><span title="Просмотры">${svg(P.eye, 15, 1.8)}<b>${NF.format(i.views)}</b></span><span title="В избранном">${svg(P.heart, 15, 1.8)}<b>${i.favCount}</b></span></div>
      ${live && i.expiresAt ? html`<span class="air-lmeta">Опубликовано ${dayOf(i.createdAt)} · до ${dateShort(i.expiresAt)}</span>` : ''}
      ${i.sale ? html`<span class="ml-promo sale">${saleBadge(i.sale)} до ${saleUntil(i.sale.until)}</span>` : ''}
      ${i.promo ? html`<span class="ml-promo ${i.promo.status}">${ic('megaphone', 13, 2)}${i.promo.status === 'active' ? `Реклама · ещё ${dayWord(Math.max(1, daysLeft(i.promo.endsAt)))}` : 'Реклама'}</span>` : ''}
      ${mlBoostRow(i.boost)}
      ${canBoost ? html`<button type="button" class="air-lboost" data-boost="${i.id}">${tileIc('bolt', 'blue', 17)}<span><b>${free.length < 3 ? 'Добавить продвижение' : 'Продвинуть'}</b><small>${free.length === 3 ? 'XL, рамка или метки' : free.map(([k]) => ({ xl: 'XL', frame: 'рамка', tags: 'метки' })[k]).join(', ')}</small></span><em>от ${rub(Math.min(...free.map(([k]) => boostPrices()[k])))}</em></button>` : ''}
      ${live && i.expiresAt ? autoSwitch(i.autoRenew, i.expiresAt, 'Автопубликация', { id: i.id }) : ''}
      <div class="air-lacts">
        ${live ? html`<button type="button" class="air-lact" data-sold="${i.id}">${ic('check', 16, 2.4)}Продано</button><button type="button" class="air-lact" data-off="${i.id}">${ic('archive', 17, 2)}В архив</button>` : ''}
        ${i.rejectFinal || live ? '' : html`<a class="air-lact ${i.status === 'rejected' ? 'accent' : ''}" href="/edit/${i.id}">${ic('edit', 16, 2)}${i.status === 'rejected' ? 'Исправить' : 'Изменить'}</a>`}
      </div>
      ${i.status === 'scheduled' ? html`<div class="ml-note ok">${ic('clock', 15, 2)} Проверено — опубликуем ${atTime(i.publishAt)} (мск). Видно только вам.</div>` : ''}
      ${i.status === 'pending' ? html`<div class="ml-note warn">${i.flags ? `Проверяем внимательнее: похоже на «${i.flags}». ` : ''}${reviewLine(i.review)}</div>` : ''}
      ${i.rejectFinal ? html`<div class="ml-note bad"><strong>Отклонено модерацией:</strong> ${i.rejectReason || 'причина не указана'}. Исправить или опубликовать снова нельзя — только удалить. Не согласны — напишите в <a href="/messages/support">поддержку</a>.</div>` : ''}
      ${i.status === 'rejected' && !i.rejectFinal ? html`<div class="ml-note bad"><strong>Причина:</strong> ${i.rejectReason || 'не указана'}${i.appealAt ? ' · апелляция отправлена' : ''}${i.appealReply ? html`<br><strong>Ответ на апелляцию:</strong> ${i.appealReply}` : ''}</div>` : ''}
    </div>
  </article>`;
}

const EMPTY = { active: 'Нет опубликованных объявлений.', scheduled: 'Нет объявлений, ждущих выбранного времени.', pending: 'Сейчас ничего не ждёт проверки.', rejected: 'Нет объявлений, которые нужно исправить.', declined: 'Отклонённых объявлений нет.', sold: 'Отметьте объявление «Продано», и оно появится здесь.', off: 'Снятые с публикации объявления появятся здесь.', expired: 'Здесь — те, у которых прошло 30 дней.' };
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

// 1.139.0 (владелец выбрал по макету 27.12): переключатель «Объявления · Черновики · Архив», под ним — статусы этого раздела.
// Проданные живут в Архиве: в «Объявлениях» — только то, что сейчас в работе. Прежние ссылки (?status=sold, archived…) ведут туда же.
const LIVE = ['active', 'scheduled', 'pending', 'rejected', 'declined'];
const stOf = (i) => (i.rejectFinal ? 'declined' : i.status); // 28.12 (владелец): отклонённые — отдельно от тех, что на исправлении
const seg = (tab, n) => html`<div class="my-seg" role="tablist">${[['live', 'Объявления', 'active'], ['drafts', 'Черновики', 'drafts'], ['arch', 'Архив', 'archived']].map(([k, t, st]) => html`<a role="tab" data-st="${st}" aria-selected="${k === tab ? 'true' : 'false'}" class="${k === tab ? 'on' : ''}" href="/profile?status=${st}">${t}${n[k] ? html`<span>${n[k]}</span>` : ''}</a>`)}</div>`;
const chips = (list, cur) => html`<div class="air-tabs ${ARCHIVE[cur] ? 'arc' : ''}" role="tablist">${list.map(([k, t, n]) => html`<a role="tab" data-st="${k}" aria-selected="${k === cur ? 'true' : 'false'}" class="air-tab ${k === cur ? 'on' : ''}" href="/profile?status=${k}">${t}<span>${n}</span></a>`)}</div>`;
const empty = (t, p) => html`<div class="pf-empty sm"><h3>${t}</h3><p>${p}</p></div>`;

export function renderMyListings(items, drafts, status, reload) {
  const live = items.filter((i) => LIVE.includes(stOf(i))); const arch = items.filter((i) => !LIVE.includes(stOf(i)));
  const tab = status === 'drafts' ? 'drafts' : ARCHIVE[status] ? 'arch' : 'live';
  const st = tab === 'live' && !LIVE.includes(status) ? 'active' : status;
  const of = (k) => live.filter((i) => stOf(i) === k);
  const kind = (k) => arch.filter((i) => k === 'archived' || archiveKind(i) === k);
  const show = tab === 'live' ? of(st) : kind(st);
  const body = tab === 'drafts'
    ? (drafts.length ? html`<p class="my-note">Незаконченные объявления, видны только вам</p><div class="my-grid">${drafts.map(draftCard)}</div>` : empty('Черновиков нет', 'Начните объявление и закройте — оно само сохранится здесь на 30 дней.'))
    : tab === 'arch'
      ? (arch.length ? html`${chips(Object.keys(ARCHIVE).filter((k) => k === 'archived' || k === st || kind(k).length).map((k) => [k, ARCHIVE[k], kind(k).length]), st)}${show.length ? html`<div class="my-grid">${show.map(archiveCard)}</div>` : empty('Здесь пусто', EMPTY[st])}` : empty('Архив пуст', 'Снятые и проданные объявления появятся здесь. Любое можно опубликовать снова.'))
      : (live.length ? html`${chips(LIVE.filter((k) => k === 'active' || k === st || of(k).length).map((k) => [k, MY_STATUS[k], of(k).length]), st)}${show.length ? html`<div class="air-lgrid">${show.map(card)}${st === 'active' ? newTile() : ''}</div>` : empty('Здесь пусто', EMPTY[st])}`
        : items.length ? html`<div class="air-lgrid">${newTile()}</div>` : firstListing());
  $('#box').innerHTML = String(html`${items.length || drafts.length ? seg(tab, { live: live.length, drafts: drafts.length, arch: arch.length }) : ''}${body}`);
  // Раздел и статус меняются на месте: страница не перескакивает наверх, адрес — для «Назад» и обновления.
  $$('#box [data-st]').forEach((a) => { a.onclick = (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); history.replaceState(history.state, '', a.getAttribute('href')); S.here = location.pathname + location.search; renderMyListings(items, drafts, a.dataset.st, reload); }; });
  // Пока пусто — «Разместить» в заголовке не дублирует кнопку в карточке.
  const head = document.querySelector('.air-mhead [href="/new"]');
  if (head) head.classList.toggle('hidden', !items.length && !drafts.length);
  const byId = Object.fromEntries(items.map((i) => [String(i.id), i]));
  const setStatus = async (i, to, msg, back) => {
    try {
      await api('PATCH', `/api/listings/${i.id}`, { status: to });
      // «Вернуть» — как было: прежние дата и срок (keep).
      toast(msg, false, back && { label: 'Вернуть', run: async () => { try { await api('PATCH', `/api/listings/${i.id}`, { status: 'active', keep: true }); } catch (e) { toast(e.message, true); } reload(); } });
      reload();
    } catch (e) { toast(e.message, true); }
  };
  const sold = (i) => setStatus(i, 'sold', 'Продано. Объявление в Архиве', true);
  const off = (i) => setStatus(i, 'archived', 'Снято. Объявление в Архиве', true);
  bindAuto(byId);
  $$('[data-repost]').forEach((b) => { b.onclick = () => repostSheet(byId[b.dataset.repost], reload); });
  $$('[data-sold]').forEach((b) => { b.onclick = () => sold(byId[b.dataset.sold]); });
  $$('[data-off]').forEach((b) => { b.onclick = () => off(byId[b.dataset.off]); });
  $$('[data-draft-del]').forEach((b) => { b.onclick = () => deleteDraft(b.dataset.draftDel, reload); });
  $$('[data-boost]').forEach((b) => { b.onclick = () => { const i = byId[b.dataset.boost]; boostModal(i.id, i.title, i.promo); }; });
  $$('[data-more]').forEach((b) => {
    b.onclick = () => {
      const i = byId[b.dataset.more];
      const acts = [{ icon: 'eye', label: 'Открыть объявление', href: `/l/${i.id}` }, ...(i.rejectFinal ? [] : [{ icon: 'edit', label: i.status === 'rejected' ? 'Исправить' : 'Изменить', href: `/edit/${i.id}` }])];
      if (['active', 'sold', 'archived'].includes(i.status)) acts.splice(1, 0, { icon: 'chart', label: 'Статистика', href: `/profile/stats/${i.id}` });
      if (i.status === 'active') acts.push({ icon: 'check', label: 'Отметить «Продано»', run: () => sold(i) }, { icon: 'archive', label: 'Снять с публикации', run: () => off(i) });
      if (i.status === 'sold' || i.status === 'archived') acts.push({ icon: 'refresh', label: 'Опубликовать снова', run: () => repostSheet(i, reload) });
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
