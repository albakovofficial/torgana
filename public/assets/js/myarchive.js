// «Мои объявления» — разделы «Черновики» и «Архив» (1.139.0, владелец выбрал по макету 27.12): небольшие карточки в ряд,
// окно «Опубликовать снова» (новая дата, срок и автопубликация) и выбор черновика, когда нажали «Разместить».
import { $, $$, S, api, dateShort, html, plural, price, shortWhen } from './core.js';
import { P, ic, svg } from './icons.js';
import { openModal, toast } from './ui.js';
import { priceFrom } from './variants.js';
import { go } from './router.js';
import { isExpired } from './profile.js';

const DAY = 24 * 3600 * 1000;
// «сегодня», «вчера», дальше — число: в этих карточках важна сама дата.
export const dayOf = (ts) => { const w = shortWhen(ts); return /^(сегодня|вчера)$/.test(w) ? w : dateShort(ts); };
const pic = (src) => (src ? html`<img src="${src}" alt="" loading="lazy">` : html`${svg(P.image, 24, 1.5)}<small>Нет фото</small>`);

// ================= архив =================
// Снятые, те, у кого прошло 30 дней, и проданные — всё, чего покупатели не видят (проданные — с пометкой).
export const ARCHIVE = { archived: 'Все', off: 'Сняты', expired: 'Истекли', sold: 'Проданы' };
export const archiveKind = (i) => (i.status === 'sold' ? 'sold' : isExpired(i) ? 'expired' : 'off');
const KIND = { off: ['', 'Снято'], expired: ['wait', 'Истекло'], sold: ['ok', 'Продано'] };

export const archiveCard = (i) => {
  const k = archiveKind(i);
  return html`<article class="mls-row old">
    <div class="mls-top"><a class="mls-ph" href="/l/${i.id}" tabindex="-1" aria-hidden="true">${pic(i.photo)}</a>
      <div class="mls-txt"><a class="mls-nm" href="/l/${i.id}">${i.title}</a><b class="mls-pr">${priceFrom(i.price, i.priceUnit, i.variants && i.variants.priceFrom)}</b>
        <span class="mls-tag ${KIND[k][0]}"><i></i>${KIND[k][1]} ${dayOf(k === 'expired' ? i.expiresAt : i.updatedAt)}</span>
        <span class="mls-sub">${i.expiresAt ? 'Опубликовано' : 'Создано'} ${dayOf(i.createdAt)}</span></div></div>
    <div class="air-lacts"><button type="button" class="air-lact accent" data-repost="${i.id}">${ic('refresh', 16, 2.2)}Опубликовать снова</button><button type="button" class="mls-more" data-more="${i.id}" aria-label="Действия с объявлением">${svg(P.more, 18, 2.2)}</button></div>
  </article>`;
};

// Переключатель «Автопубликация»: включён — через 30 дней объявление выйдет снова с новой датой, выключен — уйдёт в Архив.
export const autoText = (on, until) => (on ? `${dateShort(until)} выложим снова` : `${dateShort(until)} уйдёт в Архив`);
export const autoSwitch = (on, until, title = 'Автопубликация', attrs = {}) => html`<label class="switch my-auto"><span><b>${title}</b><small data-auto-t>${autoText(on, until)}</small></span><input type="checkbox" role="switch" data-auto="${attrs.id || ''}" ${on ? 'checked' : ''}><span class="track"></span></label>`;
export function bindAuto(byId, root = document) {
  $$('.my-auto [data-auto]', root).forEach((x) => {
    const i = byId[x.dataset.auto]; if (!i) return;
    x.onchange = async () => {
      const show = () => { x.checked = i.autoRenew; $('[data-auto-t]', x.closest('.my-auto')).textContent = autoText(i.autoRenew, i.expiresAt); };
      i.autoRenew = x.checked; show();
      try { await api('PATCH', `/api/listings/${i.id}`, { autoRenew: i.autoRenew }); } catch (e) { i.autoRenew = !i.autoRenew; show(); toast(e.message, true); }
    };
  });
}

// Окно «Опубликовать снова». Дата новая и снова 30 дней — не чаще раза в 7 дней (renewAt, lib/listings.js); раньше — прежние.
export function repostSheet(i, done) {
  const t = Date.now();
  const fresh = i.status === 'scheduled' || isExpired(i) || t >= (i.renewAt || 0);
  const until = fresh || !i.expiresAt ? t + 30 * DAY : i.expiresAt;
  openModal(String(html`<div class="mls-re"><h2>Опубликовать снова</h2><p>${i.title} · ${price(i.price, i.priceUnit)}</p>
    <dl class="mls-dates"><div><dt>Дата публикации</dt><dd>${fresh ? html`<s>${dateShort(i.createdAt)}</s><b class="ok">${dateShort(t)}</b>` : html`<b>${dateShort(i.createdAt)}</b>`}</dd></div><div><dt>Покажем до</dt><dd><b>${dateShort(until)}</b></dd></div></dl>
    ${fresh ? '' : html`<p class="mls-re-note">Дата обновляется не чаще раза в 7 дней — следующий раз с ${dateShort(i.renewAt)}.</p>`}
    ${autoSwitch(!!i.autoRenew, until, 'Публиковать снова автоматически')}
    <button type="button" class="btn btn-accent btn-lg btn-block" data-ok>Опубликовать</button></div>`), (m, close) => {
    m.classList.add('sheet'); m.parentElement.classList.add('sheet-back');
    const auto = $('[data-auto]', m);
    auto.onchange = () => { $('[data-auto-t]', m).textContent = autoText(auto.checked, until); };
    $('[data-ok]', m).onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const r = await api('PATCH', `/api/listings/${i.id}`, { status: 'active', autoRenew: auto.checked });
        close(); toast(`Опубликовано до ${dateShort(r.expiresAt)}`); done();
      } catch (err) { b.disabled = false; toast(err.message, true); }
    };
  });
}

// ================= черновики =================
export const loadDrafts = () => api('GET', '/api/my/drafts').then((r) => r.items).catch(() => []);
const draftName = (d) => d.title || (d.section ? `Без названия · ${d.section}` : 'Без названия');
const draftPrice = (d) => (d.price !== null ? price(d.price, d.priceUnit) : d.negotiable ? 'Цена договорная' : '');

export const draftCard = (d) => {
  const days = Math.max(1, Math.ceil((d.expiresAt - Date.now()) / DAY));
  return html`<article class="mls-row">
    <div class="mls-top"><a class="mls-ph ${d.photo ? '' : 'none'}" href="/new?draft=${d.id}" tabindex="-1" aria-hidden="true">${pic(d.photo)}</a>
      <div class="mls-txt"><a class="mls-nm" href="/new?draft=${d.id}">${draftName(d)}</a>${draftPrice(d) ? html`<b class="mls-pr">${draftPrice(d)}</b>` : html`<span class="mls-sub">Цена не указана</span>`}
        <span class="mls-bar" aria-hidden="true">${Array.from({ length: d.steps }, (_, k) => html`<i class="${k < d.filled ? 'on' : ''}"></i>`)}</span><span class="mls-sub">Заполнено ${d.filled} из ${d.steps}</span></div></div>
    <div class="mls-left">${d.left.length ? html`Осталось: <b>${d.left.join(', ')}</b>` : html`<b>Всё заполнено</b> — проверьте и опубликуйте`}</div>
    <div class="air-lacts"><a class="air-lact go" href="/new?draft=${d.id}">Продолжить</a><button type="button" class="mls-more red" data-draft-del="${d.id}" aria-label="Удалить черновик">${ic('trash', 18, 2)}</button></div>
    <span class="mls-sub end">Изменён ${dayOf(d.updatedAt)} · хранится ещё ${days} ${plural(days, 'день', 'дня', 'дней')}</span>
  </article>`;
};

// Удалили черновик — можно передумать: пока видна плашка, «Вернуть» сохраняет его заново.
export async function deleteDraft(id, reload) {
  try {
    const { draft } = await api('GET', `/api/my/draft?id=${id}`);
    await api('DELETE', `/api/my/draft?id=${id}`);
    toast('Черновик удалён', false, draft && { label: 'Вернуть', run: async () => { await api('PUT', '/api/my/draft', { new: true, draft, source: draft.source }).catch((e) => toast(e.message, true)); reload(); } });
    reload();
  } catch (e) { toast(e.message, true); }
}

// Нажали «Разместить», а начатое не закончено: продолжить или начать новое. Закрыли окно — остаёмся на новом объявлении.
export function pickDraft(items) {
  if (!items.length || !S.user) return;
  openModal(String(html`<div class="mls-re"><h2>Продолжить черновик?</h2><p>Вы начали и не закончили</p>
    <div class="mls-pick">${items.slice(0, 4).map((d) => html`<button type="button" data-d="${d.id}"><span class="mls-ph sm ${d.photo ? '' : 'none'}">${d.photo ? html`<img src="${d.photo}" alt="">` : svg(P.image, 20, 1.6)}</span><span><b>${draftName(d)}</b><small>Заполнено ${d.filled} из ${d.steps}</small></span>${ic('right', 16, 2.2)}</button>`)}
      ${items.length > 4 ? html`<button type="button" data-all><span><b>Все черновики</b><small>${items.length}</small></span>${ic('right', 16, 2.2)}</button>` : ''}</div>
    <button type="button" class="btn btn-accent btn-lg btn-block" data-new>${ic('plus', 18, 2.4)}Новое объявление</button></div>`), (m, close) => {
    m.classList.add('sheet'); m.parentElement.classList.add('sheet-back');
    $$('[data-d]', m).forEach((b) => { b.onclick = () => { close(); go(`/new?draft=${b.dataset.d}`, true); }; });
    const all = $('[data-all]', m); if (all) all.onclick = () => { close(); go('/profile?status=drafts', true); };
    $('[data-new]', m).onclick = close;
  });
}
