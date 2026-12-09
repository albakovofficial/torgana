'use strict';
// 1.70.0: варианты одного объявления — цвета со своими фото и «ось»: размер одежды, размер обуви, возраст или память.
// Одна карточка вместо десятка одинаковых: покупатель выбирает цвет и размер, продавец отмечает «нет в наличии».
//
// Хранится в listings.variants (JSON; '' — вариантов нет):
//   { base: 1990, items: [{ color: 'Чёрный', photos: ['a.jpg'], sizes: [{ v: 'M' }, { v: 'XL', price: 2190 }, { v: 'XXL', out: true }] }] }
//   base — общая цена; у размера может быть своя (price) и отметка «нет в наличии» (out). Фото цвета — часть фото
//   объявления (имена файлов), у каждого фото не больше одного цвета. Один цвет без названия — варианты только по оси.
// В колонке price объявления — самая низкая цена среди вариантов в наличии: по ней сортировка, фильтр «от–до» и «от …» в карточке.
//
// Какие разделы и какая ось — в taxonomy.js (поле variants у подкатегории). Вся логика вариантов — здесь:
// проверка (clean), цена (minPrice), наличие (setStock), вид для страницы и карточки (forListing, forCard),
// поиск (searchWords) и фильтры (filterSql). Остальной код только вызывает эти функции.

const taxonomy = require('./taxonomy');

const MAX_COLORS = 8;
const MAX_SIZES = 12;
const MAX_PHOTOS = 20; // фото у объявления с вариантами (у обычного — 10)
const MAX_PRICE = 10_000_000_000;

/** Поле-ось раздела ({ key, label, type, options… }) или null, если вариантов в разделе нет. */
function axisOf(subId) {
  const sub = taxonomy.SUB[subId];
  return sub && sub.variants ? sub.fields.find((f) => f.key === sub.variants) || null : null;
}

/** Ключи характеристик, которые у объявления с вариантами живут в вариантах, а не в attrs. */
const keysOf = (subId) => { const a = axisOf(subId); return a ? [a.key, 'color'] : []; };

/** Разобрать сохранённое значение колонки: объект или null. */
function parse(json) {
  if (!json) return null;
  try { const v = typeof json === 'string' ? JSON.parse(json) : json; return v && Array.isArray(v.items) && v.items.length ? v : null; } catch { return null; }
}

/** Значение оси: из списка (одежда, память, возраст) или число в пределах (размер обуви) → строка для хранения. */
function axisValue(axis, raw) {
  const s = String(raw ?? '').trim();
  if (axis.type === 'select') {
    if (!axis.options.includes(s)) throw new Error(`«${axis.label}»: выберите из списка`);
    return s;
  }
  const n = Number(s.replace(',', '.'));
  const step = axis.step || 1;
  if (!Number.isFinite(n) || n < axis.min || n > axis.max || Math.abs(n / step - Math.round(n / step)) > 1e-9) {
    throw new Error(`«${axis.label}»: от ${axis.min} до ${axis.max}`);
  }
  return String(n);
}

function priceOf(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return undefined;
  const p = parseInt(String(raw).replace(/\s/g, ''), 10);
  if (!Number.isFinite(p) || p < 0 || p > MAX_PRICE) throw new Error('Проверьте цену варианта');
  return p;
}

/**
 * Проверить и почистить варианты из формы. Возвращает { base, items } или null (вариантов нет), иначе бросает Error
 * с понятным текстом. photos — фото объявления (имена файлов): фото цвета — только из них. price — общая цена.
 */
function clean(subId, raw, { photos = [], price = null } = {}) {
  const list = raw && Array.isArray(raw.items) ? raw.items : Array.isArray(raw) ? raw : null;
  if (!list || !list.length) return null;
  const axis = axisOf(subId);
  if (!axis) throw new Error('В этом разделе нельзя указать несколько вариантов');
  if (list.length > MAX_COLORS) throw new Error(`Не больше ${MAX_COLORS} цветов в одном объявлении`);
  const colors = new Set();
  const usedPhotos = new Set();
  const items = list.map((it) => {
    if (!it || typeof it !== 'object') throw new Error('Проверьте цвета и размеры');
    const color = String((it && it.color) || '').trim();
    if (color && !taxonomy.COLORS.includes(color)) throw new Error('Выберите цвет из списка');
    if (!color && list.length > 1) throw new Error('Укажите цвет у каждого варианта');
    if (colors.has(color)) throw new Error(`Цвет «${color}» указан дважды`);
    colors.add(color);
    const own = (Array.isArray(it.photos) ? it.photos : []).map(String).filter((f) => photos.includes(f) && !usedPhotos.has(f));
    own.forEach((f) => usedPhotos.add(f));
    const sizesRaw = Array.isArray(it.sizes) ? it.sizes : [];
    if (!sizesRaw.length) throw new Error(color ? `Укажите ${axis.label.toLowerCase()} для цвета «${color}»` : `Укажите ${axis.label.toLowerCase()}`);
    if (sizesRaw.length > MAX_SIZES) throw new Error(`Не больше ${MAX_SIZES} вариантов «${axis.label.toLowerCase()}» у одного цвета`);
    const seen = new Set();
    const sizes = sizesRaw.map((s) => {
      const v = axisValue(axis, s && typeof s === 'object' ? s.v : s);
      if (seen.has(v)) throw new Error(`«${axis.label}» ${v} указан дважды`);
      seen.add(v);
      const out = { v };
      const p = priceOf(s && s.price);
      if (p !== undefined && p !== price) out.price = p;
      // 9.12: остаток на складе (шт.) — по желанию; 0 — нет в наличии.
      const q = qtyOf(s && s.qty);
      if ((s && s.out) || q === 0) out.out = true;
      else if (q) out.qty = q;
      return out;
    });
    sizes.sort((a, b) => order(axis, a.v) - order(axis, b.v));
    return { color, photos: own, sizes };
  });
  const v = { base: price, items };
  if (!items.some((it) => it.sizes.some((s) => !s.out))) throw new Error('Отметьте хотя бы один вариант в наличии');
  return v;
}

/** Остаток: целое 0–99 999; пусто — не считаем (undefined). */
function qtyOf(x) {
  if (x === undefined || x === null || x === '') return undefined;
  const n = Number(String(x).replace(/\s/g, ''));
  if (!Number.isInteger(n) || n < 0 || n > 99999) throw new Error('Остаток — целое число штук, от 0 до 99 999');
  return n;
}

/** Порядок значений оси: как в списке раздела (S, M, L…) или по числу (38, 38.5, 39). */
const order = (axis, v) => (axis.type === 'select' ? axis.options.indexOf(v) : Number(v));

/** Варианты в наличии: [{ color, size, price }]. */
function inStock(v) {
  const p = parse(v);
  if (!p) return [];
  return p.items.flatMap((it) => it.sizes.filter((s) => !s.out).map((s) => ({ color: it.color, size: s.v, price: s.price ?? p.base })));
}

/** Самая низкая цена среди вариантов в наличии (для колонки price); null — цена не указана. */
function minPrice(v) {
  const prices = inStock(v).map((x) => x.price).filter((x) => x !== null && x !== undefined);
  return prices.length ? Math.min(...prices) : parse(v) ? parse(v).base : null;
}

/** Цены вариантов в наличии разные — в карточке «от …». */
const priceFrom = (v) => new Set(inStock(v).map((x) => x.price ?? null)).size > 1;

/** Подпись значения оси: «38,5», «128 ГБ», «M». */
const labelOf = (axis, v) => (axis.type === 'number' ? taxonomy.num(v) : v);

/** Для страницы объявления: ось, общая цена, цвета с фото (адреса) и размеры. */
function forListing(subId, raw, photoUrl) {
  const v = parse(raw);
  const axis = axisOf(subId);
  if (!v || !axis) return null;
  return {
    axis: { key: axis.key, label: axis.label, unit: axis.unit || '' },
    base: v.base,
    priceFrom: priceFrom(v),
    items: v.items.map((it) => ({
      color: it.color,
      photos: it.photos.map(photoUrl),
      sizes: it.sizes.map((s) => ({ v: s.v, label: labelOf(axis, s.v), price: s.price ?? v.base, out: !!s.out, ...(s.qty ? { qty: s.qty } : {}) }))
    }))
  };
}

/**
 * Диапазон «от–до»: общее слово в конце — один раз («128–512 ГБ», «S–XL»). Значения, где уже есть тире
 * (возраст «1–3 года»), диапазоном не склеиваем: два — через запятую, больше — «первое … последнее».
 */
function range(a, b, n = 3) {
  if (/–/.test(a + b)) return n <= 2 ? `${a}, ${b}` : `${a} … ${b}`;
  const ta = a.split(' '); const tb = b.split(' ');
  return ta.length > 1 && ta[ta.length - 1] === tb[tb.length - 1] ? `${ta.slice(0, -1).join(' ')}–${b}` : `${a}–${b}`;
}

/** Для карточки в ленте: цвета (кружки), строка размеров («S–XL», «128–512 ГБ») и «от …». */
function forCard(subId, raw) {
  const v = parse(raw);
  const axis = axisOf(subId);
  if (!v || !axis) return null;
  const sizes = [...new Set(v.items.flatMap((it) => it.sizes.filter((s) => !s.out).map((s) => s.v)))].sort((a, b) => order(axis, a) - order(axis, b));
  const unit = axis.unit ? ` ${axis.unit}` : '';
  const line = !sizes.length ? '' : sizes.length === 1 ? `${labelOf(axis, sizes[0])}${unit}` : `${range(labelOf(axis, sizes[0]), labelOf(axis, sizes[sizes.length - 1]), sizes.length)}${unit}`;
  return { colors: v.items.map((it) => it.color).filter(Boolean).slice(0, 6), sizes: line, priceFrom: priceFrom(v) };
}

/** Слова для текстового поиска: цвета и значения оси («чёрный M», «128 ГБ»). */
function searchWords(subId, raw) {
  const v = parse(raw);
  const axis = axisOf(subId);
  if (!v || !axis) return '';
  const unit = axis.unit ? ` ${axis.unit}` : '';
  return [...new Set([...v.items.map((it) => it.color), ...v.items.flatMap((it) => it.sizes.map((s) => `${labelOf(axis, s.v)}${unit}`))])].filter(Boolean).join(' ');
}

/**
 * Сохранённые варианты для повторной проверки, у каждого размера — своя цена явно. Нужно, когда клиент правит
 * объявление, не зная о вариантах (старая версия приложения): он присылает цену из карточки (самую низкую),
 * и без явных цен размеры «по общей цене» молча подешевели бы до неё.
 */
function explicit(raw) {
  const v = parse(raw);
  if (!v) return null;
  return { items: v.items.map((it) => ({ ...it, sizes: it.sizes.map((s) => ({ ...s, price: s.price ?? v.base })) })) };
}

/**
 * Оставить у цветов только фото, которые на самом деле прикреплены к объявлению (свои загрузки автора).
 * Без этого в цвет можно было бы вписать имя чужого файла — фото чужого объявления, мимо проверки «чужое фото».
 */
function keepPhotos(v, files) {
  if (!v) return v;
  const ok = new Set(files);
  return { ...v, items: v.items.map((it) => ({ ...it, photos: it.photos.filter((f) => ok.has(f)) })) };
}

/** Отметить «нет в наличии» / «есть»: новое значение вариантов или Error, если такого варианта нет. */
function setStock(raw, color, size, out, qty) {
  const v = parse(raw);
  if (!v) throw new Error('У объявления нет вариантов');
  const it = v.items.find((x) => x.color === String(color || ''));
  const s = it && it.sizes.find((x) => x.v === String(size));
  if (!s) throw new Error('Такого варианта нет');
  const q = qtyOf(qty);
  if (out || q === 0) { s.out = true; delete s.qty; } else { delete s.out; if (q) s.qty = q; else if (qty === '' || qty === null) delete s.qty; }
  if (!v.items.some((x) => x.sizes.some((y) => !y.out))) throw new Error('Хотя бы один вариант должен остаться в наличии — или снимите объявление');
  return v;
}

/**
 * Фильтр поиска по цвету и оси («Чёрный», «M», размер обуви от–до) для объявлений с вариантами: подходит, если есть
 * вариант в наличии, у которого совпадает всё сразу (чёрный именно в M). conds — [{ key, eq } | { key, min, max }].
 * Возвращает { sql, args } или null. Пустая колонка variants → NULL → json_each без строк.
 */
function filterSql(conds) {
  if (!conds.length) return null;
  const where = ['COALESCE(json_extract(s.value, \'$.out\'), 0) = 0'];
  const args = [];
  for (const c of conds) {
    const col = c.key === 'color' ? 'json_extract(i.value, \'$.color\')' : 'json_extract(s.value, \'$.v\')';
    if (c.eq !== undefined) { where.push(`${col} = ?`); args.push(String(c.eq)); }
    if (Number.isFinite(c.min)) { where.push(`CAST(${col} AS REAL) >= ?`); args.push(c.min); }
    if (Number.isFinite(c.max)) { where.push(`CAST(${col} AS REAL) <= ?`); args.push(c.max); }
  }
  return {
    sql: `EXISTS (SELECT 1 FROM json_each(NULLIF(l.variants, ''), '$.items') i, json_each(i.value, '$.sizes') s WHERE ${where.join(' AND ')})`,
    args
  };
}

/** Ключи, которые фильтр ищет и в вариантах: цвет и все оси разделов. */
const FILTER_KEYS = new Set(['color', ...Object.values(taxonomy.SUB).map((s) => s.variants).filter(Boolean)]);

module.exports = { axisOf, keysOf, parse, clean, explicit, keepPhotos, minPrice, priceFrom, inStock, forListing, forCard, searchWords, setStock, filterSql, FILTER_KEYS, MAX_PHOTOS };
