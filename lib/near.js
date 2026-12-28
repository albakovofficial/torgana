'use strict';

// «Рядом» (25.12, владелец выбрал вариант «Круг», карта — по кнопке): объявления по удалённости от человека.
//   walk  — «Можно дойти»: до 2 км, только когда известна точка (геопозиция или станция метро);
//   city  — свой город: с расстоянием, если продавец указал место или метро, иначе — без него;
//   towns — соседние города внутри выбранного круга, ближние первыми.
// Точка объявления — место продавца до 100 м, станция метро или центр города (lib/place.js), поэтому в клиентах пишем «≈».
// Геопозиция приходит в теле запроса, в журналы и базу не попадает: по ней считаем и тут же забываем.
const geo = require('./geo');
const { searchSpec, specSql } = require('./search');
const { CATEGORY_IDS } = require('./constants');
const { fold } = require('./util');

const STOPS = [3, 10, 25, 50, 100];
const WALK = 2;
const BOX = { w: 350, h: 244, rx: 156, ry: 111 }; // круг рисуют сайт и приложение — по одним координатам отсюда

module.exports = function near({ route, db, h, cards }) {
  const { HttpError, readJson, rateLimit } = h;

  // Откуда считаем: геопозиция → станция метро → центр города.
  function origin(b) {
    const lat = Number(b.lat); const lng = Number(b.lng);
    if (b.lat != null && b.lng != null) {
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw new HttpError(400, 'Не получилось определить место');
      const town = geo.nearestTown({ lat, lng });
      if (!town) throw new HttpError(404, 'Рядом нет городов — выберите город сами');
      return { by: 'geo', city: town.name, metro: '', at: { lat, lng } };
    }
    const city = String(b.city || '').trim().slice(0, 60);
    if (!city) throw new HttpError(400, 'Выберите город');
    const st = b.metro ? h.metro.geo(city, String(b.metro)) : null;
    return st ? { by: 'metro', city, metro: String(b.metro), at: st } : { by: 'city', city, metro: '', at: geo.cityCenter(city) };
  }

  // Все объявления в круге: [{ id, group, km, town }] — ближние первыми, при равном расстоянии свежие.
  function collect(o, km, category, uid) {
    const own = fold(o.city);
    const f = specSql(searchSpec({ category: CATEGORY_IDS.has(category) ? category : '' }, CATEGORY_IDS));
    const hidden = h.blocks.hiddenFor(uid);
    const where = ["l.status = 'active'", 'u.is_blocked = 0', ...(hidden.length ? [`l.user_id NOT IN (${hidden.map(Number).join(',')})`] : []), ...f.where].join(' AND ');
    const places = new Map(); // город → { km, at } или null, если он вне круга или неизвестен
    for (const { city } of db.prepare("SELECT DISTINCT city FROM listings WHERE status = 'active'").all()) {
      const at = geo.cityCenter(city); const mine = fold(city) === own;
      const d = at && o.at ? geo.distance(o.at, at) : null;
      if (mine || (d !== null && d <= km)) places.set(city, { at, km: d, mine });
    }
    if (!places.size) return [];
    const names = [...places.keys()];
    const rows = db.prepare(`SELECT l.id, l.city, l.metro, l.district, l.lat, l.lng, l.created_at AS at FROM listings l JOIN users u ON u.id = l.user_id
      WHERE ${where} AND l.city IN (${names.map(() => '?').join(',')})`).all(...f.args, ...names);
    const out = [];
    for (const r of rows) {
      const p = places.get(r.city);
      const pt = h.place.pointOf(r); const st = pt && pt.exact ? pt : null;
      // Свой город без места и метро: центр города — не место товара, расстояние не выдумываем.
      const d = st && o.at ? geo.distance(o.at, st) : p.mine ? null : p.km;
      if (st && o.at && d > km) continue;
      const group = p.mine ? (o.by !== 'city' && d !== null && d <= WALK ? 'walk' : 'city') : 'towns';
      out.push({ id: r.id, group, km: d, town: r.city, date: r.at, point: pt, name: h.place.nameOf(r) });
    }
    const far = (x) => (x.km === null ? Infinity : x.km);
    return out.sort((a, b) => far(a) - far(b) || b.date - a.date || b.id - a.id);
  }

  // Круг: до четырёх городов с объявлениями. Кольца — ступени ползунка, подписи не налезают друг на друга.
  function radar(o, km, towns) {
    const rings = STOPS.filter((s) => s <= km).slice(-4);
    const radius = (d) => {
      let a = 0; let ra = 0;
      for (let i = 0; i < rings.length; i++) {
        const rb = (i + 1) / rings.length;
        if (d <= rings[i]) return ra + (rb - ra) * (d - a) / (rings[i] - a);
        a = rings[i]; ra = rb;
      }
      return 1;
    };
    const cx = BOX.w / 2; const cy = BOX.h / 2;
    const taken = [{ x: cx, y: cy, w: 44, h: 44 }];
    const free = (r) => r.x - r.w / 2 >= 2 && r.x + r.w / 2 <= BOX.w - 2 && r.y - 13 >= 2 && r.y + 13 <= BOX.h - 2
      && taken.every((t) => Math.abs(t.x - r.x) * 2 >= t.w + r.w + 6 || Math.abs(t.y - r.y) * 2 >= t.h + r.h + 6);
    const pts = [];
    for (const t of towns.slice(0, 12)) {
      if (pts.length === 4 || !o.at || !t.at) break;
      const [ux, uy] = geo.heading(o.at, t.at); const r = Math.max(radius(t.km), 0.26);
      const dx = Math.round(cx + ux * r * (BOX.rx - 8)); const dy = Math.round(cy + uy * r * (BOX.ry - 8));
      const w = Math.round(t.name.length * 7.2 + String(t.n).length * 8 + 30);
      const side = Math.min(Math.max(dx, w / 2 + 3), BOX.w - w / 2 - 3);
      const spot = [[side, dy - 22], [side, dy + 22], [dx + w / 2 + 12, dy], [dx - w / 2 - 12, dy]].map(([x, y]) => ({ x: Math.round(x), y, w, h: 26 })).find(free);
      if (!spot || taken.some((q) => Math.abs(q.x - dx) * 2 < q.w + 8 && Math.abs(q.y - dy) * 2 < q.h + 8)) continue;
      taken.push(spot, { x: dx, y: dy, w: 12, h: 12 });
      pts.push({ name: t.name, n: t.n, km: Math.round(t.km), dx, dy, x: spot.x, y: spot.y, w });
    }
    return { ...BOX, rings: rings.map((_, i) => (i + 1) / rings.length), towns: pts };
  }

  function input(b) {
    const km = STOPS.includes(Number(b.km)) ? Number(b.km) : 50;
    return { o: origin(b), km };
  }
  const page = (list, uid, limit, offset = 0) => {
    const part = list.slice(offset, offset + limit);
    if (!part.length) return [];
    const rows = db.prepare(`${cards.CARD_SELECT} WHERE l.id IN (${part.map((x) => Number(x.id)).join(',')})`).all(uid);
    const by = new Map(rows.map((r) => [r.id, r]));
    return part.filter((x) => by.has(x.id)).map((x) => ({ ...cards.cardFromRow(by.get(x.id)), km: x.km === null ? null : Math.round(x.km * 10) / 10 }));
  };

  // { city, metro } или { lat, lng }; km, category; limit — карточек в группе. С group и offset — следующие одной группы.
  route('POST', '/api/near', async (ctx) => {
    rateLimit(`near:${ctx.ip}`, 240, 10 * 60 * 1000);
    const b = await readJson(ctx.req); const uid = ctx.user ? ctx.user.id : 0;
    const { o, km } = input(b);
    const all = collect(o, km, b.category, uid);
    const limit = Math.min(Math.max(parseInt(b.limit, 10) || 4, 1), 48);
    if (b.group) {
      const list = all.filter((x) => x.group === b.group);
      return { items: page(list, uid, limit, Math.max(parseInt(b.offset, 10) || 0, 0)), total: list.length };
    }
    const towns = new Map();
    for (const x of all) if (x.group === 'towns') { const t = towns.get(x.town) || { name: x.town, n: 0, km: geo.distance(o.at, geo.cityCenter(x.town)), at: geo.cityCenter(x.town) }; t.n += 1; towns.set(x.town, t); }
    const list = [...towns.values()].sort((a, c) => c.n - a.n || a.km - c.km);
    return {
      place: { city: o.city, metro: o.metro, by: o.by, known: !!o.at, at: o.at ? { lat: o.at.lat, lng: o.at.lng } : null }, km, stops: STOPS, total: all.length,
      cities: list.length + (all.some((x) => x.group !== 'towns') ? 1 : 0),
      radar: radar(o, km, list),
      groups: ['walk', 'city', 'towns'].map((id) => ({ id, list: all.filter((x) => x.group === id) })).filter((g) => g.list.length)
        .map((g) => ({ id: g.id, total: g.list.length, items: page(g.list, uid, limit) }))
    };
  });

  // Точки для карты: до 500 ближних. Место человека сюда не входит — на карту стороннего сервиса оно не уходит.
  route('POST', '/api/near/map', async (ctx) => {
    rateLimit(`near:${ctx.ip}`, 240, 10 * 60 * 1000);
    const b = await readJson(ctx.req);
    const { o, km } = input(b);
    const all = collect(o, km, b.category, ctx.user ? ctx.user.id : 0).filter((x) => x.point);
    const at = new Map(all.slice(0, 500).map((x) => [x.id, x]));
    if (!at.size) return { items: [], total: 0, shown: 0 };
    const items = page([...at.values()], ctx.user ? ctx.user.id : 0, 500).map((c) => {
      const { point: p, name } = at.get(c.id);
      return { id: c.id, lat: p.lat, lng: p.lng, title: c.title, price: c.sale ? c.sale.price : c.price, priceUnit: c.priceUnit, photo: c.photo, place: name, km: c.km };
    });
    return { items, total: all.length, shown: items.length };
  });

  // Все города — для выбора города на сайте и в приложении (большие первыми).
  route('GET', '/api/cities', () => ({ cities: geo.TOWN_NAMES }));
  // Центр города — откуда открыть карту, когда продавец отмечает место.
  route('GET', '/api/cities/center', (ctx) => ({ at: geo.cityCenter(ctx.query.get('city')) }));
};
