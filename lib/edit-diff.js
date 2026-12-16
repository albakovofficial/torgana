'use strict';

// 1.104.0: «Что изменил продавец» — вкладка «Изменения» в проверке объявления (вариант C, холст 16.12).
// Одна сборка для сайта и приложения: по последней правке (событие «edited») — список «было → стало» человеческими словами,
// для названия и описания — разметка по словам (= без изменений, - убрано, + добавлено), для фото — какие были и какие стали.
const { CATEGORIES } = require('./constants');
const taxonomy = require('./taxonomy');

const LABEL = { title: 'Название', description: 'Описание', price: 'Цена', priceUnit: 'Цена за', category: 'Категория', subcategory: 'Раздел', city: 'Город',
  metro: 'Метро', district: 'Район', condition: 'Состояние', delivery: 'Доставка', bargain: 'Торг', exchange: 'Обмен', variants: 'Цвета и размеры', vin: 'VIN', video: 'Видео' };
const ORDER = ['title', 'price', 'priceUnit', 'description', 'category', 'subcategory', 'attrs', 'variants', 'condition', 'city', 'metro', 'district', 'delivery', 'bargain', 'exchange', 'vin', 'video'];
const COND = { new: 'Новое', used: 'Б/у', '': '—' };
const NF = new Intl.NumberFormat('ru-RU');
const catName = (id) => (CATEGORIES.find((c) => c.id === id) || {}).name || id || '—';
const subName = (id) => (taxonomy.SUB[id] || {}).name || id || '—';

function val(k, v) {
  if (k === 'price') return v === null || v === undefined || v === '' ? 'договорная' : `${NF.format(v)} ₽`;
  if (k === 'category') return catName(v);
  if (k === 'subcategory') return subName(v);
  if (k === 'condition') return COND[v] || v;
  if (['delivery', 'bargain', 'exchange'].includes(k)) return v ? 'есть' : 'нет';
  if (k === 'priceUnit') return v || 'за всё';
  return v === '' || v === null || v === undefined ? '—' : String(v);
}

// Разница по словам (наибольшая общая подпоследовательность). Длинные тексты режем по 400 слов — для проверки этого хватает.
const tokens = (s) => String(s || '').split(/(\s+)/).filter((t) => t !== '').slice(0, 800);
function words(a, b) {
  const x = tokens(a); const y = tokens(b);
  const n = x.length; const m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  const push = (op, t) => { const last = out[out.length - 1]; if (last && last[0] === op) last[1] += t; else out.push([op, t]); };
  let i = 0; let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { push('=', x[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) push('-', x[i++]); else push('+', y[j++]);
  }
  while (i < n) push('-', x[i++]);
  while (j < m) push('+', y[j++]);
  return out;
}
// Длинный неизменный кусок описания сокращаем до «…» с парой слов по краям — видно, где правка.
function trim(parts) {
  return parts.map(([op, t], k) => {
    if (op !== '=' || t.length <= 90) return [op, t];
    const w = t.split(/(\s+)/);
    const head = k === 0 ? '' : w.slice(0, 8).join(''); const tail = k === parts.length - 1 ? '' : w.slice(-8).join('');
    return ['=', `${head}${head || tail ? ' … ' : '…'}${tail}`.replace(/\s+…\s+$/, ' …').replace(/^\s+…/, '…')];
  });
}

// Атрибуты раздела: сравниваем подписи, а не ключи.
function attrRows(sub, a, b) {
  const pa = new Map(taxonomy.describe(sub, a).map((x) => [x.label, x.value]));
  const pb = new Map(taxonomy.describe(sub, b).map((x) => [x.label, x.value]));
  return [...new Set([...pa.keys(), ...pb.keys()])].filter((k) => String(pa.get(k) ?? '') !== String(pb.get(k) ?? ''))
    .map((k) => ({ key: `attr:${k}`, label: k, old: pa.has(k) ? String(pa.get(k)) : '—', new: pb.has(k) ? String(pb.get(k)) : '—' }));
}

// e — событие «edited» (data: { changes, photos? }), photoUrl — адрес фото. Ответ: { at, rows, photos }.
function build(e, photoUrl, subcategory) {
  const ch = e.data.changes || {};
  const rows = [];
  for (const k of ORDER) {
    if (!ch[k]) continue;
    const [a, b] = ch[k];
    if (k === 'attrs') { let pa = {}; let pb = {}; try { pa = JSON.parse(a || '{}'); pb = JSON.parse(b || '{}'); } catch { /* старый формат */ } rows.push(...attrRows(ch.subcategory ? ch.subcategory[1] : subcategory, pa, pb)); continue; }
    if (k === 'variants') { rows.push({ key: k, label: LABEL[k], old: a ? 'были' : 'не было', new: b ? 'изменены' : 'убраны' }); continue; }
    if (k === 'video') { rows.push({ key: k, label: LABEL[k], old: a, new: b }); continue; }
    const row = { key: k, label: LABEL[k] || k, old: val(k, a), new: val(k, b) };
    if (k === 'title' || k === 'description') row.diff = k === 'description' ? trim(words(a, b)) : words(a, b);
    rows.push(row);
  }
  let photos = null;
  if (e.data.photos) {
    const was = e.data.photos.was || []; const now = e.data.photos.now || [];
    photos = { was: was.map(photoUrl), now: now.map(photoUrl), added: now.filter((f) => !was.includes(f)).map(photoUrl), removed: was.filter((f) => !now.includes(f)).length };
  } else if (ch.photos) photos = { was: [], now: [], added: [], removed: 0, count: ch.photos }; // правки до 1.104.0: только сколько было и стало
  return { at: e.created_at || e.at, rows, photos, count: rows.length + (photos ? 1 : 0) };
}

module.exports = { build, words };
