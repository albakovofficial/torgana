// 1.70.0: редактор объявления — варианты: несколько цветов (у каждого свои фото) и размеров в одном объявлении.
// Разделы и ось — из таксономии (поле variants у раздела). Сервер проверяет то же самое (lib/variants.js).
// Состояние — st.vars = { on, items: [{ color, photos: [файл], sizes: [{ v, price, out }] }] }; price — '' (общая) или число.
import { $, NF, html, raw } from './core.js';
import { ic } from './icons.js';
import { COLOR_HEX, toast } from './ui.js';
import { axisOf, fmtPrice, numberChips, sizeLabel, sizeOrder, typedSize } from './variants.js';

const MAX_COLORS = 8;
const MAX_SIZES = 12;
export const PHOTOS_MAX = { plain: 10, variants: 20 };

/** Варианты объявления (с сервера или из черновика) → состояние редактора. Фото — имена файлов. */
export function varsFrom(src) {
  const v = src && src.variants;
  if (!v || !Array.isArray(v.items) || !v.items.length) return { on: false, items: [] };
  const base = v.base ?? null;
  const own = (p) => (p !== null && p !== undefined && p !== '' && p !== base ? Number(p) : '');
  return {
    on: true,
    items: v.items.map((it) => ({
      color: it.color || '',
      photos: (it.photos || []).map((p) => String(p).split('/').pop()),
      sizes: (it.sizes || []).map((s) => ({ v: String(s.v), price: own(s.price), out: !!s.out, qty: s.qty || '' }))
    }))
  };
}

export function variantsPart(ed) {
  const { st } = ed;
  const axis = () => axisOf(st.sub);
  const on = () => !!(st.vars.on && axis());
  // Ключи характеристик, которые при вариантах задаются здесь, а не в «Характеристиках».
  const varKeys = () => (on() ? [axis().key, 'color'] : []);
  const photoMax = () => (on() ? PHOTOS_MAX.variants : PHOTOS_MAX.plain);

  // Тело для сервера: только то, что есть; фото — только загруженные и ещё не удалённые.
  const body = () => {
    if (!on()) return null;
    const files = new Set(st.photos.filter((p) => p.file).map((p) => p.file));
    return { items: st.vars.items.map((it) => ({ color: it.color, photos: it.photos.filter((f) => files.has(f)),
      sizes: it.sizes.map((s) => ({ v: s.v, ...(s.price !== '' ? { price: s.price } : {}), ...(s.out ? { out: true } : s.qty !== '' && s.qty !== undefined ? { qty: s.qty } : {}) })) })) };
  };

  // Что не так — тем же языком, что и сервер; '' — всё в порядке.
  const error = () => {
    if (!on()) return '';
    const a = axis(); const items = st.vars.items; const what = a.label.toLowerCase();
    if (items.length > 1 && items.some((it) => !it.color)) return 'Выберите цвет у каждого варианта.';
    const empty = items.find((it) => !it.sizes.length);
    if (empty) return empty.color ? `Укажите ${what} для цвета «${empty.color}».` : `Укажите ${what}.`;
    if (!items.some((it) => it.sizes.some((s) => !s.out))) return 'Отметьте хотя бы один вариант в наличии.';
    return '';
  };

  // ---------- включить / выключить ----------
  // Включили — первый вариант из уже выбранных цвета и размера; выключили — наоборот, чтобы ничего не потерялось.
  function setOn(next) {
    const a = axis(); if (!a) return;
    if (!next && st.photos.length > PHOTOS_MAX.plain) {
      toast(`Без вариантов — до ${PHOTOS_MAX.plain} фото. Уберите лишние на шаге 1`, true);
      render(); return;
    }
    if (next && !st.vars.items.length) {
      const size = st.attrs[a.key];
      st.vars.items = [{ color: st.attrs.color || '', photos: [], sizes: size !== undefined ? [{ v: String(size), price: '', out: false }] : [] }];
    }
    if (next) { delete st.attrs[a.key]; delete st.attrs.color; } else {
      const first = st.vars.items[0];
      if (first && first.color) st.attrs.color = first.color;
      if (first && first.sizes[0]) st.attrs[a.key] = a.type === 'number' ? Number(first.sizes[0].v) : first.sizes[0].v;
    }
    st.vars.on = next;
    ed.renderAttrs(); ed.renderPhotos(); render(); ed.changed();
  }

  // ---------- разметка ----------
  const sizeChips = (a, it, i) => {
    const vals = a.type === 'select' ? a.options : [...new Set([...numberChips(a), ...it.sizes.map((s) => s.v)])].sort((x, y) => sizeOrder(a, x) - sizeOrder(a, y));
    const has = (v) => it.sizes.some((s) => s.v === v);
    return html`<div class="av-chips vr-sizes" role="group" aria-label="${a.label}">
      ${vals.map((v) => html`<button type="button" class="av-chip${has(v) ? ' on' : ''}" aria-pressed="${has(v) ? 'true' : 'false'}" data-vr-size="${i}|${v}">${sizeLabel(a, v)}${a.unit ? ` ${a.unit}` : ''}</button>`)}
      ${a.type === 'number' ? html`<span class="vr-own"><label class="sr" for="vr-own-${i}">Другой размер</label><input id="vr-own-${i}" class="input" inputmode="decimal" placeholder="Другой" data-vr-own="${i}"><button type="button" class="icon-btn" data-vr-own-add="${i}" aria-label="Добавить размер">${ic('plus', 18, 2.2)}</button></span>` : ''}
    </div>`;
  };
  const sizeRows = (a, it, i) => (it.sizes.length ? html`<div class="vr-rows">${it.sizes.map((s) => html`<div class="vr-row${s.out ? ' is-out' : ''}">
      <b class="vr-sz">${sizeLabel(a, s.v)}${a.unit ? ` ${a.unit}` : ''}</b>
      <span class="vr-price"><label class="sr" for="vr-p-${i}-${s.v}">Цена ${sizeLabel(a, s.v)}</label><input id="vr-p-${i}-${s.v}" class="input" inputmode="numeric" autocomplete="off" placeholder="Общая" value="${fmtPrice(s.price)}" data-vr-price="${i}|${s.v}"><span>₽</span></span>
      <span class="vr-price vr-qty"><label class="sr" for="vr-q-${i}-${s.v}">Сколько на складе: ${sizeLabel(a, s.v)}</label><input id="vr-q-${i}-${s.v}" class="input" inputmode="numeric" autocomplete="off" placeholder="—" value="${s.out ? '' : s.qty || ''}" ${s.out ? raw('disabled') : ''} data-vr-qty="${i}|${s.v}"><span>шт.</span></span>
      <label class="vr-stock"><input type="checkbox" ${s.out ? '' : raw('checked')} data-vr-out="${i}|${s.v}"><span>${s.out ? 'Нет' : 'Есть'}</span></label>
    </div>`)}<small class="vr-note">Пустая цена — общая из поля «Цена». «шт.» — сколько на складе, по желанию: 0 — нет в наличии, когда останется мало, покупатели увидят «Осталось 2 шт.». «Нет» — размер зачёркнут.</small></div>` : '');
  // 9.12 (как в приложении): «+ Ещё размер для этого цвета» прямо в карточке цвета — системный список оставшихся значений.
  const moreSize = (a, it, i) => {
    const vals = (a.type === 'select' ? a.options : numberChips(a)).filter((v) => !it.sizes.some((s) => s.v === v));
    if (!vals.length || it.sizes.length >= MAX_SIZES) return '';
    const what = a.label.toLowerCase();
    return html`<label class="vr-more">${ic('plus', 18, 2.4)}${it.sizes.length ? `Ещё ${what} для этого цвета` : `Добавить ${what}`}
      <select data-vr-more="${i}" aria-label="${it.sizes.length ? `Ещё ${what} для этого цвета` : `Добавить ${what}`}"><option value="">${a.label}</option>${vals.map((v) => html`<option value="${v}">${sizeLabel(a, v)}${a.unit ? ` ${a.unit}` : ''}</option>`)}</select></label>`;
  };
  const photoPick = (it, i) => {
    const ready = st.photos.filter((p) => p.file && p.url && !p.loading);
    if (!ready.length) return html`<p class="vr-hint">${ic('camera', 16, 2)}Добавьте фото на шаге 1 — здесь отметите, какие из них этого цвета.</p>`;
    const owner = (f) => st.vars.items.findIndex((x) => x.photos.includes(f));
    return html`<div class="vr-photos" role="group" aria-label="Фото этого цвета">${ready.map((p, k) => {
      const o = owner(p.file); const mine = o === i;
      return html`<button type="button" class="vr-ph${mine ? ' on' : ''}${o >= 0 && !mine ? ' other' : ''}" aria-pressed="${mine ? 'true' : 'false'}" aria-label="Фото ${k + 1}${o >= 0 && !mine ? `, отмечено у цвета «${st.vars.items[o].color || o + 1}»` : ''}" data-vr-ph="${i}|${p.file}"><img src="${p.url}" alt="">${mine ? html`<span class="vr-ph-ok">${ic('check', 13, 3)}</span>` : ''}</button>`;
    })}</div>`;
  };
  const itemCard = (a, it, i) => {
    const taken = new Set(st.vars.items.filter((_, k) => k !== i).map((x) => x.color));
    const many = st.vars.items.length > 1;
    return html`<div class="vr-item">
      <div class="vr-ih"><span class="vr-sw-big" style="--sw:${COLOR_HEX[it.color] || 'var(--surface)'}" aria-hidden="true"></span><b>${it.color || (many ? `Цвет ${i + 1}` : 'Цвет')}</b>${many ? '' : html`<small>по желанию, если он один</small>`}
        ${many ? html`<button type="button" class="icon-btn vr-rm" data-vr-rm="${i}" aria-label="Убрать цвет ${it.color || i + 1}">${ic('trash', 17, 2)}</button>` : ''}</div>
      <div class="av-sw-row vr-colors" role="radiogroup" aria-label="Цвет">${Object.keys(COLOR_HEX).filter((c) => !taken.has(c)).map((c) => html`<button type="button" role="radio" class="av-sw${c === it.color ? ' on' : ''}" aria-checked="${c === it.color ? 'true' : 'false'}" title="${c}" aria-label="${c}" style="--sw:${COLOR_HEX[c]}" data-vr-color="${i}|${c}"></button>`)}</div>
      <div class="vr-sec"><span class="vr-l">Фото этого цвета</span>${photoPick(it, i)}</div>
      <div class="vr-sec"><span class="vr-l">${a.label}<i class="rq">*</i> · можно несколько</span>${sizeChips(a, it, i)}${sizeRows(a, it, i)}${moreSize(a, it, i)}</div>
    </div>`;
  };
  // Сменили раздел и ось другая (одежда → обувь) — прежние варианты не подходят, начинаем заново.
  const sync = (a) => {
    const key = a ? a.key : '';
    if (st.vars.axisKey !== undefined && st.vars.axisKey !== key) st.vars = { on: false, items: [] };
    st.vars.axisKey = key;
  };
  function render() {
    const box = $('#variants'); if (!box) return;
    const a = axis();
    sync(a);
    box.classList.toggle('hidden', !a);
    if (!a) { box.innerHTML = ''; return; }
    const what = a.key === 'memory' ? 'объёмов памяти' : a.key === 'kidsAge' ? 'возрастов' : 'размеров';
    box.innerHTML = String(html`<label class="switch vr-switch"><span><b>Несколько цветов или ${what}</b><small>Одно объявление вместо нескольких: покупатель сам выберет цвет и ${a.label.toLowerCase()}</small></span>
      <input type="checkbox" data-vr-on ${on() ? raw('checked') : ''}><span class="track"></span></label>
      ${on() ? html`<div class="vr-list">${st.vars.items.map((it, i) => itemCard(a, it, i))}
        ${st.vars.items.length < MAX_COLORS ? html`<button type="button" class="btn btn-soft vr-add" data-vr-add>${ic('plus', 18, 2.2)}Ещё цвет</button>` : ''}</div>` : ''}`);
  }

  // ---------- действия ----------
  const item = (ref) => st.vars.items[Number(String(ref).split('|')[0])];
  const sizeOf = (ref) => { const [i, v] = String(ref).split('|'); return st.vars.items[Number(i)].sizes.find((s) => s.v === v); };
  const addSize = (it, v) => {
    if (it.sizes.some((s) => s.v === v)) return;
    if (it.sizes.length >= MAX_SIZES) { toast(`Не больше ${MAX_SIZES} значений у одного цвета`); return; }
    it.sizes.push({ v, price: '', out: false });
    it.sizes.sort((x, y) => sizeOrder(axis(), x.v) - sizeOrder(axis(), y.v));
  };
  function bind() {
    const box = $('#variants');
    box.addEventListener('change', (e) => {
      const t = e.target;
      if (t.matches('[data-vr-on]')) { setOn(t.checked); return; }
      if (t.matches('[data-vr-out]')) { sizeOf(t.dataset.vrOut).out = !t.checked; render(); ed.changed(); }
      if (t.matches('[data-vr-qty]')) { const sz = sizeOf(t.dataset.vrQty); if (sz.qty === 0) { sz.out = true; sz.qty = ''; render(); ed.changed(); } }
      if (t.matches('[data-vr-more]') && t.value) { addSize(st.vars.items[Number(t.dataset.vrMore)], t.value); render(); ed.changed(); }
    });
    box.addEventListener('input', (e) => {
      const t = e.target;
      if (t.matches('[data-vr-qty]')) {
        const d = t.value.replace(/\D/g, '').slice(0, 5);
        t.value = d;
        const sz = sizeOf(t.dataset.vrQty); sz.qty = d === '' ? '' : Number(d);
        ed.changed();
        return;
      }
      if (!t.matches('[data-vr-price]')) return;
      const d = t.value.replace(/\D/g, '').slice(0, 10);
      t.value = d ? NF.format(Number(d)) : '';
      sizeOf(t.dataset.vrPrice).price = d ? Number(d) : '';
      ed.changed();
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-vr-own]')) { e.preventDefault(); ownSize(e.target.dataset.vrOwn); } });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || !box.contains(b)) return;
      const d = b.dataset;
      if (d.vrColor) { const it = item(d.vrColor); const c = d.vrColor.split('|')[1]; it.color = it.color === c ? '' : c; }
      else if (d.vrSize) { const it = item(d.vrSize); const v = d.vrSize.split('|')[1]; if (it.sizes.some((s) => s.v === v)) it.sizes = it.sizes.filter((s) => s.v !== v); else addSize(it, v); }
      else if (d.vrPh) { const [i, f] = d.vrPh.split('|'); st.vars.items.forEach((x, k) => { x.photos = k === Number(i) && !x.photos.includes(f) ? [...x.photos, f] : x.photos.filter((y) => y !== f); }); }
      else if (d.vrRm !== undefined) st.vars.items.splice(Number(d.vrRm), 1);
      else if (d.vrAdd !== undefined) st.vars.items.push({ color: '', photos: [], sizes: [] });
      else if (d.vrOwnAdd) { ownSize(d.vrOwnAdd); return; }
      else return;
      render(); ed.changed();
    });
  }
  // Размер обуви, которого нет в плашках («38,5»).
  function ownSize(i) {
    const inp = $(`[data-vr-own="${i}"]`);
    const v = typedSize(axis(), inp.value);
    if (v === null) { toast(`Размер — от ${axis().min} до ${axis().max}, можно с половиной: 38,5`); inp.focus(); return; }
    addSize(st.vars.items[Number(i)], v);
    render(); ed.changed();
  }

  return { renderVariants: render, bindVariants: bind, variantsBody: body, variantsErr: error, varKeys, photoMax };
}
