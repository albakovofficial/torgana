// Страница продавца (/u/:id) — 1.100.0, дизайн «Воздух»: шапка с обложкой, подписка у имени, справа «⋯» и
// «Написать продавцу» (на телефоне — синий круг справа от имени, 16.12); слева карточка «О магазине» с цифрами
// и уровнем, справа — объявления (у магазина — витрина). Меню «⋯» — карточка «Капсулы» (capsMenu).
import { $, $$, NF, S, api, app, html, price } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';
import { grid } from './cards.js';
import { blockFlow } from './messages.js';
import { go, setCleanup, setTitle } from './router.js';
import { listingFeed } from './home.js';
import { paintReviews } from './reviews.js';
import { shareLink } from './profile.js';
import { offBadge } from './badges.js';
import { bindSeller, sellerPlates } from './seller-status.js';
import { bindShelf, worksShelf } from './works.js';
import { airHero, bindAbout, capsMenu, followChip, infoCard, moreBtn, numWord, planPill, sinceLine, whiteBtn, writeBtn } from './air.js';

// 1.54.0: «Написать магазину / продавцу» из профиля. Переписка на Торгане всегда о конкретном объявлении,
// поэтому сначала выбираем, о каком (одно — сразу в чат). У кого много — с поиском по названию.
async function writePicker(u, name, shop = false) {
  if (!S.user) { go(`/login?next=${encodeURIComponent(location.pathname)}`); return; }
  const start = async (lid) => { const { id: cid } = await api('POST', '/api/conversations', { listingId: lid }); go(`/messages/${cid}`); };
  let items;
  try { items = (await api('GET', `/api/listings?${new URLSearchParams({ user: u.id, limit: 60 })}`)).items || []; } catch (e) { toast(e.message, true); return; }
  if (!items.length) { toast('Сейчас у продавца нет объявлений', true); return; }
  if (items.length === 1) { try { await start(items[0].id); } catch (e) { toast(e.message, true); } return; }
  const row = (i) => html`<button type="button" class="wp-row" data-wp="${i.id}" data-t="${String(i.title).toLowerCase()}">
      <span class="wp-ph">${i.photo ? html`<img src="${i.photo}" alt="" loading="lazy">` : ic('image', 22, 1.6)}</span>
      <span class="wp-tx"><b>${i.title}</b><span>${price(i.price, i.priceUnit)}</span></span>${ic('right', 18, 2)}</button>`;
  openModal(String(html`<h2>${shop ? 'Написать магазину' : 'Написать продавцу'}</h2>
    <p class="muted" style="margin:0 0 14px"><b style="color:var(--text)">${name}</b> · выберите объявление — переписка будет о нём, так проще ответить.</p>
    ${items.length > 6 ? html`<label class="search wp-search">${ic('search', 18)}<span class="sr">Найти объявление</span><input type="search" placeholder="Найти по названию" data-wp-q></label>` : ''}
    <div class="wp-list">${items.map(row)}</div><p class="wp-none muted hidden">Ничего не нашлось</p>`), (m, close) => {
    const q = $('[data-wp-q]', m);
    if (q) q.oninput = () => { const v = q.value.trim().toLowerCase(); let n = 0; $$('[data-wp]', m).forEach((b) => { const on = !v || b.dataset.t.includes(v); b.classList.toggle('hidden', !on); n += on; }); $('.wp-none', m).classList.toggle('hidden', !!n); };
    $$('[data-wp]', m).forEach((b) => { b.onclick = async () => { b.disabled = true; try { close(); await start(Number(b.dataset.wp)); } catch (e) { toast(e.message, true); b.disabled = false; } }; });
  });
}


export async function viewUser(id, q) {
  const tab = q && ['rep', 'reviews'].includes(q.get('tab')) ? 'reviews' : 'ads'; // 21.12: вкладка «Отзывы»; ?tab=rep — старые ссылки
  const { user: u, sections, pinned } = await api('GET', `/api/users/${id}`);
  setTitle(u.name);
  const own = S.user && S.user.id === u.id;
  const sh = u.shop;
  const name = sh ? sh.name : u.name;
  const canWrite = !own && !u.demo && u.activeCount > 0 && u.block !== 'me' && !(sh && sh.official); // 1.67.0: примеру не написать
  const url = `${location.origin}/u/${u.id}`;
  const actions = own
    ? html`${whiteBtn('share', 'Поделиться', '', 'data-share')}${whiteBtn('edit', sh ? 'Изменить витрину' : 'Изменить профиль', sh ? '/profile/business/shop' : '/profile/settings')}`
    : html`${moreBtn()}${canWrite ? writeBtn(`Написать ${sh ? 'магазину' : 'продавцу'}`) : ''}`;
  // Тариф продавца видит только владелец; покупателю — подписка под именем (16.12).
  const chips = own ? planPill(sh) : u.demo ? '' : followChip(u.id, u.following);
  const followers = u.followers || 0;
  app.innerHTML = String(html`<div class="wrap air air-pub">
    ${airHero({ u, sh, name, chips, actions, corner: own ? '' : html`<button type="button" class="air-circ" data-air-back aria-label="Назад">${ic('left', 20, 2.4)}</button>` })}
    ${u.demo ? html`<p class="demo-who">${ic('info', 15, 2)}Пример продавца — так выглядит профиль на Торгане</p>` : ''}
    ${u.off ? html`<p class="demo-who off">${offBadge(u)}<span>видно модераторам</span></p>` : ''}
    <div id="pub-block"></div>
    ${sellerPlates(u)}
    ${tab === 'ads' ? worksShelf(u.works, u.id) : ''}
    <div class="air-cols">
      <aside class="air-side">
        ${infoCard({ sh, rep: sh && sh.official ? null : u.rep, repHref: `/u/${u.id}?tab=reviews`, tail: sinceLine(u.joinedAt),
    nums: [[u.activeCount, 'в продаже', `/u/${u.id}`], [u.soldCount || 0, 'продано'], [followers, numWord(followers, 'подписчик', 'подписчика', 'подписчиков')]] })}
      </aside>
      <section class="air-main">
        <div class="air-mhead"><h2>${tab === 'reviews' ? 'Отзывы' : sh ? 'Витрина' : 'Объявления'}</h2>${tab === 'reviews' ? html`<a class="air-pill" href="/u/${u.id}">${ic('left', 16, 2.2)}К объявлениям</a>` : ''}</div>
        <div id="box"><div class="loader"></div></div>
      </section>
    </div>
  </div>`);
  bindAbout(); bindSeller(app, u); bindShelf(app, u.works, u.id);
  const share = () => shareLink(url, `${name} на Торгане`);
  const sb = $('[data-share]'); if (sb) sb.onclick = share;
  const wb = $('[data-pub-write]');
  if (wb) wb.onclick = () => writePicker(u, name, !!sh);
  // 1.48.0: чёрный список — в «⋯».
  let block = u.block || null;
  const paintPubBlock = () => {
    $('#pub-block').innerHTML = block === 'me' ? String(html`<div class="chat-blocked pub-blocked"><span class="cb-ic">${ic('ban', 18, 2)}</span><div><b>Вы заблокировали ${u.name}</b><span>Он не может писать вам, его объявлений нет в вашей ленте и поиске.</span></div><button type="button" class="btn btn-soft btn-sm" data-unblock>Разблокировать</button></div>`) : '';
    const ub = $('[data-unblock]'); if (ub) ub.onclick = async () => { const r = await blockFlow(u, true); if (r !== undefined) { block = r ? 'me' : null; paintPubBlock(); } };
  };
  paintPubBlock();
  // На телефоне — стрелка «Назад» на обложке слева (как в приложении).
  const bk = $('[data-air-back]');
  if (bk) bk.onclick = () => (history.length > 1 ? history.back() : go('/'));
  const pm = $('[data-air-more]');
  if (pm) pm.onclick = () => capsMenu(pm, {
    top: [
      { icon: 'share', tone: 'blue', label: 'Поделиться', run: share },
      { icon: 'link', tone: 'purple', label: 'Ссылка', run: async () => { try { await navigator.clipboard.writeText(url); toast('Ссылка скопирована'); } catch { toast(url); } } },
      ...(canWrite ? [{ icon: 'chat', tone: 'green', label: 'Написать', run: () => writePicker(u, name, !!sh) }] : [])],
    danger: S.user ? [
      { icon: 'flag', label: 'Пожаловаться', run: () => go('/messages/support') },
      { icon: 'ban', label: block === 'me' ? 'Убрать из чёрного списка' : 'В чёрный список', run: async () => { const r = await blockFlow(u, block === 'me'); if (r !== undefined) { block = r ? 'me' : null; paintPubBlock(); } } }] : []
  });
  if (tab === 'ads') return renderPubAds(u, sections, pinned);
  await paintReviews($('#box'), u.id);
}

// 1.49.0: объявления продавца — лентой с «Показать ещё». У магазина: закреплённые («Магазин Про»), поиск,
// разделы с числом объявлений и сортировка.
async function renderPubAds(u, sections, pinned) {
  const sh = u.shop;
  const st = { q: '', sec: '', sort: '' };
  $('#box').innerHTML = String(html`<div>
    <div class="shop-main">
      ${pinned.length ? html`<section class="shop-pins" aria-label="Главное в магазине"><h2>${ic('pushpin', 18, 2)}Главное в магазине</h2>${grid(pinned)}</section>` : ''}
      ${sh && u.activeCount ? html`<div class="shop-tools">
        <form class="shop-find" role="search" data-shop-find>
          ${ic('search', 18)}<label class="sr" for="shop-q">Поиск в магазине</label>
          <input id="shop-q" name="q" type="search" placeholder="Поиск в магазине" autocomplete="off" enterkeyhint="search" maxlength="100">
        </form>
        <label class="sr" for="shop-sort">Порядок</label>
        <select id="shop-sort" class="select" data-shop-sort><option value="">Сначала новые</option><option value="cheap">Сначала дешевле</option><option value="expensive">Сначала дороже</option></select>
        ${sections.length > 1 ? html`<div class="shop-secs" aria-label="Разделы магазина">
          <button type="button" class="chip active" data-sec="" aria-pressed="true">Все <span>${NF.format(u.activeCount)}</span></button>${sections.map((x) => html`<button type="button" class="chip" data-sec="${x.sub ? `sub:${x.sub}` : `category:${x.category}`}" aria-pressed="false">${x.name} <span>${NF.format(x.n)}</span></button>`)}
        </div>` : ''}
      </div>` : ''}
      <div id="pub-list"><div class="loader"></div></div><div class="more hidden"></div>
    </div>
  </div>`);
  let feed = null;
  const load = () => {
    if (feed) feed.stop();
    const [k, v] = st.sec ? st.sec.split(':') : [];
    const params = { user: u.id, ...(st.q ? { q: st.q } : {}), ...(k ? { [k]: v } : {}), ...(st.sort ? { sort: st.sort } : {}) };
    feed = listingFeed($('#pub-list'), params, {
      map: (i) => ({ ...i, seller: null }), // все объявления этого продавца — строка продавца не нужна
      empty: String(html`<div class="pf-empty sm">${st.q || st.sec ? html`<h3>Ничего не нашлось</h3><p>Попробуйте другие слова или раздел.</p>` : html`<h3>Активных объявлений нет</h3><p>Загляните позже.</p>`}</div>`)
    });
    return feed.first;
  };
  setCleanup(() => { if (feed) feed.stop(); });
  const find = $('[data-shop-find]');
  if (find) {
    let t = null;
    const inp = $('#shop-q');
    find.onsubmit = (e) => { e.preventDefault(); clearTimeout(t); st.q = inp.value.trim(); load().catch((ex) => toast(ex.message, true)); };
    inp.oninput = () => { clearTimeout(t); t = setTimeout(() => { if (st.q !== inp.value.trim()) { st.q = inp.value.trim(); load().catch((ex) => toast(ex.message, true)); } }, 400); };
    $('[data-shop-sort]').onchange = (e) => { st.sort = e.target.value; load().catch((ex) => toast(ex.message, true)); };
    $$('[data-sec]').forEach((b) => {
      b.onclick = () => {
        st.sec = b.dataset.sec;
        $$('[data-sec]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        load().catch((ex) => toast(ex.message, true));
      };
    });
  }
  await load();
}
