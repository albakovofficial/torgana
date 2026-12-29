// Главная: лента, разделы, свежие объявления; страница «Избранное».
import { $, $$, S, api, app, catName, cpath, html, raw, subName, subsOf, soon } from './core.js';
import { pageCover } from './cover.js';
import { ic } from './icons.js';
import { toast } from './ui.js';
import { card, grid, skeletonGrid } from './cards.js';
import { backTo, rememberFeed, requireAuth, setCleanup, setTitle } from './router.js';
import { searchParams } from './search.js';
import { openNotices } from './layout.js';
import { reviewAsk } from './reviews.js';
import { nearView } from './near.js';
import { appBar } from './appinvite.js';
import { srcOf } from './main.js';

// ================= главная =================
// Лента объявлений в box: первая страница — четыре полных ряда (на телефоне шесть), дальше только по кнопке
// «Показать ещё» в .more после box (24.12, владелец: чтобы все доходили до подвала; бесконечной ленты нет).
// Возвращает функцию остановки для cleanup. map — как показать карточку (например, без продавца в его же профиле).
const pageSize = (box) => {
  const g = $('.grid', box);
  const cols = g ? getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
  return !cols ? 24 : cols <= 2 ? 12 : cols * 4;
};
// ads — ряд «Реклама» над лентой ({ cls, note }): просим вместе с первой страницей и ставим одним кадром с ней. Раньше ряд
// приходил позже и сдвигал карточки на полэкрана — можно было промахнуться (1.150.0). Ждём его не дольше 0,7 с.
export function listingFeed(box, params, { empty, onFirst, map = null, ads = null }) {
  const more = box.nextElementSibling;
  const limit = pageSize(box);
  let offset = 0; let total = Infinity; let busy = false; let dead = false;
  const want = backTo && backTo.n > limit ? Math.min(backTo.n, 60) : limit; // «Назад»: сразу столько, сколько видели (сервер отдаёт до 60 за раз)
  more.classList.add('hidden');
  more.innerHTML = '<button class="btn btn-soft btn-lg" type="button">Показать ещё</button>';
  const btn = more.firstChild;
  const load = async () => {
    if (busy || dead || offset >= total) return;
    busy = true; btn.disabled = true; btn.textContent = 'Загружаем…';
    try {
      const data = await api('GET', `/api/listings?${new URLSearchParams({ ...params, limit: offset ? limit : want, offset })}`);
      if (!box.isConnected || dead) return; // ленту уже сменили (другая категория на главной)
      if (map) data.items = data.items.map(map);
      if (offset === 0) {
        const top = adsHtml ? await soon(adsHtml) : '';
        if (!box.isConnected || dead) return;
        if (onFirst) onFirst(data);
        if (top) box.insertAdjacentHTML('beforebegin', top);
        else if (top === undefined) adsHtml.then((h) => { if (h && box.isConnected && !dead) box.insertAdjacentHTML('beforebegin', h); });
        box.innerHTML = String(data.items.length ? grid(data.items) : empty);
      } else {
        $('.grid', box).insertAdjacentHTML('beforeend', data.items.map((i) => String(card(i))).join(''));
      }
      offset += data.items.length; rememberFeed(offset);
      total = data.items.length ? data.total : offset;
      more.classList.toggle('hidden', offset >= total);
    } catch (e) { if (!offset) throw e; toast(e.message, true); } finally { busy = false; btn.disabled = false; btn.textContent = 'Показать ещё'; } // первая страница — ошибку покажет роутер
  };
  btn.onclick = load;
  const adsHtml = ads ? adsFor(box, params, ads) : null;
  return { first: load(), stop: () => { dead = true; } };
}

// Блок «Реклама» над лентой или выдачей: один ряд — столько карточек, сколько колонок у сетки под ним.
// Подбор — по тем же запросу, фильтрам и городу, что и выдача; сама выдача не меняется.
// Ряд «Реклама» разметкой: столько карточек, сколько колонок у сетки в box (или у заглушек, пока грузится); пусто — ''.
export async function adsFor(box, params, { cls = '', note = '' } = {}) {
  const g = $('.grid', box);
  if (!g) return '';
  const cols = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length || 3;
  const { items } = await api('GET', `/api/ads?${new URLSearchParams({ ...searchParams(params), limit: cols })}`).catch(() => ({ items: [] }));
  if (!items.length) return '';
  return String(html`<section class="ads-row ${cls}" aria-label="Реклама"><div class="ads-head">${ic('megaphone', 15, 2)}Реклама${note ? ` · ${note}` : ''}</div><div class="grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${items.map(card)}</div></section>`);
}

// ================= главная =================
// 16.12, вариант Б «Подборки» (значки разделов — из варианта А): поиск и колокольчик, вкладки «Для вас / Рядом /
// Новые / Даром», разделы цветными плитками, баннер «Продайте ненужное», «Рядом с вами» рядом карточек и лента.
// 16.12, карточка C: продавец с уровнем — и в ленте главной. 17.12, вариант B: «Все» раскрывает все разделы сеткой на месте.
const TABS = [['', 'Для вас'], ['near', 'Рядом'], ['new', 'Новые'], ['free', 'Даром']];
// Разделы — широкие плитки: название слева вверху, картинка справа внизу за край (/assets/pics/cat-<раздел>.webp, tools/icons3d).
const CAT_SHORT = { realty: 'Жильё', electronics: 'Техника', personal: 'Вещи', home: 'Для дома', hobby: 'Хобби', collectibles: 'Коллекции', business: 'Бизнес' };
const shelfPic = (id) => html`<img src="/assets/pics/cat-${id}.webp" alt="" decoding="async">`;
// Ширина плитки — по длине названия (--w на компьютере, --wm на телефоне: там короткие имена), строки всегда заполнены.
const shelf = (id, name, on, href, cls = '') => html`<a class="hb-shelf ${cls} ${on ? 'on' : ''}" style="--w:${10 + name.length};--wm:${9 + (CAT_SHORT[id] || name).length}" data-cat="${id}" href="${href}" title="${name}" ${on ? raw('aria-current="true"') : ''}><span class="hs-pic" aria-hidden="true">${shelfPic(id)}</span><span class="hs-name">${CAT_SHORT[id] ? html`<span class="hs-full">${name}</span><span class="hs-short">${CAT_SHORT[id]}</span>` : name}</span></a>`;
const noSeller = (i) => ({ ...i, seller: null });

// Гость по рекламе продавцов (метка в ссылке или запомненный источник) видит «Продайте ненужное» над разделами (27.12).
const fromAd = (sp) => !S.user && (sp.has('utm_source') || srcOf().startsWith('yandex|'));

export async function viewHome() {
  setTitle('');
  const sp = new URLSearchParams(location.search);
  // 1.38.1: плитка раздела переключает ленту на месте (/?cat=…), без перехода в поиск; вкладка — /?tab=…
  let cat = sp.get('cat') || '';
  if (!S.config.categories.some((c) => c.id === cat)) cat = '';
  let tab = TABS.some(([k]) => k === sp.get('tab')) ? sp.get('tab') : '';
  // 23.12 (вариант А, выбор владельца): плитка раздела открывает страницу раздела (/c/…: подбор, подразделы, подборки, лента).
  // Старые ссылки /?cat=…&sub=… по-прежнему показывают ленту раздела здесь.
  const sub = cat && subsOf(cat).some((x) => x.id === sp.get('sub')) ? sp.get('sub') : '';
  const half = Math.ceil(S.config.categories.length / 2);
  const halves = [S.config.categories.slice(0, half), S.config.categories.slice(half)];
  app.innerHTML = String(html`
    <section class="wrap home-top hb${fromAd(sp) ? ' from-ad' : ''}">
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
      <div class="hb-rail">
        <div class="hb-allh"><h2>Все разделы</h2></div>
        <nav class="hb-shelves" aria-label="Категории"><div class="hb-rows">${[0, 1].map((r) => html`<div class="hb-line">${halves[r].map((c) => shelf(c.id, c.name, c.id === cat, cpath(c.id, S.city)))}</div>`)}</div></nav>
      </div>
      <a class="hb-sell" href="/new"><span><b>Продайте ненужное</b><small>Бесплатно и за пару минут</small></span><em>${ic('plus', 16, 2.6)}Разместить</em></a>
    </section>

    <section class="wrap hb-near hidden" id="near" aria-labelledby="near-h">
      <div class="section-head"><h2 id="near-h">Рядом с вами</h2><a id="near-all" href="/search">Все ›</a></div>
      <div class="hb-row" id="near-row"></div>
    </section>

    <section class="wrap nr hidden" id="nearby"></section>

    <section class="wrap home-feed">
      ${S.user ? html`<div id="rv-ask"></div>` : ''}
      <div class="section-head"><h2 id="feed-h"></h2></div>
      <div id="feed" class="feed">${skeletonGrid(15)}</div>
      <div class="more hidden"></div>
    </section>`);
  { const mb = $('[data-bell-m]'); if (mb) mb.onclick = openNotices; } // колокольчик у поиска — на телефоне вместо шапки
  appBar($('.home-top')); // iPhone в браузере: «Торгана для iPhone»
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
    // «Рядом» — своя страница (near.js): круг, разделы строкой и группы по удалённости вместо плиток и общей ленты.
    const nearOn = tab === 'near';
    $('.hb-rail').classList.toggle('hidden', nearOn); $('.hb-sell').classList.toggle('hidden', nearOn);
    $('.home-feed').classList.toggle('hidden', nearOn); $('#nearby').classList.toggle('hidden', !nearOn);
    if (nearOn) {
      paintNear();
      feed = nearView($('#nearby'), { cat, onCat: (c) => { cat = c; setUrl(); }, ads: (box, params) => adsFor(box, params, { cls: 'feed', note: params.city ? `в городе ${params.city}` : '' }) });
      return feed.first;
    }
    $('#nearby').innerHTML = '';
    const name = sub ? subName(sub) : cat ? catName(cat) : '';
    const where = S.city ? ` · ${S.city}` : '';
    $('#feed-h').textContent = name ? `${name}${where}` : tab === 'new' ? `Новые${where}` : tab === 'free' ? `Даром${where}` : 'Для вас';
    const params = { ...(S.city ? { city: S.city } : {}), ...(cat ? { category: cat } : {}), ...(sub ? { sub } : {}), ...(tab === 'new' ? { sort: 'new' } : {}), ...(tab === 'free' ? { max: 0 } : {}) };
    const box = $('#feed');
    box.innerHTML = String(skeletonGrid(cat ? 9 : 15));
    paintNear();
    feed = listingFeed(box, params, {
      ads: { cls: 'feed', note: S.city ? `в городе ${S.city}` : '' },
      // 16.12, карточка C: продавец — и в ленте главной (в ряду «Рядом» — без него, там узкие карточки)
      empty: cat ? html`<div class="empty"><h3>В разделе «${name}» пока пусто${where}</h3><p>Станьте первым — разместить объявление бесплатно.</p><a class="btn btn-dark" href="/new">Разместить объявление</a></div>`
        : tab === 'free' ? html`<div class="empty"><h3>Даром пока ничего нет${where}</h3><p>Отдаёте что-то бесплатно? Поставьте цену 0 ₽ — объявление появится здесь.</p><a class="btn btn-dark" href="/new">Отдать даром</a></div>`
          : html`<div class="empty"><h3>${S.city ? `В городе ${S.city} пока нет объявлений` : 'Здесь появятся первые объявления'}</h3><p>Разместите своё — это бесплатно и займёт пару минут.</p><a class="btn btn-dark" href="/new">Разместить объявление</a></div>`
    });
    return feed.first;
  };
  const setUrl = () => { const q = new URLSearchParams(); if (cat) q.set('cat', cat); if (sub) q.set('sub', sub); if (tab) q.set('tab', tab); history.replaceState(history.state, '', q.toString() ? `/?${q}` : '/'); };
  $('.hb-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || b.dataset.tab === tab) return;
    tab = b.dataset.tab;
    $$('.hb-tabs [data-tab]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); });
    setUrl();
    startFeed().catch((ex) => toast(ex.message, true));
  });
  // 24.12 (владелец): на телефоне разделы — в две строки, остальные свайпом вправо (раньше кнопка «Ещё N»).
  // Выбранный раздел за краем — сразу прокручиваем к нему.
  { const box = $('.hb-shelves'); const on = box && $('.hb-shelf.on', box); if (on && on.offsetLeft + on.offsetWidth > box.clientWidth) box.scrollLeft = on.offsetLeft - 20; }
  setCleanup(() => { if (feed) feed.stop(); });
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
