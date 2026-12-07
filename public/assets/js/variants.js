// 1.70.0: варианты объявления на сайте — общее для карточки, редактора и страницы объявления.
// Сервер (lib/variants.js) присылает: в карточке { colors, sizes, priceFrom }, на странице — { axis, base, priceFrom, items }.
import { NF, html, price, subOf } from './core.js';
import { COLOR_HEX } from './ui.js';

/** Поле-ось раздела (размер, размер обуви, возраст, память) или null — в разделе вариантов нет. */
export const axisOf = (subId) => { const x = subOf(subId); return x && x.variants ? x.fields.find((f) => f.key === x.variants) || null : null; };

/** Подпись значения оси: «38,5», «M», «128 ГБ». */
export const sizeLabel = (axis, v) => (axis && axis.type === 'number' ? String(v).replace('.', ',') : String(v));

/** Порядок значений оси: как в списке раздела или по числу. */
export const sizeOrder = (axis, v) => (axis.type === 'select' ? axis.options.indexOf(v) : Number(String(v).replace(',', '.')));

/** Кружок цвета (декоративный — название цвета всегда рядом текстом или в aria-label). */
export const colorDot = (color, cls = 'vr-dot') => html`<i class="${cls}" style="--sw:${COLOR_HEX[color] || '#ccc'}" aria-hidden="true"></i>`;

/** Цена объявления с вариантами: «от 9 900 ₽», если в наличии разные цены. */
export const priceFrom = (p, unit, from) => (from && p !== null && p !== undefined ? `от ${price(p, unit)}` : price(p, unit));

/** Строка в карточке: кружки цветов и «S–XL». */
export const cardVariants = (v) => (v && (v.colors.length || v.sizes)
  ? html`<span class="card-var">${v.colors.length ? html`<span class="cv-dots" role="img" aria-label="${`Цвета: ${v.colors.join(', ')}`}">${v.colors.map((c) => colorDot(c, 'cv-dot'))}</span>` : ''}${v.sizes ? html`<span class="cv-sizes">${v.sizes}</span>` : ''}</span>`
  : '');

/** Диапазон «от–до», общее слово в конце — один раз: «128–512 ГБ»; возраст «1–3 года» — не склеиваем (как на сервере, lib/variants.js). */
const rangeLabel = (a, b, n) => { if (/–/.test(a + b)) return n <= 2 ? `${a}, ${b}` : `${a} … ${b}`; const ta = a.split(' '); const tb = b.split(' '); return ta.length > 1 && ta[ta.length - 1] === tb[tb.length - 1] ? `${ta.slice(0, -1).join(' ')}–${b}` : `${a}–${b}`; };

/**
 * Варианты из формы редактора → вид карточки (превью) и самая низкая цена в наличии.
 * items — [{ color, sizes: [{ v, price, out }] }], base — общая цена (число или null).
 */
export function previewOf(subId, items, base) {
  const axis = axisOf(subId);
  if (!axis || !items.length) return null;
  const live = items.flatMap((it) => it.sizes.filter((s) => !s.out).map((s) => ({ v: s.v, price: s.price !== '' && s.price !== null && s.price !== undefined ? Number(s.price) : base })));
  const vals = [...new Set(live.map((x) => x.v))].sort((a, b) => sizeOrder(axis, a) - sizeOrder(axis, b));
  const unit = axis.unit ? ` ${axis.unit}` : '';
  const sizes = !vals.length ? '' : vals.length === 1 ? `${sizeLabel(axis, vals[0])}${unit}` : `${rangeLabel(sizeLabel(axis, vals[0]), sizeLabel(axis, vals[vals.length - 1]), vals.length)}${unit}`;
  const prices = live.map((x) => x.price).filter((p) => p !== null && p !== undefined && Number.isFinite(p));
  return {
    card: { colors: items.map((it) => it.color).filter(Boolean).slice(0, 6), sizes, priceFrom: new Set(live.map((x) => x.price ?? null)).size > 1 },
    min: prices.length ? Math.min(...prices) : base
  };
}

/** Короткий текст вариантов для шага «Проверьте»: «Чёрный: S, M · Белый: L». */
export function variantsText(subId, items) {
  const axis = axisOf(subId);
  if (!axis) return '';
  const unit = axis.unit ? ` ${axis.unit}` : '';
  return items.map((it) => {
    const list = it.sizes.map((s) => `${sizeLabel(axis, s.v)}${unit}${s.out ? ' (нет)' : ''}`).join(', ');
    return it.color ? `${it.color}: ${list}` : list;
  }).join(' · ');
}

/** Варианты объявления с сервера одной строкой для модератора: «Чёрный: S, M (нет), XL — 13 900 ₽ · Белый: M». Своя цена — только если не общая. */
export function listingVariantsText(v, unit) {
  const u = v.axis.unit ? ` ${v.axis.unit}` : '';
  return v.items.map((it) => {
    const list = it.sizes.map((s) => `${s.label}${u}${s.price !== v.base && s.price !== null ? ` — ${price(s.price, unit)}` : ''}${s.out ? ' (нет)' : ''}`).join(', ');
    return `${it.color ? `${it.color}: ` : ''}${list}`;
  }).join(' · ');
}

/** Значение оси, набранное вручную (размер обуви «38,5») → строка как на сервере, или null. */
export function typedSize(axis, raw) {
  const n = Number(String(raw).trim().replace(',', '.'));
  const step = axis.step || 1;
  if (!Number.isFinite(n) || n < axis.min || n > axis.max || Math.abs(n / step - Math.round(n / step)) > 1e-9) return null;
  return String(n);
}

/** Частые значения оси-числа для плашек (размер обуви — 35…46). */
export const numberChips = (axis) => (axis.key === 'shoeSize' ? Array.from({ length: 12 }, (_, i) => String(35 + i)) : []);

export const fmtPrice = (p) => (p === '' || p === null || p === undefined ? '' : NF.format(Number(p)));
