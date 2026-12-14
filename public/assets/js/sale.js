// 1.95.0: скидка магазина — общее для карточки, страницы объявления и «Моих объявлений».
// Старая цена зачёркнута «от руки» цветом улыбки логотипа (.hs в app.css), плашка «−N%» со значком скидки.
import { api, html, price, raw } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';

export const HAND_STRIKE = raw('<svg class="hs" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><path pathLength="100" d="M3 15.5c13-2.6 27-5.4 43-6.4 17-1.1 33 .3 47-1.6 9.6-1.3 16-3.1 24-5.2"/><path pathLength="100" d="M8 19.5c18-3.3 39-6.1 61-6.3 15-.2 29 .4 46-3.9"/></svg>');
export const wasPrice = (v, unit, cls = '') => html`<span class="price-was ${cls}" aria-label="Было ${price(v, unit)}"><span data-was>${price(v, unit)}</span>${HAND_STRIKE}</span>`;
const DM = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' });
export const saleUntil = (t) => DM.format(new Date(t));
// Плашка на странице объявления (выбор владельца 14.12: справа от цены, тонкая прозрачная обводка-перелив).
export const saleChip = (s) => html`<span class="sale-chip" title="Скидка магазина до ${saleUntil(s.until)}">${ic('sale', 17, 2)}−${s.pct}%</span>`;
// Плашка на фото в ленте.
export const saleBadge = (s) => html`<span class="tag sale-badge" title="Скидка магазина до ${saleUntil(s.until)}">${ic('sale', 13, 2.4)}−${s.pct}%</span>`;

const PCTS = [5, 10, 15, 20, 30, 50];
const iso = (t) => new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10);
const cut = (p, pct) => Math.round(p * (100 - pct) / 100);

// Окно «Скидка на товар» (тариф «Магазин» / «Магазин Про»). l — { id, price, priceUnit, sale }; done(sale|null).
export function openSale(l, done) {
  const now = Date.now();
  let pct = l.sale ? l.sale.pct : 20;
  let until = l.sale ? iso(l.sale.until) : iso(now + 7 * 864e5);
  const own = () => !PCTS.includes(pct);
  const prev = () => html`<span class="sl-new">${price(cut(l.price, pct), l.priceUnit)}</span>${wasPrice(l.price, l.priceUnit)}`;
  openModal(String(html`<h2>Скидка на товар</h2>
    <p class="muted" style="margin:0 0 14px">Покупатели увидят плашку «−%» и зачёркнутую старую цену. Скидка снимется сама в выбранный день.</p>
    <div class="sl-chips" role="radiogroup" aria-label="Скидка">${PCTS.map((p) => html`<button type="button" role="radio" class="sl-chip" data-pct="${p}">${p}%</button>`)}
      <label class="sl-chip sl-own">Своя <input type="number" inputmode="numeric" min="1" max="90" value="${own() ? pct : ''}" placeholder="%" data-own aria-label="Своя скидка, %"></label></div>
    <label class="sl-row"><span>До какого дня</span><input type="date" data-until value="${until}" min="${iso(now)}" max="${iso(now + 90 * 864e5)}"></label>
    <div class="sl-row sl-prev"><span>Цена со скидкой</span><span data-prev></span></div>
    <div class="modal-actions">${l.sale ? html`<button class="btn btn-soft" data-off>Снять скидку</button>` : html`<button class="btn btn-soft" data-x>Отмена</button>`}<button class="btn btn-dark" data-save>${l.sale ? 'Сохранить' : 'Поставить скидку'}</button></div>`), (m, close) => {
    const redraw = () => {
      m.querySelectorAll('[data-pct]').forEach((b) => { const on = Number(b.dataset.pct) === pct; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
      m.querySelector('.sl-own').classList.toggle('on', own());
      m.querySelector('[data-prev]').innerHTML = String(prev());
    };
    redraw();
    m.addEventListener('click', async (e) => {
      if (e.target.closest('[data-x]')) { close(); return; }
      const c = e.target.closest('[data-pct]');
      if (c) { pct = Number(c.dataset.pct); m.querySelector('[data-own]').value = ''; redraw(); return; }
      const save = e.target.closest('[data-save]'); const off = e.target.closest('[data-off]');
      if (!save && !off) return;
      try {
        const r = save ? await api('PUT', `/api/listings/${l.id}/sale`, { pct, until }) : await api('DELETE', `/api/listings/${l.id}/sale`);
        close(); toast(save ? `Скидка −${pct}% до ${saleUntil(r.sale.until)}` : 'Скидка снята'); done(r.sale);
      } catch (err) { toast(err.message, true); }
    });
    m.querySelector('[data-own]').addEventListener('input', (e) => { const v = Math.round(Number(e.target.value)); if (v >= 1 && v <= 90) { pct = v; redraw(); } });
    m.querySelector('[data-until]').addEventListener('change', (e) => { until = e.target.value; });
  });
}
