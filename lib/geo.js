'use strict';

// Координаты городов — для карты и «Рядом»: объявление без метро стоит в центре своего города.
// Точный адрес не показываем никогда: только станция метро или центр города.
// 1.128.0: все города России (lib/towns.json, источник и лицензия — в самом файле) вместо 59 крупных.
const { towns } = require('./towns.json');

const key = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();
const BY_KEY = new Map(towns.map(([name, lat, lng]) => [key(name), { name, lat, lng }]));
const cityCenter = (city) => { const c = BY_KEY.get(key(city)); return c ? { lat: c.lat, lng: c.lng } : null; };
const TOWN_NAMES = towns.map(([name]) => name);

const RAD = Math.PI / 180;
// Расстояние по прямой, км.
function distance(a, b) {
  const s = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lng - a.lng) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
}
// Направление от a к b: [вправо, вниз] единичным отрезком — для круга «Рядом».
function heading(a, b) {
  const x = (b.lng - a.lng) * Math.cos(a.lat * RAD); const y = a.lat - b.lat; const n = Math.hypot(x, y) || 1;
  return [x / n, y / n];
}
// Ближайший город к точке; дальше 80 км города нет — null.
function nearestTown(p) {
  let best = null; let min = 80;
  for (const t of BY_KEY.values()) {
    if (Math.abs(t.lat - p.lat) > 0.8) continue;
    const d = distance(p, t);
    if (d < min) { min = d; best = t; }
  }
  return best;
}

module.exports = { key, cityCenter, distance, heading, nearestTown, TOWN_NAMES };
