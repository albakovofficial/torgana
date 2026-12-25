// Редактор объявления: категория, состояние, цена (подсказка по похожим), город и метро, подсказки к описанию.
import { $, $$, CONDITION_CATS, NF, S, api, hasMetro, html, metroOf, raw, subsOf } from './core.js';
import { hintHtml } from './price-hint.js';
import { placePick } from './place-pick.js';
import { toast } from './ui.js';

export function dealPart(ed) {
  const { st, form, src } = ed;
  const priceDigits = () => form.price.value.replace(/\D/g, '');
  // ---------- метро ----------
  let metroWanted = src.metro ? (typeof src.metro === 'string' ? src.metro : src.metro.name) : '';
  const loadMetro = async () => {
    const city = form.city.value.trim();
    const field = $('#metro-field');
    if (!hasMetro(city)) { field.classList.add('hidden'); form.metro.value = ''; return; }
    const list = await metroOf(city);
    if (form.city.value.trim() !== city) return;
    if (form.metro.value) metroWanted = form.metro.value;
    form.metro.innerHTML = String(html`<option value="">Не указывать</option>${list.map((m) => html`<option value="${m.name}" data-color="${m.color}" data-line="${m.line}" ${m.name === metroWanted ? raw('selected') : ''}>${m.name}</option>`)}`);
    field.classList.toggle('hidden', !list.length);
    ed.changed();
  };
  let metroTimer = null;
  form.metro.onchange = () => { metroWanted = form.metro.value; ed.changed(); };
  // ---------- категория, состояние, цена ----------
  const setCat = (c) => {
    st.category = c;
    $$('[data-cat]').forEach((b) => { const on = b.dataset.cat === c; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
    $('#cond-field').classList.toggle('hidden', !CONDITION_CATS.has(c));
    const rules = S.config.listingRules || {}; // 1.108.0: у товаров состояние обязательно — «Не указывать» прячем
    const need = !!rules.on && (rules.condCats || []).includes(c);
    $('[data-cond=""]').classList.toggle('hidden', need);
    if (need && !st.condition) $$('[data-cond]').forEach((b) => b.classList.remove('on'));
    if (st.sub && !subsOf(c).some((x) => x.id === st.sub)) { st.sub = ''; st.attrs = {}; }
    ed.renderSubs(); ed.renderAttrs();
    fetchHint(); ed.changed();
  };
  const setCond = (c) => { st.condition = c; $$('[data-cond]').forEach((b) => { const on = b.dataset.cond === c; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }); ed.changed(); };
  const setUnit = (u) => { st.priceUnit = u; $$('[data-unit]').forEach((b) => { const on = b.dataset.unit === u; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }); ed.changed(); };
  const setNeg = (on) => { st.negotiable = on; $('#neg').checked = on; form.price.disabled = on; if (on) form.price.value = ''; $('.ed-money').classList.toggle('off', on); ed.changed(); showHint(); };
  $$('[data-cat]').forEach((b) => { b.onclick = () => setCat(b.dataset.cat); });
  $$('[data-cond]').forEach((b) => { b.onclick = () => setCond(b.dataset.cond); });
  $$('[data-unit]').forEach((b) => { b.onclick = () => { setUnit(b.dataset.unit); fetchHint(); }; });
  $('#neg').onchange = (e) => setNeg(e.target.checked);
  form.price.oninput = () => {
    const d = priceDigits().slice(0, 11);
    form.price.value = d ? NF.format(Number(d)) : '';
    ed.changed(); showHint();
  };

  // 1.108.0: шкала похожих (price-hint.js); при вводе цены точка и оценка обновляются без запроса.
  let hint = null;
  const showHint = () => {
    const el = $('#price-hint');
    if (!hint || st.negotiable) { el.classList.add('hidden'); return; }
    el.innerHTML = hintHtml(hint, Number(priceDigits()) || 0);
    el.classList.remove('hidden');
    const use = $('[data-use]', el);
    if (use) use.onclick = () => { setNeg(false); form.price.value = NF.format(hint.hint); ed.changed(); showHint(); };
  };
  let hintTimer = null;
  const fetchHintSoon = () => { clearTimeout(hintTimer); hintTimer = setTimeout(fetchHint, 600); };
  async function fetchHint() {
    const t = ed.body().title;
    if (!st.category || t.length < 3) { hint = null; showHint(); return; }
    try {
      const r = await api('GET', `/api/price-hint?${new URLSearchParams({ category: st.category, title: t, unit: st.priceUnit })}`);
      hint = r.hint ? r : null; showHint();
    } catch { /* необязательно */ }
  }

  // ---------- описание ----------
  $('#desc-tips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tip]'); if (!b) return;
    const ta = form.description;
    const v = ta.value.replace(/\s+$/, '');
    ta.value = `${v}${v ? '\n' : ''}${b.dataset.tip}: `;
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    ed.changed();
  });
  // ---------- место на карте (26.12) ----------
  const placeBtn = $('[data-place]');
  const showPlace = () => { const t = st.place.text || (st.place.point ? 'Точка на карте' : ''); $('span', placeBtn).textContent = t || 'Указать место'; placeBtn.classList.toggle('empty', !t); };
  placeBtn.onclick = () => {
    const city = form.city.value.trim(); if (!city) { form.city.focus(); return; }
    placePick({ city, ...st.place }, (p) => { st.place = p; placeCity = city; showPlace(); ed.changed(); }).catch((ex) => toast(ex.message, true));
  };
  let placeCity = form.city.value.trim();
  showPlace();
  // Другой город — прежнее место не подходит.
  form.city.onchange = () => { const c = form.city.value.trim(); if (c && c !== placeCity) { placeCity = c; st.place = { text: '', point: null }; showPlace(); ed.changed(); } };
  form.city.oninput = () => { ed.changed(); clearTimeout(metroTimer); metroTimer = setTimeout(loadMetro, 300); };
  return { priceDigits, setCat, setCond, setUnit, setNeg, showHint, fetchHint, fetchHintSoon, loadMetro };
}
