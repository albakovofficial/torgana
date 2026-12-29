// «Рядом» (25.12, владелец выбрал вариант «Круг», карта — по кнопке): круг с соседними городами и ползунок 3–100 км,
// ниже объявления по удалённости: «Можно дойти», «По городу», «Соседние города». Считает сервер (lib/near.js).
// Геопозиция — только по нажатию «Определить», хранится на устройстве человека (localStorage), в адрес не пишем.
import { $, $$, NF, S, adsN, api, hasMetro, html, metroOf, plural, raw, soon } from './core.js';
import { ic } from './icons.js';
import { cityModal, openModal, toast } from './ui.js';
import { card, grid, skeletonGrid } from './cards.js';
import { render } from './router.js';
import { mountMap } from './search.js';
import { renderHeader } from './layout.js';

const STOPS = [3, 10, 25, 50, 100];
const KEY = 'tg_near';
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (x) => { try { localStorage.setItem(KEY, JSON.stringify({ ...saved(), ...x })); } catch { /* хранилище закрыто */ } };
// 26.12 (владелец: «определяется только один раз»): место запоминаем на этом устройстве, заново — только по кнопке «Уточнить».
const okSpot = (p) => (p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng } : null);
let here = okSpot(saved().at);
const setHere = (p) => { here = p; save({ geo: !!p, at: p }); };
const kmNow = () => (STOPS.includes(saved().km) ? saved().km : 50);
const locate = () => new Promise((ok, no) => {
  if (!navigator.geolocation) { no(new Error('Браузер не умеет определять место')); return; }
  navigator.geolocation.getCurrentPosition((p) => ok({ lat: Math.round(p.coords.latitude * 1000) / 1000, lng: Math.round(p.coords.longitude * 1000) / 1000 }),
    (e) => no(new Error(e.code === 1 ? 'Доступ к геопозиции закрыт — выберите город или метро' : 'Не получилось определить место')), { timeout: 12000, maximumAge: 600000 });
});

// Кольца, точки и подписи — по координатам с сервера: приложение рисует ровно то же.
const radarSvg = (r) => html`<svg class="nr-radar" viewBox="0 0 ${r.w} ${r.h}" role="img" aria-label="Соседние города">
  ${[...r.rings].reverse().map((k) => html`<ellipse class="nr-ring" cx="${r.w / 2}" cy="${r.h / 2}" rx="${r.rx * k}" ry="${r.ry * k}"/>`)}
  ${r.towns.map((t) => html`<a href="/search?${new URLSearchParams({ city: t.name, sort: 'new' })}" aria-label="${t.name}, ${t.km} км: ${adsN(t.n)}"><circle class="nr-dot" cx="${t.dx}" cy="${t.dy}" r="5"/>
    <rect class="nr-lab" x="${t.x - t.w / 2}" y="${t.y - 13}" width="${t.w}" height="26" rx="13"/><text class="nr-name" x="${t.x - t.w / 2 + 11}" y="${t.y + 4.5}">${t.name}</text><text class="nr-n" x="${t.x + t.w / 2 - 11}" y="${t.y + 4.5}" text-anchor="end">${t.n}</text></a>`)}
  <circle class="nr-me" cx="${r.w / 2}" cy="${r.h / 2}" r="17"/><g transform="translate(${r.w / 2 - 9.5} ${r.h / 2 - 9.5})" color="#fff">${ic('pin', 19, 2.2)}</g></svg>`;

const groupText = (g, d) => (g.id === 'walk' ? ['Можно дойти', d.place.by === 'metro' ? `До 2 км от метро «${d.place.metro}»` : 'До 2 км от вас']
  : g.id === 'city' ? ['По городу', d.place.city] : ['Соседние города', `До ${d.km} км, сначала ближние`]);

// Откуда считать: геопозиция, станция метро или другой город.
async function placeModal(done) {
  const city = S.city; const st = city && hasMetro(city) ? await metroOf(city).catch(() => null) : null;
  const list = st || [];
  openModal(String(html`<h2>Откуда считать?</h2><p class="muted" style="margin:0 0 14px">Точный адрес не нужен: расстояние в объявлениях примерное.</p>
    <div class="nr-place"><button type="button" class="btn btn-accent" data-geo>${ic('pin', 18, 2)}Определить, где я</button>
      <button type="button" class="btn btn-soft" data-city>${city ? 'Другой город' : 'Выбрать город'}</button></div>
    ${list.length ? html`<label class="field nr-metro"><span>Или станция метро</span><select class="select" data-metro><option value="">От центра города</option>${list.map((x) => html`<option ${x.name === saved().metro ? raw('selected') : ''}>${x.name}</option>`)}</select></label>` : ''}`), (m, close) => {
    $('[data-geo]', m).onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { setHere(await locate()); close(); done(); } catch (ex) { b.disabled = false; toast(ex.message, true); }
    };
    $('[data-city]', m).onclick = () => { close(); cityModal(() => { setHere(null); save({ metro: '' }); renderHeader(); render(); }); };
    const sel = $('[data-metro]', m);
    if (sel) sel.onchange = () => { setHere(null); save({ metro: sel.value }); close(); done(); };
  });
}

// box — куда рисовать; cat — раздел из адреса, onCat — сообщить главной о смене раздела. Возвращает остановку.
export function nearView(box, { cat = '', onCat = () => {}, ads = () => {} } = {}) {
  let dead = false; let gen = 0; let map = false; let last = null; let timer = 0;
  const where = () => (here ? here : { city: S.city, metro: saved().metro && hasMetro(S.city) ? saved().metro : '' });
  const body = (x = {}) => ({ ...where(), km: kmNow(), category: cat, ...x });
  const ask = () => { box.innerHTML = String(html`<div class="nr-panel nr-ask">${ic('pin', 30, 1.8)}<h2>Что продают рядом?</h2><p>Покажем объявления вашего города и соседних — от ближних к дальним.</p>
    <div class="nr-place"><button type="button" class="btn btn-accent" data-geo>Определить, где я</button><button type="button" class="btn btn-soft" data-city-btn>Выбрать город</button></div></div>`);
  $('[data-geo]', box).onclick = async (e) => { const b = e.currentTarget; b.disabled = true; try { setHere(await locate()); load(); } catch (ex) { b.disabled = false; toast(ex.message, true); } }; };

  function shell() {
    const i = STOPS.indexOf(kmNow());
    box.innerHTML = String(html`<div class="nr-panel">
        <div class="nr-head"><div><h2 id="nr-t"></h2><small id="nr-s">Считаем…</small></div>${S.config.maps ? html`<button type="button" class="nr-mapb" data-map aria-pressed="false" aria-label="Показать на карте">${ic('map', 21, 2)}</button>` : ''}</div>
        <div class="nr-pic" id="nr-pic"><div class="nr-radar"></div></div>
        <div class="nr-ctl"><input type="range" class="nr-range" min="0" max="${STOPS.length - 1}" step="1" value="${i}" aria-label="Как далеко искать" style="--p:${i / (STOPS.length - 1)}">
          <div class="nr-stops" aria-hidden="true">${STOPS.map((k) => html`<button type="button" tabindex="-1" data-km="${k}">${k} км</button>`)}</div>
          <button type="button" class="nr-from" data-from>${ic('pin', 16, 2.2)}<span id="nr-from"></span><b>Уточнить</b></button></div>
      </div>
      <nav class="nr-chips" aria-label="Разделы">${[{ id: '', name: 'Все разделы' }, ...S.config.categories].map((c) => html`<button type="button" data-cat="${c.id}">${c.id ? html`<img src="/assets/pics/cat-${c.id}.webp" alt="" loading="lazy">` : ''}${c.name}</button>`)}</nav>
      <div id="nr-list">${skeletonGrid(10)}</div>`);
    const range = $('.nr-range', box);
    const setKm = (k, now) => { save({ km: k }); const n = STOPS.indexOf(k); range.value = n; range.style.setProperty('--p', n / (STOPS.length - 1)); range.setAttribute('aria-valuetext', `${k} километров`); mark(); clearTimeout(timer); timer = setTimeout(load, now ? 0 : 280); };
    range.oninput = () => setKm(STOPS[Number(range.value)]);
    $('.nr-stops', box).onclick = (e) => { const b = e.target.closest('[data-km]'); if (b) setKm(Number(b.dataset.km), true); };
    $('[data-from]', box).onclick = () => placeModal(load).catch((ex) => toast(ex.message, true));
    $('.nr-chips', box).onclick = (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; onCat(cat); mark(); load(); };
    const mb = $('[data-map]', box);
    if (mb) mb.onclick = () => { map = !map; mb.setAttribute('aria-pressed', String(map)); mb.setAttribute('aria-label', map ? 'Показать круг' : 'Показать на карте'); picture(); };
    mark();
  }
  function mark() {
    const km = kmNow(); const city = last && here ? last.place.city : S.city;
    $('#nr-t', box).textContent = city ? `${city} и ${km} км вокруг` : `${km} км вокруг`;
    $$('.nr-stops [data-km]', box).forEach((b) => b.classList.toggle('on', Number(b.dataset.km) === km));
    $$('.nr-chips [data-cat]', box).forEach((b) => { const on = b.dataset.cat === cat; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  }
  function picture() {
    const p = $('#nr-pic', box);
    if (map) mountMap(p, () => api('POST', '/api/near/map', body()), { note: false }).catch((ex) => toast(ex.message, true));
    else if (last) p.innerHTML = String(radarSvg(last.radar));
  }
  // «Все N ›» — остальные карточки этой группы на месте, дальше по кнопке.
  async function expand(sec, id, btn) {
    const g = $('.grid', sec); const more = $('.nr-more', sec); btn.disabled = true;
    try {
      const d = await api('POST', '/api/near', body({ group: id, offset: g.children.length, limit: 24 }));
      if (dead || !g.isConnected) return;
      g.insertAdjacentHTML('beforeend', d.items.map((x) => String(card(x))).join(''));
      const left = d.items.length > 0 && g.children.length < d.total;
      const a = $('[data-all]', sec); if (a) a.remove();
      more.classList.toggle('hidden', !left);
    } catch (ex) { toast(ex.message, true); } finally { btn.disabled = false; }
  }
  async function load() {
    if (!here && !S.city) { ask(); return; }
    if (!$('.nr-range', box)) shell();
    const my = ++gen; const g0 = $('.grid', $('#nr-list', box)); // группа — целый ряд, на телефоне два
    const n0 = g0 ? getComputedStyle(g0).gridTemplateColumns.split(' ').filter(Boolean).length : 2; const cols = n0 <= 2 ? 4 : n0;
    let d;
    try { d = await api('POST', '/api/near', body({ limit: cols })); } catch (ex) {
      if (dead || my !== gen) return;
      if (here && ex.status === 404) { setHere(null); toast(ex.message, true); load(); return; }
      throw ex;
    }
    if (dead || my !== gen || !box.isConnected) return;
    last = d; mark();
    $('#nr-s', box).textContent = d.total ? `${adsN(d.total)}${d.cities > 1 ? ` в ${d.cities} ${plural(d.cities, 'городе', 'городах', 'городах')}` : ''}` : 'Пока ничего нет';
    $('#nr-from', box).textContent = d.place.by === 'geo' ? 'От вашего места' : d.place.by === 'metro' ? `От метро «${d.place.metro}»` : d.place.known ? 'От центра города' : 'Город не нашёлся на карте';
    picture();
    const list = $('#nr-list', box);
    // реклама — одним кадром со списком, чтобы карточки не прыгали
    const adsP = d.total ? ads(list, { ...(d.place.city ? { city: d.place.city } : {}), ...(cat ? { category: cat } : {}) }).catch(() => '') : Promise.resolve('');
    const putAds = (h) => { document.querySelectorAll('.ads-row.feed').forEach((x) => x.remove()); if (h) list.insertAdjacentHTML('beforebegin', h); };
    const top = await soon(adsP);
    if (dead || my !== gen || !box.isConnected) return;
    if (top === undefined) adsP.then((h) => { if (!dead && my === gen && list.isConnected) putAds(h); }); else putAds(top);
    list.innerHTML = String(d.total ? html`${d.groups.map((g) => { const [t, s] = groupText(g, d); return html`<section class="nr-sec" data-g="${g.id}"><div class="section-head nr-sh"><div><h2>${t}</h2><small>${s}</small></div>${g.total > g.items.length ? html`<button type="button" class="nr-all" data-all>Все ${NF.format(g.total)} ›</button>` : ''}</div>
        ${grid(g.items)}<div class="nr-more hidden"><button type="button" class="btn btn-soft btn-lg" data-next>Показать ещё</button></div></section>`; })}`
      : html`<div class="empty"><h3>Рядом пока ничего нет</h3><p>${d.km < 100 ? 'Попробуйте искать дальше или выберите другой раздел.' : 'Разместите своё — это бесплатно и займёт пару минут.'}</p>
        ${d.km < 100 ? html`<button type="button" class="btn btn-dark" data-wide>Искать до 100 км</button>` : html`<a class="btn btn-dark" href="/new">Разместить объявление</a>`}</div>`);
    list.onclick = (e) => {
      const b = e.target.closest('[data-all], [data-next]');
      if (b) { const sec = b.closest('[data-g]'); expand(sec, sec.dataset.g, b); return; }
      if (e.target.closest('[data-wide]')) $('.nr-stops [data-km="100"]', box).click();
    };
  }
  const first = (async () => {
    // Определяли до 26.12, когда место не запоминалось: доступ открыт — определяем молча последний раз.
    if (!here && saved().geo && navigator.permissions) {
      const p = await navigator.permissions.query({ name: 'geolocation' }).catch(() => null);
      if (p && p.state === 'granted') { const x = await locate().catch(() => null); if (x) setHere(x); }
    }
    if (!dead) await load();
  })();
  return { first, stop: () => { dead = true; clearTimeout(timer); } };
}
