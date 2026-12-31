// «Почему снимаете?» — одна шторка вместо кнопок «Продано» и «Снять» (решение владельца 31 декабря). В счётчик продаж идёт только
// «Продано на Торгане»; кто купил — из переписок по объявлению, покупателя просим подтвердить. Правила счёта — lib/sales.js.
import { $, $$, NF, api, ava, html, plural, price, when } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';
import { softIc } from './cover.js';

// Услуги, работа и аренда не «продаются».
const DEAL_CATS = ['services', 'jobs']; const DEAL_SUBS = ['flats_rent', 'daily', 'rooms', 'commercial'];
const isDeal = (l) => DEAL_CATS.includes(l.category) || DEAL_SUBS.includes(l.subcategory);
const optionsOf = (deal) => [
  ['elsewhere', 'link', 'blue', deal ? 'Договорились в другом месте' : 'Продано в другом месте', 'В счёт на Торгане не идёт'],
  ['keep', 'heart', 'rose', deal ? 'Больше не предлагаю' : 'Больше не продаю', deal ? 'Объявление уйдёт в Архив' : 'Оставлю себе'],
  ['pause', 'clock', 'sand', 'Сниму на время', 'Напомним через неделю'],
  ['other', 'more', 'lav', 'Другая причина', 'Напишите пару слов']];

/** l — объявление (id, title, price, priceUnit, photo, category, subcategory); done — перерисовать страницу после снятия. */
export function removeSheet(l, done) {
  const deal = isDeal(l); const photo = l.photo || (l.photos && l.photos[0]) || '';
  openModal('<div data-rm></div>', (m, close) => {
    m.classList.add('sheet', 'rm-sheet'); m.parentElement.classList.add('sheet-back');
    const box = $('[data-rm]', m);
    const paint = (h2) => { box.innerHTML = String(h2); m.scrollTop = 0; const f = $('h2', box); if (f) { f.tabIndex = -1; f.focus(); } };
    const back = async () => { try { await api('PATCH', `/api/listings/${l.id}`, { status: 'active', keep: true }); } catch (e) { toast(e.message, true); } done(); };
    const send = async (body) => {
      $$('button', box).forEach((b) => { b.disabled = true; });
      try { return await api('POST', `/api/listings/${l.id}/remove`, body); } catch (e) { toast(e.message, true); $$('button', box).forEach((b) => { b.disabled = false; }); return null; }
    };
    const leave = async (body) => { const r = await send(body); if (!r) return; close(); toast('Снято. Объявление в Архиве', false, { label: 'Вернуть', run: back }); done(); };

    function reasons() {
      paint(html`<header class="rm-head">${photo ? html`<img src="${photo}" alt="">` : ''}<div><h2>Почему снимаете?</h2><p>${l.title}${l.price !== null && l.price !== undefined ? `, ${price(l.price, l.priceUnit)}` : ''}</p></div></header>
        <button type="button" class="rm-main" data-r="here"><span class="rm-ok">${ic('check', 26, 2.8)}</span><span><b>${deal ? 'Договорились на Торгане' : 'Продано на Торгане'}</b><small>+1 к вашим продажам</small></span>${ic('right', 17, 2.4)}</button>
        <div class="rm-list">${optionsOf(deal).map(([k, icon, tone, t, s]) => html`<button type="button" class="rm-row" data-r="${k}">${softIc(icon, tone, 21)}<span><b>${t}</b><small>${s}</small></span>${ic('right', 16, 2.4)}</button>`)}</div>`);
      $$('[data-r]', box).forEach((b) => { b.onclick = () => { const k = b.dataset.r; if (k === 'here') buyers(); else if (k === 'other') other(); else leave({ reason: k }); }; });
    }
    function other() {
      paint(html`<h2>Что случилось?</h2><p class="rm-sub">Видит только команда Торганы</p><label class="sr" for="rm-t">Причина</label><textarea id="rm-t" class="textarea" maxlength="300" placeholder="Например: сначала отремонтирую"></textarea>
        <div class="rm-acts"><button type="button" class="btn btn-accent btn-lg btn-block" data-ok>Снять объявление</button><button type="button" class="rm-quiet" data-b>Назад</button></div>`);
      $('#rm-t', box).focus(); $('[data-b]', box).onclick = reasons; $('[data-ok]', box).onclick = () => leave({ reason: 'other', text: $('#rm-t', box).value.trim() });
    }
    async function buyers() {
      let items = []; try { items = (await api('GET', `/api/listings/${l.id}/buyers`)).items; } catch { /* без списка — просто без подтверждения */ }
      if (!items.length) { finish(await send({ reason: 'here' })); return; }
      paint(html`<h2>${deal ? 'С кем договорились?' : 'Кому продали?'}</h2><p class="rm-sub">${deal ? 'Человек подтвердит и сможет оставить отзыв' : 'Подтвердит покупку и сможет оставить отзыв'}</p>
        <div class="rm-list">${items.map((b) => html`<button type="button" class="rm-row" data-c="${b.conversationId}">${ava(b)}<span><b>${b.name}</b>${b.text ? html`<small class="one">«${b.text}»</small>` : ''}</span><small>${when(b.at)}</small></button>`)}</div>
        <div class="rm-list"><button type="button" class="rm-row" data-c="">${softIc('info', 'blue', 21)}<span><b>Его нет в списке</b><small>Снимем без подтверждения</small></span>${ic('right', 16, 2.4)}</button></div>
        <button type="button" class="rm-quiet" data-b>Назад</button>`);
      $('[data-b]', box).onclick = reasons;
      $$('[data-c]', box).forEach((b) => { b.onclick = async () => { const id = Number(b.dataset.c); finish(await send({ reason: 'here', ...(id ? { conversationId: id } : {}) }), items.find((x) => x.conversationId === id)); }; });
    }
    function finish(r, who) {
      if (!r) return;
      const { total } = r.sales;
      paint(html`<div class="rm-done"><span class="rm-pic">${photo ? html`<img src="${photo}" alt="">` : softIc('tag', 'mint', 46)}<i>${ic('check', 22, 3)}</i></span><h2>${deal ? 'Поздравляем!' : 'С продажей!'}</h2><p>Объявление теперь в Архиве</p></div>
        ${r.counted ? html`<div class="rm-count"><b>${NF.format(total)}</b><span><b>${plural(total, 'продажа', 'продажи', 'продаж')} на Торгане</b><small>видно в вашем профиле</small></span></div>`
    : html`<div class="rm-count off">${softIc('info', 'sand', 22)}<span><b>Пока не в счёте продаж</b><small>${r.why}</small></span></div>`}
        ${r.asked && who ? html`<div class="rm-list"><div class="rm-row">${ava(who)}<span><b>Ждём ответа: ${who.name}</b><small>Подтвердит и сможет оставить отзыв</small></span></div></div>` : ''}
        <div class="rm-acts"><button type="button" class="btn btn-accent btn-lg btn-block" data-ok>Готово</button><button type="button" class="rm-quiet" data-undo>Вернуть объявление</button></div>`);
      let undone = false; const bye = () => { if (!undone) done(); };
      $('[data-ok]', box).onclick = close; $('[data-undo]', box).onclick = () => { undone = true; close(); back(); };
      new MutationObserver((_, o) => { if (!m.isConnected) { o.disconnect(); bye(); } }).observe(document.body, { childList: true }); // закрыли как угодно — страница обновится
    }
    reasons();
  });
}

/** Зелёная плашка в карточке профиля: «13 продаж на Торгане, 9 подтвердили покупатели». */
export const salesPlate = (s, href = '') => {
  if (!s || !s.total) return '';
  const body = html`${softIc('bag', 'white', 22)}<span><b>${NF.format(s.total)} ${plural(s.total, 'продажа', 'продажи', 'продаж')} на Торгане</b><small>${s.confirmed ? (s.confirmed === s.total ? `${s.total === 1 ? 'подтвердил покупатель' : 'все подтвердили покупатели'}` : `${NF.format(s.confirmed)} ${plural(s.confirmed, 'подтвердил покупатель', 'подтвердили покупатели', 'подтвердили покупатели')}`) : 'по словам продавца'}</small></span>`;
  return href ? html`<a class="sl-plate" href="${href}">${body}</a>` : html`<div class="sl-plate">${body}</div>`;
};
