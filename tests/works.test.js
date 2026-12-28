'use strict';
// Портфолио «Работы» (1.147.0): кто может вести, проверка модератором, тарифы, «До и после», заказ на Торгане, «Хочу так же».
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, client, publish, PNG_1PX } = require('./helpers');

let srv; let admin; let guest; let ivan; let olga; let l1; let l2; let ba;
const sql = (q, ...a) => { const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); try { return /^select/i.test(q) ? db.prepare(q).get(...a) : db.prepare(q).run(...a); } finally { db.close(); } };
const photo = async (u, hash = '') => (await u.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}`, hash })).data.file;
const photos = async (u, n) => { const out = []; for (let i = 0; i < n; i++) out.push(await photo(u)); return out; };
const work = async (u, over = {}, n = 1) => u.post('/api/me/works', { title: 'Ванная 4 м² под ключ', text: 'Сняли старую плитку, выровняли стены', sub: 'repair', service: 'Плитка', days: '12 дней', price: '85 000', done: '2026-10', photos: over.photos || await photos(u, n), ...over });
const decide = (id, body) => admin.post(`/api/admin/works/${id}`, body);
const shelf = async (u) => (await guest.get(`/api/users/${u.user.id}`)).data.user.works;
const ok = async (u, over, n) => { const r = await work(u, over, n); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal((await decide(r.data.id, { decision: 'approve' })).status, 200); return r.data.id; };

before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' }); guest = client(srv.base);
  ivan = await registerUser(srv.base, { name: 'Иван Плиточник', email: 'ivan@test.local' }); olga = await registerUser(srv.base, { name: 'Ольга Клиент', email: 'olga@test.local' });
  l1 = await publish(ivan, admin, { title: 'Укладка плитки', category: 'services', subcategory: 'repair', attrs: { service: 'Плитка' }, city: 'Казань', price: 1500 });
  l2 = await publish(ivan, admin, { title: 'Электромонтаж в квартире', category: 'services', subcategory: 'repair', attrs: { service: 'Электрика' }, city: 'Казань', price: 900 });
});
after(() => srv.stop());

test('портфолио — только у тех, кто оказывает услуги', async () => {
  const me = (await olga.get('/api/me/works')).data; assert.equal(me.can, false); assert.deepEqual(me.kinds, []);
  assert.equal((await work(olga)).status, 400);
  await publish(olga, admin, { title: 'Стол письменный', category: 'home', city: 'Казань', price: 3000 });
  assert.equal((await olga.get('/api/me/works')).data.can, false, 'продаёт вещи — портфолио не предлагаем');
  const m = (await ivan.get('/api/me/works')).data; assert.equal(m.can, true); assert.deepEqual(m.kinds.map((k) => k.label).sort(), ['Плитка', 'Электрика']); assert.deepEqual(m.limits, { works: 10, photos: 5, video: false, pins: 0 });
  assert.equal(m.stats, null); assert.equal(await shelf(ivan), null); assert.equal((await guest.get('/api/me/works')).status, 401);
});

test('работа: проверка полей, до одобрения видит только автор, исправление возвращает к модератору', async () => {
  assert.equal((await work(ivan, { title: 'Да' })).status, 400); assert.equal((await work(ivan, { photos: ['нет.jpg'] })).status, 400); assert.equal((await work(ivan, { photos: [] })).status, 400);
  assert.equal((await work(ivan, { service: 'Массаж' })).status, 400, 'вид — только из своих объявлений'); assert.equal((await work(ivan, { done: '2099-01' })).status, 400);
  assert.equal((await work(ivan, { photos: await photos(olga, 1) })).status, 400, 'чужие фото'); assert.equal((await work(ivan, {}, 6)).status, 400, 'без тарифа — 5 фото');
  assert.equal((await work(ivan, { ba: true })).status, 400, '«До и после» — два фото');
  ba = (await work(ivan, { ba: true, text: 'Пишите на ivan@example.com' }, 2)).data.id;
  assert.equal((await guest.get(`/api/works/${ba}`)).status, 404); assert.equal((await olga.get(`/api/works/${ba}`)).status, 404); assert.equal((await ivan.get(`/api/works/${ba}`)).data.work.status, 'pending');
  assert.equal((await admin.get('/api/admin/stats')).data.works, 1); const q = (await admin.get('/api/admin/works')).data.items; assert.equal(q.length, 1); assert.ok(q[0].checks.some((c) => c.kind === 'contacts'));
  assert.equal((await olga.get('/api/admin/works')).status, 403); assert.equal((await decide(ba, { decision: 'reject' })).status, 400, 'нужна причина');
  await decide(ba, { decision: 'reject', reason: 'Уберите почту из текста' });
  const mine = (await ivan.get('/api/me/works')).data.items[0]; assert.equal(mine.status, 'rejected'); assert.equal(mine.note, 'Уберите почту из текста');
  const cur = (await ivan.get(`/api/me/works/${ba}`)).data.work;
  assert.equal((await olga.patch(`/api/me/works/${ba}`, {})).status, 404);
  assert.equal((await ivan.patch(`/api/me/works/${ba}`, { title: cur.title, text: 'Сняли старую плитку', sub: cur.sub, service: cur.service, ba: true, photos: cur.files.map((f) => f.file) })).status, 200);
  assert.equal((await decide(ba, { decision: 'approve' })).status, 200);
  const s = await shelf(ivan); assert.equal(s.total, 1); assert.equal(s.items[0].ba, true); assert.ok(s.items[0].before && s.items[0].photo !== s.items[0].before); assert.deepEqual(s.sections, []);
  const w = (await guest.get(`/api/works/${ba}`)).data; assert.equal(w.work.photos.length, 2); assert.equal(w.canAsk, true); assert.ok(!JSON.stringify(w).includes('checks'));
});

test('в объявлении — примеры того же вида услуги; в вещах — ничего', async () => {
  const el = await ok(ivan, { title: 'Щиток на 24 автомата', service: 'Электрика' });
  const a = (await guest.get(`/api/listings/${l1}`)).data.seller.works; assert.deepEqual(a.items.map((x) => x.id), [ba]); assert.equal(a.total, 2); assert.equal(a.count, 1);
  assert.deepEqual((await guest.get(`/api/listings/${l2}`)).data.seller.works.items.map((x) => x.id), [el]);
  const all = (await guest.get(`/api/users/${ivan.user.id}/works`)).data; assert.equal(all.items.length, 2); assert.equal(all.items[0].id, el, 'новая — первой');
  await ivan.post('/api/me/works/order', { ids: [ba, el] }); assert.deepEqual((await shelf(ivan)).items.map((x) => x.id), [ba, el]);
});

test('лента и поиск: у карточки услуги — две работы того же вида и сколько их; у вещей — ничего', async () => {
  const items = (await guest.get('/api/listings?limit=50')).data.items; const c = items.find((x) => x.id === l1); assert.equal(c.works.n, 1); assert.equal(c.works.photos.length, 1); assert.match(c.works.photos[0], /^\/uploads\//);
  assert.equal(items.find((x) => x.category === 'home').works, null);
});

test('карточка услуги: фото с обложки второй раз под обложкой не показываем', async () => {
  const nina = await registerUser(srv.base, { name: 'Нина Швея', email: 'nina@test.local' }); const hash = 'ff00ff00a1a1a1a1'; const L = { category: 'services', subcategory: 'repair', attrs: { service: 'Отделка' }, city: 'Казань', price: 700 };
  const id = await publish(nina, admin, { title: 'Отделка стен', ...L, photos: [await photo(nina, hash)] }); const see = async () => (await guest.get('/api/listings?limit=50')).data.items.find((x) => x.id === id).works;
  await ok(nina, { title: 'Стены в спальне', service: 'Отделка', photos: [await photo(nina, hash)] }); assert.equal(await see(), null, 'единственная работа — то же фото');
  await ok(nina, { title: 'Стены в детской', service: 'Отделка', photos: [await photo(nina, '0123456789abcdef')] }); const w = await see(); assert.equal(w.n, 2); assert.equal(w.photos.length, 1);
});

test('фото из работ — в объявление и обратно: копии, чужие нельзя, удалили объявление — работа цела', async () => {
  const w = (await ivan.get('/api/me/works')).data.items.find((x) => x.id === ba); assert.equal(w.files.length, 2);
  assert.equal((await olga.post('/api/me/works/copy', { files: [w.files[0].file] })).status, 404); const c = (await ivan.post('/api/me/works/copy', { files: [w.files[0].file] })).data.files[0]; assert.notEqual(c.file, w.files[0].file);
  const id = await publish(ivan, admin, { title: 'Ванные под ключ', category: 'services', subcategory: 'repair', attrs: { service: 'Плитка' }, city: 'Казань', price: 5000, photos: [c.file] }); assert.equal((await guest.get(c.url)).status, 200);
  await ivan.del(`/api/listings/${id}`); assert.equal((await guest.get(`/api/works/${ba}`)).data.work.photos.length, 2); assert.equal((await guest.get(w.files[0].url)).status, 200);
});

test('«Хочу так же»: чат по подходящему объявлению, работа видна в сообщении', async () => {
  assert.equal((await guest.post(`/api/works/${ba}/chat`, {})).status, 401); assert.equal((await ivan.post(`/api/works/${ba}/chat`, {})).status, 400);
  const { id } = (await olga.post(`/api/works/${ba}/chat`, {})).data; assert.equal((await olga.get(`/api/conversations/${id}`)).data.listing.id, l1);
  assert.equal((await olga.post(`/api/works/${ba}/chat`, {})).data.id, id, 'второй раз — тот же чат');
  const m = (await olga.post(`/api/conversations/${id}/messages`, { body: 'Хочу так же', workId: ba })).data.message; assert.equal(m.work.title, 'Ванная 4 м² под ключ'); assert.match(m.work.photo, /^\/uploads\//);
  assert.equal((await olga.post(`/api/conversations/${id}/messages`, { body: 'Ещё', workId: 9999 })).data.message.work, undefined);
  assert.equal((await ivan.get(`/api/conversations/${id}`)).data.messages[0].work.id, ba);
});

test('«Заказ на Торгане» — только подтверждённая сделка и согласие клиента; рядом его отзыв', async () => {
  const conv = sql('SELECT id FROM conversations WHERE listing_id = ?', l1).id; const t = Date.now();
  for (let i = 0; i < 3; i++) for (const c of [olga, ivan]) await c.post(`/api/conversations/${conv}/messages`, { body: `Договорились ${i}` });
  for (const c of [olga, ivan]) assert.equal((await c.post(`/api/conversations/${conv}/deal`, { answer: 'yes' })).status, 200);
  sql("UPDATE deals SET counted = 1, review = '', confirmed_at = ?", t);
  const deals = (await ivan.get('/api/me/works')).data.deals; assert.equal(deals.length, 1); assert.equal(deals[0].name, 'Ольга');
  assert.equal((await work(ivan, { dealId: 9999 })).status, 400);
  const id = await ok(ivan, { title: 'Фартук на кухне', dealId: deals[0].id }); assert.equal((await ivan.get('/api/me/works')).data.deals.length, 0, 'сделка уже занята');
  assert.equal((await guest.get(`/api/works/${id}`)).data.work.deal, false, 'клиент ещё не ответил');
  assert.ok((await olga.get('/api/notices')).data.items.some((n) => n.url === `/w/${id}`)); assert.equal((await olga.get(`/api/works/${id}`)).data.work.askMe, true);
  assert.equal((await ivan.post(`/api/works/${id}/deal`, { ok: true })).status, 403); assert.equal((await olga.post(`/api/works/${id}/deal`, { ok: true })).status, 200);
  const w = (await guest.get(`/api/works/${id}`)).data.work; assert.equal(w.deal, true); assert.equal(w.review.name, 'Ольга'); assert.equal(w.askMe, undefined);
  assert.equal((await olga.post(`/api/works/${id}/deal`, { ok: false })).status, 403, 'ответ один раз');
  // Новые фото — согласие спрашиваем снова; отказ запоминаем: эту сделку больше не предложим.
  const cur = (await ivan.get(`/api/me/works/${id}`)).data.work; const body = { title: cur.title, sub: cur.sub, service: cur.service, dealId: cur.dealId, photos: cur.files.map((f) => f.file) };
  await ivan.patch(`/api/me/works/${id}`, body); await decide(id, { decision: 'approve' }); assert.equal((await guest.get(`/api/works/${id}`)).data.work.deal, true, 'фото те же — согласие в силе');
  await ivan.patch(`/api/me/works/${id}`, { ...body, photos: await photos(ivan, 1) }); await decide(id, { decision: 'approve' }); assert.equal((await guest.get(`/api/works/${id}`)).data.work.deal, false);
  assert.equal((await olga.post(`/api/works/${id}/deal`, { ok: false })).status, 200); await ivan.del(`/api/me/works/${id}`); assert.equal((await ivan.get('/api/me/works')).data.deals.length, 0);
  await ok(ivan, { title: 'Фартук на кухне' });
});

test('медицинским услугам «До и после» нельзя', async () => {
  const med = await registerUser(srv.base, { name: 'Анна Массаж', email: 'anna@test.local' });
  await publish(med, admin, { title: 'Косметология', category: 'services', subcategory: 'beauty_s', attrs: { service: 'Косметология' }, city: 'Казань', price: 2500 });
  const r = await work(med, { title: 'Инъекции ботокса', text: '', sub: 'beauty_s', service: 'Косметология', ba: true }, 2); assert.equal(r.status, 400); assert.match(r.data.error, /законе? о рекламе/);
  assert.equal((await work(med, { title: 'Кабинет косметолога', text: 'Кабинет после ремонта', sub: 'beauty_s', service: 'Косметология' }, 2)).status, 200);
});

test('то же фото у другого продавца — подсказка модератору; жалоба возвращает работу в очередь', async () => {
  const hash = 'a1b2c3d4e5f60718'; const f1 = await photo(ivan, hash); const mine = await ok(ivan, { title: 'Душевая из мозаики', photos: [f1] });
  const petr = await registerUser(srv.base, { name: 'Пётр Чужой', email: 'petr@test.local' }); await publish(petr, admin, { title: 'Плитка', category: 'services', subcategory: 'repair', attrs: { service: 'Плитка' }, city: 'Казань', price: 1000 });
  const pr = await work(petr, { photos: [await photo(petr, hash)] }); assert.equal(pr.status, 200, JSON.stringify(pr.data)); const id = pr.data.id;
  const q = (await admin.get('/api/admin/works')).data.items.find((x) => x.id === id); assert.match(q.checks.find((c) => c.kind === 'photo').text, /Иван Плиточник/); await decide(id, { decision: 'reject', reason: 'Фото чужой работы' });
  assert.equal((await olga.post(`/api/works/${mine}/report`, { reason: 'Это моё фото' })).status, 200); await olga.post(`/api/works/${mine}/report`, {});
  const rep = (await admin.get('/api/admin/works')).data.items.find((x) => x.id === mine); assert.equal(rep.reported, 1); assert.deepEqual(rep.reports, ['Это моё фото']); assert.equal((await guest.get(`/api/works/${mine}`)).status, 200);
  await decide(mine, { decision: 'approve' }); assert.ok(!(await admin.get('/api/admin/works')).data.items.some((x) => x.id === mine));
});

test('тарифы: 10, 30, 100 работ, закрепление и цифры; тариф кончился — лишнее спрятано, но не удалено', async () => {
  const uid = ivan.user.id; const plan = (p, days = 30) => sql('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?', p, Date.now() + days * 86400000, uid);
  let n = (await ivan.get('/api/me/works')).data.items.length; for (; n < 10; n++) await ok(ivan, { title: `Работа ${n}` });
  const over = await work(ivan, { title: 'Одиннадцатая' }); assert.equal(over.status, 409); assert.match(over.data.error, /10 из 10/); assert.doesNotMatch(over.data.error, /тариф|₽/i);
  assert.equal((await ivan.post(`/api/me/works/${ba}/pin`, { on: true })).status, 403);
  plan('shop'); const eleven = await ok(ivan, { title: 'Одиннадцатая' }, 7); const m = (await ivan.get('/api/me/works')).data; assert.equal(m.limits.works, 30); assert.ok(m.stats.views >= 1); assert.equal(m.stats.asks, 2); assert.equal(m.stats.deals, null); assert.ok((await shelf(ivan)).sections.length === 2);
  plan('pro'); assert.equal((await ivan.post(`/api/me/works/${ba}/pin`, { on: true })).status, 200); assert.equal((await shelf(ivan)).items[0].id, ba); const p = (await ivan.get('/api/me/works')).data; assert.equal(p.stats.deals, 1); assert.equal(p.limits.pins, 3);
  plan('pro', -1); const s = await shelf(ivan); assert.equal(s.total, 10); assert.notEqual(s.items[0].id, ba, 'закрепление — только в Про'); const list = (await ivan.get('/api/me/works')).data.items; assert.equal(list.length, 11); assert.equal(list.filter((x) => x.hidden).length, 1);
  const hid = list.find((x) => x.hidden).id; assert.equal((await guest.get(`/api/works/${hid}`)).status, 404); plan('shop'); assert.equal((await guest.get(`/api/works/${hid}`)).status, 200); assert.ok(eleven);
});

test('удалили работу — фото стёрты; удалили аккаунт — портфолио нет', async () => {
  const w = (await ivan.get(`/api/me/works/${ba}`)).data.work; assert.equal((await ivan.del(`/api/me/works/${ba}`)).status, 200); await new Promise((r) => { setTimeout(r, 100); });
  assert.equal((await guest.get(w.files[0].url)).status, 404); assert.equal((await guest.get(`/api/works/${ba}`)).status, 404);
  const conv = sql('SELECT id FROM conversations WHERE listing_id = ?', l1).id; assert.equal((await olga.get(`/api/conversations/${conv}`)).data.messages.find((m) => m.work).work.gone, true);
});
