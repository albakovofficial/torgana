'use strict';
// Карточки объявлений в ленте, поиске, на карте и в избранном: один запрос CARD_SELECT, один вид cardFromRow,
// поиск с исправлением опечаток, счётчики выдачи из памяти.
const { searchSpec, specSql, correctQuery } = require('./search');
const { cityCenter } = require('./geo');
const { CATEGORY_IDS } = require('./constants');
const variants = require('./variants');
const makeRank = require('./rank');
const { saleOf } = require('./sale');
const priceDrop = require('./price-drop');

module.exports = function cards({ route, db, h }) {
  const { HttpError, requireUser, now, taxonomy, metro, photoUrl } = h;
  const rank = makeRank(db);


  function attrsOf(r) {
    try { const a = JSON.parse(r.attrs || '{}'); return a && typeof a === 'object' ? a : {}; } catch { return {}; }
  }

  function cardFromRow(r) {
    return {
      subcategory: r.subcategory || '',
      summary: taxonomy.summaryOf(r.subcategory, attrsOf(r)),
      metro: r.metro || '',
      hasVideo: !!r.video,
      id: r.id,
      title: r.title,
      price: r.price,
      priceUnit: r.price_unit,
      city: r.city,
      category: r.category,
      delivery: !!r.delivery,
      exchange: !!r.exchange,
      status: r.status,
      photo: photoUrl(r.photo),
      createdAt: r.created_at,
      isFav: !!r.is_fav,
      sale: saleOf(r, r.seller_plan, r.seller_plan_until), // 1.95.0: скидка магазина (lib/sale.js)
      drop: priceDrop.dropOf(r, now(), saleOf(r, r.seller_plan, r.seller_plan_until)), // 1.108.0: «Цена снижена на N ₽» (lib/price-drop.js)
      goodPrice: r.status === 'active' && r.good_price > 0, // 1.48.0
      boost: h.boost ? h.boost.cardExtra(r) : null, // XL, рамка, метки (lib/boost.js)
      demo: !!r.is_demo, // 1.67.0: пример объявления (lib/demo.js) — в карточке пометка «Пример»
      variants: variants.forCard(r.subcategory, r.variants), // 1.70.0: кружки цветов, «S–XL», «от …» (lib/variants.js)
      seller: sellerOfCard(r) // 1.26: продавец в карточке — имя, фото, оценка
    };
  }

  // Продавец в карточке: имя (у проверенного бизнеса — название), фото и оценка по отзывам (21.12).
  function sellerOfCard(r) {
    if (!r.seller_id) return null;
    const name = r.seller_biz_status === 'verified' && r.seller_biz_name ? r.seller_biz_name : r.seller_name;
    const shop = !!(r.seller_plan && r.seller_plan_until > now()); // 1.32: тариф «Магазин»/«Про» — значок магазина в карточке
    return { id: r.seller_id, name: name || 'Продавец', avatar: photoUrl(r.seller_avatar), level: 0, rating: ratingOf(r), shop }; // 21.12: оценка по отзывам вместо уровня
  }

  // Сколько объявлений подходит под условие выдачи — из памяти, пока объявления не менялись (db.memo в lib/db.js).
  const countListings = (whereSql, params) => db.memo(`count|${whereSql}|${JSON.stringify(params)}`,
    () => db.prepare(`SELECT COUNT(*) AS n FROM listings l JOIN users u ON u.id = l.user_id WHERE ${whereSql}`).get(...params).n);

  // 21.12: оценка продавца в карточке — как lib/reviews.js rating(): средняя с трёх отзывов, без сброса за накрутку.
  const ratingOf = (r) => {
    const n = r.seller_rv_n || 0; const hidden = (r.seller_reset || 0) > now();
    return { avg: n >= 3 && !hidden ? Math.round((r.seller_rv_sum / n) * 10) / 10 : null, n: hidden ? 0 : n };
  };
  const CARD_SELECT = `
    SELECT l.id, l.title, l.price, l.price_unit, l.city, l.category, l.delivery, l.exchange, l.status, l.created_at, l.sale_pct, l.sale_until, l.sale_price, l.price_was, l.price_drop_at,
      l.subcategory, l.attrs, l.variants, l.metro, l.video, l.good_price, l.is_demo,
      (SELECT COALESCE(NULLIF(p.thumb, ''), p.file) FROM uploads p WHERE p.listing_id = l.id ORDER BY p.position LIMIT 1) AS photo,
      EXISTS(SELECT 1 FROM favorites f WHERE f.listing_id = l.id AND f.user_id = ?) AS is_fav,
      (SELECT json_object('xl', MAX(b.xl), 'frame', MAX(b.frame)) FROM boosts b WHERE b.listing_id = l.id AND b.status = 'active') AS boost,
      (SELECT b.tags FROM boosts b WHERE b.listing_id = l.id AND b.status = 'active' AND b.tags != '[]' ORDER BY b.id DESC LIMIT 1) AS boost_tags,
      u.id AS seller_id, u.name AS seller_name, u.avatar AS seller_avatar, u.biz_status AS seller_biz_status, u.biz_name AS seller_biz_name, u.plan AS seller_plan, u.plan_until AS seller_plan_until,
      u.rv_n AS seller_rv_n, u.rv_sum AS seller_rv_sum, u.fraud_until AS seller_reset
    FROM listings l JOIN users u ON u.id = l.user_id`;

  // Словарь для исправления опечаток (lib/search.js correctQuery): слова опубликованных объявлений, раз в 10 минут.
  let vocab = { at: 0, map: new Map() };
  function searchVocab() {
    if (vocab.at > now() - 10 * 60 * 1000) return vocab.map;
    const map = new Map();
    for (const { t } of db.prepare('SELECT search_text AS t FROM listings WHERE status = \'active\'').iterate()) {
      for (const w of new Set(t.split(/[^a-zа-я0-9]+/))) if (w.length >= 3 && w.length <= 30 && !/\d/.test(w)) map.set(w, (map.get(w) || 0) + 1);
    }
    vocab = { at: now(), map };
    return map;
  }

  route('GET', '/api/listings', (ctx) => {
    const r = findListings(ctx.query, ctx.user ? ctx.user.id : 0);
    // 1.43.0: ничего не нашлось — пробуем исправить опечатки («айфн» → «айфон»); exact=1 — искать как написано.
    const qText = ctx.query.get('q') || '';
    if (!r.total && qText && ctx.query.get('exact') !== '1') { // и для следующих страниц — исправление то же
      const fixed = correctQuery(qText, searchVocab());
      if (fixed) {
        const q2 = new URLSearchParams(ctx.query); q2.set('q', fixed);
        const r2 = findListings(q2, ctx.user ? ctx.user.id : 0);
        if (r2.total) return { ...r2, corrected: fixed };
      }
    }
    return r;
  });
  function findListings(q, uid) {
    const spec = searchSpec(Object.fromEntries(q.entries()), CATEGORY_IDS);
    const { parsed } = spec;
    const base = ['l.status = \'active\'', 'u.is_blocked = 0'];
    // 1.48.0: объявления тех, кого человек заблокировал, ему не показываем.
    const hidden = h.blocks.hiddenFor(uid);
    if (hidden.length) base.push(`l.user_id NOT IN (${hidden.map(Number).join(',')})`);
    const f = specSql(spec);
    const sort = q.get('sort');
    // С фильтром цены «договорных» (NULL) в выдаче нет — сортируем прямо по индексу цены.
    const nulls = Number.isFinite(spec.min) || Number.isFinite(spec.max) ? '' : 'l.price IS NULL, ';
    // 1.95.0: со скидкой магазина — по цене со скидкой.
    const order = sort === 'cheap' ? `${nulls}COALESCE(l.sale_price, l.price) ASC, l.id DESC`
      : sort === 'expensive' ? `${nulls}COALESCE(l.sale_price, l.price) DESC, l.id DESC`
        : 'l.created_at DESC, l.id DESC';
    const limit = Math.min(Math.max(parseInt(q.get('limit') || '24', 10) || 24, 1), 60);
    const offset = Math.max(parseInt(q.get('offset') || '0', 10) || 0, 0);
    const whereAll = [...base, ...f.where].join(' AND ');
    const total = countListings(whereAll, f.args);
    // Подходящих тысячи — страницу быстрее найти просмотром по дате, чем через индекс слов (lib/search.js specSql).
    const g = total > 2000 && spec.words.length ? specSql(spec, { fts: false }) : f;
    const whereG = [...base, ...g.where].join(' AND ');
    const byDate = (lim, off) => db.prepare(`${CARD_SELECT} WHERE ${whereG} ORDER BY ${order} LIMIT ? OFFSET ?`).all(uid, ...g.args, lim, off);
    let rows;
    // 1.80.0: «Рекомендуемые» (lib/rank.js) — по умолчанию в общей выдаче; страница продавца и «Сначала новые» — по дате.
    if ((!sort || sort === 'rec') && !Number.isFinite(spec.user)) {
      const { ids } = rank.order({ where: whereG, args: g.args, words: spec.words });
      const part = ids.slice(offset, offset + limit);
      const got = part.length ? db.prepare(`${CARD_SELECT} WHERE l.id IN (${part.map(Number).join(',')})`).all(uid) : [];
      const byId = new Map(got.map((r) => [r.id, r]));
      rows = part.map((id) => byId.get(id)).filter(Boolean);
      // Дальше первых CAP самых новых — по дате публикации (ранжированы ровно они, так что повторов нет).
      if (rows.length < limit && ids.length >= rank.CAP) rows = rows.concat(byDate(limit - rows.length, rank.CAP + Math.max(0, offset - ids.length)));
    } else rows = byDate(limit, offset);
    return {
      items: rows.map(cardFromRow),
      total,
      understood: { city: parsed.city, min: parsed.min, max: parsed.max, delivery: parsed.delivery }
    };
  }

  // 24.12 (страница раздела, вариант А): плитки подразделов — сколько объявлений в каждом при тех же фильтрах (без самого
  // подраздела и его характеристик) и фото свежего объявления. Фото — по всему разделу: при смене фильтра картинка не прыгает.
  const tilePhotos = (category) => db.memo(`tiles|${category}`, () => Object.fromEntries(db.prepare(`SELECT sub, (SELECT COALESCE(NULLIF(p.thumb, ''), p.file) FROM uploads p WHERE p.listing_id = t.id ORDER BY p.position LIMIT 1) AS photo
      FROM (SELECT l.subcategory AS sub, MAX(l.id) AS id FROM listings l JOIN users u ON u.id = l.user_id
        WHERE l.status = 'active' AND u.is_blocked = 0 AND l.category = ? AND EXISTS (SELECT 1 FROM uploads x WHERE x.listing_id = l.id) GROUP BY l.subcategory) t`).all(category)
    .map((r) => [r.sub, photoUrl(r.photo)])));
  route('GET', '/api/sections/tiles', (ctx) => {
    const q = Object.fromEntries(ctx.query.entries());
    if (!CATEGORY_IDS.has(q.category)) throw new HttpError(404, 'Раздел не найден');
    const f = specSql(searchSpec({ ...q, sub: '' }, CATEGORY_IDS));
    const hidden = h.blocks.hiddenFor(ctx.user ? ctx.user.id : 0);
    const where = ['l.status = \'active\'', 'u.is_blocked = 0', ...(hidden.length ? [`l.user_id NOT IN (${hidden.map(Number).join(',')})`] : []), ...f.where].join(' AND ');
    const rows = db.prepare(`SELECT l.subcategory AS sub, COUNT(*) AS n FROM listings l JOIN users u ON u.id = l.user_id WHERE ${where} GROUP BY l.subcategory`).all(...f.args);
    const counts = new Map(rows.map((r) => [r.sub, r.n]));
    const photos = tilePhotos(q.category);
    return { total: rows.reduce((n, r) => n + r.n, 0), subs: (taxonomy.SUBCATS[q.category] || []).map((x) => ({ id: x.id, n: counts.get(x.id) || 0, photo: photos[x.id] || '' })) };
  });

  // Объявления на карте: те же фильтры, что в поиске. Точка — станция метро или центр города,
  // точный адрес не показываем никогда (его продавец сообщает в чате).
  route('GET', '/api/listings/map', (ctx) => {
    const spec = searchSpec(Object.fromEntries(ctx.query.entries()), CATEGORY_IDS);
    const f = specSql(spec);
    const whereSql = ['l.status = \'active\'', 'u.is_blocked = 0', ...f.where].join(' AND ');
    const total = countListings(whereSql, f.args);
    const rows = db.prepare(`SELECT l.id, l.title, l.price, l.price_unit, l.city, l.metro,
        (SELECT COALESCE(NULLIF(p.thumb, ''), p.file) FROM uploads p WHERE p.listing_id = l.id ORDER BY p.position LIMIT 1) AS photo
      FROM listings l JOIN users u ON u.id = l.user_id WHERE ${whereSql} ORDER BY l.created_at DESC, l.id DESC LIMIT 1000`).all(...f.args);
    const items = [];
    for (const r of rows) {
      const st = r.metro ? metro.geo(r.city, r.metro) : null;
      const at = st || cityCenter(r.city);
      if (!at) continue;
      items.push({ id: r.id, lat: at.lat, lng: at.lng, title: r.title, price: r.price, priceUnit: r.price_unit, photo: photoUrl(r.photo), place: st ? `м. ${r.metro}` : r.city });
    }
    return { items, total, shown: rows.length };
  });

  route('GET', '/api/favorites', (ctx) => {
    const u = requireUser(ctx);
    h.alerts.seenPrices(u.id);
    const rows = db.prepare(`${CARD_SELECT} JOIN favorites fv ON fv.listing_id = l.id AND fv.user_id = ?
      WHERE l.status IN ('active', 'sold') AND u.is_blocked = 0 ORDER BY fv.created_at DESC`).all(u.id, u.id);
    return { items: rows.map(cardFromRow) };
  });

  route('POST', '/api/favorites/:id', (ctx) => {
    const u = requireUser(ctx);
    const id = parseInt(ctx.params.id, 10);
    if (!h.loadListing(id)) throw new HttpError(404, 'Объявление не найдено');
    const exists = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND listing_id = ?').get(u.id, id);
    if (exists) db.prepare('DELETE FROM favorites WHERE user_id = ? AND listing_id = ?').run(u.id, id);
    else {
      db.prepare('INSERT INTO favorites (user_id, listing_id, created_at) VALUES (?, ?, ?)').run(u.id, id, now());
      h.stats.countFav(ctx, h.loadListing(id));
    }
    return { fav: !exists, favCount: db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE listing_id = ?').get(id).n };
  });

  return { CARD_SELECT, cardFromRow, attrsOf, countListings, findListings };
};
