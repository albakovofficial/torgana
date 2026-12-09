'use strict';

// 1.72.0, тарифы 2.0: сотрудники и автоответ «Магазина Про», бюджет на продвижение, автопродление, путь покупателя.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, client, publish } = require('./helpers');

let srv; let yk; let admin; let owner; let staff; let buyer; let lid;
const ykSeen = [];
const ykPay = new Map();
let ykN = 0;

before(async () => {
  yk = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => {
      const j = body ? JSON.parse(body) : null;
      ykSeen.push({ method: req.method, url: req.url, body: j });
      const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.method === 'POST' && req.url === '/payments') {
        const id = `yk-${++ykN}`;
        // списание сохранённым способом проходит сразу
        const p = j.payment_method_id
          ? { id, status: 'succeeded', amount: j.amount, metadata: j.metadata, test: true, payment_method: { type: 'bank_card', id: j.payment_method_id, saved: true, card: { last4: '4417' } } }
          : { id, status: 'pending', amount: j.amount, metadata: j.metadata, test: true, confirmation: { type: 'redirect', confirmation_url: `https://yoomoney.test/checkout/${id}` } };
        ykPay.set(id, p);
        return send(200, p);
      }
      const m = /^\/payments\/(.+)$/.exec(req.url);
      if (req.method === 'GET' && m) return ykPay.has(m[1]) ? send(200, ykPay.get(m[1])) : send(404, { description: 'not found' });
      send(404, {});
    });
  });
  await new Promise((r) => yk.listen(0, '127.0.0.1', r));
  srv = await startServer({ PUBLIC_URL: 'http://torgana.test', YOOKASSA_TEST_BASE: `http://127.0.0.1:${yk.address().port}`, REPLY_CACHE_MS: '1', PLAN_AUTO_TICK_MS: '300' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  owner = await registerUser(srv.base, { name: 'Котофей', email: 'owner@test.local' });
  staff = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  buyer = await registerUser(srv.base, { name: 'Михаил', email: 'misha@test.local' });
  await admin.put('/api/admin/billing', { config: { shopId: '123456', secret: 'test_AbCdEfGhIjKlMnOp', receipts: true, vat: 1, mode: 'full_payment' } });
  lid = await publish(owner, admin, { title: 'Чехол MagSafe', category: 'hobby', city: 'Казань', price: 1900 });
});
after(async () => { await srv.stop(); yk.close(); });

async function paid(r, pm) {
  const id = r.data.url.split('/').pop();
  Object.assign(ykPay.get(id), { status: 'succeeded', payment_method: pm });
  assert.equal((await client(srv.base).post('/api/pay/yookassa', { object: { id } })).status, 200);
}

test('«Магазин Про» с автопродлением: скидка 10%, способ сохраняется, бюджет 500 ₽', async () => {
  const r = await owner.post('/api/my/plan/pay', { plan: 'pro', months: 1, auto: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const req = ykSeen.filter((x) => x.url === '/payments').pop();
  assert.equal(req.body.amount.value, '1341.00', '1490 − 10%');
  assert.equal(req.body.save_payment_method, true);
  await paid(r, { type: 'bank_card', id: 'pm-1', saved: true, card: { last4: '4417' } });
  const b = (await owner.get('/api/my/business')).data;
  assert.equal(b.plan.id, 'pro');
  assert.deepEqual({ on: b.auto.on, amount: b.auto.amount, method: b.auto.method }, { on: true, amount: 1341, method: 'Карта *4417' });
  assert.equal(b.budget.left, 500);
  // без автопродления — обычная цена, способ не сохраняется
  const plain = await staff.post('/api/my/plan/pay', { plan: 'shop', months: 1 });
  const req2 = ykSeen.filter((x) => x.url === '/payments').pop();
  assert.equal(plain.status, 200);
  assert.equal(req2.body.amount.value, '490.00');
  assert.equal(req2.body.save_payment_method, undefined);
});

test('бюджет Про: продвижение без оплаты, остаток уменьшается, больше остатка — нельзя, в выручку не идёт', async () => {
  const boost = await owner.post(`/api/listings/${lid}/boost`, { xl: true, frame: true, tags: ['Как новый'], budget: true });
  assert.equal(boost.status, 200, JSON.stringify(boost.data));
  assert.equal(boost.data.budget, true);
  let b = (await owner.get('/api/my/business')).data;
  assert.equal(b.budget.left, 500 - 129, 'пакет «Всё в одном» по обычной цене');
  assert.equal(b.payments[0].method, 'Бюджет Про');
  const promo = await owner.post(`/api/listings/${lid}/promote`, { days: 7, budget: true });
  assert.equal(promo.status, 200);
  b = (await owner.get('/api/my/business')).data;
  assert.equal(b.budget.left, 500 - 129 - 139, 'реклама над поиском со скидкой 30%: 199 → 139');
  const over = await owner.post(`/api/listings/${lid}/promote`, { days: 30, budget: true });
  assert.equal(over.status, 400);
  assert.match(over.data.error, /осталось 232 ₽/);
  // у кого нет оплаченного «Про» — бюджета нет
  const lid2 = await publish(staff, admin, { title: 'Насос', category: 'hobby', city: 'Казань', price: 900 });
  assert.equal((await staff.post(`/api/listings/${lid2}/boost`, { xl: true, budget: true })).status, 403);
  const totals = (await admin.get('/api/admin/payments')).data.totals;
  assert.equal(totals.all.s, 0, 'тестовые и бюджетные платежи не считаются выручкой');
});

test('сотрудник: приглашение по почте аккаунта, чаты магазина, ответ от имени магазина, подпись видна только магазину', async () => {
  assert.equal((await owner.post('/api/my/staff', { email: 'nobody@test.local' })).status, 404);
  assert.equal((await owner.post('/api/my/staff', { email: 'owner@test.local' })).status, 400);
  assert.equal((await buyer.post('/api/my/staff', { email: 'anna@test.local' })).status, 403, 'без «Про» — нельзя');
  const inv = await owner.post('/api/my/staff', { email: 'ANNA@test.local' });
  assert.equal(inv.status, 200);
  assert.equal(inv.data.items[0].status, 'invited');
  const mine = (await staff.get('/api/my/staff-invites')).data.items;
  assert.equal(mine[0].shop.name, 'Котофей');
  assert.equal((await staff.post(`/api/my/staff-invites/${mine[0].id}/accept`)).status, 200);

  const conv = (await buyer.post('/api/conversations', { listingId: lid })).data.id;
  await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Здравствуйте! Есть в наличии?' });
  const list = (await staff.get('/api/conversations')).data.items;
  const it = list.find((x) => x.id === conv);
  assert.ok(it, 'чат магазина виден сотруднику');
  assert.equal(it.role, 'seller');
  assert.equal(it.shop.name, 'Котофей');
  assert.equal(it.unread, 1);

  const st = (await staff.get(`/api/conversations/${conv}`)).data;
  assert.equal(st.conversation.staff, true);
  assert.equal(st.deal, null, 'сделку подтверждает только владелец');
  const sent = await staff.post(`/api/conversations/${conv}/messages`, { body: 'Да, в наличии.' });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.message.mine, true);
  assert.equal(sent.data.message.by, 'Анна');

  const forBuyer = (await buyer.get(`/api/conversations/${conv}`)).data.messages.pop();
  assert.equal(forBuyer.body, 'Да, в наличии.');
  assert.equal(forBuyer.mine, false);
  assert.equal(forBuyer.by, undefined, 'покупатель не видит, кто из магазина ответил');
  const forOwner = (await owner.get(`/api/conversations/${conv}`)).data.messages.pop();
  assert.equal(forOwner.mine, true);
  assert.equal(forOwner.by, 'Анна');

  // шаблоны магазина — сотруднику только посмотреть
  await owner.put('/api/my/replies', { items: ['Да, в наличии', 'Доставка СДЭК'] });
  const tpl = (await staff.get(`/api/my/replies?shop=${it.shop.id}`)).data;
  assert.deepEqual(tpl.items, ['Да, в наличии', 'Доставка СДЭК']);
  assert.equal(tpl.readOnly, true);
  assert.equal((await buyer.get(`/api/my/replies?shop=${it.shop.id}`)).status, 404);
  // сотрудник не правит ответы владельца и не предлагает цену
  const ownerMsg = (await owner.post(`/api/conversations/${conv}/messages`, { body: 'Добрый вечер!' })).data.message;
  assert.equal((await staff.patch(`/api/conversations/${conv}/messages/${ownerMsg.id}`, { body: 'x' })).status, 404);

  // владелец убрал — чат закрыт
  const sid = (await owner.get('/api/my/staff')).data.items[0].id;
  assert.equal((await owner.del(`/api/my/staff/${sid}`)).status, 200);
  assert.equal((await staff.get(`/api/conversations/${conv}`)).status, 404);
  assert.ok(!(await staff.get('/api/conversations')).data.items.some((x) => x.id === conv));
});

test('автоответ: только в «Про», один раз в нерабочее время, не считается ответом продавца', async () => {
  assert.equal((await staff.put('/api/my/autoreply', { on: true })).status, 403);
  const closed = Array(7).fill(null); // всегда закрыто
  const r = await owner.put('/api/my/autoreply', { on: true, text: 'Ответим утром.', hours: closed, tz: 'Asia/Vladivostok' });
  assert.equal(r.status, 200);
  assert.equal(r.data.tz, 'Asia/Vladivostok');
  assert.equal((await owner.put('/api/my/autoreply', { on: true, hours: [[600, 500], null, null, null, null, null, null] })).status, 400);
  const lid3 = await publish(owner, admin, { title: 'AirPods Pro 2', category: 'hobby', city: 'Казань', price: 15000 });
  const conv = (await buyer.post('/api/conversations', { listingId: lid3 })).data.id;
  await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Добрый вечер' });
  await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Ещё вопрос' });
  const msgs = (await buyer.get(`/api/conversations/${conv}`)).data.messages;
  const autos = msgs.filter((m) => m.auto);
  assert.equal(autos.length, 1, 'автоответ — один раз');
  assert.equal(autos[0].body, 'Ответим утром.');
  assert.equal(autos[0].mine, false);
  // открыто всегда — автоответа нет
  await owner.put('/api/my/autoreply', { on: true, hours: Array(7).fill([0, 1440]) });
  const lid4 = await publish(owner, admin, { title: 'Зарядка', category: 'hobby', city: 'Казань', price: 900 });
  const conv2 = (await buyer.post('/api/conversations', { listingId: lid4 })).data.id;
  await buyer.post(`/api/conversations/${conv2}/messages`, { body: 'Привет' });
  assert.ok(!(await buyer.get(`/api/conversations/${conv2}`)).data.messages.some((m) => m.auto));
});

test('статистика: путь покупателя (чаты, сделки) — только в «Про»', async () => {
  const pro = (await owner.get('/api/my/shop/stats?days=30')).data;
  assert.ok(pro.funnel);
  assert.ok(pro.funnel.chats >= 3);
  assert.equal(typeof pro.funnel.deals, 'number');
  const id = (await staff.get('/api/my/business')).data;
  assert.equal(id.plan, null, 'у сотрудника тарифа нет — «Магазин» не оплачен');
});

test('автопродление: за сутки до конца срока списываем сохранённым способом и продлеваем тариф', async () => {
  const before = (await owner.get('/api/my/business')).data.plan.until;
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db'));
  const soon = Date.now() + 3600 * 1000;
  db.prepare('UPDATE users SET plan_until = ? WHERE email = ?').run(soon, 'owner@test.local'); db.close();
  let b;
  for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 150)); b = (await owner.get('/api/my/business')).data; if (b.plan.until > soon) break; }
  assert.ok(before > 0);
  assert.equal(b.plan.until, soon + 30 * 24 * 3600 * 1000, 'продлён на 30 дней от конца срока');
  const ch = ykSeen.filter((x) => x.url === '/payments' && x.body.payment_method_id).pop();
  assert.equal(ch.body.payment_method_id, 'pm-1');
  assert.equal(ch.body.amount.value, '1341.00');
  assert.equal(b.auto.on, true);
});

test('автопродление можно выключить — способ оплаты забывается', async () => {
  const r = await owner.del('/api/my/plan/auto');
  assert.equal(r.status, 200);
  assert.equal(r.data.auto.on, false);
  assert.equal((await owner.get('/api/my/business')).data.auto.on, false);
});
