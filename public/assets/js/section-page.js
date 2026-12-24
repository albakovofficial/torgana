// Страница раздела (24.12, вариант А — выбор владельца; раньше был «Быстрый подбор» с кнопкой «Показать»).
// Сверху — название и число, под ним все подразделы плитками (фото, название, сколько объявлений), под плитками одна строка
// кнопок: «Фильтры», цена, главные характеристики выбранного подраздела, доставка, сортировка. Ниже сразу лента.
// Всё живёт в адресе (/c/<раздел>/<подраздел>/<город> или /search?…): нажали — лента перечиталась, «Назад» возвращает.
import { $, $$, NF, S, api, attrNum, attrText, catName, cpath, html, raw, subName, subOf, subsOf } from './core.js';
import { ic } from './icons.js';
import { slugify } from './rules.js';
import { subIc } from './sub-icons.js';
import { cityModal, pickList } from './ui.js';

const MAX_ATTRS = 4; // сколько характеристик выносим в строку; остальные — в «Фильтрах»
const SUB_3D = new Set(['cars', 'moto', 'trucks', 'water', 'parts']); // объёмные картинки /assets/subs/<id>.webp
const NO_DELIVERY = new Set(['realty', 'jobs', 'services']);
// Короткие названия, чтобы плитка не разъезжалась.
const SHORT = { moto: 'Мото', trucks: 'Грузовики', water: 'Водный', parts: 'Запчасти', flats: 'Купить квартиру', flats_rent: 'Снять квартиру', houses: 'Дома и дачи', land: 'Участки', garages: 'Гаражи',
  commercial: 'Коммерческая', abroad: 'За рубежом', tablets: 'Планшеты', computers: 'Компьютеры', audio: 'Аудио и видео', games: 'Игры, приставки', office: 'Оргтехника', gadgets: 'Часы и гаджеты',
  women: 'Женская', men: 'Мужская', kids_wear: 'Детская одежда', kids: 'Игрушки', bags: 'Сумки', jewelry: 'Украшения', furniture: 'Мебель', appliances: 'Техника', build: 'Стройка', kitchen: 'Кухня', garden: 'Сад и дача', food: 'Продукты',
  tickets: 'Билеты', books: 'Книги', music: 'Музыка', hunting: 'Охота, рыбалка', envelopes: 'Конверты', badges: 'Значки, медали', models: 'Модели', letters: 'Фото, письма', autographs: 'Автографы', plastic_cards: 'Карточки',
  sport_cards: 'Спорткарточки', labels: 'Этикетки', lighters: 'Зажигалки', other_pets: 'Другие', pet_goods: 'Товары', equipment: 'Оборудование', repair: 'Ремонт', beauty_s: 'Красота', moving: 'Грузчики', it: 'IT и дизайн',
  education: 'Обучение', household: 'Уборка и быт', events: 'Праздники', auto_s: 'Авто-услуги', tech_repair: 'Ремонт техники', photo_s: 'Фото и видео', nanny: 'Няни, сиделки', pets_s: 'Для питомцев', garden_s: 'Сад',
  business_s: 'Деловые', security: 'Охрана', food_s: 'Кейтеринг', print: 'Полиграфия', courier: 'Курьеры', production: 'Производство', rental: 'Прокат', other_s: 'Другие' };

// Адрес страницы раздела: только раздел, подраздел и город из списка — красивый /c/…, с фильтрами — /search?….
export function sectionHref(params) {
  const p = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const plain = Object.keys(p).every((k) => k === 'category' || k === 'sub' || k === 'city') && (!p.city || S.config.cities.includes(p.city));
  if (!plain) return `/search?${new URLSearchParams(p)}`;
  return p.sub ? `/c/${p.category}/${p.sub}${p.city ? `/${slugify(p.city)}` : ''}` : cpath(p.category, p.city);
}
const without = (params, test) => Object.fromEntries(Object.entries(params).filter(([k]) => !test(k)));
const isAttr = (k) => k.startsWith('a_');

// ---------- плитки подразделов ----------
let last = { cat: '', d: null }; // прошлые числа: при смене плитки страница рисуется сразу с ними, без мигания
let scroll = { cat: '', x: 0 };
function tilesHTML(params, category, sub, d) {
  const info = new Map(((d && d.subs) || []).map((x) => [x.id, x]));
  const subs = subsOf(category).map((s) => ({ ...s, n: d ? (info.get(s.id) || {}).n || 0 : null, photo: (info.get(s.id) || {}).photo || '' }));
  if (d) subs.sort((a, b) => (b.n > 0) - (a.n > 0)); // пустые — в конце, порядок остальных прежний
  const base = { ...without(params, (k) => k === 'sub' || isAttr(k)), category };
  const tile = (id, name, n, pic, title) => html`<a class="sc-t ${id === sub ? 'on' : ''} ${n === 0 && id && id !== sub ? 'nil' : ''}" href="${sectionHref({ ...base, sub: id })}" data-sub="${id}" title="${title}" style="--w:${10 + name.length}" ${id === sub ? raw('aria-current="true"') : ''}>
    <span class="sc-p">${pic}</span><b>${name}</b><small>${n === null ? raw('&nbsp;') : NF.format(n)}</small></a>`;
  const all = [tile('', 'Все', d ? d.total : null, html`<img class="c3" src="/assets/cats/${category}.webp" alt="" decoding="async">`, `Все: ${catName(category)}`),
    ...subs.map((s) => tile(s.id, SHORT[s.id] || s.name, s.n, SUB_3D.has(s.id) ? html`<img src="/assets/subs/${s.id}.webp" alt="" decoding="async">` : subIc(s.id, category, 44), s.name))];
  // На компьютере — ряды поровну, не больше 6 в ряду; ширина плитки по длине названия, ряд заполнен до края. На телефоне — одна строка.
  const rows = Math.ceil(all.length / 6); const out = [];
  for (let k = 0, at = 0; k < rows; k++) { const n = Math.ceil((all.length - at) / (rows - k)); out.push(all.slice(at, at + n)); at += n; }
  return html`${out.map((r) => html`<div class="sc-row">${r}</div>`)}`;
}

// ---------- кнопки-фильтры ----------
const range = (lo, hi, unit = '') => `${lo && hi ? `${attrNum(lo)}–${attrNum(hi)}` : lo ? `от ${attrNum(lo)}` : `до ${attrNum(hi)}`}${unit ? ` ${unit}` : ''}`;
export const chipFields = (sub) => (((subOf(sub) || {}).fields) || []).filter((f) => !f.nofilter && f.key !== 'color' && (f.type === 'select' || f.type === 'number')).slice(0, MAX_ATTRS);
const label = (f) => (/^Что (продаёте|делаете)/.test(f.label) ? 'Тип' : f.label);
function chipsHTML(params, category, sub) {
  const chip = (key, name, value) => html`<button type="button" class="sc-c ${value ? 'on' : ''}" data-chip="${key}" aria-haspopup="dialog">${value || name}${ic('down', 15, 2.4)}</button>`;
  return html`${chip('price', category === 'jobs' ? 'Зарплата' : 'Цена', params.min || params.max ? range(params.min, params.max, '₽') : '')}
    ${chipFields(sub).map((f) => (f.type === 'select' ? chip(f.key, label(f), params[`a_${f.key}`] ? attrText(f, params[`a_${f.key}`]) || params[`a_${f.key}`] : '')
    : chip(f.key, label(f), params[`a_${f.key}_min`] || params[`a_${f.key}_max`] ? `${label(f)}: ${range(params[`a_${f.key}_min`], params[`a_${f.key}_max`], f.unit)}` : '')))}
    ${NO_DELIVERY.has(category) ? '' : html`<button type="button" class="sc-c ${params.delivery === '1' ? 'on' : ''}" data-chip="delivery" aria-pressed="${params.delivery === '1' ? 'true' : 'false'}">${ic('truck', 17, 1.9)}С доставкой</button>`}`;
}

/** Верх страницы. tools — «Фильтры», sort — сортировка, view — «Список / Карта» (их рисует search.js). */
export function sectionTop({ params, category, sub, tools, sort, view }) {
  const name = params.q ? `«${params.q}»` : sub ? subName(sub) : catName(category);
  const crumb = (href, t) => html`<a href="${href}">${t}</a><span aria-hidden="true">›</span>`;
  return html`<nav class="crumbs sc-crumbs" aria-label="Навигация">${crumb('/', 'Главная')}${sub ? crumb(sectionHref({ category, city: params.city }), catName(category)) : ''}<span>${sub ? subName(sub) : catName(category)}</span></nav>
    <div class="sc-head"><div><h1 id="sec-h1">${name}</h1>
      <div class="sc-sub"><span id="count">&nbsp;</span><button type="button" class="sc-city" id="sc-city">${ic('pin', 15, 2)}${params.city || 'Вся Россия'}${ic('down', 13, 2.6)}</button></div></div>${view}</div>
    <nav class="sc-tiles" id="sc-tiles" aria-label="Подразделы">${tilesHTML(params, category, sub, last.cat === category ? last.d : null)}</nav>
    <div class="results-head sc-bar"><div class="rh-tools" id="sc-chips">${tools}${chipsHTML(params, category, sub)}${sort}</div></div>`;
}

// Диапазон «от — до»: на телефоне шторка снизу, на компьютере окошко под кнопкой (в стиле pickList).
function rangePick({ anchor, title, unit, lo, hi, onPick }) {
  const mobile = window.matchMedia('(max-width: 600px)').matches;
  const wrap = document.createElement('div');
  wrap.className = mobile ? 'pick-back' : 'pick-layer';
  const field = (id, t, v) => html`<label><span>${t}</span><input class="input" name="${id}" inputmode="decimal" autocomplete="off" value="${v || ''}"></label>`;
  wrap.innerHTML = String(html`<form class="pick ${mobile ? 'sheet' : 'pop'} sc-range" role="dialog" aria-label="${title}">${mobile ? html`<div class="pick-grip"></div>` : ''}
    <div class="sc-rh">${title}${unit ? `, ${unit}` : ''}</div><div class="sc-rr">${field('lo', 'От', lo)}${field('hi', 'До', hi)}</div>
    <div class="sc-rb">${lo || hi ? html`<button type="button" class="btn btn-soft" data-clear>Сбросить</button>` : ''}<button type="submit" class="btn btn-dark">Применить</button></div></form>`);
  document.body.appendChild(wrap);
  const box = $('form', wrap);
  if (!mobile) {
    const r = anchor.getBoundingClientRect();
    box.style.width = '300px';
    box.style.left = `${Math.min(Math.max(8, r.left), window.innerWidth - 308)}px`;
    box.style.top = `${Math.min(r.bottom + 6, window.innerHeight - box.offsetHeight - 8)}px`;
  }
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); window.removeEventListener('torgana:route', close); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus({ preventScroll: true }); } };
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('torgana:route', close);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  const num = (v) => v.replace(/[\s\u00a0]/g, '').replace(',', '.').replace(/[^\d.]/g, '');
  box.onsubmit = (e) => {
    e.preventDefault();
    let a = num(box.lo.value); let b = num(box.hi.value);
    if (a && b && Number(a) > Number(b)) [a, b] = [b, a];
    close(); onPick(a, b);
  };
  const clear = $('[data-clear]', box); if (clear) clear.onclick = () => { close(); onPick('', ''); };
  box.lo.focus();
}

/** go(url) — переход; страница остаётся на том же месте (S.keep). */
export function bindSection({ params, category, sub, go }) {
  const set = (patch) => { S.keep = { y: window.scrollY, fy: 0, focus: '' }; go(sectionHref({ ...params, category, sub, ...patch })); };
  const box = $('#sc-tiles');
  const place = () => { // своя прокрутка ряда сохраняется, выбранная плитка всегда видна
    box.scrollLeft = scroll.cat === category ? scroll.x : 0;
    const on = $('.sc-t.on', box); if (!on) return;
    const l = on.offsetLeft - box.offsetLeft; const pad = 20;
    if (l - pad < box.scrollLeft) box.scrollLeft = l - pad; else if (l + on.offsetWidth + pad > box.scrollLeft + box.clientWidth) box.scrollLeft = l + on.offsetWidth + pad - box.clientWidth;
  };
  place();
  box.addEventListener('scroll', () => { scroll = { cat: category, x: box.scrollLeft }; }, { passive: true });
  box.addEventListener('click', (e) => { // та же плитка-ссылка, но без прыжка наверх
    const a = e.target.closest('.sc-t'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault(); if (a.dataset.sub !== sub) { S.keep = { y: window.scrollY, fy: 0, focus: '' }; go(a.getAttribute('href')); }
  });
  api('GET', `/api/sections/tiles?${new URLSearchParams({ ...without(params, (k) => isAttr(k) || k === 'sub' || k === 'sort' || k === 'view'), category })}`).then((d) => {
    last = { cat: category, d };
    if (!box.isConnected) return;
    box.innerHTML = String(tilesHTML(params, category, sub, d)); place();
  }).catch(() => {});

  $('#sc-city').onclick = () => cityModal((city) => go(sectionHref({ ...without(params, (k) => k === 'metro'), category, sub, city })));
  const fields = chipFields(sub);
  $$('#sc-chips [data-chip]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.chip;
      if (k === 'delivery') { set({ delivery: params.delivery === '1' ? '' : '1' }); return; }
      if (k === 'price') { rangePick({ anchor: b, title: category === 'jobs' ? 'Зарплата' : 'Цена', unit: '₽', lo: params.min, hi: params.max, onPick: (a, z) => set({ min: a.split('.')[0], max: z.split('.')[0] }) }); return; }
      const f = fields.find((x) => x.key === k); const key = `a_${k}`;
      if (f.type === 'number') rangePick({ anchor: b, title: label(f), unit: f.unit, lo: params[`${key}_min`], hi: params[`${key}_max`], onPick: (a, z) => set({ [`${key}_min`]: a, [`${key}_max`]: z }) });
      else pickList({ anchor: b, title: label(f), value: params[key] || '', items: [{ value: '', label: 'Не важно' }, ...f.options.map((o) => ({ value: o, label: attrText(f, o) || o }))], onPick: (v) => { if (v !== (params[key] || '')) set({ [key]: v }); } });
    };
  });
}
