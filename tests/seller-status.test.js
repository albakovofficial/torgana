'use strict';
// Кто продаёт (1.146.0): частное лицо, самозанятый, ИП, компания. Налоговую заменяет свой сервер: отвечает, как открытый сервис ФНС.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, registerUser, client, publish, PNG_1PX } = require('./helpers');

let srv; let fns; let admin; let guest; const asked = []; let mode = 'ok';
const SELF = '500100732259'; const GONE = '526317984689'; const file = { name: 'spravka.png', data: `data:image/png;base64,${PNG_1PX}` };
const status = async (u) => (await guest.get(`/api/users/${u.user.id}`)).data.user.status;
const decide = (u, body) => admin.post(`/api/admin/users/${u.user.id}/business`, body);
const sql = (q, ...a) => { const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); try { return /^select/i.test(q) ? db.prepare(q).get(...a) : db.prepare(q).run(...a); } finally { db.close(); } };

before(async () => {
  fns = http.createServer((req, res) => { let b = ''; req.on('data', (x) => { b += x; }); req.on('end', () => {
    const { inn, requestDate } = JSON.parse(b); asked.push([inn, requestDate]);
    if (mode === 'down') { res.writeHead(422, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ code: 'taxpayer.status.service.unavailable.error', message: 'Сервис временно недоступен' })); return; }
    const ok = inn === SELF && mode !== 'gone'; res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: ok, message: `${inn} ${ok ? 'является' : 'не является'} плательщиком налога на профессиональный доход` }));
  }); });
  await new Promise((r) => { fns.listen(0, '127.0.0.1', r); });
  srv = await startServer({ NPD_URL: `http://127.0.0.1:${fns.address().port}/`, NPD_GAP_MS: '1', NPD_TICK_MS: '150', NPD_RETRY_MS: '1', DOC_RULES: '1' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' }); guest = client(srv.base);
});
after(async () => { await srv.stop(); fns.close(); });

test('частное лицо — у всех по умолчанию, без отметки о проверке', async () => {
  const u = await registerUser(srv.base, { name: 'Андрей Волков', email: 'andrey@test.local' }); const s = await status(u);
  assert.equal(s.kind, 'priv'); assert.equal(s.ok, false); assert.equal(s.title, 'Частное лицо'); assert.match(s.tip, /не указан/);
  assert.ok(s.facts.some(([a]) => /^На Торгане с [а-я]+ 20\d\d$/.test(a)));
});

test('самозанятый: налоговая подтверждает сама, имя сверяет модератор; ИНН и ФИО покупатель не видит', async () => {
  const u = await registerUser(srv.base, { name: 'Марина Соколова', email: 'marina@test.local' }); const send = (b) => u.post('/api/me/business/self', b);
  const name = 'Соколова Марина Андреевна';
  assert.equal((await send({ name, inn: '500100732258', file })).status, 400, 'ИНН с ошибкой');
  assert.equal((await send({ name: 'Марина', inn: SELF, file })).status, 400, 'нужно ФИО');
  assert.equal((await send({ name, inn: SELF })).status, 400, 'нужна справка');
  const b = (await send({ name, inn: SELF, file })).data.business;
  assert.equal(b.status, 'pending'); assert.equal(b.npd.state, 'yes'); assert.equal(b.files.length, 1); assert.match(asked.at(-1)[1], /^\d{4}-\d\d-\d\d$/);
  assert.equal(await status(u), null, 'пока на проверке — ничего не пишем');
  const card = (await admin.get(`/api/admin/users/${u.user.id}`)).data.user;
  assert.equal(card.business.fullName, name); assert.deepEqual(Object.keys(card.bizChecks), ['name', 'inn'], 'налоговая уже ответила — этого пункта нет');
  assert.equal((await admin.get(`/api/admin/service-files/${b.files[0].id}`)).status, 200); assert.equal((await guest.get(`/api/me/service-files/${b.files[0].id}`)).status, 401);
  assert.equal((await decide(u, { decision: 'approve', checks: { name: true } })).status, 400);
  assert.equal((await decide(u, { decision: 'approve', checks: { name: true, inn: true } })).status, 200);
  const r = await guest.get(`/api/users/${u.user.id}`); assert.equal(r.data.user.status.title, 'Самозанятый'); assert.equal(r.data.user.status.sub, 'Подтвердила налоговая'); assert.equal(r.data.user.name, 'Марина Соколова');
  assert.ok(!JSON.stringify(r.data).includes(SELF) && !JSON.stringify(r.data).includes('Андреевна'));
  const id = await publish(u, admin, { title: 'Уборка квартир', category: 'services', city: 'Казань', price: 3000 });
  const s = (await guest.get(`/api/listings/${id}`)).data.seller; assert.equal(s.status.kind, 'self'); assert.equal(s.name, 'Марина Соколова');

  // Один ИНН — один аккаунт, и как самозанятый, и как ИП.
  const two = await registerUser(srv.base, { name: 'Другая', email: 'two@test.local' });
  assert.equal((await two.post('/api/me/business/self', { name, inn: SELF, file })).status, 409);
  assert.equal((await two.post('/api/me/business', { name: 'ИП Соколова', inn: SELF, ogrn: '304500116000157' })).status, 409);

  // Имя: порядок слов не важен, чужое имя — снова к модератору.
  assert.equal((await u.patch('/api/me', { name: 'Соколова М.' })).data.user.business.status, 'verified');
  assert.equal((await u.patch('/api/me', { name: 'Клиника «Здоровье»' })).data.user.business.status, 'pending');
  assert.equal(await status(u), null); await u.patch('/api/me', { name: 'Марина Соколова' });
  assert.equal((await decide(u, { decision: 'approve', checks: { name: true, inn: true } })).status, 200);
  assert.equal((await u.post('/api/me/trademark', { number: '123456', name: 'Бренд', until: '2030-01-01' })).status, 400, 'бренд — у ИП и компаний');

  // Раз в неделю спрашиваем снова: сняли с учёта — плашка пропадает сама, человек узнаёт почему.
  mode = 'gone'; sql('UPDATE users SET npd_at = ? WHERE id = ?', Date.now() - 8 * 86400000, u.user.id);
  for (let i = 0; i < 60 && (await u.get('/api/me')).data.user.business.status !== 'rejected'; i += 1) await new Promise((r) => { setTimeout(r, 50); });
  const lost = (await u.get('/api/me')).data.user.business; assert.equal(lost.status, 'rejected'); assert.match(lost.note, /не состоит на учёте/); assert.equal(await status(u), null); mode = 'ok';
  await u.del('/api/me/business'); assert.equal((await status(u)).kind, 'priv'); assert.equal((await guest.get(`/api/me/service-files/${b.files[0].id}`)).status, 401);
  assert.equal(sql('SELECT COUNT(*) AS n FROM service_files WHERE user_id = ?', u.user.id).n, 0, 'справку стёрли');
});

test('не на учёте — отказ сразу, без модератора; налоговая молчит — решает модератор', async () => {
  const u = await registerUser(srv.base, { name: 'Олег Петров', email: 'oleg@test.local' });
  const b = (await u.post('/api/me/business/self', { name: 'Петров Олег Ильич', inn: GONE, file })).data.business;
  assert.equal(b.status, 'rejected'); assert.match(b.note, /не состоит на учёте/);
  mode = 'down'; const c = (await u.post('/api/me/business/self', { name: 'Петров Олег Ильич', inn: SELF })).data.business; mode = 'ok';
  assert.equal(c.status, 'pending'); assert.equal(c.npd.state, 'down'); assert.match(c.npd.error, /недоступен/);
  assert.ok((await admin.get(`/api/admin/users/${u.user.id}`)).data.user.bizChecks.npd, 'модератор отмечает, что проверил статус сам');
  await u.del('/api/me/business');
});

test('ИП и компания: реестр, форма собственности; раз в год — снова к модератору', async () => {
  const u = await registerUser(srv.base, { name: 'Окна', email: 'okna@test.local' });
  await u.post('/api/me/business', { name: 'ООО «Тёплые окна»', inn: '7707083893', ogrn: '1027700132195' }); const checks = { egrul: true, name: true, ogrn: true };
  assert.equal((await decide(u, { decision: 'approve', checks })).status, 200);
  const s = await status(u); assert.equal(s.kind, 'org'); assert.equal(s.title, 'ООО'); assert.deepEqual(s.facts[0], ['ООО «Тёплые окна»', 'ОГРН 1027700132195']); assert.ok(!JSON.stringify(s).includes('7707083893'));
  assert.equal((await decide(u, { decision: 'approve', checks })).status, 400, 'уже подтверждён');
  sql('UPDATE users SET biz_at = ? WHERE id = ?', Date.now() - 370 * 86400000, u.user.id);
  assert.ok((await admin.get('/api/admin/users?f=biz')).data.items.some((x) => x.id === u.user.id)); assert.equal((await status(u)).title, 'ООО', 'плашка остаётся');
  assert.equal((await decide(u, { decision: 'approve', checks })).status, 200); assert.ok(!(await admin.get('/api/admin/users?f=biz')).data.items.some((x) => x.id === u.user.id));
});

test('лицензию выдают только ИП и компаниям: подсказка, и частным лицом не называем', async () => {
  const u = await registerUser(srv.base, { name: 'Ева', email: 'eva@test.local' }); const l = { category: 'services', title: 'Лечебный массаж', description: 'Лечебный массаж спины' };
  assert.equal((await u.post('/api/me/service-docs/check', l)).data.need.odd, true);
  assert.equal((await u.post('/api/me/service-docs/check', { ...l, title: 'Такси', description: 'Такси по городу' })).data.need.odd, false, 'разрешение на такси получает и самозанятый');
  await u.req('PUT', '/api/me/service-docs/med', { number: 'Л041-1', holder: 'ИП Иванова' }); assert.equal((await status(u)).kind, 'priv');
  const d = (await admin.get(`/api/admin/users/${u.user.id}`)).data.user.serviceDocs[0]; await admin.post(`/api/admin/service-docs/${d.id}/decide`, { ok: true });
  assert.equal(await status(u), null);
  await u.post('/api/me/business', { name: 'ИП Иванова Ева Петровна', inn: SELF, ogrn: '304500116000157' }); assert.equal((await u.post('/api/me/service-docs/check', l)).data.need.odd, false);
});
