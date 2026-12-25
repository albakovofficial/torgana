'use strict';

// 26.12 (владелец: «раскинь объявления по адресам, а то все в одной точке»): место объявления — улица или район
// и точка на карте, которую ставит продавец. Точку округляем до тысячных градуса (около 100 м): дом по ней не найти,
// точный адрес продавец сообщает в чате. Нет точки — станция метро, нет метро — центр города.
const geo = require('./geo');

const FAR = 80; // км от центра города: дальше — точка явно не в этом городе
const round = (n) => Math.round(n * 1000) / 1000;

module.exports = function place({ metro, HttpError }) {
  // Точка из запроса: undefined — не менять, null — убрать.
  function clean(p, city) {
    if (p === undefined || p === null) return p;
    const at = { lat: round(Number(p.lat)), lng: round(Number(p.lng)) };
    if (typeof p !== 'object' || p.lat === null || p.lng === null || !(Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180)) throw new HttpError(400, 'Отметьте место на карте ещё раз');
    const c = geo.cityCenter(city);
    if (c && geo.distance(c, at) > FAR) throw new HttpError(400, `Точка на карте далеко от города ${city} — проверьте город или место`);
    return at;
  }

  // Ближайшая станция метро до полутора километров — в приложении её не спрашиваем.
  function station(city, at) {
    let best = ''; let min = 1.5;
    for (const s of at ? metro.stations(city) : []) {
      if (s.lat === undefined) continue;
      const d = geo.distance(at, s);
      if (d < min) { min = d; best = s.name; }
    }
    return best;
  }

  // Где объявление на карте. exact — место указал продавец (или это станция), а не просто центр города.
  function pointOf(l) {
    if (l.lat !== null && l.lat !== undefined) return { lat: l.lat, lng: l.lng, exact: true };
    const st = l.metro ? metro.geo(l.city, l.metro) : null;
    if (st) return { ...st, exact: true };
    const c = geo.cityCenter(l.city);
    return c ? { ...c, exact: false } : null;
  }
  const nameOf = (l) => l.district || (l.metro ? `м. ${l.metro}` : l.city);

  return { clean, station, pointOf, nameOf };
};
