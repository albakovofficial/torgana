'use strict';
// 1.108.0: метка «Цена снижена» в карточке (холст 17.12, утверждено). Правила против накрутки:
// снижение от MIN_PCT %, прежняя цена была на сайте хотя бы MIN_AGE, метка живёт SHOW, подняли цену — метку снимаем,
// и снова получить её можно только через BAN. Зачёркнутой цены нет — она только у скидок «Магазин Про» (lib/sale.js).
const DAY = 24 * 3600 * 1000;
const RULES = { MIN_PCT: 5, MIN_AGE: 3 * DAY, SHOW: 7 * DAY, BAN: 30 * DAY };

/** Цена опубликована заново: решаем, ставить ли метку. Вызывается до обновления published_price. */
function onPublished(db, l, t) {
  const old = l.published_price; const price = l.price;
  if (old === null || old === undefined || price === null || price === old) return;
  if (price > old) {
    db.prepare('UPDATE listings SET price_was = NULL, price_drop_at = NULL, drop_ban_until = ?, published_price_at = ? WHERE id = ?').run(t + RULES.BAN, t, l.id);
    return;
  }
  const enough = (old - price) / old * 100 >= RULES.MIN_PCT;
  const aged = !l.published_price_at || t - l.published_price_at >= RULES.MIN_AGE; // старые объявления — без даты, считаем давними
  const banned = l.drop_ban_until && l.drop_ban_until > t;
  if (enough && aged && !banned) {
    // повторное снижение в течение показа — считаем от самой первой цены, срок метки не продлеваем
    const live = l.price_drop_at && t - l.price_drop_at < RULES.SHOW && l.price_was > price;
    db.prepare('UPDATE listings SET price_was = ?, price_drop_at = ?, published_price_at = ? WHERE id = ?').run(live ? l.price_was : old, live ? l.price_drop_at : t, t, l.id);
  } else {
    db.prepare('UPDATE listings SET published_price_at = ? WHERE id = ?').run(t, l.id);
  }
}

/** Насколько снижена цена (₽) для карточки или null. Скидка магазина важнее — с ней метки нет. */
function dropOf(r, t, sale) {
  if (sale || r.status !== 'active' || !r.price_drop_at || !r.price_was || r.price === null) return null;
  if (t - r.price_drop_at >= RULES.SHOW || r.price >= r.price_was) return null;
  return r.price_was - r.price;
}

module.exports = { RULES, onPublished, dropOf };
