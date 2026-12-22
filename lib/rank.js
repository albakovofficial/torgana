'use strict';
// 1.80.0: порядок «Рекомендуемые» (холст «Торгана — сортировка и продвижение», решение владельца 13 декабря).
// Одинаков для сайта, мобильной версии и приложения — порядок отдаёт сервер (GET /api/listings, sort '' или 'rec').
//
// Баллы объявления (до 100):
// - свежесть — до 50: только что опубликованное 50, через 3 дня 25, к концу 30 дней почти 0 (created_at — время
//   первой публикации, 1.79.1; правка не поднимает);
// - совпадение с запросом — до 25: доля слов запроса в названии; слово нашлось только в описании — 8;
// - качество — до 10: фото (3 и больше — 4, хотя бы одно — 2), описание от 40 знаков — 3, характеристики — 3;
// - продавец — до 10: оценка по отзывам (от 4 и выше, с трёх отзывов) до +6, проверенный ИП или компания +3, фото профиля +1;
// - «Хорошая цена» — 5.
// Не больше двух объявлений одного продавца подряд. Продвижение в ленте (XL, рамка, метки) — на местах 3, 9, 15… (каждое
// 6-е), по очереди: порядок продвигаемых меняется каждые 10 минут; одному продавцу — одно такое место на 12 объявлений.
// Продвигаемые, которым не хватило мест, стоят по своим баллам. «Сначала новые», «Дешевле», «Дороже» продвижение не меняет.

const DAY = 24 * 3600 * 1000;
const HALF = 3 * DAY;
const CAP = 2000;           // столько самых новых подходящих ранжируем; дальше — по времени публикации
const EVERY = 6;            // каждое 6-е место —
const SLOT = 2;             // начиная с 3-го (индекс 2)
const BLOCK = 12;           // одному продавцу — одно платное место на 12 объявлений
const ROTATE = 10 * 60 * 1000;

function score(r, words, t) {
  const fresh = 50 * Math.pow(0.5, Math.max(0, t - r.created_at) / HALF);
  let rel = 0;
  if (words.length) {
    const title = String(r.title || '').toLowerCase();
    const hits = words.filter((w) => title.includes(w)).length;
    rel = hits ? 25 * (hits / words.length) : 8;
  }
  let attrs = 0;
  try { attrs = Object.keys(JSON.parse(r.attrs || '{}') || {}).length; } catch { /* пусто */ }
  const quality = (r.photos >= 3 ? 4 : r.photos ? 2 : 0) + (r.dlen >= 40 ? 3 : 0) + (attrs >= 2 ? 3 : attrs ? 1 : 0);
  const seller = Math.min(10, (r.rv_n >= 3 ? Math.max(0, Math.round((r.rv_sum / r.rv_n - 3.5) * 4)) : 0) + // 21.12: оценка по отзывам вместо уровня
     (r.biz_status === 'verified' ? 3 : 0) + (r.avatar ? 1 : 0));
  return fresh + rel + quality + seller + (r.good_price ? 5 : 0);
}

// Не больше двух подряд от одного продавца: лишнее ждёт, пока между ними не встанет чужое.
function spread(list) {
  const out = []; const wait = [];
  const ok = (r) => !(out.length >= 2 && out[out.length - 1].user_id === r.user_id && out[out.length - 2].user_id === r.user_id);
  for (const r of list) {
    for (let i = 0; i < wait.length; i++) if (ok(wait[i])) { out.push(wait.splice(i, 1)[0]); i = -1; }
    if (ok(r)) out.push(r); else wait.push(r);
  }
  return out.concat(wait);
}

// Порядок продвигаемых меняется каждые 10 минут — показы по очереди, страницы внутри окна не перемешиваются.
const turn = (id, t) => { let x = (id * 2654435761 + Math.floor(t / ROTATE)) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822507) >>> 0; return x ^ (x >>> 13); };

module.exports = function rank(db) {
  /** Порядок id «Рекомендуемых»: where/args — условия выдачи (l — listings, u — users), words — слова запроса. */
  function order({ where, args, words, t = Date.now() }) {
    const rows = db.prepare(`SELECT l.id, l.user_id, l.created_at, l.title, length(l.description) AS dlen, l.attrs, l.good_price,
        (SELECT COUNT(*) FROM uploads p WHERE p.listing_id = l.id) AS photos, u.rv_n, u.rv_sum, u.biz_status, u.avatar,
        EXISTS(SELECT 1 FROM boosts b WHERE b.listing_id = l.id AND b.status = 'active' AND (b.xl = 1 OR b.frame = 1 OR b.tags != '[]')) AS promo
      FROM listings l JOIN users u ON u.id = l.user_id WHERE ${where} ORDER BY l.created_at DESC, l.id DESC LIMIT ${CAP}`).all(...args);
    for (const r of rows) r.s = score(r, words, t);
    const promos = rows.filter((r) => r.promo).sort((a, b) => turn(a.id, t) - turn(b.id, t));
    const placed = new Set();
    const slots = new Map(); // место → объявление
    const used = new Map(); // блок из 12 → продавцы с платным местом
    let p = 0;
    for (let i = SLOT; i < rows.length && p < promos.length; i += EVERY) {
      const block = Math.floor(i / BLOCK);
      if (!used.has(block)) used.set(block, new Set());
      const k = promos.slice(p).findIndex((r) => !used.get(block).has(r.user_id));
      if (k < 0) continue;
      const r = promos.splice(p + k, 1)[0];
      used.get(block).add(r.user_id);
      slots.set(i, r); placed.add(r.id);
    }
    const organic = spread(rows.filter((r) => !placed.has(r.id)).sort((a, b) => b.s - a.s || b.created_at - a.created_at));
    const out = [];
    for (let i = 0, o = 0; o < organic.length || slots.size; i++) {
      if (slots.has(i)) { out.push(slots.get(i).id); slots.delete(i); } else if (o < organic.length) out.push(organic[o++].id);
      else { for (const r of slots.values()) out.push(r.id); break; }
    }
    return { ids: out, capped: rows.length === CAP };
  }
  return { order, CAP };
};
