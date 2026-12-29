// Страница объявления: фото, характеристики, продавец, похожие; жалоба на объявление.
import { $, $$, CONDITION_CATS, CONDITION_LABEL, NF, S, api, app, ava, catName, cpath, dateShort, html, lpath, plural, price, raw, rub, subName, subOf, when } from './core.js';
import { P, ic, svg } from './icons.js';
import { COLOR_HEX, openModal, reasonModal, toast } from './ui.js';
import { photoViewer } from './photos.js';
import { grid, statSource } from './cards.js';
import { followBtn, offerModal, reviewCard } from './messages.js';
import { chatDraft } from './chat-view.js';
import { go, render, requireAuth, setCleanup, setTitle } from './router.js';
import { deleteListing } from './editor.js';
import { BOOST, boostBusy, boostCard, boostOn, boostPrices, promoCard } from './boost.js';
import { boostModal } from './boost-modal.js';
import { ratingCard, ratingLine } from './reviews.js';
import { MY_TAG, atTime, isExpired, shareLink } from './profile.js';
import { nameSeal, trustBadges } from './badges.js';
import { mountVariantPicker } from './listing-variants.js';
import { saleChip, wasPrice } from './sale.js';
import { repostSheet } from './myarchive.js';
import { videoPlayer } from './video-player.js';
import { bindSeller, statusLine } from './seller-status.js';
import { docBadge, docEntry } from './service-docs.js';
// Старая цена зачёркнута «от руки» (1.94.0): две неровные линии цвета улыбки рисуются по очереди.

// Капсула «Написать» на телефоне: в ней только сумма, единица («/ сутки») — второй строкой («за сутки»).
const DOCK_UNIT = { мес: 'за месяц', шт: 'за штуку' };
const dockSum = (t) => String(t).split(' / ')[0];

// ================= объявление =================
export async function viewListing(id) {
  const data = await api('GET', `/api/listings/${id}`);
  const { listing: l, seller, similar, market } = data;
  const sale = l.status === 'sold' ? null : l.sale; // 1.95.0: скидка магазина
  setTitle(l.title);
  if (location.pathname !== lpath(l)) history.replaceState(history.state, '', lpath(l) + location.search); // адрес с названием
  let idx = 0;
  const photos = l.photos;
  // Галерея: 1.113.0 — видео первым (если есть), затем фото. Владелец 18.12: «авто воспроизведение только когда откроют
  // публикацию» — в ленте видео не играет, здесь включается само: без звука, по кругу; звук и полный экран — в его кнопках.
  // Видео перекодируется на сервере (несколько качеств, кусками — целиком не скачать): l.video — адрес для плеера,
  // l.videoInfo — состояние, обложка и качества. Пока оно готовится, покупателям слайд не показываем, а владельцу
  // (только ему приходит l.videoFile) на этом месте — пояснение.
  const vInfo = l.videoInfo || null;
  const vWait = !l.video && l.videoFile && vInfo && (vInfo.state === 'processing' || vInfo.state === 'failed') ? vInfo.state : '';
  const hasVideo = !!(l.video || vWait);
  const vPoster = (info) => (info && info.poster) || photos[0] || '';
  const vNote = (state) => (state === 'failed'
    ? html`<div class="g-video-err">${ic('warn', 28, 1.8)}<b>Видео не удалось обработать</b><span>Покупатели его не видят. Загрузите видео заново — в редактировании объявления</span></div>`
    : html`<div class="g-video-err"><i class="g-video-wait" aria-hidden="true"></i><b>Видео обрабатывается</b><span>Появится через минуту — страницу обновлять не нужно. Покупатели увидят его, когда будет готово</span></div>`);
  const media = [...(hasVideo ? [{ video: true }] : []), ...photos.map((src) => ({ src }))];
  const vIdx = hasVideo ? 0 : -1;
  const mediaEl = (m) => (m.video
    ? html`<div class="g-video" id="gvideo">${vWait ? vNote(vWait) : ''}</div>`
    : html`<span class="g-ph" style="--ph:url('${m.src}')" aria-hidden="true"></span><img class="g-img" src="${m.src}" alt="${l.title}" draggable="false">`);
  const station = l.metro ? html`<span class="metro"><i style="--mline:${l.metro.color || '#C9C9C4'}"></i>${l.metro.name}</span>` : '';
  const marketChip = market ? ({
    below: html`<span class="tag accent">Ниже рынка</span>`,
    market: html`<span class="tag"><span class="dot"></span>&nbsp;Цена в рынке</span>`,
    above: html`<span class="tag">Выше рынка</span>`
  })[market.level] : '';
  // 1.24 (вариант A): путь раздела строкой, главное — плитками (то, что видно в карточке, состояние, цвет),
  // остальное — списком «название — значение», условия сделки — значками.
  const subX = subOf(l.subcategory);
  const allSpecs = [...(l.specs || []).map((x) => ({ ...x })), ...(CONDITION_CATS.has(l.category) && l.condition ? [{ key: '_cond', label: 'Состояние', value: CONDITION_LABEL[l.condition] }] : [])];
  const mainKeys = [...new Set(['brand', ...((subX && subX.summary) || []), '_cond', 'color'])];
  const tiles = allSpecs.filter((x) => mainKeys.includes(x.key)).sort((a, b) => mainKeys.indexOf(a.key) - mainKeys.indexOf(b.key)).slice(0, 4);
  // 1.107.0: у запчастей номер детали и «Подходит» — отдельной карточкой (номер — с «Скопировать»), не в списке.
  const oem = allSpecs.find((x) => x.key === 'oem'); const fits = allSpecs.find((x) => x.key === 'fits');
  let rest = allSpecs.filter((x) => !tiles.includes(x) && x !== oem && x !== fits);
  // 20.12: «Ещё о товаре» с одной-двумя строками смотрелось пусто — короткие значения добираем в ленту главного (до 4),
  // а если остаётся немного — список одной колонкой на всю ширину.
  while (tiles.length < 4 && rest.some((x) => String(x.value).length <= 24)) {
    const x = rest.find((y) => String(y.value).length <= 24); tiles.push(x); rest = rest.filter((y) => y !== x);
  }
  const a = l.attrs || {};
  const partCard = oem || fits ? html`<div class="part-card">${oem ? html`<div class="vin-row"><span class="vin-ic">${ic('hash', 18, 2)}</span><div class="vin-t"><small>Номер детали</small><b id="oem-val">${oem.value}</b></div>
      <button type="button" class="btn btn-soft btn-sm" data-oem-copy aria-label="Скопировать номер детали">${ic('copy', 15, 2)}<span class="vin-bt">Скопировать</span></button></div>` : ''}
    ${fits ? html`<div class="vin-row"><span class="vin-ic part-car">${ic('car', 18, 2)}</span><div class="vin-t"><small>Подходит</small><b class="part-fit">${fits.value}</b></div>
      <a class="btn btn-soft btn-sm" href="/search?category=transport&sub=parts&a_brand=${encodeURIComponent(a.brand || '')}${a.model ? `&q=${encodeURIComponent(a.model)}` : ''}">Ещё для ${a.model || a.brand}</a></div>` : ''}</div>` : '';
  const specVal = (x) => (x.key === 'color' && COLOR_HEX[x.value] ? html`<i class="sp-dot" style="background:${COLOR_HEX[x.value]}"></i>${x.value}` : x.value);
  const kv = (rows) => html`<dl class="kv">${rows.map((x) => html`<div><dt>${x.label}</dt><dd>${specVal(x)}</dd></div>`)}</dl>`;
  const terms = [
    [l.delivery ? 'truck' : 'users', l.delivery ? 'Отправит по России' : 'Только встреча', l.delivery ? 'ok' : ''],
    l.price !== null ? ['tag', l.bargain ? 'Торг уместен' : 'Без торга', l.bargain ? 'ok' : ''] : null,
    l.exchange ? ['refresh', 'Возможен обмен', 'ok'] : null
  ].filter(Boolean);

  let ownerBanner = '';
  if (l.isOwner && l.rejectFinal) {
    // 1.82.0: отклонено насовсем — исправить и обжаловать нельзя, только удалить.
    ownerBanner = html`<div class="banner danger"><strong>Объявление отклонено модерацией.</strong> Причина: ${l.rejectReason || 'не указана'}. Исправить или опубликовать его снова нельзя — только удалить. Если не согласны — напишите в <a href="/messages/support">поддержку</a>.</div>`;
  } else if (l.isOwner && l.status === 'rejected') {
    ownerBanner = html`<div class="banner danger"><strong>Объявление отклонено модерацией.</strong> Причина: ${l.rejectReason || 'не указана'}.
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-dark btn-sm" href="/edit/${l.id}">Исправить</a>
      ${l.appealReply ? '' : l.appealText ? html`<span class="tag">Апелляция отправлена</span>` : html`<button class="btn btn-line btn-sm" data-appeal>Не согласен — подать апелляцию</button>`}</div>
      ${l.appealReply ? html`<div style="margin-top:10px"><strong>Ответ на апелляцию:</strong> ${l.appealReply}</div>` : ''}</div>`;
  } else if (l.isOwner && l.status === 'pending') {
    ownerBanner = reviewCard(data.review, l);
  } else if (l.isOwner && l.status === 'scheduled') {
    ownerBanner = html`<div class="banner ok"><strong>Проверено — опубликуем ${atTime(l.publishAt)} (мск).</strong> До этого объявление видите только вы. Раньше — кнопкой «Опубликовать сейчас».</div>`;
  } else if (l.isOwner && l.status === 'archived') {
    ownerBanner = isExpired(l)
      ? html`<div class="banner soft"><strong>Прошло 30 дней — объявление снято.</strong> Если ещё актуально, опубликуйте снова: это бесплатно, оно окажется среди свежих.</div>`
      : html`<div class="banner soft"><strong>Объявление снято с публикации.</strong> Его не видят покупатели.</div>`;
  }

  // 1.144.0: услуга по лицензии, а документ не указан или не подошёл — автору, пока объявление в поиске.
  if (l.isOwner && !ownerBanner && l.status === 'active' && l.needDoc && l.needDoc.by !== 'waived' && ['', 'rejected'].includes(l.needDoc.doc.status)) {
    ownerBanner = html`<div class="banner warn"><strong>Укажите документ на услугу.</strong> ${l.needDoc.rule.doc}: ${l.needDoc.doc.note || 'такие услуги оказывают по документу'}. После проверки покупатели увидят плашку «Проверен». <a href="/profile/settings#s-docs">Указать документ</a></div>`;
  }

  let actions;
  const pm = data.promo;
  if (l.isOwner) {
    // 1.22: карточка автора — главное действие крупно, остальное плитками, «Удалить» — тихой ссылкой внизу.
    const tile = (attrs, icon, label, cls = '') => html`<button type="button" class="own-act ${cls}" ${raw(attrs)}>${ic(icon, 20, 1.9)}<span>${label}</span></button>`;
    const tiles = [
      ['active', 'sold', 'archived'].includes(l.status) ? html`<a class="own-act" href="/profile/stats/${l.id}">${ic('chart', 20, 1.9)}<span>Статистика</span></a>` : '',
      l.status === 'active' ? tile('data-status="sold"', 'check', 'Продано') : '',
      l.status === 'active' ? tile('data-status="archived"', 'pause', 'Снять') : '',
      l.status === 'scheduled' ? tile('data-status="archived"', 'pause', 'Не публиковать') : '',
      l.status === 'sold' || (l.status === 'archived' && !isExpired(l)) ? tile('data-status="active"', 'refresh', 'Опубликовать снова') : ''
    ].filter((x) => String(x));
    const freeKinds = BOOST.filter(([k]) => !boostBusy(data.boost)[k]);
    const canPromote = ['active', 'pending', 'scheduled'].includes(l.status) && boostOn();
    actions = html`<div class="own">
      ${pm && pm.status === 'active' ? promoCard(pm) : ''}
      ${boostCard(data.boost)}
      ${isExpired(l) ? html`<button class="btn btn-accent btn-lg btn-block" data-status="active">${ic('refresh', 20, 2)}Опубликовать снова</button>` : ''}
      ${l.status === 'scheduled' ? html`<button class="btn btn-accent btn-lg btn-block" data-status="active">Опубликовать сейчас</button>` : ''}
      ${l.rejectFinal ? '' : html`<a class="btn btn-dark btn-lg btn-block" href="/edit/${l.id}">${ic('edit', 19, 2)}${l.status === 'rejected' ? 'Исправить' : 'Редактировать'}</a>`}
      ${canPromote ? html`<button type="button" class="own-promo" data-promote><span class="own-promo-ic">${ic('bolt', 20, 2)}</span><span><b>${freeKinds.length < 3 ? 'Добавить продвижение' : 'Продвинуть'}</b><small>${freeKinds.length ? `${freeKinds.map(([k]) => ({ xl: 'XL', frame: 'рамка', tags: 'метки' })[k]).join(', ')} · от ${rub(Math.min(...freeKinds.map(([k]) => boostPrices()[k])))}` : 'реклама над поиском'}</small></span>${ic('right', 18, 2)}</button>` : ''}
      ${tiles.length ? html`<div class="own-acts n${tiles.length}">${tiles}</div>` : ''}
      <button type="button" class="own-del" data-delete>${ic('trash', 16, 2)}Удалить объявление</button>
    </div>`;
  } else if (l.demo) {
    // 1.67.0: пример объявления (lib/demo.js) — продавца нет, написать и предложить цену нельзя.
    actions = html`<div class="demo-note">${ic('info', 20, 2)}<div><b>Это пример объявления</b>Так выглядит оформленное объявление на Торгане. Продавца нет — написать ему нельзя.
      <a class="btn btn-accent btn-block" href="/new">${ic('plus', 18, 2.2)}Разместить своё</a></div></div>`;
  } else if (l.status === 'active') {
    actions = html`<div class="item-acts" style="display:flex;flex-direction:column;gap:10px">
      <div class="item-acts-main"><button class="btn btn-accent btn-lg btn-block" data-write>${ic('chat', 20)}<span>Написать<span class="hide-m"> продавцу</span></span></button>
      ${l.price && l.bargain ? html`<button class="btn btn-soft btn-lg btn-block" data-offer>${ic('tag', 19, 2)}<span><span class="hide-m">Предложить цену</span><span class="show-m">Своя цена</span></span></button>` : ''}</div>
      <button class="btn btn-line btn-block" data-report>${ic('warn', 18)}Пожаловаться</button>
    </div>`;
  } else {
    actions = html`<div class="banner soft">Товар уже продан. Посмотрите похожие объявления ниже.</div>`;
  }

  // 1.110.0: страница объявления — вариант B «Витрина» (холст 17.12, утверждено): фото без рамки, цена и название
  // по центру (телефон) или справа в блоке (компьютер), главное — одной лентой, остальное — «Ещё о товаре»,
  // одна строка про безопасность, на телефоне — плавающая капсула «цена · своя цена · Написать» над меню.
  const buyer = !l.isOwner && !l.demo && l.status === 'active';
  const priceBlock = sale ? html`<div class="ip-sale"><div class="ip-col"><div class="item-price is-sale"><span data-price>${price(sale.price, l.priceUnit)}</span></div><div class="ip-was">${wasPrice(l.price, l.priceUnit)}</div></div>${saleChip(sale)}</div>`
    : html`<div class="item-price ${price(l.price, l.priceUnit).length > 9 ? 'long' : ''}"><span data-price>${price(l.price, l.priceUnit)}</span></div>`;
  const chips = [l.price && l.bargain ? html`<span class="ok">${ic('tag', 15, 2.1)}Торг уместен</span>` : '', l.delivery ? html`<span>${ic('truck', 15, 2.1)}Доставка по России</span>` : '',
    l.exchange ? html`<span>${ic('refresh', 15, 2.1)}Возможен обмен</span>` : ''].filter((x) => String(x));
  const where = [l.metro ? station : '', l.city + (l.district ? `, ${l.district}` : ''), when(l.createdAt)];
  const favBtn = l.isOwner ? '' : html`<button class="icon-btn lb-fav ${l.isFav ? 'on' : ''}" data-fav="${l.id}" aria-label="${l.isFav ? 'Убрать из избранного' : 'В избранное'}" aria-pressed="${l.isFav ? 'true' : 'false'}">${ic('heart', 20)}</button>`;
  const shareBtn = html`<button class="icon-btn" data-share aria-label="Поделиться">${ic('share', 20)}</button>`;
  const marketBox = market && market.level === 'good' ? html`<div class="gp-box"><span class="gp-ic">${ic('check', 16, 2.8)}</span><div><b>Хорошая цена</b>
      <span>${market.perM2 ? 'Цена за м² на' : 'На'} ${market.pct}% ниже, чем в среднем у ${market.count} ${plural(market.count, 'похожего объявления', 'похожих объявлений', 'похожих объявлений')} на Торгане${market.basis ? ` — ${market.basis}` : ''}</span></div></div>`
    : marketChip ? html`<div class="lb-market">${marketChip}<span class="muted">по ${market.count} ${plural(market.count, 'похожему объявлению', 'похожим объявлениям', 'похожим объявлениям')}${market.basis ? ` · ${market.basis}` : ''}</span></div>` : '';
  const vin = l.vinMasked ? html`<div class="vin-row" id="vin-row"><span class="vin-ic">${ic('shield', 18, 2)}</span><div class="vin-t"><small>VIN или номер кузова</small><b id="vin-val">${l.vin || l.vinMasked}</b></div>
      ${l.vin ? html`<button type="button" class="btn btn-soft btn-sm" data-vin-copy aria-label="Скопировать VIN">${ic('copy', 15, 2)}<span class="vin-bt">Скопировать</span></button>` : html`<button type="button" class="btn btn-soft btn-sm" data-vin-show aria-label="Показать VIN целиком">${ic('eye', 15, 2)}<span class="vin-bt">Показать</span></button>`}</div>
      <p class="vin-note hidden" id="vin-note">По VIN можно проверить историю машины — например, на <a href="https://xn--90adear.xn--p1ai/check/auto" target="_blank" rel="noopener">сайте Госавтоинспекции</a>: регистрации, ДТП, розыск и ограничения.</p>` : '';
  const safety = html`<p class="lb-safe">${ic('shield', 18, 2)}<span>Переписывайтесь в чате Торганы. Не переходите в мессенджеры, не называйте коды из СМС и не платите по ссылке.</span></p>`;
  // 26.12: без отзывов, сделок и жалоб блока оценки нет — «Пока без отзывов» уже стоит под именем.
  const rated = seller.rep && ((seller.rep.rating && seller.rep.rating.n) || seller.rep.deals || seller.rep.complaints);
  const sellerCard = html`<div class="lb-card lb-seller">
      <a href="/u/${seller.id}" class="lb-who">${ava(seller)}<span><b>${nameSeal(seller.name, seller.badges)}</b>
        <small class="lb-sub">${seller.rep ? ratingLine(seller.rep.rating, { empty: true }) : ''}<span class="lb-fols ${seller.followers ? '' : 'hidden'}"><b data-followers>${NF.format(seller.followers || 0)}</b> <i data-followers-w>${plural(seller.followers || 0, 'подписчик', 'подписчика', 'подписчиков')}</i></span></small></span></a>
      ${statusLine(seller.status)}${!seller.status && seller.badges && seller.badges.phone ? html`<span class="pf-badges">${trustBadges({ ...seller.badges, biz: null })}</span>` : ''}
      ${l.doc && l.doc.kind ? docBadge(seller.docs, l.doc.kind) : ''}
      <div class="lb-two"><a class="lb-all" href="/u/${seller.id}">Объявления <span>${seller.activeCount}</span></a>${l.isOwner ? '' : followBtn(seller.id, seller.following)}</div>
      ${rated ? ratingCard(seller.rep, { compact: true, href: `/u/${seller.id}?tab=reviews` }) : ''}
    </div>`;
  const ribbon = tiles.length ? html`<div class="lb-ribbon n${tiles.length}">${tiles.map((x) => html`<div><b>${specVal(x)}</b><small>${x.label.toLowerCase()}</small></div>`)}</div>` : '';
  const buyActs = buyer ? html`<div class="lb-acts"><button class="btn btn-accent btn-lg btn-block" data-write>${ic('chat', 20)}<span>Написать продавцу</span></button>
      ${l.price && l.bargain ? html`<button class="btn btn-tint btn-lg btn-block" data-offer>${ic('tag', 19, 2)}<span>Своя цена</span></button>` : ''}</div>` : '';
  app.innerHTML = String(html`<div class="wrap lb">
    <nav class="crumbs" aria-label="Навигация"><a href="/">Главная</a><span aria-hidden="true">›</span><a href="${cpath(l.category)}">${catName(l.category)}</a>${l.subcategory ? html`<span aria-hidden="true">›</span><a href="/c/${l.category}/${l.subcategory}">${subName(l.subcategory)}</a>` : ''}</nav>
    <div class="lb-mtop"><a href="${cpath(l.category, l.city)}" class="icon-btn" data-m-back aria-label="Назад">${ic('left', 20, 2.2)}</a><span></span>${favBtn}${shareBtn}</div>
    ${ownerBanner ? html`<div style="margin-bottom:20px">${ownerBanner}</div>` : ''}
    <div class="lb-grid">
      <div class="lb-left">
        <div class="lb-gal">
          ${media.length > 1 ? html`<div class="thumbs">${media.map((m, i) => (m.video
  ? html`<button class="thumb vthumb ${i === 0 ? 'on' : ''}" data-t="${i}" aria-label="Видео">${vPoster(vInfo) ? html`<img src="${vPoster(vInfo)}" alt="" loading="lazy">` : ''}<span>${ic('play', 16, 0)}</span></button>`
  : html`<button class="thumb ${i === 0 ? 'on' : ''}" data-t="${i}" aria-label="Фото ${vIdx === 0 ? i : i + 1}"><img src="${m.src}" alt="" loading="lazy"></button>`))}</div>` : ''}
          <div class="gallery-main" id="gallery">
            <div class="g-media" id="gmedia">${media.length ? html`<div class="g-track" id="gtrack">${media.map((m, k) => html`<div class="g-slide" ${k ? raw('aria-hidden="true"') : ''}>${mediaEl(m)}</div>`)}</div>` : svg(P.image, 56, 1.1)}</div>
            ${media.length > 1 ? html`
              <button class="icon-btn white gallery-nav prev" data-g="-1" aria-label="Назад">${ic('left', 20)}</button>
              <button class="icon-btn white gallery-nav next" data-g="1" aria-label="Вперёд">${ic('right', 20)}</button>
              <span class="gallery-count" id="gcount">1 из ${media.length}</span>` : ''}
            ${l.status === 'sold' ? html`<span class="tag dark" style="position:absolute;top:18px;left:18px">Продано</span>` : l.demo ? html`<span class="demo-badge g">Пример</span>` : ''}
          </div>
        </div>
        <div class="lb-head lb-m">${priceBlock}<h1 class="item-title">${l.title}</h1><p class="lb-where">${l.metro ? '' : ic('pin', 16, 2.1)}${where.filter((x) => String(x)).map((x, k) => html`${k ? ', ' : ''}${x}`)}</p>
          ${chips.length ? html`<div class="lb-chips">${chips}</div>` : ''}</div>
        ${ribbon}
        ${partCard}${vin}
        ${l.description ? html`<section class="lb-card"><h2 class="h2">Описание</h2><p class="desc">${l.description}</p></section>` : ''}
        ${l.doc && l.doc.warning ? html`<p class="lb-warn">${l.doc.warning}</p>` : ''}${l.doc ? docEntry(l.doc.entry) : ''}
        ${rest.length ? html`<section class="lb-card"><h2 class="h2">Характеристики</h2>${rest.length <= 3 ? html`<div class="kv-one">${kv(rest)}</div>` : kv(rest)}</section>` : ''}
        <div class="lb-m lb-mseller">${sellerCard}${safety}${buyer ? html`<button type="button" class="lb-report" data-report>${ic('warn', 16, 2)}Пожаловаться на объявление</button>` : ''}</div>
      </div>
      <aside class="lb-side">
        <div class="lb-card lb-buy">
          ${l.isOwner ? html`<span class="own-state ${(isExpired(l) ? ['off'] : MY_TAG[l.status] || MY_TAG.archived)[0]}"><i></i>${isExpired(l) ? 'Срок истёк' : (MY_TAG[l.status] || MY_TAG.archived)[1]}${l.status === 'active' && l.expiresAt ? html`<em>до ${dateShort(l.expiresAt)}</em>` : ''}</span>` : ''}
          <div class="lb-d"><div class="lb-top"><div class="lb-buy-top">${shareBtn}${favBtn}</div>${priceBlock}</div><h1 class="item-title">${l.title}</h1><p class="lb-where">${l.metro ? '' : ic('pin', 16, 2.1)}${where.filter((x) => String(x)).map((x, k) => html`${k ? ', ' : ''}${x}`)}</p>
            ${chips.length ? html`<div class="lb-chips">${chips}</div>` : ''}</div>
          ${l.isOwner ? html`<p class="item-counts"><span title="Просмотры">${ic('eye', 16)}<span data-views>${NF.format(l.views)} ${plural(l.views, 'просмотр', 'просмотра', 'просмотров')}</span></span><span title="В избранном">${ic('heart', 16)}<span data-favs>в избранном у ${NF.format(l.favCount)}</span></span></p>` : ''}
          ${marketBox}
          ${l.variants ? html`<div class="vp" id="vp"></div>` : ''}
          ${buyer ? buyActs : actions}
        </div>
        <div class="lb-d">${sellerCard}${safety}${buyer ? html`<button type="button" class="lb-report" data-report>${ic('warn', 16, 2)}Пожаловаться на объявление</button>` : ''}</div>
      </aside>
    </div>
    ${similar.length ? html`<section class="section"><div class="section-head"><h2>Похожие</h2><a href="${cpath(l.category, l.city)}">Смотреть все</a></div>${grid(similar)}</section>` : ''}
    ${buyer ? html`<div class="lb-dock"><span class="lb-dock-p"><b data-dock-price>${dockSum(price(sale ? sale.price : l.price, l.priceUnit))}</b>${l.price !== null && l.priceUnit ? html`<i class="lb-dock-u">${DOCK_UNIT[l.priceUnit] || `за ${l.priceUnit}`}</i>` : l.price && l.bargain ? html`<small>торг уместен</small>` : l.delivery ? html`<small>доставка по России</small>` : ''}</span>
      ${l.price && l.bargain ? html`<button class="lb-dock-offer" data-offer aria-label="Предложить свою цену">Торг</button>` : ''}
      <button class="btn btn-accent lb-dock-write" data-write aria-label="Написать">${ic('chat', 19)}<span>Написать</span></button></div>` : ''}
  </div>`);

  if (l.status === 'active') api('POST', '/api/stats/view', { id: l.id, src: statSource() }).catch(() => {});

  // Уходя со страницы, снимаем обработчики окна: иначе каждое открытое объявление оставалось в памяти вкладки.
  const off = []; setCleanup(() => off.forEach((f) => f()));
  const onResize = (fn) => { window.addEventListener('resize', fn, { passive: true }); off.push(() => window.removeEventListener('resize', fn)); };

  // галерея: лента слайдов — едет за пальцем, листается плавно, на краях пружинит
  const track = $('#gtrack');
  const EASE = 'transform .42s cubic-bezier(.22,.8,.24,1)';
  const place = (px = 0, anim = true) => {
    if (!track) return;
    track.style.transition = anim && !matchMedia('(prefers-reduced-motion: reduce)').matches ? EASE : 'none';
    track.style.transform = px ? `translate3d(calc(${-idx * 100}% + ${px}px), 0, 0)` : `translate3d(${-idx * 100}%, 0, 0)`;
  };
  let player = null;
  const show = (i) => {
    if (media.length < 2) return;
    const prev = idx;
    idx = (i + media.length) % media.length;
    place();
    if (prev !== idx && player) { if (idx === vIdx) player.resume(); else player.pause(); }
    $$('.g-slide').forEach((sl, j) => { if (j === idx) sl.removeAttribute('aria-hidden'); else sl.setAttribute('aria-hidden', 'true'); });
    const th = $$('.thumb')[idx]; if (th) th.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    const c = $('#gcount'); if (c) c.textContent = `${idx + 1} из ${media.length}`;
    $('#gallery').classList.toggle('is-video', idx === vIdx);
    $$('.thumb').forEach((t, j) => t.classList.toggle('on', j === idx));
  };
  bindSeller(app, seller);
  if (vIdx === 0) {
    $('#gallery').classList.add('is-video');
    // Плеер со своими кнопками (video-player.js): включается сам, без звука и по кругу; ушли со слайда или свернули вкладку — пауза.
    const mountVideo = (src, info) => {
      player = videoPlayer($('#gvideo'), { src, info, poster: vPoster(info) });
      if (document.hidden || idx !== vIdx) player.pause();
    };
    if (l.video) mountVideo(l.video, vInfo);
    const vis = () => { if (!player) return; if (document.hidden || idx !== vIdx) player.pause(); else player.resume(); };
    document.addEventListener('visibilitychange', vis);
    // Владелец ждёт обработки: спрашиваем сервер раз в несколько секунд и ставим плеер, как только видео готово.
    let poll = 0; let asked = 0;
    if (vWait === 'processing') {
      poll = setInterval(async () => {
        asked += 1; if (asked >= 75) clearInterval(poll); // пять минут — дальше покажет после обновления страницы
        try {
          const x = (await api('GET', `/api/listings/${l.id}`)).listing;
          if (!$('#gvideo') || player) { clearInterval(poll); return; }
          if (x.video) { clearInterval(poll); mountVideo(x.video, x.videoInfo); }
          else if (!x.videoInfo || x.videoInfo.state !== 'processing') { clearInterval(poll); $('#gvideo').innerHTML = String(x.videoInfo ? vNote(x.videoInfo.state) : ''); }
        } catch { /* нет связи — спросим ещё раз */ }
      }, 4000);
    }
    off.push(() => { document.removeEventListener('visibilitychange', vis); clearInterval(poll); if (player) player.destroy(); });
  }
  // Нажатие на фото — просмотр на весь экран внутри Торганы (видео играет на месте).
  const photoList = media.filter((m) => !m.video).map((m) => m.src);
  let dragged = false;
  $('#gmedia').addEventListener('click', (e) => {
    if (dragged || !e.target.closest('.g-img')) return;
    photoViewer(photoList, photoList.indexOf(media[idx] && media[idx].src), l.title);
  });
  $$('[data-g]').forEach((b) => { b.onclick = () => show(idx + Number(b.dataset.g)); });
  $$('[data-t]').forEach((b) => { b.onclick = () => show(Number(b.dataset.t)); });
  // Свайп: слайд следует за пальцем; отпустили — доезжает до соседнего или возвращается.
  { const mb = $('[data-m-back]'); if (mb) mb.onclick = (e) => { if (S.from) { e.preventDefault(); history.back(); } }; } // «‹» на фото: назад, откуда пришли
  const g = $('#gallery');
  let sw = null;
  g.addEventListener('touchstart', (e) => {
    // По видео тоже листается, кроме полосы его кнопок внизу (перемотка, звук, качество).
    const onVideoBar = !!e.target.closest('.vpl-bar');
    if (media.length < 2 || e.touches.length > 1 || onVideoBar || e.target.closest('.gallery-nav')) { sw = null; return; }
    const t = e.touches[0]; sw = { x: t.clientX, y: t.clientY, t: Date.now(), dx: 0, axis: '' }; dragged = false;
  }, { passive: true });
  g.addEventListener('touchmove', (e) => {
    if (!sw) return;
    const t = e.touches[0]; const dx = t.clientX - sw.x; const dy = t.clientY - sw.y;
    if (!sw.axis && Math.abs(dx) + Math.abs(dy) > 8) sw.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (sw.axis !== 'x') return;
    dragged = true;
    const edge = (idx === 0 && dx > 0) || (idx === media.length - 1 && dx < 0);
    sw.dx = edge ? dx * 0.3 : dx; // на краях — пружина
    place(sw.dx, false);
  }, { passive: true });
  const swEnd = () => {
    if (!sw) return;
    const { dx, t, axis } = sw; sw = null;
    if (axis !== 'x') return;
    const v = Math.abs(dx) / Math.max(1, Date.now() - t);
    const far = Math.abs(dx) > g.clientWidth * 0.18 || (v > 0.35 && Math.abs(dx) > 24);
    const next = idx + (dx < 0 ? 1 : -1);
    if (far && next >= 0 && next < media.length) show(next); else place();
    setTimeout(() => { dragged = false; }, 60);
  };
  g.addEventListener('touchend', swEnd);
  g.addEventListener('touchcancel', swEnd);
  onResize(() => place(0, false));

  // Капсула на телефоне: цена не помещается целиком — «Написать» сжимается до иконки, иначе цена упирается в кнопку.
  const dock = $('.lb-dock');
  const fitDock = () => {
    if (!dock) return;
    const b = $('[data-dock-price]', dock);
    dock.classList.remove('is-tight');
    if (b && b.scrollWidth > b.clientWidth) dock.classList.add('is-tight');
  };

  // 1.70.0: цвет и размер — цвет листает галерею к своим фото, размер меняет цену.
  const picker = l.variants ? mountVariantPicker($('#vp'), l, {
    onColor: (src) => { const i = media.findIndex((m) => m.src === src); if (i >= 0) show(i); },
    onPrice: (t, was) => { $$('[data-price]').forEach((x) => { x.textContent = t; }); if (was) $$('[data-was]').forEach((x) => { x.textContent = was; }); const d = $('[data-dock-price]'); if (d) { d.textContent = dockSum(t); fitDock(); } }
  }) : null;
  if (dock && window.ResizeObserver) new ResizeObserver(fitDock).observe(dock);
  fitDock();

  // 1.48.0: VIN целиком — по кнопке, только вошедшим.
  const vinCopy = (btn) => { btn.onclick = async () => { try { await navigator.clipboard.writeText($('#vin-val').textContent.trim()); toast('VIN скопирован'); } catch { toast('Не удалось скопировать — выделите VIN и скопируйте вручную', true); } }; };
  const vs = $('[data-vin-show]');
  if (vs) {
    vs.onclick = async () => {
      if (!requireAuth()) return;
      try {
        const r = await api('GET', `/api/listings/${l.id}/vin`);
        $('#vin-val').textContent = r.vin;
        $('#vin-row').classList.add('open');
        $('#vin-note').classList.remove('hidden');
        vs.outerHTML = String(html`<button type="button" class="btn btn-soft btn-sm" data-vin-copy aria-label="Скопировать VIN">${ic('copy', 15, 2)}<span class="vin-bt">Скопировать</span></button>`);
        vinCopy($('[data-vin-copy]'));
      } catch (e) { toast(e.message, true); }
    };
  }
  if ($('[data-vin-copy]')) vinCopy($('[data-vin-copy]'));
  { const oc = $('[data-oem-copy]'); if (oc) oc.onclick = async () => { try { await navigator.clipboard.writeText($('#oem-val').textContent.trim()); toast('Номер детали скопирован'); } catch { toast('Не удалось скопировать — выделите номер и скопируйте вручную', true); } }; }
  $$('[data-share]').forEach((x) => { x.onclick = () => shareLink(location.href, l.title); }); // «Поделиться» — сверху на телефоне и в блоке цены

  $$('[data-offer]').forEach((of) => {
    of.onclick = () => {
      if (!S.user) { go(`/login?next=${encodeURIComponent(location.pathname)}`); return; }
      offerModal({ listingPrice: l.price, title: l.title, onSubmit: async (sum) => {
        const { id: cid } = await api('POST', '/api/conversations', { listingId: l.id });
        await api('POST', `/api/conversations/${cid}/offer`, { price: sum });
        toast('Предложение отправлено — ответ придёт в чат');
        go(`/messages/${cid}`);
      } });
    };
  });
  $$('[data-write]').forEach((w) => {
    w.onclick = async () => {
      if (!S.user) { go(`/login?next=${encodeURIComponent(location.pathname)}`); return; }
      try {
        const { id: cid } = await api('POST', '/api/conversations', { listingId: l.id });
        const want = picker && picker.pick();
        if (want) chatDraft.set(cid, `Здравствуйте! Интересует: ${want}. Есть в наличии?`);
        go(`/messages/${cid}`);
      } catch (e) { toast(e.message, true); }
    };
  });
  $$('[data-status]').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.status === 'active' && l.status !== 'scheduled') { repostSheet({ ...l, price: l.price }, render); return; } // 1.139.0: новая дата и автопубликация
      try {
        await api('PATCH', `/api/listings/${l.id}`, { status: b.dataset.status });
        toast({ sold: 'Отмечено как проданное', active: l.status === 'scheduled' ? 'Объявление опубликовано' : 'Объявление снова опубликовано', archived: l.status === 'scheduled' ? 'Публикация отменена' : 'Снято с публикации' }[b.dataset.status]);
        render();
      } catch (e) { toast(e.message, true); }
    };
  });
  const del = $('[data-delete]');
  if (del) {
    del.onclick = async () => { if (await deleteListing(l.id)) go('/profile', true); };
  }
  const ap = $('[data-appeal]');
  if (ap) ap.onclick = () => appealModal(l.id, () => render());
  const pr = $('[data-promote]');
  if (pr) pr.onclick = () => boostModal(l.id, l.title, pm);
  $$('[data-report]').forEach((rp) => {
    rp.onclick = () => {
      if (!S.user) { go(`/login?next=${encodeURIComponent(location.pathname)}`); return; }
      reasonModal({ title: 'Пожаловаться на объявление', hint: 'Жалобу рассмотрит модератор. Продавец не узнает, кто пожаловался.', url: `/api/listings/${l.id}/report`,
        okLabel: 'Отправить', reasons: REPORT_REASONS, pick: true, placeholder: 'Что не так? Например: просит предоплату на карту', danger: false, done: () => {} });
    };
  });
}

export function appealModal(id, done) {
  openModal(String(html`<h2>Апелляция</h2><p class="muted" style="margin:0 0 14px">Объясните, почему решение модерации стоит пересмотреть. Апелляцию рассмотрит человек.</p>
    <label class="sr" for="ap-text">Текст апелляции</label>
    <textarea id="ap-text" class="textarea" maxlength="1000" placeholder="Например: на фото именно этот товар, вот ещё детали…"></textarea>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-dark" data-ok>Отправить</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = close;
    $('[data-ok]', m).onclick = async () => {
      try { await api('POST', `/api/listings/${id}/appeal`, { text: $('#ap-text', m).value }); close(); toast('Апелляция отправлена'); done(); } catch (e) { toast(e.message, true); }
    };
  });
}

// ================= жалоба на объявление =================
const REPORT_REASONS = ['Запрещённый товар или услуга', 'Мошенничество', 'Неверная цена или описание', 'Товар уже продан', 'Чужие фото или подделка', 'Оскорбления или спам', 'Нарушены мои права (правообладатель)'];
