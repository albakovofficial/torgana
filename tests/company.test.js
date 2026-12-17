'use strict';
// 1.109.0: подтверждение от самой компании — почта на домене компании (код), владелец домена по реестру
// или TXT-запись в домене; без этого модератор не выдаст галочку бренда.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, startSmtp, registerUser } = require('./helpers');

let srv; let smtp; let admin; let shop; let ip;
const TXT = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cv-')), 'txt.json');
const WHOIS = { 'romashka.ru': 'domain: ROMASHKA.RU\norg: Общество с ограниченной ответственностью "Ромашка"\n', 'ivanov-shop.ru': 'domain: IVANOV-SHOP.RU\nperson: Private Person\n' };
const DAY = 24 * 3600 * 1000;
const inYears = (n) => new Date(Date.now() + n * 365 * DAY).toISOString().slice(0, 10);
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n%%EOF').toString('base64')}`;
const codeIn = (m) => /(\d{6})/.exec(m.subject)[1];
before(async () => {
  smtp = await startSmtp();
  fs.writeFileSync(TXT, '{}');
  srv = await startServer({ COMPANY_CHECK: '1', CV_WHOIS: JSON.stringify(WHOIS), CV_TXT_FILE: TXT });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  shop = await registerUser(srv.base, { name: 'Ольга', email: 'shop@test.local' });
  ip = await registerUser(srv.base, { name: 'Иван', email: 'ivan@test.local' });
  await admin.put('/api/admin/mail', { host: '127.0.0.1', port: smtp.port, security: 'none', user: smtp.user, pass: smtp.pass, from: 'no-reply@torgana.test' });
});
after(async () => { await srv.stop(); await smtp.close(); });

test('без заявки ИНН — нельзя; бесплатный ящик — нельзя', async () => {
  assert.match((await shop.post('/api/me/company/email', { email: 'info@romashka.ru' })).data.error, /ИНН/);
  await shop.post('/api/me/business', { name: 'ООО «Ромашка»', inn: '7707083893', ogrn: '1027700132195' });
  assert.match((await shop.post('/api/me/company/email', { email: 'romashka@gmail.com' })).data.error, /бесплатный ящик/);
});

test('домен на компанию: код с почты → всё подтверждено, галочку можно выдать', async () => {
  const r = await shop.post('/api/me/company/email', { email: 'Info@Romashka.ru' });
  assert.equal(r.data.company.step, 'code');
  const m = await smtp.waitFor((x) => x.to === 'info@romashka.ru' && /подтверждение компании/.test(x.subject));
  assert.equal((await shop.post('/api/me/company/code', { code: '000000' === codeIn(m) ? '111111' : '000000' })).status, 400);
  const ok = (await shop.post('/api/me/company/code', { code: codeIn(m) })).data.company;
  assert.deepEqual([ok.emailOk, ok.whois.match, ok.domainOk, ok.step], [true, true, true, 'done']);
  // бренд: без подтверждения компании выдать было бы нельзя — проверяем через второго продавца ниже
  await shop.post('/api/me/verify-docs', { kind: 'cert', name: 'c.pdf', data: PDF });
  await shop.post('/api/me/verify-docs', { kind: 'letter', name: 'l.pdf', data: PDF });
  assert.equal((await shop.post('/api/me/trademark', { number: '912345', name: 'Ромашка', until: inYears(5) })).status, 200);
  await admin.post(`/api/admin/users/${shop.user.id}/business`, { decision: 'approve', checks: { egrul: true, name: true, ogrn: true } });
  assert.equal((await admin.get(`/api/admin/users/${shop.user.id}`)).data.user.company.domainOk, true);
  assert.equal((await admin.post(`/api/admin/users/${shop.user.id}/trademark`, { decision: 'approve', checks: { registry: true, owner: true, cert: true, letter: true } })).status, 200);
});

test('владелец домена скрыт: без TXT-записи галочку не выдать; запись появилась — подтверждено', async () => {
  await ip.post('/api/me/business', { name: 'ИП Иванов Иван Иванович', inn: '500100732259', ogrn: '304500116000157' });
  await ip.post('/api/me/company/email', { email: 'shop@ivanov-shop.ru' });
  const m = await smtp.waitFor((x) => x.to === 'shop@ivanov-shop.ru');
  const c = (await ip.post('/api/me/company/code', { code: codeIn(m) })).data.company;
  assert.deepEqual([c.emailOk, c.domainOk, c.step], [true, false, 'domain']);
  assert.match(c.record, /^torgana-verify=TG-[0-9A-F]{6}$/);
  await ip.post('/api/me/verify-docs', { kind: 'cert', name: 'c.pdf', data: PDF });
  await ip.post('/api/me/verify-docs', { kind: 'letter', name: 'l.pdf', data: PDF });
  assert.equal((await ip.post('/api/me/trademark', { number: '700001', name: 'Иванов', until: inYears(5) })).status, 200);
  await admin.post(`/api/admin/users/${ip.user.id}/business`, { decision: 'approve', checks: { egrul: true, name: true, ogrn: true } });
  const ALL = { registry: true, owner: true, cert: true, letter: true };
  const no = await admin.post(`/api/admin/users/${ip.user.id}/trademark`, { decision: 'approve', checks: ALL });
  assert.equal(no.status, 400); assert.match(no.data.error, /почту и сайт/);
  fs.writeFileSync(TXT, JSON.stringify({ 'ivanov-shop.ru': [['v=spf1 -all'], [c.record]] }));
  const done = (await ip.post('/api/me/company/check')).data.company;
  assert.deepEqual([done.dnsOk, done.domainOk, done.record], [true, true, null]);
  fs.writeFileSync(TXT, '{}'); // запись удалили — подтверждение остаётся
  assert.equal((await ip.get('/api/me/company')).data.company.domainOk, true);
  assert.equal((await admin.post(`/api/admin/users/${ip.user.id}/trademark`, { decision: 'approve', checks: ALL })).status, 200);
});

test('сравнение названий и разбор реестра доменов', async () => {
  const cv = require('../lib/company-verify');
  assert.ok(cv.sameName('ООО «Северный ветер»', 'Общество с ограниченной ответственностью "Северный Ветер"'));
  assert.ok(!cv.sameName('ООО Ромашка', 'ООО Лютик'));
  assert.deepEqual(await cv.whoisOrg('x.com', async () => ''), { org: '', zone: false });
  assert.equal((await cv.whoisOrg('a.ru', async () => 'domain: A.RU\norg: ООО "А"\n')).org, 'ООО "А"');
});
