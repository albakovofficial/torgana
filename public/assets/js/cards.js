// Карточки объявлений, «избранное» в карточке, учёт показов.
import { $, $$, NF, PAY, S, api, app, ava, esc, html, lpath, raw, shortWhen } from './core.js';
import { P, ic, svg } from './icons.js';
import { cardWorks } from './works.js';
import { openModal, toast } from './ui.js';
import { go } from './router.js';
import { ratingLine } from './reviews.js';
import { cardVariants, priceFrom } from './variants.js';
import { saleBadge, wasPrice } from './sale.js';
import { docMark } from './service-docs.js';

// Красный градиент для сердечка «В избранное» (1.35.2) — один на страницу, на него ссылаются стили .fav-btn.
document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs><linearGradient id="tg-heart" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF7A6E"/><stop offset="1" stop-color="#FF5A4E"/></linearGradient></defs></svg>');

// ================= карточки =================
// it.ad — карточка из блока «Реклама»: пометка и рекламодатель по кнопке «Реклама».
// 16.12, вариант C «Цена на фото»: фото 3:4 целиком (на размытой подложке, если не вмещается), цена капсулой на фото —
// со скидкой коралловой, «Даром» зелёной; «−N%», «Хорошая цена», «Новое» и метки — слева сверху; старая цена — под названием.
// it.boost — продвижение в ленте (lib/boost.js): XL — на две ячейки (на телефоне — во всю ширину) с ещё двумя фото
// и началом описания, рамка — синяя обводка в цвет Торганы, tags — метки на фото. Подписи «Продвигается» на карточке нет (1.43.1).
const boostImg = (src, cls = '', extra = '') => html`<span class="xl-ph ${cls}${src ? ' ph' : ''}"${src ? raw(` style="--ph:url('${esc(src)}')"`) : ''}>${src ? html`<img src="${src}" alt="" loading="lazy">` : svg(P.image, 28, 1.2)}${extra}</span>`;
// 16.12, карточка C: аватар и имя (у магазина — значок). 21.12: под именем — оценка по отзывам вместо уровня.
const cardSeller = (s) => html`<span class="card-seller cs2"><span class="cs-row"><span class="cs-ava">${ava(s, 'xs')}</span><span class="cs-name">${s.name}</span>${s.shop ? html`<span class="cs-shop" title="Магазин на Торгане">${ic('store', 12, 2.2)}<span class="sr">Магазин</span></span>` : ''}</span>
    ${ratingLine(s.rating)}</span>`;
// «Рядом»: расстояние примерное — точка объявления у метро или в центре города, поэтому «≈».
const kmText = (km) => (km < 0.3 ? 'рядом' : km < 1 ? `≈ ${Math.round(km * 10) * 100} м` : `≈ ${km < 10 ? String(km).replace('.', ',') : Math.round(km)} км`);
const kmBadge = (km) => (typeof km === 'number' ? html`<span class="tag km-badge">${ic('pin', 13, 2.4)}${kmText(km)}</span>` : '');
export function card(it) {
  const sale = it.status === 'sold' ? null : it.sale; // 1.95.0: скидка магазина — коралловая цена, старая зачёркнута, «−N%» на фото
  const cut = (p) => (sale && p !== null && p !== undefined ? Math.round(p * (100 - sale.pct) / 100) : p);
  const cost = priceFrom(cut(it.price), it.priceUnit, it.variants && cut(it.variants.priceFrom)); // 1.70.0: «от …» у объявления с вариантами
  const pill = cost === 'Цена договорная' ? 'Договорная' : cost; // на фото места мало
  const meta = [it.metro ? `м. ${it.metro}` : it.city, shortWhen(it.createdAt)].filter(Boolean).join(' · ');
  const ad = it.ad;
  const bo = !ad && it.boost && it.status !== 'sold' ? it.boost : null;
  const xl = !!(bo && bo.xl);
  const tags = bo && bo.tags && bo.tags.length ? bo.tags : null;
  const side = xl ? [...(bo.photos || [])] : [];
  const wk = !xl && !ad && it.photo && it.seller && it.works; // 1.147.0: услуга с портфолио — обложка и две работы
  // «Скидка» / «Хорошая цена» / «Новое» — внизу слева на фото, где им не мешает сердечко.
  // 1.48.0: «Хорошая цена» — дешевле похожих (lib/goodprice.js). 1.95.0: «Цена упала» убрана, вместо неё — скидка магазина.
  // 1.108.0: «−N ₽» — цену снизили (lib/price-drop.js: от 5 %, неделю, без зачёркивания).
  const low = ad || it.status === 'sold' ? '' : sale ? saleBadge(sale) : it.drop ? html`<span class="tag drop-badge is-drop" title="Цена снижена на ${NF.format(it.drop)} ₽">${ic('arrowDown', 12, 3)}−${NF.format(it.drop)} ₽</span>` : tags ? '' : it.goodPrice ? html`<span class="tag drop-badge is-good" title="Цена ниже, чем у похожих объявлений на Торгане">${ic('check', 12, 3)}Хорошая цена</span>` : it.fresh ? html`<span class="tag drop-badge">Новое</span>` : '';
  return html`<div class="card${ad ? ' is-ad' : ''}${xl ? ' is-xl' : ''}${bo && bo.frame ? ' is-frame' : ''}">
    <a href="${lpath(it)}" class="card-link"${ad ? raw(` data-adid="${Number(ad.id)}"`) : ''}>
      <div class="card-img${xl ? ' xl-img' : wk ? ' wk-img' : it.photo ? ' ph' : ''}"${!xl && !wk && it.photo ? raw(` style="--ph:url('${esc(it.photo)}')"`) : ''}>
        ${xl ? boostImg(it.photo, 'main') : wk ? cardWorks(boostImg(it.photo, 'main'), wk) : it.photo ? html`<img src="${it.photo}" alt="" loading="lazy">` : svg(P.image, 40, 1.2)}
        ${xl ? html`<span class="xl-side">${boostImg(side[0])}${boostImg(side[1], '', bo.more ? html`<em>+${bo.more} фото</em>` : '')}</span>` : ''}
        ${xl && tags ? html`<span class="b-tags">${tags.map((t, i) => html`<span class="b-tag${i ? ' alt' : ''}" title="${t}"><span>${t}</span></span>`)}</span>` : ''}
        ${!xl && (low || tags || kmBadge(it.km)) ? html`<span class="c-top">${kmBadge(it.km)}${low}${(tags || []).map((t, i) => html`<span class="b-tag${i ? ' alt' : ''}" title="${t}"><span>${t}</span></span>`)}</span>` : ''}
        ${!ad && it.status === 'sold' ? html`<span class="tag dark sold-badge">Продано</span>` : it.demo ? html`<span class="demo-badge" title="Пример объявления — продавца нет">Пример</span>` : ''}
        ${xl && low ? html`<span class="b-low">${low}</span>` : ''}
        ${xl ? html`<span class="price-pill">${cost}</span>` : html`<span class="c-pill${sale ? ' is-sale' : it.price === 0 && !it.variants ? ' is-free' : ''}">${pill}</span>`}
        ${it.hasVideo ? html`<span class="vid-badge" title="Есть видео">${ic('play', 14, 0)}<span class="sr">Есть видео</span></span>` : ''}
      </div>
      <div class="card-body">
        <span class="card-title">${xl ? it.title : [it.title, it.summary].filter(Boolean).join(' · ')}</span>
        ${cardVariants(it.variants)}
        ${xl && (bo.desc || it.summary) ? html`<span class="card-desc">${[it.summary, bo.desc].filter(Boolean).join('. ')}</span>` : ''}
        <span class="card-meta">${!xl && sale ? wasPrice(it.price, it.priceUnit, 'sm') : ''}${meta}</span>
        ${it.docOk ? docMark() : ''}${it.seller ? cardSeller(it.seller) : ''}
      </div>
    </a>
    <button type="button" class="fav-btn ${it.isFav ? 'on' : ''}" data-fav="${it.id}" aria-label="${it.isFav ? 'Убрать из избранного' : 'В избранное'}" aria-pressed="${it.isFav ? 'true' : 'false'}">${ic('heart', 20)}</button>
    ${ad ? html`<button type="button" class="ad-mark" data-ad-info="${ad.id}" data-adv="${ad.advertiser}" data-inn="${ad.inn}" aria-label="Реклама — о рекламодателе">Реклама${ic('info', 13, 2)}</button>` : ''}
  </div>`;
}
export const grid = (items) => html`<div class="grid">${items.map(card)}</div>`;
// Заглушки появляются, только если загрузка дольше трети секунды — иначе при обновлении они мелькают.
// Фото в карточке: размытая подложка и само фото проявляются вместе, когда фото загрузилось (без мелькания).
document.addEventListener('load', (e) => { const t = e.target; if (t.tagName === 'IMG' && t.parentElement && t.parentElement.classList.contains('card-img')) t.parentElement.classList.add('ok'); }, true);
document.addEventListener('error', (e) => { const t = e.target; if (t.tagName === 'IMG' && t.parentElement && t.parentElement.classList.contains('card-img')) t.parentElement.classList.add('ok'); }, true);
new MutationObserver(() => { for (const im of document.querySelectorAll('.card-img.ph:not(.ok) > img')) if (im.complete) im.parentElement.classList.add('ok'); }).observe(document.documentElement, { childList: true, subtree: true });
export const skeletonGrid = (n = 8) => html`<div class="grid skel-grid">${Array.from({ length: n }, () => html`<div><div class="skeleton" style="aspect-ratio:3/4;border-radius:22px"></div><div class="skeleton" style="height:16px;margin-top:12px;border-radius:8px;width:80%"></div></div>`)}</div>`;

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-fav]');
  if (!b) return;
  e.preventDefault();
  if (!S.user) { go(`/login?next=${encodeURIComponent(location.pathname + location.search)}`); return; }
  try {
    const { fav, favCount } = await api('POST', `/api/favorites/${b.dataset.fav}`);
    const fc = $('[data-favs]'); if (fc && location.pathname === `/l/${b.dataset.fav}`) fc.textContent = `в избранном у ${NF.format(favCount)}`;
    $$(`[data-fav="${b.dataset.fav}"]`).forEach((x) => {
      x.classList.toggle('on', fav);
      x.setAttribute('aria-pressed', fav ? 'true' : 'false');
      x.setAttribute('aria-label', fav ? 'Убрать из избранного' : 'В избранное');
    });
    toast(fav ? 'Добавлено в избранное' : 'Убрано из избранного');
  } catch (err) { toast(err.message, true); }
});

// «Реклама» на карточке: кто рекламодатель.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ad-info]');
  if (!b) return;
  e.preventDefault();
  openModal(String(html`<h2>Реклама</h2>
    <div class="adm-facts ad-facts"><div><span>Рекламодатель</span><b>${b.dataset.adv}</b></div>${b.dataset.inn ? html`<div><span>ИНН</span><b>${b.dataset.inn}</b></div>` : ''}</div>
    <p class="muted" style="margin:14px 0 0;font-size:14px">Продавец оплатил показ объявления в блоке «Реклама». Объявление подобрано по вашему запросу, фильтрам и городу — мы не собираем сведения о ваших предпочтениях. Обычная выдача от рекламы не меняется.</p>
    <div class="modal-actions">${PAY ? html`<a class="btn btn-soft" href="/business">Как это работает</a>` : ''}<button class="btn btn-dark" data-x>Понятно</button></div>`), (m, close) => { $('[data-x]', m).onclick = close; m.addEventListener('click', (ev) => { if (ev.target.closest('a[href]')) close(); }); });
});
// Переход из блока «Реклама» — запоминаем, чтобы статистика записала источник «Реклама».
document.addEventListener('click', (e) => { const a = e.target.closest('a[data-adid]'); if (a) S.adClick = a.getAttribute('href'); }, true);

// ================= статистика объявлений =================
// Переход: откуда открыли объявление. Показ: карточка в поиске, ленте или категории видна наполовину не меньше секунды.
// Показы и «переходы из выдачи» считаются на одних и тех же страницах (главная, поиск, категории, блок «Реклама»),
// поэтому доля «из показа в переход» честная и не бывает больше 100%.
// Сервер сам решает, засчитывать ли (раз в сутки на человека, без продавца, роботов и сверх лимитов).
export function statSource() {
  if (S.adClick && S.adClick === location.pathname) { S.adClick = null; return 'ad'; }
  S.adClick = null;
  if (!S.from) return 'external';
  const u = new URL(S.from, location.origin);
  if (u.pathname === '/') return 'home';
  if (u.pathname === '/search') return u.searchParams.get('q') ? 'search' : 'category';
  if (u.pathname.startsWith('/c/')) return 'category';
  return 'other';
}
const imp = { queue: new Set(), ads: new Set(), sent: new Set(), timers: new Map(), io: null, mo: null };
export function watchImpressions() {
  if (imp.io) { imp.io.disconnect(); imp.io = null; }
  if (imp.mo) { imp.mo.disconnect(); imp.mo = null; }
  imp.timers.forEach((t) => clearTimeout(t)); imp.timers.clear();
  const p = location.pathname;
  if ((p !== '/' && p !== '/search' && !p.startsWith('/c/')) || !('IntersectionObserver' in window)) return;
  imp.io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const lid = e.target.dataset.lid;
      const adid = e.target.dataset.adid; // карточка из блока «Реклама» — ещё и показ рекламы
      const id = adid ? `a${adid}` : lid;
      if (e.isIntersecting) {
        if (!imp.sent.has(id) && !imp.timers.has(id)) imp.timers.set(id, setTimeout(() => { imp.timers.delete(id); imp.sent.add(id); imp.queue.add(lid); if (adid) imp.ads.add(adid); }, 1000));
      } else { clearTimeout(imp.timers.get(id)); imp.timers.delete(id); }
    }
  }, { threshold: 0.5 });
  const observe = () => $$('.card-link[href^="/l/"]:not([data-lid])').forEach((a) => { a.dataset.lid = a.getAttribute('href').slice(3); imp.io.observe(a); });
  observe();
  imp.mo = new MutationObserver(observe); // «Показать ещё» и лента дозагружают карточки
  imp.mo.observe(app, { childList: true, subtree: true });
}
function flushImpressions() {
  if (imp.ads.size) {
    const ads = [...imp.ads].slice(0, 12);
    ads.forEach((i) => imp.ads.delete(i));
    fetch('/api/stats/ads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: ads }), credentials: 'same-origin', keepalive: true }).catch(() => {});
  }
  if (!imp.queue.size) return;
  const ids = [...imp.queue].slice(0, 60);
  ids.forEach((i) => imp.queue.delete(i));
  fetch('/api/stats/impressions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }), credentials: 'same-origin', keepalive: true }).catch(() => {});
}
setInterval(flushImpressions, 4000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushImpressions(); });
