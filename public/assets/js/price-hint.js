// 1.108.0: подсказка цены при подаче (холст 17.12) — шкала похожих: обычная цена (lo–hi), середина и цена продавца,
// под ней — оценка цены. Сервер: GET /api/price-hint → { hint, count, sold, lo, hi } (от пяти похожих; 23.12 — и проданные
// за полгода, они весят вдвое). Цену можно ставить любую.
import { NF, html, plural } from './core.js';

const rub = (n) => `${NF.format(n)} ₽`;

/** Оценка цены: tone — good / low / high, text — подпись под шкалой. */
export function verdict(h, price) {
  if (!price) return { tone: 'good', text: `Обычно продаются за ${rub(h.lo)} – ${rub(h.hi)}` };
  if (price < h.hint * 0.5) return { tone: 'low', text: 'Намного дешевле похожих — покупатели могут не поверить. Проверьте, нет ли опечатки.' };
  if (price > h.hint * 2) return { tone: 'low', text: 'Намного дороже похожих — проверьте, нет ли лишнего нуля.' };
  if (price < h.lo) return { tone: 'good', text: 'Дешевле большинства похожих — продадите быстрее.' };
  if (price > h.hi) return { tone: 'high', text: 'Дороже большинства похожих — покупатели будут торговаться.' };
  return { tone: 'good', text: 'Хорошая цена: в середине похожих. Такие продаются быстрее всего.' };
}

/** Положение на шкале (0–100): полоса lo–hi занимает середину, по краям — запас. */
export function scaleOf(h) {
  const span = Math.max(h.hi - h.lo, Math.round(h.hint * 0.3));
  const min = Math.max(0, h.lo - span * 0.45);
  const max = h.hi + span * 0.45;
  const pos = (v) => Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100));
  return { pos, band: [pos(h.lo), pos(h.hi)] };
}

export function hintHtml(h, price) {
  const s = scaleOf(h);
  const v = verdict(h, price);
  return String(html`<div class="ph" data-tone="${v.tone}">
    <span class="ph-top">Похожие на Торгане — ${h.count} ${plural(h.count, 'объявление', 'объявления', 'объявлений')}${h.sold ? `, из них ${h.sold} ${plural(h.sold, 'продано', 'продано', 'продано')}` : ''}</span>
    <span class="ph-scale" aria-hidden="true"><span class="ph-band" style="left: ${s.band[0].toFixed(1)}%; width: ${(s.band[1] - s.band[0]).toFixed(1)}%"></span>
      <span class="ph-mid" style="left: ${s.pos(h.hint).toFixed(1)}%"></span>${price ? html`<span class="ph-dot" style="left: ${s.pos(price).toFixed(1)}%"></span>` : ''}</span>
    <span class="ph-legend"><span>${NF.format(h.lo)}</span><b>обычно ${NF.format(h.hint)}</b><span>${NF.format(h.hi)}</span></span>
    <span class="ph-msg">${v.text}</span>
    ${price && Math.abs(price - h.hint) / h.hint > 0.15 ? html`<button type="button" class="btn btn-soft btn-sm" data-use="${h.hint}">Поставить ${rub(h.hint)}</button>` : ''}
  </div>`);
}
