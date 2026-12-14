// 1.70.0: страница объявления — выбор цвета и размера (варианты, lib/variants.js).
// Покупатель: цвет переключает фото, размер — цену; «Написать продавцу» подставит «Интересует: чёрный, M».
// Автор: тот же выбор и кнопка «Нет в наличии» / «Снова в наличии» — сразу, без повторной проверки.
import { api, html, price, raw } from './core.js';
import { ic } from './icons.js';
import { COLOR_HEX, toast } from './ui.js';
import { priceFrom } from './variants.js';

const unitOf = (v) => (v.axis.unit ? ` ${v.axis.unit}` : '');
const live = (it) => it.sizes.some((s) => !s.out);

/**
 * Блок выбора. box — контейнер; l — объявление ({ id, variants, priceUnit, photos, isOwner }).
 * onColor(фото цвета) — показать первое фото цвета в галерее; onPrice(текст) — цена в панели.
 * Возвращает { pick() → «Чёрный, M» или '' }.
 */
export function mountVariantPicker(box, l, { onColor, onPrice }) {
  let v = l.variants;
  let ci = Math.max(0, v.items.findIndex(live));
  let sv = null; // выбранное значение оси
  const cur = () => v.items[ci];
  const size = () => (sv === null ? null : cur().sizes.find((s) => s.v === sv) || null);

  // Один вариант в наличии у цвета — выбран сразу (размер один — выбирать нечего).
  const autoSize = () => { const ok = cur().sizes.filter((s) => !s.out || l.isOwner); sv = ok.length === 1 ? ok[0].v : null; };
  const priceText = () => {
    const s = size();
    if (s) return price(s.price, l.priceUnit);
    // Цвет закончился целиком — цена по всем его размерам (подпись «нет в наличии» — у цвета).
    const pool = live(cur()) ? cur().sizes.filter((x) => !x.out) : cur().sizes;
    const ps = pool.map((x) => x.price);
    const known = ps.filter((p) => p !== null && p !== undefined);
    return priceFrom(known.length ? Math.min(...known) : null, l.priceUnit, new Set(ps).size > 1);
  };

  // 9.12: остаток на складе — автор видит всегда, покупатель — когда осталось мало (до 5 шт.).
  const left = (s) => (s.out || !s.qty ? '' : l.isOwner ? html` · на складе ${s.qty} шт.` : s.qty <= 5 ? html` · <span class="vp-left">осталось ${s.qty} шт.</span>` : '');
  function render() {
    const it = cur(); const s = size();
    const named = v.items.some((x) => x.color);
    const colorBtn = (x, i) => {
      const off = !live(x) && !l.isOwner;
      const ph = x.photos[0];
      return html`<button type="button" role="radio" class="vp-c${i === ci ? ' on' : ''}${off ? ' out' : ''}${ph ? ' ph' : ''}" aria-checked="${i === ci ? 'true' : 'false'}" aria-label="${x.color}${off ? ', нет в наличии' : ''}" title="${x.color}" data-vp-c="${i}" style="--sw:${COLOR_HEX[x.color] || '#ccc'}">${ph ? html`<img src="${ph}" alt="">` : ''}</button>`;
    };
    const sizeBtn = (x) => {
      const diff = x.price !== null && x.price !== undefined && x.price !== v.base; // своя цена — подписью под размером
      return html`<button type="button" role="radio" class="vp-s${x.v === sv ? ' on' : ''}${x.out ? ' out' : ''}" aria-checked="${x.v === sv ? 'true' : 'false'}" ${x.out && !l.isOwner ? raw('aria-disabled="true"') : ''} aria-label="${x.label}${unitOf(v)}${x.out ? ', нет в наличии' : ''}" data-vp-s="${x.v}"><b>${x.label}${unitOf(v)}</b>${diff ? html`<small>${price(x.price, l.priceUnit)}</small>` : ''}</button>`;
    };
    box.innerHTML = String(html`
      ${named ? html`<div class="vp-row"><span class="vp-l">Цвет: <b>${it.color}</b>${live(it) ? '' : ' · нет в наличии'}</span><div class="vp-cs" role="radiogroup" aria-label="Цвет">${v.items.map(colorBtn)}</div></div>` : ''}
      <div class="vp-row"><span class="vp-l">${v.axis.label}${s ? html`: <b>${s.label}${unitOf(v)}</b>${left(s)}` : ''}</span><div class="vp-ss" role="radiogroup" aria-label="${v.axis.label}">${it.sizes.map(sizeBtn)}</div></div>
      ${l.isOwner && s ? html`<button type="button" class="btn btn-soft btn-block vp-stock" data-vp-stock>${ic(s.out ? 'refresh' : 'pause', 17, 2)}${s.out ? 'Снова в наличии' : 'Нет в наличии'}</button>
        <small class="vp-note">Сразу, без проверки модератором. Покупатели увидят ${v.axis.label.toLowerCase()} зачёркнутым.</small>` : ''}`);
    const s0 = size();
    onPrice(priceText(), s0 && s0.was !== undefined && s0.was !== null ? price(s0.was, l.priceUnit) : null); // 1.95.0: со скидкой — и старая цена размера
  }

  box.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-vp-c]');
    if (c) { ci = Number(c.dataset.vpC); autoSize(); render(); if (cur().photos[0]) onColor(cur().photos[0]); return; }
    const b = e.target.closest('[data-vp-s]');
    if (b) {
      const x = cur().sizes.find((y) => y.v === b.dataset.vpS);
      if (x.out && !l.isOwner) { toast(`${x.label}${unitOf(v)} — нет в наличии`); return; }
      sv = sv === x.v ? null : x.v; render(); return;
    }
    const st = e.target.closest('[data-vp-stock]');
    if (st) {
      const s = size(); st.disabled = true;
      try {
        const r = await api('POST', `/api/listings/${l.id}/stock`, { color: cur().color, size: s.v, out: !s.out });
        v = r.variants; l.variants = v;
        toast(s.out ? 'Снова в наличии' : 'Отмечено: нет в наличии');
        render();
      } catch (ex) { toast(ex.message, true); st.disabled = false; }
    }
  });
  autoSize();
  render();
  return {
    // Что выбрал покупатель — для сообщения продавцу.
    pick: () => [cur().color, size() ? `${size().label}${unitOf(v)}` : ''].filter(Boolean).join(', ')
  };
}
