// Главная: лента, разделы, свежие объявления; страница «Избранное».
import { $, $$, S, api, app, catName, cpath, html, raw, subName, subsOf } from './core.js';
import { pageCover } from './cover.js';
import { catIc, ic } from './icons.js';
import { toast } from './ui.js';
import { card, grid, skeletonGrid } from './cards.js';
import { backTo, rememberFeed, requireAuth, setCleanup, setTitle } from './router.js';
import { searchParams } from './search.js';
import { openNotices } from './layout.js';
import { reviewAsk } from './reviews.js';
import { bindShelfMore, subShelf } from './subshelf.js';

// ================= главная =================
// Лента объявлений в box: первая страница, дальше — кнопка «Показать ещё» в .more после box
// или (auto) сама при прокрутке. Возвращает функцию остановки для cleanup.
// map — как показать карточку (например, без строки продавца в его же профиле).
export function listingFeed(box, params, { limit = 24, empty, onFirst, auto = false, map = null }) {
  const more = box.nextElementSibling;
  let offset = 0; let total = Infinity; let busy = false; let io = null; let dead = false;
  const want = backTo && backTo.n > limit ? Math.min(backTo.n, 60) : limit; // «Назад»: сразу столько, сколько видели (сервер отдаёт до 60 за раз)
  const load = async () => {
    if (busy || dead || offset >= total) return;
    busy = true;
    try {
      const data = await api('GET', `/api/listings?${new URLSearchParams({ ...params, limit: offset ? limit : want, offset })}`);
      if (!box.isConnected || dead) return; // ленту уже сменили (другая категория на главной)
      if (map) data.items = data.items.map(map);
      if (offset === 0) {
        if (onFirst) onFirst(data);
        box.innerHTML = String(data.items.length ? grid(data.items) : empty);
      } else {
        $('.grid', box).insertAdjacentHTML('beforeend', data.items.map((i) => String(card(i))).join(''));
      }
      offset += data.items.length; rememberFeed(offset);
      total = data.items.length ? data.total : offset;
      more.classList.toggle('hidden', offset >= total);
      if (io && offset < total) { io.unobserve(more); io.observe(more); } // экран ещё не заполнен — грузим дальше
    } catch (e) { if (!offset) throw e; toast(e.message, true); } finally { busy = false; } // первая страница — ошибку покажет роутер
  };
  if (auto && 'IntersectionObserver' in window) {
    more.innerHTML = '<div class="loader"></div>';
    io = new IntersectionObserver((es) => { if (es[0].isIntersecting) load(); }, { rootMargin: '800px 0px' });
    io.observe(more);
  } else {
    more.innerHTML = '<button class="btn btn-soft btn-lg" type="button">Показать ещё</button>';
    more.firstChild.onclick = load;
  }
  return { first: load(), stop: () => { dead = true; if (io) io.disconnect(); } };
}

// Блок «Реклама» над лентой или выдачей: один ряд — столько карточек, сколько колонок у сетки под ним.
// Подбор — по тем же запросу, фильтрам и городу, что и выдача; сама выдача не меняется.
export async function adRow(box, params, cls = '', note = '') {
  const g = $('.grid', box);
  if (!g) return;
  const cols = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length || 3;
  const { items } = await api('GET', `/api/ads?${new URLSearchParams({ ...searchParams(params), limit: cols })}`).catch(() => ({ items: [] }));
  if (!items.length || !box.isConnected) return;
  box.insertAdjacentHTML('beforebegin', String(html`<section class="ads-row ${cls}" aria-label="Реклама"><div class="ads-head">${ic('megaphone', 15, 2)}Реклама${note ? ` · ${note}` : ''}</div><div class="grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${items.map(card)}</div></section>`));
}

// ================= главная =================
// 16.12, вариант Б «Подборки» (значки разделов — из варианта А): поиск и колокольчик, вкладки «Для вас / Рядом /
// Новые / Даром», разделы цветными плитками, баннер «Продайте ненужное», «Рядом с вами» рядом карточек и лента.
// 16.12, карточка C: продавец с уровнем — и в ленте главной. 17.12, вариант B: «Все» раскрывает все разделы сеткой на месте.
const TABS = [['', 'Для вас'], ['near', 'Рядом'], ['new', 'Новые'], ['free', 'Даром']];
const CAT_TONE = { transport: 'blue', realty: 'teal', jobs: 'yellow', services: 'purple', electronics: 'gray', personal: 'red',
  home: 'green', hobby: 'blue', collectibles: 'purple', animals: 'yellow', business: 'gray' };
// 18.12 «На полке»: разделы серыми плитками с объёмной картинкой (свои 3D-рендеры в /assets/cats) — предмет стоит на плитке
// и выглядывает за её верх, название снизу. Телефон: 7 разделов и «Все» сеткой 4×2, «Все» раскрывает остальные; компьютер — все в две строки.
const CAT_SHORT = { realty: 'Жильё', electronics: 'Техника', personal: 'Вещи', home: 'Для дома', hobby: 'Хобби', collectibles: 'Коллекции', business: 'Бизнес' };
const CAT_PIC = { transport: [300, 175], realty: [290, 300], jobs: [300, 213], services: [300, 219], electronics: [299, 265], personal: [300, 204],
  home: [300, 196], hobby: [300, 184], collectibles: [300, 203], animals: [300, 157], business: [300, 220], all: [300, 185] };
const shelfPic = (id) => {
  const k = id || 'all'; const d = CAT_PIC[k];
  return d ? html`<img src="/assets/cats/${k}.webp" alt="" width="${d[0]}" height="${d[1]}" decoding="async">`
    : html`<span class="tile-ic t-${CAT_TONE[id] || 'blue'}">${catIc(id, 24)}</span>`; // раздел без картинки — прежний значок
};
const shelf = (id, name, on, href, cls = '') => html`<a class="hb-shelf ${cls} ${on ? 'on' : ''}" data-cat="${id}" href="${href}" title="${name}" ${on ? raw('aria-current="true"') : ''}><span class="hs-pic" aria-hidden="true">${shelfPic(id)}</span><span class="hs-name">${CAT_SHORT[id] ? html`<span class="hs-full">${name}</span><span class="hs-short">${CAT_SHORT[id]}</span>` : name}</span></a>`;
const HOME_CATS = 8; // на телефоне в свёрнутом виде (20.12: 8 разделов, остальные — по стрелке «Ещё N»)
const noSeller = (i) => ({ ...i, seller: null });

export async function viewHome() {
  setTitle('');
  const sp = new URLSearchParams(location.search);
  // 1.38.1: плитка раздела переключает ленту на месте (/?cat=…), без перехода в поиск; вкладка — /?tab=…
  let cat = sp.get('cat') || '';
  if (!S.config.categories.some((c) => c.id === cat)) cat = '';
  let tab = TABS.some(([k]) => k === sp.get('tab')) ? sp.get('tab') : '';
  // 23.12: подраздел с полки (/?cat=…&sub=…); полка открыта — пока не закрыли крестиком или повторным нажатием на плитку
  let sub = cat && subsOf(cat).some((x) => x.id === sp.get('sub')) ? sp.get('sub') : '';
  let shelfOpen = !!sub;
  app.innerHTML = String(html`
    <section class="wrap home-top hb">
      <h1 class="sr">Торгана — объявления по всей России</h1>
      <form class="search home-search" role="search" data-search>
        ${ic('search', 20)}
        <label class="sr" for="q">Что вы ищете</label>
        <input id="q" name="q" type="search" placeholder="Поиск" autocomplete="off" enterkeyhint="search">
        <button type="button" class="hs-city" data-city-btn aria-label="Город: ${S.city || 'Вся Россия'}">${ic('pin', 15, 2)}<span>${S.city || 'Вся Россия'}</span></button>
        <button class="hs-go" type="submit" aria-label="Найти">${ic('search', 16, 2.2)}</button>
      </form>
      ${S.user ? html`<button type="button" class="icon-btn m-bell" data-bell-m aria-label="Уведомления">${ic('bell', 22, 1.8)}<span class="badge ${S.notices ? '' : 'hidden'}" data-notices>${S.notices || 0}</span></button>` : ''}
      <div class="hb-tabs" role="tablist" aria-label="Подборки">${TABS.map(([k, t]) => html`<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab ? 'true' : 'false'}" class="${k === tab ? 'on' : ''}">${t}</button>`)}</div>
      <div class="hb-rail ${cat && S.config.categories.findIndex((c) => c.id === cat) >= HOME_CATS ? 'open' : ''}">
        <div class="hb-allh"><h2>Все разделы</h2>${S.config.categories.length > HOME_CATS ? html`<button type="button" class="hb-more" data-cat-more aria-expanded="false"><span data-more-t>Ещё ${S.config.categories.length - HOME_CATS}</span>${ic('down', 14, 2.8)}</button>` : ''}</div>
        <nav class="hb-shelves" aria-label="Категории">${S.config.categories.map((c, i) => shelf(c.id, c.name, c.id === cat, cpath(c.id, S.city), i >= HOME_CATS ? 'hs-more' : ''))}</nav>
      </div>
      <a class="hb-sell" href="/new"><span><b>Продайте ненужное</b><small>Бесплатно и за пару минут</small></span><em>${ic('plus', 16, 2.6)}Разместить</em></a>
    </section>

    <section class="wrap hb-near hidden" id="near" aria-labelledby="near-h">
      <div class="section-head"><h2 id="near-h">Рядом с вами</h2><a id="near-all" href="/search">Все ›</a></div>
      <div class="hb-row" id="near-row"></div>
    </section>

    <section class="wrap home-feed">
      ${S.user ? html`<div id="rv-ask"></div>` : ''}
      <div class="section-head"><h2 id="feed-h"></h2></div>
      <div id="feed" class="feed">${skeletonGrid(15)}</div>
      <div class="more hidden"></div>
    </section>`);
  { const mb = $('[data-bell-m]'); if (mb) mb.onclick = openNotices; } // колокольчик у поиска — на телефоне вместо шапки
  if (S.user) reviewAsk($('#rv-ask')); // 21.12: «Оцените продавца» — сделка без отзыва
  let feed = null;
  // «Рядом с вами»: свежие в выбранном городе — только на «Для вас», без раздела и когда город выбран.
  const paintNear = async () => {
    const box = $('#near');
    const show = !tab && !cat && !!S.city;
    box.classList.toggle('hidden', !show);
    if (!show) return;
    $('#near-all').href = `/search?${new URLSearchParams({ city: S.city, sort: 'new' })}`;
    const { items } = await api('GET', `/api/listings?${new URLSearchParams({ city: S.city, sort: 'new', limit: 10 })}`).catch(() => ({ items: [] }));
    if (!box.isConnected) return;
    if (items.length < 3) { box.classList.add('hidden'); return; }
    $('#near-row').innerHTML = items.map((i) => String(card(noSeller(i)))).join('');
  };
  const startFeed = () => {
    if (feed) feed.stop();
    $$('.ads-row.feed').forEach((x) => x.remove());
    const name = sub ? subName(sub) : cat ? catName(cat) : '';
    const where = S.city ? ` · ${S.city}` : '';
    $('#feed-h').textContent = name ? `${name}${where}` : tab === 'new' ? `Новые${where}` : tab === 'free' ? `Даром${where}` : tab === 'near' ? `Рядом · ${S.city}` : 'Для вас';
    const params = { ...(S.city ? { city: S.city } : {}), ...(cat ? { category: cat } : {}), ...(sub ? { sub } : {}), ...(tab === 'new' || tab === 'near' ? { sort: 'new' } : {}), ...(tab === 'free' ? { max: 0 } : {}) };
    const box = $('#feed');
    box.innerHTML = String(skeletonGrid(cat ? 9 : 15));
    paintNear();
    feed = listingFeed(box, params, {
      limit: 30,
      auto: true, // 16.12, карточка C: продавец с уровнем — и в ленте главной (в ряду «Рядом» — без него, там узкие карточки)
      empty: cat ? html`<div class="empty"><h3>В разделе «${name}» пока пусто${where}</h3><p>Станьте первым — разместить объявление бесплатно.</p><a class="btn btn-dark" href="/new">Разместить объявление</a></div>`
        : tab === 'free' ? html`<div class="empty"><h3>Даром пока ничего нет${where}</h3><p>Отдаёте что-то бесплатно? Поставьте цену 0 ₽ — объявление появится здесь.</p><a class="btn btn-dark" href="/new">Отдать даром</a></div>`
          : html`<div class="empty"><h3>${S.city ? `В городе ${S.city} пока нет объявлений` : 'Здесь появятся первые объявления'}</h3><p>Разместите своё — это бесплатно и займёт пару минут.</p><a class="btn btn-dark" href="/new">Разместить объявление</a></div>`
    });
    // ряд «Реклама» встаёт над лентой — ждём его, чтобы «Назад» вернул на то же место
    return feed.first.then(() => adRow(box, params, 'feed', S.city ? `в городе ${S.city}` : '').catch(() => {}));
  };
  const setUrl = () => { const q = new URLSearchParams(); if (cat) q.set('cat', cat); if (sub) q.set('sub', sub); if (tab) q.set('tab', tab); history.replaceState(history.state, '', q.toString() ? `/?${q}` : '/'); };
  $('.hb-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || b.dataset.tab === tab) return;
    // «Рядом» без города — сначала выбрать город (страница обновится сама, вкладка останется в адресе)
    if (b.dataset.tab === 'near' && !S.city) { history.replaceState(history.state, '', `/?tab=near${cat ? `&cat=${cat}` : ''}`); $('[data-city-btn]').click(); return; }
    tab = b.dataset.tab;
    $$('.hb-tabs [data-tab]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); });
    setUrl();
    startFeed().catch((ex) => toast(ex.message, true));
  });
  const rail = $('.hb-rail');
  // 23.12 «Полка раскрывается»: полка подразделов — под рядом плитки выбранного раздела (на всю ширину сетки).
  const shelves = $('.hb-shelves');
  const paintShelf = () => {
    const old = $('.cx-home', shelves); if (old) old.remove();
    const t = cat && $(`.hb-shelf[data-cat="${cat}"]`, shelves);
    const subs = cat ? subsOf(cat) : [];
    if (!shelfOpen || !t || !t.offsetParent || !subs.length) return;
    const row = $$('.hb-shelf', shelves).filter((x) => x.offsetParent && Math.abs(x.offsetTop - t.offsetTop) < 4);
    row[row.length - 1].insertAdjacentHTML('afterend', String(subShelf({ cat: { id: cat, name: catName(cat) }, subs, selected: sub, home: true })));
    const box = $('.cx-home', shelves);
    box.style.setProperty('--cx-x', `${t.offsetLeft + t.offsetWidth / 2 - box.offsetLeft}px`);
    bindShelfMore(box);
  };
  shelves.addEventListener('click', (e) => {
    if (e.target.closest('[data-cx-close]')) { shelfOpen = false; paintShelf(); return; }
    const sb = e.target.closest('[data-sub]');
    if (sb) {
      if (sb.dataset.sub === sub) return;
      sub = sb.dataset.sub;
      $$('.cx-home .cx-i', shelves).forEach((x) => { const on = x.dataset.sub === sub; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
      setUrl();
      startFeed().catch((ex) => toast(ex.message, true));
      return;
    }
    const a = e.target.closest('[data-cat]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // в новой вкладке — обычная страница раздела
    e.preventDefault();
    if (a.dataset.cat === cat) { shelfOpen = !shelfOpen; paintShelf(); return; }   // тот же раздел — полку открыть или свернуть
    cat = a.dataset.cat; sub = ''; shelfOpen = true;
    $$('.hb-shelf[data-cat]').forEach((x) => { const on = !!cat && x === a; x.classList.toggle('on', on); if (on) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
    paintShelf();
    setUrl();
    startFeed().catch((ex) => toast(ex.message, true));
  });
  let rz = 0;
  const onResize = () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(paintShelf); };
  window.addEventListener('resize', onResize);
  // 20.12: «Все разделы» и стрелка — «Ещё N ⌄» раскрывает остальные разделы на месте, «Свернуть ⌃» — обратно (телефон).
  const more = $('[data-cat-more]', rail);
  const paintMore = () => { if (!more) return; const open = rail.classList.contains('open'); more.setAttribute('aria-expanded', String(open)); $('[data-more-t]', more).textContent = open ? 'Свернуть' : `Ещё ${S.config.categories.length - HOME_CATS}`; };
  if (more) more.onclick = () => { rail.classList.toggle('open'); paintMore(); paintShelf(); };
  paintMore();
  paintShelf();
  setCleanup(() => { if (feed) feed.stop(); window.removeEventListener('resize', onResize); });
  if (tab === 'near' && !S.city) tab = '';
  await startFeed();
}

// ================= избранное =================
export async function viewFavorites() {
  if (!requireAuth()) return;
  setTitle('Избранное');
  app.innerHTML = String(html`<div class="wrap">${pageCover({ title: 'Избранное', sub: 'Снизят цену — придёт уведомление', icon: 'heart', tone: 'red' })}<div id="box">${skeletonGrid(4)}</div></div>`);
  const { items } = await api('GET', '/api/favorites');
  $('#box').innerHTML = items.length ? String(grid(items)) : String(html`<div class="empty"><h3>Пока пусто</h3><p>Нажимайте на сердечко у объявлений, чтобы вернуться к ним позже.</p><a class="btn btn-dark" href="/">Смотреть объявления</a></div>`);
}
