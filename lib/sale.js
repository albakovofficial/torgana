'use strict';
// 1.95.0: скидки магазинов. Продавец с тарифом «Магазин» или «Магазин Про» ставит скидку на своё объявление —
// процент (1–90) и день, до которого она действует (не дальше 90 дней). Покупатели видят цену со скидкой,
// зачёркнутую старую и плашку «−N%». Когда срок вышел или тариф закончился, скидка снимается сама.
//
// В базе: listings.sale_pct, sale_until (конец дня по Москве, мс), sale_price — цена со скидкой; её держит
// в порядке триггер при любой смене цены или процента, по ней сортировка «Дешевле/Дороже» и фильтр цены.
// Снижение цены без скидки зачёркнутой ценой больше не показываем (решение владельца 14.12): только пуш
// «Цена снижена» тем, у кого объявление в избранном (lib/alerts.js).
const DAY = 24 * 3600 * 1000;
const { MSK } = require('./util');
const MAX_DAYS = 90;

const salePrice = (price, pct) => Math.round(price * (100 - pct) / 100);

// Скидка, которую видят покупатели, или null. planUntil — до какого времени у продавца тариф.
function saleOf(r, plan, planUntil, t = Date.now()) {
  if (!r || !(r.sale_pct > 0) || !(r.sale_until > t) || r.price === null || r.price === undefined) return null;
  if (!plan || !(planUntil > t)) return null;
  return { pct: r.sale_pct, until: r.sale_until, price: salePrice(r.price, r.sale_pct) };
}

// Варианты на странице объявления: цены размеров — со скидкой, прежняя — в was.
function saleVariants(v, sale) {
  if (!v || !sale) return v;
  const cut = (p) => (p === null || p === undefined ? p : salePrice(p, sale.pct));
  return {
    ...v,
    base: cut(v.base),
    priceFrom: cut(v.priceFrom),
    items: v.items.map((it) => ({ ...it, sizes: it.sizes.map((s) => ({ ...s, was: s.price, price: cut(s.price) })) }))
  };
}

// «2026-12-31» → конец этого дня по Москве.
function untilOf(day, t = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!m) return null;
  const end = Date.UTC(+m[1], +m[2] - 1, +m[3], 23, 59, 59) - MSK;
  if (Number.isNaN(end) || end <= t || end > t + (MAX_DAYS + 1) * DAY) return null;
  return end;
}

function sale({ route, db, h }) {
  const { HttpError, readJson, requireUser, rateLimit, now, loadListing } = h;

  db.exec(`
    CREATE TRIGGER IF NOT EXISTS listings_sale_price AFTER UPDATE OF price, sale_pct ON listings BEGIN
      UPDATE listings SET sale_price = CASE WHEN NEW.sale_pct > 0 AND NEW.price IS NOT NULL
        THEN CAST(ROUND(NEW.price * (100 - NEW.sale_pct) / 100.0) AS INTEGER) ELSE NULL END WHERE id = NEW.id;
    END;`);

  const planOn = (u) => !!(u && u.plan && u.plan_until > now());

  function sweep() {
    const t = now();
    db.prepare(`UPDATE listings SET sale_pct = NULL, sale_until = NULL WHERE sale_pct IS NOT NULL
      AND (sale_until <= ? OR user_id IN (SELECT id FROM users WHERE plan = '' OR plan IS NULL OR plan_until <= ?))`).run(t, t);
  }
  sweep();
  setInterval(() => { try { sweep(); } catch { /* база занята — в следующий раз */ } }, 10 * 60 * 1000).unref();

  function own(ctx) {
    const u = requireUser(ctx);
    const l = loadListing(parseInt(ctx.params.id, 10));
    if (!l || l.user_id !== u.id) throw new HttpError(404, 'Объявление не найдено');
    return { u, l };
  }

  route('PUT', '/api/listings/:id/sale', async (ctx) => {
    const { u, l } = own(ctx);
    rateLimit(`sale:${u.id}`, 120, 60 * 60 * 1000);
    if (!planOn(u)) throw new HttpError(403, 'Скидки — в тарифах «Магазин» и «Магазин Про»');
    if (l.price === null || l.price === undefined) throw new HttpError(400, 'Укажите цену — у договорной цены скидки не бывает');
    if (!['active', 'scheduled', 'archived', 'pending'].includes(l.status)) throw new HttpError(400, 'На это объявление скидку поставить нельзя');
    const b = await readJson(ctx.req);
    const pct = Number(b.pct);
    if (!Number.isInteger(pct) || pct < 1 || pct > 90) throw new HttpError(400, 'Скидка — от 1 до 90%');
    const until = untilOf(b.until, now());
    if (!until) throw new HttpError(400, `Выберите день не позже чем через ${MAX_DAYS} дней`);
    const was = l.sale_pct > 0 && l.sale_until > now() ? l.sale_pct : 0;
    db.prepare('UPDATE listings SET sale_pct = ?, sale_until = ? WHERE id = ?').run(pct, until, l.id);
    h.logEvent(l.id, u.id, 'sale', { pct, until });
    // Больше скидка — пуш «Цена снижена» тем, у кого объявление в избранном (как при снижении цены).
    if (pct > was && l.status === 'active') h.alerts.priceDropped(l.id, salePrice(l.price, was), salePrice(l.price, pct));
    return { ok: true, sale: { pct, until, price: salePrice(l.price, pct) } };
  });

  route('DELETE', '/api/listings/:id/sale', (ctx) => {
    const { u, l } = own(ctx);
    db.prepare('UPDATE listings SET sale_pct = NULL, sale_until = NULL WHERE id = ?').run(l.id);
    h.logEvent(l.id, u.id, 'sale', { pct: 0 });
    return { ok: true, sale: null };
  });

  return { sweep };
}

module.exports = Object.assign(sale, { saleOf, salePrice, saleVariants, untilOf, MAX_DAYS });
