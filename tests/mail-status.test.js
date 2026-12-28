'use strict';
// 28.12: письмо с кодом вернулось (журнал SMTP.BZ) — человек видит это на шаге с кодом, второй раз на тот же адрес не шлём.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { listOf, reasonOf, refused } = require('../lib/mail-status');
const { client, registerUser, startServer, startSmtp } = require('./helpers');

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('причины — на настоящих отказах из журнала', () => {
  for (const [text, why] of [["550-5.1.1 The email account that you tried to reach does not exist. Please try double-checking the recipient's email address", 'nobox'], ['550 Could not resolve any IP addresses for the MX server for jmail.com', 'domain'],
    ['552 5.2.2 : user is over quota', 'full'], ['550 relay not permitted', 'domain'], ['554 rejected by policy', 'other']]) assert.equal(reasonOf(text), why, text);
});
test('ответ любого вида: список находим, отказом считаем только отказ', () => {
  assert.equal(listOf({ total: 1, data: [{ a: 1 }] }).length, 1); assert.equal(listOf({ data: { total: 1, data: [{ a: 1 }] } }).length, 1); assert.equal(listOf([{ a: 1 }]).length, 1); assert.equal(listOf({ data: [] }).length, 0); assert.equal(listOf(null).length, 0);
  assert.equal(refused({ status: 'return' }), true); assert.equal(refused({ status: 'sent', subject: '550123 — код' }), false);
  assert.equal(refused({ subject: '550123 — код подтверждения' }), false, 'код, начинающийся на 550, — не отказ'); assert.equal(refused({ subject: 'x', message: '552 5.2.2 : user is over quota' }), true);
});

describe('с ключом', () => {
  let srv; let smtp; let api; let admin; let log = []; const seen = [];
  const cfg = (o = {}) => ({ host: '127.0.0.1', port: smtp.port, security: 'none', user: 'smtp-user', pass: 'smtp-pass', from: 'no-reply@torgana.ru', fromName: 'Торгана', ...o });
  before(async () => {
    api = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x'); seen.push([u.pathname, u.searchParams.get('to'), u.searchParams.get('status')]);
      if (req.headers.authorization !== 'good-key') { res.writeHead(401); return res.end('{}'); }
      const rows = log.filter((x) => x.to === u.searchParams.get('to') && x.status === u.searchParams.get('status'));
      res.writeHead(rows.length ? 200 : 404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ total: rows.length, data: rows }));
    });
    await new Promise((r) => { api.listen(0, '127.0.0.1', r); });
    smtp = await startSmtp();
    srv = await startServer({ PUBLIC_URL: 'http://torgana.test', MAIL_TICK_MS: '60', SMTPBZ_API: `http://127.0.0.1:${api.address().port}`, SMTPBZ_WAITS: '0.1,0.1,0.1,0.1' });
    admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
    await admin.put('/api/admin/mail', cfg());
  });
  after(async () => { await srv.stop(); smtp.close(); api.close(); });
  const subjectOf = async (to) => (await smtp.waitFor((x) => x.to === to)).subject;
  const problem = async (c, email, want = true) => { let r; for (let i = 0; i < 40; i++) { r = (await c.get(`/api/auth/letter?email=${email}`)).data.problem; if (!!r === want) break; await pause(50); } return r; };

  test('без ключа журнал не спрашиваем; ключ наружу не отдаём; неверный — сразу видно', async () => {
    const c = client(srv.base); await c.post('/api/auth/start', { email: 'tiho@test.local' }); await pause(300);
    assert.equal(seen.length, 0);
    const bad = (await admin.put('/api/admin/mail', cfg({ apiKey: 'bad-key' }))).data;
    assert.equal(bad.delivery.ok, false); assert.match(bad.delivery.error, /не принял ключ/);
    const good = (await admin.put('/api/admin/mail', cfg({ apiKey: 'good-key' }))).data;
    assert.equal(good.delivery.ok, true);
    const page = (await admin.get('/api/admin/mail')).data;
    assert.equal(page.config.hasKey, true); assert.doesNotMatch(JSON.stringify(page), /good-key/);
    await admin.put('/api/admin/mail', cfg()); assert.equal((await admin.get('/api/admin/mail')).data.config.hasKey, true, 'пустое поле ключ не стирает');
    assert.equal((await client(srv.base).get('/api/admin/mail')).status, 401);
  });
  test('ящика нет: видно на шаге с кодом, «ещё раз» не отправляет зря, в журнале — причина', async () => {
    const c = client(srv.base); await c.post('/api/auth/start', { email: 'net@test.local' });
    log = [{ to: 'net@test.local', status: 'return', subject: await subjectOf('net@test.local'), message: '550-5.1.1 The email account that you tried to reach does not exist' }];
    assert.equal(await problem(c, 'net@test.local'), 'Такого ящика нет — проверьте адрес');
    assert.equal((await client(srv.base).get('/api/auth/letter?email=net@test.local')).data.problem, '', 'чужому не говорим');
    const n = smtp.inbox.length; const r = await c.post('/api/auth/code/resend', { email: 'net@test.local' });
    assert.equal(r.status, 400); assert.match(r.data.error, /Такого ящика нет/); await pause(150); assert.equal(smtp.inbox.length, n);
    assert.match((await admin.get('/api/admin/signups?q=net@test')).data.items[0].letterError, /Такого ящика нет/);
    assert.equal((await admin.get('/api/admin/mail')).data.delivery.returned, 1);
  });
  test('старый возврат с другим кодом — не о нашем письме; обычное письмо — без ошибок', async () => {
    log = [{ to: 'ok@test.local', status: 'return', subject: '000001 — код подтверждения Торганы', message: '552 5.2.2 : user is over quota' }];
    const c = client(srv.base); await c.post('/api/auth/start', { email: 'ok@test.local' }); await subjectOf('ok@test.local'); await pause(700);
    assert.equal((await c.get('/api/auth/letter?email=ok@test.local')).data.problem, '');
  });
});
