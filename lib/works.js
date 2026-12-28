'use strict';
// Портфолио «Работы» (1.147.0, владелец 28.12: «типа портфолио, чтоб было для людей несколько… для услуг»; макет, вид «Лента»).
// Есть у каждого, кто подавал услугу. Работа — фото, что сделали, срок, стоимость и по желанию «До и после»; показываем её в профиле
// и в объявлениях того же вида услуг. Каждую смотрит модератор: до проверки её видит только автор.
// Тарифы: без тарифа 10 работ по 5 фото, «Магазин» — 30 по 10, разделы и просмотры, «Магазин Про» — 100, видео, 3 закреплённых и путь
// до сделки. Тариф кончился — лишние работы прячем, но не удаляем. Проверка и «Заказ на Торгане» от тарифа не зависят.
// «Заказ на Торгане» — работа из подтверждённой сделки и только с согласия клиента; рядом его опубликованный отзыв.
// У медицинских услуг «До и после» нет: реклама не должна ссылаться на случаи излечения и улучшения здоровья (ст. 24 закона о рекламе).
const { REASON_MAX } = require('./constants');
const { checkProhibited } = require('./prohibited');
const { docRuleOf } = require('./doc-rules');
const { distance } = require('./checks');
const DAY = 24 * 3600 * 1000;
const PLANS = { '': { works: 10, photos: 5 }, shop: { works: 30, photos: 10, sections: true, stats: true }, pro: { works: 100, photos: 10, sections: true, stats: true, video: true, pins: 3, path: true } };
const MONTH = /^20\d\d-(0[1-9]|1[0-2])$/;

module.exports = function works({ route, db, h }) {
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now, photoUrl, taxonomy } = h;
  db.exec(`CREATE TABLE IF NOT EXISTS works (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', sub TEXT NOT NULL, service TEXT NOT NULL DEFAULT '',
      days TEXT NOT NULL DEFAULT '', price INTEGER, done TEXT NOT NULL DEFAULT '', ba INTEGER NOT NULL DEFAULT 0, video TEXT NOT NULL DEFAULT '',
      deal_id INTEGER, deal_ok INTEGER, status TEXT NOT NULL DEFAULT 'pending', note TEXT NOT NULL DEFAULT '', checks TEXT NOT NULL DEFAULT '',
      pos INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, decided_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_works_user ON works(user_id, status, pos);
    CREATE TABLE IF NOT EXISTS work_photos (work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE, file TEXT NOT NULL, pos INTEGER NOT NULL, PRIMARY KEY (work_id, pos));
    CREATE INDEX IF NOT EXISTS idx_work_photos_file ON work_photos(file);
    CREATE TABLE IF NOT EXISTS work_days (work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE, day INTEGER NOT NULL, views INTEGER NOT NULL DEFAULT 0, asks INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (work_id, day));
    CREATE TABLE IF NOT EXISTS work_no (deal_id INTEGER PRIMARY KEY); -- клиент не разрешил показывать заказ: больше не спрашиваем
    CREATE TABLE IF NOT EXISTS work_reports (work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (work_id, user_id));`);
  if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'work_id')) db.exec('ALTER TABLE messages ADD COLUMN work_id INTEGER');

  const userOf = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const planOf = (u) => (h.business.isOfficial(u) ? 'pro' : (h.business.planOf(u) || {}).id || '');
  const limitsOf = (u) => PLANS[planOf(u)];
  const rowOf = (id) => db.prepare('SELECT * FROM works WHERE id = ?').get(parseInt(id, 10) || 0);
  const photosOf = (id) => db.prepare('SELECT p.file, u.thumb FROM work_photos p LEFT JOIN uploads u ON u.file = p.file WHERE p.work_id = ? ORDER BY p.pos').all(id);
  const subName = (id) => (taxonomy.SUB[id] || {}).name || '';
  const kindName = (w) => w.service || subName(w.sub);

  // Чем человек занимается — из его объявлений об услугах: [{ sub, service, label }]. Пусто — портфолио не предлагаем.
  function kindsOf(uid) {
    const out = new Map();
    for (const l of db.prepare("SELECT subcategory, attrs FROM listings WHERE user_id = ? AND category = 'services' AND status != 'deleted' ORDER BY (status = 'active') DESC, id DESC LIMIT 200").all(uid)) {
      let s = ''; try { s = String(JSON.parse(l.attrs || '{}').service || ''); } catch { /* старое объявление */ }
      if (l.subcategory && !out.has(`${l.subcategory}|${s}`)) out.set(`${l.subcategory}|${s}`, { sub: l.subcategory, service: s, label: s && s !== 'Другое' ? s : subName(l.subcategory) });
    }
    return [...out.values()];
  }

  // ---------- покупателю ----------
  /** Видимые работы в порядке показа: закреплённые, затем порядок автора; сверх тарифа — прячем. */
  function shown(u) {
    const lim = limitsOf(u);
    return db.prepare("SELECT * FROM works WHERE user_id = ? AND status = 'active' ORDER BY pinned DESC, pos, id DESC").all(u.id)
      .sort((a, b) => (lim.pins ? b.pinned - a.pinned : 0) || a.pos - b.pos || b.id - a.id).slice(0, lim.works);
  }
  const dealOk = (w) => !!(w.deal_id && w.deal_ok === 1);
  const card = (w, pins) => {
    const p = photosOf(w.id);
    return { id: w.id, title: w.title, kind: kindName(w), photo: photoUrl((p[w.ba && p[1] ? 1 : 0] || {}).file), ...(w.ba && p[1] ? { before: photoUrl(p[0].file) } : {}), photos: p.length, ba: !!(w.ba && p[1]), deal: dealOk(w), video: !!w.video, pinned: !!(pins && w.pinned), days: w.days, price: w.price };
  };
  /** Полка профиля: первые десять, разделы — у магазинов. Нет работ — null. */
  function ofUser(u) {
    const list = shown(u); if (!list.length) return null;
    const lim = limitsOf(u); const kinds = [...new Set(list.map(kindName))];
    return { total: list.length, items: list.slice(0, 10).map((w) => card(w, lim.pins)), sections: lim.sections && kinds.length > 1 ? kinds.map((label) => ({ label, n: list.filter((w) => kindName(w) === label).length })) : [] };
  }
  /** Примеры в объявлении: тот же вид услуги, затем тот же раздел. */
  function forListing(u, l) {
    if (l.category !== 'services') return null;
    let service = ''; try { service = String(JSON.parse(l.attrs || '{}').service || ''); } catch { /* нет */ }
    const all = shown(u); const near = all.filter((w) => w.sub === l.subcategory).sort((a, b) => (b.service === service) - (a.service === service));
    const same = service && near.some((w) => w.service === service) ? near.filter((w) => w.service === service) : near;
    return same.length ? { total: all.length, count: same.length, items: same.slice(0, 10).map((w) => card(w, false)) } : null;
  }
  /** Карточка услуги в ленте и поиске: две работы того же вида рядом с обложкой и сколько их всего. */
  function forCard(uid, sub, attrs, listingId) {
    if (!db.prepare("SELECT 1 FROM works WHERE user_id = ? AND sub = ? AND status = 'active' LIMIT 1").get(uid, sub)) return null;
    const near = shown(userOf(uid)).filter((w) => w.sub === sub); const same = near.filter((w) => w.service === (attrs.service || '')); const list = same.length ? same : near;
    if (!list.length) return null;
    // Та же картинка, что на обложке объявления, под обложкой не повторяется: мастер мог взять её из работ.
    const top = (db.prepare('SELECT hash FROM uploads WHERE listing_id = ? ORDER BY position LIMIT 1').get(listingId) || {}).hash;
    const pics = list.map((w) => { const p = photosOf(w.id); return p[w.ba && p[1] ? 1 : 0] || {}; }).filter((x) => { const at = top && x.file && (db.prepare('SELECT hash FROM uploads WHERE file = ?').get(x.file) || {}).hash; return !(at && distance(at, top) <= 5); });
    return pics.length ? { n: list.length, photos: pics.slice(0, 2).map((x) => photoUrl(x.thumb || x.file)) } : null;
  }
  function reviewOf(w) {
    if (!dealOk(w)) return null;
    const d = db.prepare('SELECT d.*, u.name FROM deals d JOIN users u ON u.id = d.buyer_id WHERE d.id = ?').get(w.deal_id); if (!d) return null;
    const r = db.prepare("SELECT stars, text FROM reviews WHERE deal_id = ? AND status = 'ok'").get(d.id);
    return { name: d.name.split(' ')[0], stars: r ? r.stars : null, text: r ? r.text : '' };
  }
  const full = (w) => ({ ...card(w, false), text: w.text, sub: w.sub, service: w.service, done: w.done, photos: photosOf(w.id).map((p) => photoUrl(p.file)), video: w.video ? h.video.url(w.video) : '', review: reviewOf(w) });
  const bump = (id, col) => db.prepare(`INSERT INTO work_days (work_id, day, ${col}) VALUES (?, ?, 1) ON CONFLICT(work_id, day) DO UPDATE SET ${col} = ${col} + 1`).run(id, Math.floor(now() / DAY));
  const seen = new Map(); // просмотр — раз в день с одного человека или адреса
  function view(ctx, w) {
    const k = `${w.id}:${ctx.user ? ctx.user.id : ctx.ip}:${Math.floor(now() / DAY)}`;
    if (seen.has(k)) return; if (seen.size > 20000) seen.clear(); seen.set(k, 1); bump(w.id, 'views');
  }
  /** Работа, если этому человеку её можно видеть: автор, модератор, клиент из сделки или все — когда она показана. */
  function readable(ctx) {
    const w = rowOf(ctx.params.id); const u = w && userOf(w.user_id);
    if (!w || !u || u.is_blocked || u.deactivated_at || u.deleted_at) throw new HttpError(404, 'Работа не найдена');
    const me = ctx.user; const own = me && me.id === u.id; const pub = w.status === 'active' && shown(u).some((x) => x.id === w.id);
    if (!pub && !own && !(me && me.is_admin)) throw new HttpError(404, 'Работа не найдена');
    return { w, u, own: !!own, pub };
  }
  const askOf = (w, me) => (me && w.status === 'active' && w.deal_id && w.deal_ok === null && db.prepare('SELECT 1 FROM deals WHERE id = ? AND buyer_id = ?').get(w.deal_id, me.id) ? true : undefined);
  /** Куда писать: объявление мастера того же вида, иначе любая его услуга. */
  const target = (w) => db.prepare("SELECT id FROM listings WHERE user_id = ? AND status = 'active' AND category = 'services' ORDER BY (subcategory = ?) DESC, (instr(attrs, ?) > 0) DESC, id DESC LIMIT 1").get(w.user_id, w.sub, w.service || '—');

  route('GET', '/api/users/:id/works', (ctx) => {
    const u = userOf(parseInt(ctx.params.id, 10)); if (!u || u.is_blocked || u.deactivated_at || u.deleted_at) throw new HttpError(404, 'Пользователь не найден');
    const lim = limitsOf(u); return { name: u.name, items: shown(u).map((w) => card(w, lim.pins)) };
  });
  route('GET', '/api/works/:id', (ctx) => {
    const { w, u, own, pub } = readable(ctx);
    if (pub && !own) view(ctx, w);
    return { work: { ...full(w), own, status: own || (ctx.user && ctx.user.is_admin) ? w.status : 'active', note: own ? w.note : '', askMe: askOf(w, ctx.user) },
      seller: { id: u.id, name: u.name, avatar: photoUrl(u.avatar), status: h.sellerStatus.publicOf(u), total: shown(u).length }, canAsk: !own && !!target(w) };
  });
  // «Хочу так же»: открыть чат по подходящему объявлению; работа уходит вместе с сообщением (messages.work_id).
  route('POST', '/api/works/:id/chat', (ctx) => {
    const me = requireUser(ctx); const { w, own } = readable(ctx);
    if (own) throw new HttpError(400, 'Это ваша работа');
    const l = target(w); if (!l) throw new HttpError(404, 'Сейчас мастер не принимает заказы: активных объявлений нет');
    const id = h.startChat(me, l.id); bump(w.id, 'asks');
    return { id };
  });
  // Клиент из сделки: согласен ли показать, что это его заказ.
  route('POST', '/api/works/:id/deal', async (ctx) => {
    const me = requireUser(ctx); const { w } = readable(ctx); const b = await readJson(ctx.req);
    if (!askOf(w, me)) throw new HttpError(403, 'Ответить может только клиент из этой сделки');
    db.prepare('UPDATE works SET deal_ok = ? WHERE id = ?').run(b.ok === true ? 1 : 0, w.id);
    if (b.ok !== true) db.prepare('INSERT OR IGNORE INTO work_no (deal_id) VALUES (?)').run(w.deal_id);
    if (b.ok === true) h.alerts.notify(w.user_id, 'work-deal', { работа: w.title, имя: me.name.split(' ')[0] }, { url: `/w/${w.id}`, tag: `work-${w.id}`, icon: 'shield', tone: 'ok' });
    return { ok: true };
  });
  route('POST', '/api/works/:id/report', async (ctx) => {
    const me = requireUser(ctx); rateLimit(`wrep:${me.id}`, 20, 60 * 60 * 1000); const { w, own } = readable(ctx); const b = await readJson(ctx.req);
    if (own) throw new HttpError(400, 'Это ваша работа');
    const r = db.prepare('INSERT OR IGNORE INTO work_reports (work_id, user_id, reason, at) VALUES (?, ?, ?, ?)').run(w.id, me.id, str(b.reason, 300), now());
    if (r.changes) db.prepare('UPDATE works SET reports = reports + 1 WHERE id = ?').run(w.id);
    return { ok: true };
  });

  // ---------- мастер ----------
  const STATUS = { pending: 'На проверке', active: 'Показывается', rejected: 'Исправить' };
  function mine(u) {
    const lim = limitsOf(u); const list = db.prepare("SELECT * FROM works WHERE user_id = ? AND status != 'deleted' ORDER BY pos, id DESC").all(u.id); const vis = new Set(shown(u).map((w) => w.id));
    const from = Math.floor(now() / DAY) - 29; const sum = (col) => db.prepare(`SELECT COALESCE(SUM(d.${col}), 0) AS n FROM work_days d JOIN works w ON w.id = d.work_id WHERE w.user_id = ? AND d.day >= ?`).get(u.id, from).n;
    const deals = lim.path ? db.prepare(`SELECT COUNT(DISTINCT d.id) AS n FROM deals d WHERE d.seller_id = ? AND d.confirmed_at > ? AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = d.conversation_id AND m.work_id IS NOT NULL)`).get(u.id, now() - 30 * DAY).n : null;
    return { can: list.length > 0 || kindsOf(u.id).length > 0, kinds: kindsOf(u.id), limits: { works: lim.works, photos: lim.photos, video: !!lim.video, pins: lim.pins || 0 }, plan: planOf(u),
      items: list.map((w) => ({ ...card(w, true), status: w.status, statusText: w.status === 'active' && !vis.has(w.id) ? `Скрыта: показываем первые ${lim.works}` : STATUS[w.status], hidden: w.status === 'active' && !vis.has(w.id), note: w.note, files: photosOf(w.id).map((p) => ({ file: p.file, url: photoUrl(p.thumb || p.file) })) })),
      stats: lim.stats ? { views: sum('views'), asks: sum('asks'), deals } : null };
  }
  /** Подтверждённые сделки по услугам, которые ещё не стоят в портфолио. */
  const dealsOf = (u, id = 0) => db.prepare(`SELECT d.id, d.listing_title AS title, d.confirmed_at AS at, b.name FROM deals d JOIN users b ON b.id = d.buyer_id JOIN listings l ON l.id = d.listing_id
    WHERE d.seller_id = ? AND d.confirmed_at IS NOT NULL AND d.counted = 1 AND l.category = 'services' AND d.id NOT IN (SELECT deal_id FROM work_no) AND NOT EXISTS (SELECT 1 FROM works w WHERE w.deal_id = d.id AND w.id != ? AND w.status != 'deleted') ORDER BY d.confirmed_at DESC LIMIT 30`).all(u.id, id)
    .map((d) => ({ id: d.id, title: d.title, at: d.at, name: d.name.split(' ')[0] }));
  route('GET', '/api/me/works', (ctx) => { const u = requireUser(ctx); return { ...mine(u), deals: dealsOf(u) }; });
  route('GET', '/api/me/works/:id', (ctx) => {
    const u = requireUser(ctx); const w = own(u, ctx.params.id);
    return { work: { ...full(w), files: photosOf(w.id).map((p) => ({ file: p.file, url: photoUrl(p.file) })), videoFile: w.video, dealId: w.deal_id, status: w.status, note: w.note }, deals: dealsOf(u, w.id) };
  });
  const own = (u, id) => { const w = rowOf(id); if (!w || w.user_id !== u.id || w.status === 'deleted') throw new HttpError(404, 'Работа не найдена'); return w; };

  function read(u, b, w = null) {
    const lim = limitsOf(u); const title = str(b.title, 60); const text = str(b.text, 500);
    if (title.length < 3) throw new HttpError(400, 'Напишите, что это за работа, — например, «Ванная 4 м² под ключ»');
    const kind = kindsOf(u.id).find((k) => k.sub === b.sub && k.service === String(b.service || '')) || (w && w.sub === b.sub && w.service === String(b.service || '') ? w : null);
    if (!kind) throw new HttpError(400, 'Выберите вид услуги');
    const files = [...new Set((Array.isArray(b.photos) ? b.photos : []).map((f) => String(f)))];
    if (!files.length) throw new HttpError(400, 'Добавьте хотя бы одно фото');
    const was = new Set(w ? photosOf(w.id).map((p) => p.file) : []);
    if (files.length > Math.max(lim.photos, was.size)) throw new HttpError(400, `Не больше ${lim.photos} фото в одной работе`);
    for (const f of files) if (!was.has(f) && !db.prepare("SELECT 1 FROM uploads WHERE file = ? AND user_id = ? AND listing_id IS NULL AND file NOT IN (SELECT file FROM work_photos)").get(f, u.id)) throw new HttpError(400, 'Фото не найдено — загрузите его ещё раз');
    const ba = b.ba === true; if (ba && files.length < 2) throw new HttpError(400, 'Для «До и после» нужны два фото: первое — до, второе — после');
    const hit = docRuleOf({ category: 'services', subcategory: kind.sub, title: `${title}. ${kind.service}`, description: text, attrs: { service: kind.service } });
    if (ba && hit && hit.rule.id === 'med') throw new HttpError(400, 'У медицинских услуг «До и после» показывать нельзя: закон о рекламе запрещает ссылаться на случаи излечения и улучшения здоровья. Покажите кабинет или оборудование.');
    const video = b.video === undefined && w ? w.video : lim.video ? (b.video && w && b.video === w.video ? w.video : h.video.check(u.id, str(b.video, 60))) : w ? w.video : '';
    const price = parseInt(String(b.price ?? '').replace(/\D/g, ''), 10); const done = MONTH.test(String(b.done || '')) ? b.done : '';
    if (done && done > new Date(now() + 3 * 3600 * 1000).toISOString().slice(0, 7)) throw new HttpError(400, 'Работа ещё не закончена — выберите прошедший месяц');
    const dealId = parseInt(b.dealId, 10) || null;
    if (dealId && !(w && w.deal_id === dealId) && !dealsOf(u, w ? w.id : 0).some((d) => d.id === dealId)) throw new HttpError(400, 'Эта сделка не подходит');
    return { title, text, sub: kind.sub, service: kind.service, days: str(b.days, 20), price: price > 0 && price < 1e9 ? price : null, done, ba: ba ? 1 : 0, video, dealId, files };
  }
  /** Подсказки модератору: контакты и запрещённые слова, то же фото у другого продавца. */
  function check(w, files) {
    const out = [...h.autoChecks.contactsIn({ title: w.title, description: `${w.text} ${w.days}` }), ...checkProhibited(w.title, w.text).map((f) => ({ kind: 'words', text: `${f.title}: ${f.words.join(', ')}` }))];
    const hashes = files.map((f) => (db.prepare('SELECT hash FROM uploads WHERE file = ?').get(f) || {}).hash).filter(Boolean);
    if (hashes.length) {
      const rows = db.prepare(`SELECT up.hash, o.name, o.id FROM uploads up JOIN users o ON o.id = up.user_id WHERE up.hash != '' AND up.user_id != ? AND o.deleted_at IS NULL AND (up.listing_id IS NOT NULL OR up.file IN (SELECT file FROM work_photos))`).all(w.user_id);
      const same = rows.find((r) => hashes.some((x) => distance(x, r.hash) <= 5));
      if (same) out.push({ kind: 'photo', text: `Такое же фото у другого продавца — ${same.name}`, user: same.id });
    }
    return out;
  }
  function save(u, v, w) {
    const t = now(); let id = w && w.id;
    if (v.video && v.video !== (w && w.video)) h.video.forChat(v.video); // обычный MP4 по постоянному адресу
    // Согласие клиента — на эти фото: сменили — спросим снова. Отказ остаётся отказом.
    const same = w && w.deal_id === v.dealId; const old = w ? photosOf(w.id).map((p) => p.file) : [];
    const consent = !same ? null : w.deal_ok === 1 && v.files.some((f) => !old.includes(f)) ? null : w.deal_ok;
    if (w) {
      db.prepare("UPDATE works SET title = ?, text = ?, sub = ?, service = ?, days = ?, price = ?, done = ?, ba = ?, video = ?, deal_id = ?, deal_ok = ?, status = 'pending', note = '', updated_at = ? WHERE id = ?")
        .run(v.title, v.text, v.sub, v.service, v.days, v.price, v.done, v.ba, v.video, v.dealId, consent, t, id);
      if (w.video && w.video !== v.video) h.video.remove(w.video);
      drop(photosOf(id).map((p) => p.file).filter((f) => !v.files.includes(f)));
      db.prepare('DELETE FROM work_photos WHERE work_id = ?').run(id);
    } else {
      db.prepare('UPDATE works SET pos = pos + 1 WHERE user_id = ?').run(u.id); // новая — первой
      id = Number(db.prepare('INSERT INTO works (user_id, title, text, sub, service, days, price, done, ba, video, deal_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(u.id, v.title, v.text, v.sub, v.service, v.days, v.price, v.done, v.ba, v.video, v.dealId, t, t).lastInsertRowid);
    }
    v.files.forEach((f, i) => db.prepare('INSERT INTO work_photos (work_id, file, pos) VALUES (?, ?, ?)').run(id, f, i));
    db.prepare('UPDATE works SET checks = ? WHERE id = ?').run(JSON.stringify(check(rowOf(id), v.files)), id);
    h.alerts.notifyAdmins('adm-work', { имя: u.name, работа: v.title }, { url: `/admin?status=works#w${id}` }, u.id);
    return id;
  }
  function drop(files) { for (const f of files) { const r = db.prepare('SELECT file, thumb FROM uploads WHERE file = ? AND listing_id IS NULL').get(f); if (r) { h.removeUploadFiles([r]); db.prepare('DELETE FROM uploads WHERE file = ?').run(f); } } }

  route('POST', '/api/me/works', async (ctx) => {
    const u = requireUser(ctx); rateLimit(`work:${u.id}`, 40, 60 * 60 * 1000); const v = read(u, await readJson(ctx.req)); const lim = limitsOf(u);
    const n = db.prepare("SELECT COUNT(*) AS n FROM works WHERE user_id = ? AND status != 'deleted'").get(u.id).n;
    if (n >= lim.works) throw new HttpError(409, `В портфолио уже ${n} из ${lim.works}. Чтобы добавить новую работу, уберите одну`);
    return { id: save(u, v, null) };
  });
  route('PATCH', '/api/me/works/:id', async (ctx) => { const u = requireUser(ctx); rateLimit(`work:${u.id}`, 40, 60 * 60 * 1000); const w = own(u, ctx.params.id); return { id: save(u, read(u, await readJson(ctx.req), w), w) }; });
  const wipe = (w) => { drop(photosOf(w.id).map((p) => p.file)); if (w.video) h.video.remove(w.video); db.prepare('DELETE FROM work_photos WHERE work_id = ?').run(w.id); db.prepare("UPDATE works SET status = 'deleted', video = '', text = '', deal_id = NULL WHERE id = ?").run(w.id); };
  route('DELETE', '/api/me/works/:id', (ctx) => { const u = requireUser(ctx); wipe(own(u, ctx.params.id)); return mine(u); });
  // Фото из работ — в объявление и обратно: загружать второй раз не нужно. Отдаём копии.
  route('POST', '/api/me/works/copy', async (ctx) => {
    const u = requireUser(ctx); rateLimit(`wcopy:${u.id}`, 60, 60 * 60 * 1000); const b = await readJson(ctx.req);
    const files = (Array.isArray(b.files) ? b.files : []).slice(0, 10).map((f) => h.copyImage(u.id, f)).filter(Boolean);
    if (!files.length) throw new HttpError(404, 'Фото не найдено'); return { files: files.map((file) => ({ file, url: photoUrl(file) })) };
  });
  route('POST', '/api/me/works/order', async (ctx) => {
    const u = requireUser(ctx); const b = await readJson(ctx.req);
    (Array.isArray(b.ids) ? b.ids : []).slice(0, 200).forEach((id, i) => db.prepare('UPDATE works SET pos = ? WHERE id = ? AND user_id = ?').run(i, parseInt(id, 10) || 0, u.id));
    return mine(u);
  });
  route('POST', '/api/me/works/:id/pin', async (ctx) => {
    const u = requireUser(ctx); const w = own(u, ctx.params.id); const on = (await readJson(ctx.req)).on === true; const max = limitsOf(u).pins || 0;
    if (on && !max) throw new HttpError(403, 'Закрепить работу сейчас нельзя');
    if (on && db.prepare("SELECT COUNT(*) AS n FROM works WHERE user_id = ? AND pinned = 1 AND id != ? AND status != 'deleted'").get(u.id, w.id).n >= max) throw new HttpError(400, `Закрепить можно ${max} работы — открепите одну`);
    db.prepare('UPDATE works SET pinned = ? WHERE id = ?').run(on ? 1 : 0, w.id); return mine(u);
  });

  // ---------- модератор ----------
  const WAIT = "w.status = 'pending' OR (w.status = 'active' AND w.reports > 0)";
  const pendingCount = () => db.prepare(`SELECT COUNT(*) AS n FROM works w JOIN users u ON u.id = w.user_id WHERE (${WAIT}) AND u.deleted_at IS NULL`).get().n;
  const parse = (s) => { try { return JSON.parse(s || '[]'); } catch { return []; } };
  route('GET', '/api/admin/works', (ctx) => {
    requireAdmin(ctx);
    return { items: db.prepare(`SELECT w.*, u.name AS user_name FROM works w JOIN users u ON u.id = w.user_id WHERE (${WAIT}) AND u.deleted_at IS NULL ORDER BY w.updated_at LIMIT 100`).all()
      .map((w) => ({ ...full(w), status: w.status, at: w.updated_at, checks: parse(w.checks), user: { id: w.user_id, name: w.user_name }, dealAsked: !!w.deal_id && w.deal_ok === null,
        reports: db.prepare('SELECT reason FROM work_reports WHERE work_id = ?').all(w.id).map((r) => r.reason).filter(Boolean), reported: w.reports })) };
  });
  route('POST', '/api/admin/works/:id', async (ctx) => {
    const admin = requireAdmin(ctx); const w = rowOf(ctx.params.id); if (!w || w.status === 'deleted') throw new HttpError(404, 'Работа не найдена');
    const b = await readJson(ctx.req); const ok = b.decision === 'approve'; const reason = str(b.reason, REASON_MAX);
    if (!ok && reason.length < 5) throw new HttpError(400, 'Напишите, что исправить, — увидит мастер');
    db.prepare('UPDATE works SET status = ?, note = ?, reports = 0, decided_at = ? WHERE id = ?').run(ok ? 'active' : 'rejected', ok ? '' : reason, now(), w.id);
    db.prepare('DELETE FROM work_reports WHERE work_id = ?').run(w.id);
    h.audit(admin, ok ? 'work-ok' : 'work-no', { userId: w.user_id }, { title: w.title, ...(ok ? {} : { reason }) });
    if (!ok || w.status === 'pending') h.alerts.notify(w.user_id, ok ? 'work-ok' : 'work-no', { работа: w.title, причина: reason }, { url: ok ? `/w/${w.id}` : `/profile/works/${w.id}`, tag: `work-${w.id}`, icon: 'image', tone: ok ? 'ok' : 'bad' });
    // Работа из сделки: спросить клиента, можно ли показать, что это его заказ. Спрашиваем один раз.
    if (ok && w.status === 'pending' && w.deal_id && w.deal_ok === null) {
      const d = db.prepare('SELECT buyer_id FROM deals WHERE id = ?').get(w.deal_id);
      if (d) h.alerts.notify(d.buyer_id, 'work-ask', { имя: userOf(w.user_id).name, работа: w.title }, { url: `/w/${w.id}`, tag: `work-ask-${w.id}`, icon: 'image' });
    }
    return { ok: true };
  });

  /** Работа, приложенная к сообщению «Хочу так же»: проверка перед отправкой и вид в чате. */
  const forMessage = (id, sellerId) => { const w = id ? rowOf(id) : null; return w && w.user_id === sellerId && w.status === 'active' ? w.id : null; };
  const inChat = (id) => { const w = id ? rowOf(id) : null; if (!w) return null; const c = card(w, false); return { id: w.id, title: w.title, photo: c.photo, gone: w.status !== 'active' }; };
  /** Для ссылки в мессенджере и поиска: только то, что видят все. */
  const forSeo = (id) => { const w = rowOf(id); const u = w && w.status === 'active' && userOf(w.user_id); if (!u || u.is_blocked || u.deactivated_at || u.deleted_at || !shown(u).some((x) => x.id === w.id)) return null; const p = photosOf(w.id); return { title: w.title, text: w.text, kind: kindName(w), file: (p[w.ba && p[1] ? 1 : 0] || {}).file, name: u.name, userId: u.id }; };
  /** Для своего профиля: предлагать ли портфолио и сколько работ уже есть. */
  const brief = (uid) => { const n = db.prepare("SELECT COUNT(*) AS n FROM works WHERE user_id = ? AND status != 'deleted'").get(uid).n; return { can: n > 0 || kindsOf(uid).length > 0, n }; };
  const dropAll = (uid) => { for (const w of db.prepare("SELECT * FROM works WHERE user_id = ? AND status != 'deleted'").all(uid)) wipe(w); };
  return { ofUser, forListing, forCard, forSeo, brief, pendingCount, forMessage, inChat, dropAll, PLANS };
};
module.exports.PLANS = PLANS;
