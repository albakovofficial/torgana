// Тарифы без бесплатного старта (убран 16.12) и подарок тарифа от модерации.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, client } = require('./helpers');

// Регистраций с одного адреса — не больше 10 за 10 минут, поэтому аккаунты переиспользуются между тестами.
let srv; let admin; let acc; let plain;
const DAY = 24 * 3600 * 1000;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
});
after(() => srv.stop());

async function shop(email, biz) {
  const c = await registerUser(srv.base, { name: biz.name, email });
  assert.equal((await c.post('/api/me/business', biz)).status, 200);
  return c;
}
const planOf = async (c) => (await c.get('/api/my/business')).data.plan;

const IP = { name: 'ИП Смирнова А. А.', inn: '500100732259', ogrn: '304500116000157' };

test('1.61.0: тариф — сразу, без переключателя «Бизнес-аккаунт»', async () => {
  const a = acc = await registerUser(srv.base, { name: 'Частник', email: 'acc@test.local' });
  assert.equal((await a.get('/api/me')).data.user.bizAccount, undefined, 'переключателя больше нет');
  assert.equal((await a.put('/api/me/business-account', { on: true })).status, 404);
  assert.equal((await a.post('/api/my/plan/pay', { plan: 'shop', months: 1 })).status, 503, 'сразу — только «оплата не подключена»');
  await admin.post(`/api/admin/users/${a.user.id}/plan`, { plan: 'shop', days: 5 });
  await shop('ip@test.local', IP);
});

test('16.12: бесплатного старта больше нет — тариф только оплатой или подарком', async () => {
  plain = await registerUser(srv.base, { name: 'Частник', email: 'plain@test.local' });
  assert.equal('starter' in (await client(srv.base).get('/api/config')).data.billing, false, 'акции в настройках сайта нет');
  const biz = (await plain.get('/api/my/business')).data;
  assert.equal('trial' in biz, false); assert.equal('trialWhy' in biz, false);
  assert.equal((await plain.post('/api/my/plan/trial', { plan: 'pro' })).status, 404, 'бесплатно подключить нельзя');
  assert.equal((await admin.get('/api/admin/starter')).status, 404, 'настройки акции в админке нет');
  assert.equal(await planOf(plain), null);
});

// 1.44.0: подарить тариф можно любому пользователю — и частнику без ИП (купить сам он по-прежнему не может).
test('подарок от модерации: любому пользователю, тот же тариф — продлевает', async () => {
  assert.equal((await admin.post(`/api/admin/users/${plain.user.id}/plan`, { plan: 'pro', days: 30 })).status, 200, 'и без подтверждённого ИП');
  assert.equal((await planOf(plain)).id, 'pro');
  const e = acc;
  assert.equal((await e.post(`/api/admin/users/${e.user.id}/plan`, { plan: 'pro', days: 30 })).status, 403, 'не модератору — нельзя');
  const r = await admin.post(`/api/admin/users/${e.user.id}/plan`, { plan: 'shop', days: 30 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const u1 = (await planOf(e)).until;
  await admin.post(`/api/admin/users/${e.user.id}/plan`, { plan: 'shop', days: 10 });
  const p = await planOf(e);
  assert.equal(p.id, 'shop'); assert.equal(p.trial, true);
  assert.ok(Math.abs(p.until - (u1 + 10 * DAY)) < 1000, 'продлили на 10 дней');

  // 1.39.0: модератор отключает тариф (даже оплаченный) — с причиной; в карточке он виден среди платных услуг.
  assert.equal((await e.post(`/api/admin/users/${e.user.id}/plan/stop`, { reason: 'Нарушение правил площадки' })).status, 403);
  assert.equal((await admin.post(`/api/admin/users/${e.user.id}/plan/stop`, { reason: 'x' })).status, 400, 'без причины — нельзя');
  assert.ok((await admin.get(`/api/admin/users/${e.user.id}`)).data.services, 'в карточке — платные услуги');
  // 1.45.0: раздел «Реклама» — все идущие тарифы, реклама и продвижение; не модератору — нельзя.
  const ads = await admin.get('/api/admin/ads');
  assert.equal(ads.status, 200);
  assert.ok(ads.data.plans.some((x) => x.user.id === e.user.id && x.plan.id === 'shop'), 'подаренный тариф в списке');
  assert.ok(Array.isArray(ads.data.promos) && Array.isArray(ads.data.boosts));
  assert.equal((await e.get('/api/admin/ads')).status, 403);
  assert.equal((await admin.post(`/api/admin/users/${e.user.id}/plan/stop`, { reason: 'Нарушение правил площадки' })).status, 200);
  assert.equal(await planOf(e), null, 'тариф отключён');
  assert.equal((await admin.post(`/api/admin/users/${e.user.id}/plan/stop`, { reason: 'Нарушение правил площадки' })).status, 404, 'второй раз — тарифа уже нет');
});
