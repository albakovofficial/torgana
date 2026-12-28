'use strict';

// 27.12 (владелец, живой макет «Достижения и коллекция»): награды за дела на Торгане и оформление профиля и чата —
// аватарка, рамка, обложка, имя, эффект сделки, фон чата, иконка приложения, цвет сообщений и стикеры.
// Награды и оформление только украшают: на выдачу, оценку и значки доверия не влияют.
//
// Чем получают вещь (ITEMS): 'free' — у всех; { a: 'start' } — за награду; 'pay' — платная (продажи пока нет);
// 'ny' — новогодний набор; 'ny-free' — за объявление, опубликованное в новогодние дни.
// Модераторам открыта вся коллекция — чтобы проверять.
const DAY = 24 * 3600 * 1000;
const ITEMS = {
  ava: { cat: { a: 'start' }, dog: { a: 'ribbon' }, owl: { a: 'spark' }, parrot: 'pay', robot: 'pay', fox: 'pay', panda: 'pay', deer: 'ny' },
  frame: { dragon: 'pay', fire: 'pay', city: 'pay', aurora: 'pay', gold: 'pay', galaxy: 'pay', sakura: 'pay', ocean: 'pay', garland: 'ny-free',
    start: { a: 'start' }, ribbon: { a: 'ribbon' }, compass: { a: 'compass' }, stars: { a: 'stars' }, spark: { a: 'spark' }, leaves: { a: 'leaves' }, hearts: { a: 'hearts' }, laurel: { a: 'laurel' }, crown: { a: 'crown' } },
  cover: { mount: { a: 'mount' }, space: { a: 'space' }, snow: 'pay', ship: 'pay', city: 'pay', orbit: 'pay', camp: 'pay', balloons: 'pay', square: 'ny' },
  name: { gold: 'pay', rainbow: 'pay', aurora: 'pay', lava: 'pay', ice: 'pay' },
  st: { tag: 'free', cat: 'pay', ny: 'ny' },
  fx: { confetti: 'free', salute: 'pay', petals: 'pay', coins: 'pay', hearts: 'pay', blizzard: 'ny' },
  wall: { clouds: { a: 'mount' }, doodle: { a: 'sunset' }, stars: { a: 'stars' }, leaves: { a: 'leaves' }, frost: 'ny-free' },
  icon: { cobalt: { a: 'compass' }, night: { a: 'laurel' }, gold: { a: 'crown' }, sunset: { a: 'hearts' }, winter: 'ny-free' },
  msg: { sunset: { a: 'sunset' } }
};
const WORN = ['ava', 'frame', 'cover', 'name', 'fx', 'wall', 'msg']; // иконка приложения живёт в самом телефоне
const SEEN = ['ava', 'frame', 'cover', 'name']; // это видят другие люди
// Стикеры: набор и подпись. Подпись — текст сообщения: её видят сайт и старые версии приложения.
const STICKERS = {
  tag: { hi: 'Привет!', haggle: 'Торг уместен?', take: 'Забираю!', go: 'Уже еду', thx: 'Спасибо!', deal: 'Договорились', still: 'Ещё продаётся?', think: 'Я подумаю' },
  cat: { c_take: 'Мур, беру!', c_beg: 'Скиньте чуть-чуть', c_fly: 'Лечу за покупкой', c_sleep: 'Отвечу утром', c_love: 'Хочу-хочу!', c_deal: 'По лапам!' },
  ny: { n_year: 'С Новым годом!', n_gift: 'Нашёл подарок!', n_tree: 'Ёлка уже дома', n_go: 'Мчусь к вам!', n_tea: 'Греюсь и жду', n_snow: 'Скидка слепилась' }
};
const AWARDS = [['start', 1], ['ribbon', 1], ['mount', 5], ['compass', 3], ['stars', 5], ['spark', 10], ['leaves', 5], ['hearts', 3], ['sunset', 3], ['laurel', 10], ['space', 12], ['crown', 50]];
// Новогодняя коллекция: 27 декабря — 14 января включительно, по Москве.
const SEASON = (process.env.STYLE_SEASON || '1798318800000,1799960400000').split(',').map(Number);

module.exports = function style({ route, db, h }) {
  const { HttpError, readJson, rateLimit, requireUser, now } = h;
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_style (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      ${WORN.map((k) => `${k} TEXT NOT NULL DEFAULT ''`).join(', ')}, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_awards (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL, at INTEGER NOT NULL, seen_at INTEGER,
      PRIMARY KEY (user_id, id)
    );
    CREATE TABLE IF NOT EXISTS user_items (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, item TEXT NOT NULL, via TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL,
      PRIMARY KEY (user_id, item)
    );
  `);
  if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'sticker')) db.exec("ALTER TABLE messages ADD COLUMN sticker TEXT NOT NULL DEFAULT ''");

  // ---------- награды ----------
  const LIVE = "('active', 'sold', 'archived')"; // объявление прошло проверку и было опубликовано
  const n = (sql, ...a) => db.prepare(sql).get(...a).n || 0;
  const SOLD = 'FROM deals d JOIN listings l ON l.id = d.listing_id WHERE d.seller_id = ? AND d.counted = 1 AND d.confirmed_at IS NOT NULL';
  const COUNT = {
    start: (u) => n(`SELECT COUNT(*) AS n FROM listings WHERE user_id = ? AND status IN ${LIVE}`, u),
    ribbon: (u) => n('SELECT COUNT(*) AS n FROM deals WHERE (seller_id = ? OR buyer_id = ?) AND counted = 1 AND confirmed_at IS NOT NULL', u, u),
    mount: (u) => n(`SELECT COUNT(*) AS n FROM (SELECT l.id FROM listings l JOIN uploads p ON p.listing_id = l.id WHERE l.user_id = ? AND l.status IN ${LIVE} GROUP BY l.id HAVING COUNT(*) >= 5)`, u),
    compass: (u) => n(`SELECT COUNT(*) AS n FROM listings WHERE user_id = ? AND lat IS NOT NULL AND status IN ${LIVE}`, u),
    stars: (u) => n("SELECT COUNT(*) AS n FROM reviews r JOIN deals d ON d.id = r.deal_id WHERE r.seller_id = ? AND r.stars = 5 AND r.status = 'ok' AND d.counted = 1", u),
    // Первый ответ продавца (не автоответ) в течение 10 минут после первого сообщения покупателя.
    spark: (u) => n(`SELECT COUNT(*) AS n FROM (SELECT (SELECT MIN(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id = c.buyer_id) AS asked,
      (SELECT MIN(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id = c.seller_id AND m.auto = 0 AND m.kind != 'help') AS answered
      FROM conversations c WHERE c.seller_id = ?) WHERE answered >= asked AND answered - asked <= 600000`, u),
    leaves: (u) => n(`SELECT COUNT(*) AS n ${SOLD} AND l.condition = 'used'`, u),
    hearts: (u) => n(`SELECT COUNT(*) AS n ${SOLD} AND l.price = 0`, u),
    sunset: (u) => n("SELECT COUNT(*) AS n FROM reviews WHERE author_id = ? AND status = 'ok'", u),
    laurel: (u) => n(`SELECT COUNT(*) AS n ${SOLD}`, u),
    space: (u) => { const t = n(`SELECT MIN(created_at) AS n FROM listings WHERE user_id = ? AND status IN ${LIVE}`, u); return t ? Math.floor((now() - t) / (365 * DAY / 12)) : 0; }
  };
  COUNT.crown = COUNT.laurel;
  // Полученная награда остаётся навсегда, даже если сделку потом сняли.
  function awards(uid) {
    const have = new Map(db.prepare('SELECT id, at, seen_at FROM user_awards WHERE user_id = ?').all(uid).map((r) => [r.id, r]));
    return AWARDS.map(([id, of]) => {
      if (have.has(id)) return { id, n: of, of, at: have.get(id).at, seen: !!have.get(id).seen_at };
      const got = Math.min(of, COUNT[id](uid));
      if (got < of) return { id, n: got, of, at: null, seen: true };
      const at = now();
      db.prepare('INSERT OR IGNORE INTO user_awards (user_id, id, at) VALUES (?, ?, ?)').run(uid, id, at);
      return { id, n: of, of, at, seen: false };
    });
  }
  const inSeason = (uid) => n(`SELECT COUNT(*) AS n FROM listings WHERE user_id = ? AND status IN ${LIVE} AND created_at BETWEEN ? AND ?`, uid, SEASON[0], SEASON[1]) > 0;

  // ---------- что есть у человека ----------
  function owned(u, list = awards(u.id)) {
    const got = new Set(list.filter((a) => a.at).map((a) => a.id));
    const bought = new Set(db.prepare('SELECT item FROM user_items WHERE user_id = ?').all(u.id).map((r) => r.item));
    const ny = inSeason(u.id);
    const has = (kind, id, how) => u.is_admin || how === 'free' || bought.has(`${kind}:${id}`) || (how === 'ny-free' && ny) || (!!how.a && got.has(how.a));
    return Object.entries(ITEMS).flatMap(([kind, all]) => Object.entries(all).filter(([id, how]) => has(kind, id, how)).map(([id]) => `${kind}:${id}`));
  }
  const row = (uid) => db.prepare('SELECT s.* FROM user_style s JOIN users u ON u.id = s.user_id WHERE s.user_id = ? AND u.deleted_at IS NULL').get(uid);
  const pick = (r, keys) => Object.fromEntries(keys.map((k) => [k, (r && r[k]) || '']));
  // Для других людей: что надето; null — ничего (так в ответах меньше данных).
  function of(uid) { const r = row(uid); return r && SEEN.some((k) => r[k]) ? pick(r, SEEN) : null; }
  function shelf(uid) { return { got: awards(uid).filter((a) => a.at).sort((a, b) => a.at - b.at).map((a) => a.id), of: AWARDS.length }; }
  // Эффект сделки видят оба: выбранный продавцом, а если у него обычный — покупателем.
  function dealFx(c) { return pick(row(c.seller_id), ['fx']).fx || pick(row(c.buyer_id), ['fx']).fx || 'confetti'; }

  function mine(u) {
    const list = awards(u.id);
    const shop = h.business ? h.business.shopOf(u) : null; // своя картинка магазина — первой плиткой в «Обложке профиля»
    return { picture: shop && shop.cover ? shop.cover : undefined, worn: pick(row(u.id), WORN), own: owned(u, list), awards: list.map(({ seen, ...a }) => a), fresh: list.filter((a) => a.at && !a.seen).map((a) => a.id), season: { until: SEASON[1], open: now() >= SEASON[0] && now() < SEASON[1] } };
  }

  route('GET', '/api/my/style', (ctx) => mine(requireUser(ctx)));
  route('POST', '/api/my/style', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`style:${u.id}`, 120, 3600 * 1000);
    const body = await readJson(ctx.req);
    const next = Object.fromEntries(WORN.filter((k) => body[k] !== undefined).map((k) => [k, String(body[k] || '')]));
    if (!Object.keys(next).length) throw new HttpError(400, 'Нечего менять');
    const have = new Set(owned(u));
    for (const [k, v] of Object.entries(next)) if (v && !have.has(`${k}:${v}`)) throw new HttpError(403, 'Этого пока нет в вашей коллекции');
    const all = { ...pick(row(u.id), WORN), ...next };
    db.prepare(`INSERT INTO user_style (user_id, ${WORN.join(', ')}, updated_at) VALUES (?, ${WORN.map(() => '?').join(', ')}, ?)
      ON CONFLICT (user_id) DO UPDATE SET ${WORN.map((k) => `${k} = excluded.${k}`).join(', ')}, updated_at = excluded.updated_at`).run(u.id, ...WORN.map((k) => all[k]), now());
    return mine(u);
  });
  // Поздравление показано — больше не повторять.
  route('POST', '/api/my/style/seen', (ctx) => {
    const u = requireUser(ctx);
    db.prepare('UPDATE user_awards SET seen_at = ? WHERE user_id = ? AND seen_at IS NULL').run(now(), u.id);
    return { ok: true };
  });

  // Стикер из запроса: id и подпись; чужой набор — отказ.
  function sticker(u, id) {
    if (!id) return null;
    const set = Object.keys(STICKERS).find((s) => STICKERS[s][id]);
    if (!set) throw new HttpError(400, 'Такого стикера нет');
    if (!owned(u).includes(`st:${set}`)) throw new HttpError(403, 'Этого набора пока нет в вашей коллекции');
    return { id, text: STICKERS[set][id] };
  }
  // 28.12 (владелец): у магазина может быть и своя картинка, и живая обложка — видна выбранная последней. Поставил новую
  // картинку — живая снимается; выбрал живую — она надета, а картинка остаётся первой плиткой «Своя картинка» (cover: '').
  const ownCover = (uid) => db.prepare("UPDATE user_style SET cover = '' WHERE user_id = ?").run(uid);
  const give = (uid, item, via) => db.prepare('INSERT OR IGNORE INTO user_items (user_id, item, via, at) VALUES (?, ?, ?, ?)').run(uid, item, via, now());

  return { of, shelf, dealFx, sticker, give, ownCover };
};
