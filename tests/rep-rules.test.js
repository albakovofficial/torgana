'use strict';
// 1.77.0: правила зачёта сделки на боевых значениях (lib/rep-check.js): объявление висело 48 часов, 2 часа от первого
// сообщения, одна сеть — модератору, товар продан («Продано» / минус штука), одна сделка на «одну вещь», повторные
// покупки и новые покупатели — в счёт, удалённый или заблокированный покупатель — сделка снята, сброс за накрутку.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, publish, client, phoneVerified } = require('./helpers');

let srv; let admin; let seller; let buyer; let other;
const H = 3600 * 1000;
before(async () => {
  srv = await startServer({ REP_LISTING_AGE_H: '48', REP_WAIT_MIN: '120', REP_NET: '0' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Линия', email: 'shop@test.local' });
  buyer = await registerUser(srv.base, { name: 'Мария', email: 'maria@test.local' });
  other = await registerUser(srv.base, { name: 'Ольга', email: 'olga@test.local' });
  phoneVerified(srv, seller);
});
after(() => srv.stop());

const sql = (q, ...a) => { const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); try { return db.prepare(q).run(...a); } finally { db.close(); } };
const age = (id, hours) => { sql('UPDATE listing_events SET created_at = created_at - ? WHERE listing_id = ?', hours * H, id); sql('UPDATE listings SET created_at = created_at - ? WHERE id = ?', hours * H, id); };
const older = (cid, hours) => sql('UPDATE messages SET created_at = created_at - ? WHERE conversation_id = ?', hours * H, cid);
const ITEM = (t, extra = {}) => ({ title: t, category: 'hobby', city: 'Казань', price: '1000', ...extra });
async function talk(b, id) {
  const cid = (await b.post('/api/conversations', { listingId: id })).data.id;
  for (let i = 0; i < 3; i++) { await b.post(`/api/conversations/${cid}/messages`, { body: 'Здравствуйте' }); await seller.post(`/api/conversations/${cid}/messages`, { body: 'Да' }); }
  return cid;
}
const both = async (b, cid, variant) => { await b.post(`/api/conversations/${cid}/deal`, { answer: 'yes' }); return seller.post(`/api/conversations/${cid}/deal`, { answer: 'yes', ...(variant ? { variant } : {}) }); };
const mine = async () => (await seller.get('/api/my/deals')).data;
const rep = async () => (await client(srv.base).get(`/api/users/${seller.user.id}`)).data.user.rep;
const byTitle = async (t) => (await mine()).items.find((x) => x.title === t);

test('объявление висело меньше 48 часов — сделка не засчитана, продавец видит почему', async () => {
  const id = await publish(seller, admin, ITEM('Ваза'));
  const cid = await talk(buyer, id);
  assert.equal((await both(buyer, cid)).status, 200);
  const d = await byTitle('Ваза');
  assert.equal(d.status, 'off');
  assert.equal(d.reason, 'Объявление висело меньше 48 часов до первого сообщения');
  assert.equal((await rep()).deals, 0);
  assert.equal((await buyer.get(`/api/listings/${id}`)).data.listing.status, 'sold', 'товар продан — объявление снялось само');
});

test('меньше двух часов от первого сообщения — «засчитается сама»; прошло — засчитана; новый покупатель — сразу', async () => {
  const id = await publish(seller, admin, ITEM('Юбка плиссе'));
  age(id, 52);
  const cid = await talk(buyer, id);
  await both(buyer, cid);
  let d = await byTitle('Юбка плиссе');
  assert.equal(d.status, 'wait');
  assert.match(d.reason, /^Засчитается сама через \d+ мин/);
  older(cid, 3);
  d = await byTitle('Юбка плиссе');
  assert.equal(d.status, 'counted');
  assert.equal(d.newBuyer, true, 'покупатель зарегистрировался сегодня — сделка всё равно в счёт');
  assert.equal(d.repeat, false);
  assert.equal((await rep()).deals, 1);
});

test('повторная покупка у того же продавца — в счёт; «Постоянные покупатели»', async () => {
  const id = await publish(seller, admin, ITEM('Брюки палаццо'));
  age(id, 72);
  const cid = await talk(buyer, id);
  older(cid, 3);
  await both(buyer, cid);
  const d = await byTitle('Брюки палаццо');
  assert.equal(d.status, 'counted');
  assert.equal(d.repeat, true);
  const r = await rep();
  assert.equal(r.deals, 2);
  assert.equal(r.regulars, 1);
});

test('«одна вещь» — одна сделка: объявление опубликовали снова и продали второму — не засчитана', async () => {
  const id = await publish(seller, admin, ITEM('Плед'));
  age(id, 72);
  const c1 = await talk(buyer, id); older(c1, 3); await both(buyer, c1);
  assert.equal((await seller.patch(`/api/listings/${id}`, { status: 'active' })).status, 200);
  const c2 = await talk(other, id); older(c2, 3); await both(other, c2);
  const d = (await mine()).items.find((x) => x.title === 'Плед' && x.buyer.name === 'Ольга');
  assert.equal(d.status, 'off');
  assert.equal(d.reason, 'По этому объявлению уже засчитана сделка');
});

test('вариант с остатком: продавец отмечает проданный — минус штука; услуги не снимаются и продаются снова', async () => {
  const id = await publish(seller, admin, { title: 'Футболка', category: 'personal', subcategory: 'women', city: 'Казань', price: 1500, attrs: { brand: 'Zara' },
    variants: { items: [{ color: 'Чёрный', sizes: [{ v: 'M', qty: 3 }, { v: 'L', qty: 1 }] }] } });
  age(id, 72);
  const cid = await talk(other, id); older(cid, 3);
  const st = (await seller.get(`/api/conversations/${cid}`)).data.deal;
  assert.deepEqual(st.stock.map((x) => [x.label, x.qty]), [['Чёрный · M', 3], ['Чёрный · L', 1]], 'продавцу — что можно отметить проданным');
  assert.equal((await other.get(`/api/conversations/${cid}`)).data.deal.stock, undefined, 'покупателю — нет');
  await both(other, cid, { color: 'Чёрный', size: 'M' });
  const l = (await other.get(`/api/listings/${id}`)).data.listing;
  assert.equal(l.status, 'active');
  assert.equal(l.variants.items[0].sizes.find((s) => s.v === 'M').qty, 2);

  const svc = await publish(seller, admin, { title: 'Пошив штор', category: 'services', subcategory: 'household', city: 'Казань', price: 3000, attrs: { service: 'Швея' } });
  age(svc, 72);
  const cids = [];
  for (const b of [buyer, other]) { const c = await talk(b, svc); older(c, 3); await both(b, c); cids.push(c); }
  assert.equal((await buyer.get(`/api/listings/${svc}`)).data.listing.status, 'active', 'услуга не «продаётся»');
  const svcDeals = (await mine()).items.filter((x) => cids.includes(x.conversationId));
  assert.deepEqual(svcDeals.map((x) => x.status).sort(), ['counted', 'review'], 'обе сделки по одной услуге; пятая покупка Марии в одном магазине за сутки — не повод для проверки');
  assert.match(svcDeals.find((x) => x.status === 'review').reason, /от одного-двух покупателей/, 'а вот все шесть сделок магазина — от двух человек: модератор посмотрит');
});

test('покупатель заблокирован — его сделки сняты из уровня; разблокирован — вернулись', async () => {
  const before = (await rep()).deals;
  assert.equal((await admin.post(`/api/admin/users/${other.user.id}/block`, { blocked: true, reason: 'Проверка правил' })).status, 200);
  const r = await rep();
  assert.ok(r.deals < before);
  const gone = (await mine()).items.filter((x) => x.buyer.name === 'Ольга' && x.status === 'removed');
  assert.ok(gone.length >= 1);
  assert.equal(gone[0].reason, 'Покупатель заблокирован — сделка снята из уровня');
  await admin.post(`/api/admin/users/${other.user.id}/block`, { blocked: false });
  assert.equal((await rep()).deals, before);
});

test('накрутка: модератор сбрасывает до «Новичка» на 6 месяцев — видно только продавцу', async () => {
  assert.equal((await admin.post(`/api/admin/users/${seller.user.id}/rep-reset`, { note: 'ой' })).status, 400, 'нужно пояснение');
  assert.equal((await seller.post(`/api/admin/users/${seller.user.id}/rep-reset`, { note: 'Сделки со своих аккаунтов' })).status, 403);
  assert.equal((await admin.post(`/api/admin/users/${seller.user.id}/rep-reset`, { note: 'Сделки со своих аккаунтов' })).status, 200);
  const my = (await seller.get('/api/my/reputation')).data;
  assert.equal(my.reset.note, 'Сделки со своих аккаунтов');
  assert.ok(my.reset.until > Date.now() + 170 * 24 * H);
  assert.equal(my.next, null);
  const pub = await rep();
  assert.equal(pub.level, 0);
  assert.equal(pub.why, null);
  assert.equal(pub.reset, undefined, 'покупатели видят просто «Новичок»');
  assert.ok((await seller.get('/api/notices')).data.items.some((n) => n.title === 'Уровень сброшен до «Новичка»'));
  assert.equal((await admin.post(`/api/admin/users/${seller.user.id}/rep-reset`, { undo: true })).status, 200);
  assert.equal((await seller.get('/api/my/reputation')).data.reset, null);
});

test('сделки одного покупателя с пятью разными продавцами за сутки — модератору', async () => {
  const s2 = await startServer({ REP_LISTING_AGE_H: '0', REP_WAIT_MIN: '0', REP_NET: '0' });
  try {
    const adm = await registerUser(s2.base, { name: 'Модератор', email: 'admin@test.local' });
    const buy = await registerUser(s2.base, { name: 'Покупатель', email: 'p@test.local' });
    const last = [];
    for (let i = 0; i < 5; i++) {
      const sel = await registerUser(s2.base, { name: `Продавец ${i}`, email: `s${i}@test.local` });
      const id = await publish(sel, adm, ITEM(`Вещь ${i}`));
      const cid = (await buy.post('/api/conversations', { listingId: id })).data.id;
      for (let k = 0; k < 3; k++) { await buy.post(`/api/conversations/${cid}/messages`, { body: 'Вопрос' }); await sel.post(`/api/conversations/${cid}/messages`, { body: 'Ответ' }); }
      await buy.post(`/api/conversations/${cid}/deal`, { answer: 'yes' });
      await sel.post(`/api/conversations/${cid}/deal`, { answer: 'yes' });
      last[0] = sel;
    }
    const d = (await last[0].get('/api/my/deals')).data.items[0];
    assert.equal(d.status, 'review');
    assert.match(d.reason, /со многими продавцами/);
  } finally { await s2.stop(); }
});

test('одна сеть: продавец и покупатель заходят с одного адреса — сделка уходит модератору', async () => {
  const s2 = await startServer({ REP_LISTING_AGE_H: '0', REP_WAIT_MIN: '0', REP_NET: '1' });
  try {
    const adm = await registerUser(s2.base, { name: 'Модератор', email: 'admin@test.local' });
    const sel = await registerUser(s2.base, { name: 'Продавец', email: 's@test.local' });
    const buy = await registerUser(s2.base, { name: 'Покупатель', email: 'p@test.local' });
    const id = await publish(sel, adm, ITEM('Лампа'));
    const cid = (await buy.post('/api/conversations', { listingId: id })).data.id;
    for (let i = 0; i < 3; i++) { await buy.post(`/api/conversations/${cid}/messages`, { body: 'Вопрос' }); await sel.post(`/api/conversations/${cid}/messages`, { body: 'Ответ' }); }
    await buy.post(`/api/conversations/${cid}/deal`, { answer: 'yes' });
    await sel.post(`/api/conversations/${cid}/deal`, { answer: 'yes' });
    const d = (await sel.get('/api/my/deals')).data.items[0];
    assert.equal(d.status, 'review');
    assert.match(d.reason, /из той же сети/);
    const q = (await adm.get('/api/admin/reputation')).data.deals[0];
    assert.equal(q.flag, 'net');
    assert.equal(q.flagText, 'Продавец и покупатель — из одной сети');
    assert.equal((await adm.post(`/api/admin/deals/${q.id}`, { decision: 'count' })).status, 200);
    assert.equal((await sel.get('/api/my/deals')).data.items[0].status, 'counted');
  } finally { await s2.stop(); }
});
