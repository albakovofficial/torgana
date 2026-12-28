'use strict';
// 28.12 (владелец: «иногда не приходит письмо с кодом»): коды — отдельной дорожкой, повтор через секунды, запас писем в час,
// опечатка в адресе видна сразу, прошлый код ещё подходит, «отправили» — только когда письмо правда отправлено.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const mailQueue = require('../lib/mail-queue');
const mailDomain = require('../lib/mail-domain');
const { client, codeOf, registerUser, startServer, startSmtp } = require('./helpers');

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
function queue({ send, ...o }) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE mail_queue (id INTEGER PRIMARY KEY, kind TEXT, to_email TEXT, subject TEXT, html TEXT, text TEXT, headers TEXT DEFAULT '{}', status TEXT DEFAULT 'pending',
    attempts INTEGER DEFAULT 0, next_at INTEGER, last_error TEXT DEFAULT '', created_at INTEGER, sent_at INTEGER)`);
  const q = mailQueue({ db, config: () => ({}), ready: () => true, inlineOf: () => [], send, ...o });
  return { ...q, db, put: (kind, to) => q.add(kind, to, { subject: kind, html: '', text: '' }), row: (to) => db.prepare('SELECT * FROM mail_queue WHERE to_email = ? ORDER BY id DESC').get(to) };
}
const no = (message, smtp, at) => Object.assign(new Error(message), { smtp, at });

describe('очередь писем', () => {
  test('код не ждёт, пока уходят другие письма', async () => {
    const got = []; let free; const slow = new Promise((r) => { free = r; });
    const q = queue({ send: async (_, m) => { if (m.subject === 'digest') await slow; got.push(m.to); } });
    q.put('digest', 'a@x.ru'); await pause(20); q.put('digest', 'b@x.ru'); q.put('code', 'c@x.ru'); await pause(30);
    assert.deepEqual(got, ['c@x.ru'], 'подборки ещё в пути, а код уже ушёл');
    free(); await pause(40);
    assert.deepEqual(got, ['c@x.ru', 'a@x.ru', 'b@x.ru']);
  });
  test('временный отказ — код повторяется через секунды сам; обычное письмо — через минуты', async () => {
    let n = 0;
    const q = queue({ retry: [0.05, 0.05], send: async (_, m) => { if (m.subject !== 'code' || ++n < 3) throw no('Почтовый сервис ответил: 451 попробуйте позже', 451, 'rcpt'); } });
    q.put('code', 'a@x.ru'); q.put('digest', 'b@x.ru'); await pause(300);
    assert.equal(n, 3); assert.equal(q.row('a@x.ru').status, 'sent'); assert.equal(q.row('a@x.ru').last_error, '');
    assert.equal(q.row('b@x.ru').status, 'pending'); assert.ok(q.row('b@x.ru').next_at > Date.now() + 100000);
  });
  test('ящика нет — не повторяем; «превышен предел» тем же кодом — повторяем', async () => {
    let n = 0;
    const q = queue({ retry: [60], send: async (_, m) => { n += 1; throw m.to === 'net@x.ru' ? no('Почтовый сервис отклонил адрес: user unknown', 550, 'rcpt') : no('550 hourly limit exceeded', 550, 'rcpt'); } });
    q.put('code', 'net@x.ru'); q.put('code', 'limit@x.ru'); await pause(40);
    assert.equal(n, 2); assert.equal(q.row('net@x.ru').status, 'failed'); assert.equal(q.row('limit@x.ru').status, 'pending');
  });
  test('последние письма часа — только для кодов; просроченный код не отправляется', async () => {
    const got = []; const q = queue({ hourSoft: 2, send: async (_, m) => { got.push(m.to); } });
    for (const x of ['a', 'b', 'c']) { q.put('digest', `${x}@x.ru`); await pause(10); }
    q.put('code', 'k@x.ru'); await pause(30);
    assert.deepEqual(got, ['a@x.ru', 'b@x.ru', 'k@x.ru']);
    assert.equal(q.row('c@x.ru').status, 'pending', 'подождёт следующего часа');
    q.db.prepare("INSERT INTO mail_queue (kind, to_email, subject, html, text, next_at, created_at) VALUES ('code', 'old@x.ru', 'code', '', '', 0, ?)").run(Date.now() - 26 * 60000);
    await q.tick();
    assert.equal(q.row('old@x.ru').status, 'failed'); assert.match(q.row('old@x.ru').last_error, /устарел/);
  });
});

test('опечатка в адресе: домена нет — подсказка; похож на популярный — переспросить один раз; настоящие не трогаем', async () => {
  const check = mailDomain({ fake: { 'gmial.com': 1, 'mail.com': 1, 'zavod-ufa.ru': 1, 'email.ru': 1 } });
  for (const [d, n] of [['gmail.con', 'gmail.com'], ['mail.ry', 'mail.ru'], ['yandx.ru', 'yandex.ru'], ['iclod.com', 'icloud.com']]) assert.match(await check(`a@${d}`), new RegExp(`Почты «${d}» не бывает. Может быть, ${n}\\?`), d);
  assert.match(await check('a@net-takogo-domena.ru'), /не бывает. Проверьте адрес/);
  for (const d of ['gmail.com', 'mail.ru', 'mail.com', 'email.ru', 'zavod-ufa.ru']) assert.equal(await check(`a@${d}`), '', d);
  assert.match(await check('a@gmial.com', 'я'), /Может быть, gmail.com\? Если всё верно/);
  assert.equal(await check('a@gmial.com', 'я'), '', 'нажал ещё раз — отправляем');
  assert.equal(await mailDomain({ off: true })('a@gmail.con'), '');
});

test('справочник доменов: сервера за записью нет — почты нет; справочник сломан — никому не отказываем', async () => {
  const err = (code) => Promise.reject(Object.assign(new Error(code), { code }));
  const make = (mx, ip = {}) => ({ resolveMx: (d) => (mx[d] ? Promise.resolve(mx[d].map((exchange) => ({ exchange }))) : err(mx.code || 'ENOTFOUND')), resolve4: (h) => (ip[h] ? Promise.resolve([ip[h]]) : err('ENOTFOUND')), resolve6: () => err('ENODATA') });
  const ok = mailDomain({ resolver: make({ 'gmail.com': ['g'], 'jmail.com': ['mx.jmail.com'], 'yanded.ru': ['mx.y'], 'zavod.ru': ['mx.z'], 'zakryto.ru': ['.'] }, { g: '1', 'mx.y': '2', 'mx.z': '3' }) });
  assert.match(await ok('a@jmail.com'), /Почты «jmail.com» не бывает. Может быть, gmail.com/, 'как в журнале SMTP.BZ 24 и 28 декабря');
  assert.match(await ok('a@yanded.ru'), /Может быть, yandex.ru\? Если всё верно/);
  assert.equal(await ok('a@zavod.ru'), '');
  assert.match(await ok('a@zakryto.ru'), /не бывает/);
  const broken = mailDomain({ resolver: make({ code: 'ENODATA' }) });
  assert.equal(await broken('a@zavod.ru'), '', 'справочник не знает и gmail.com — пропускаем');
  assert.equal(await mailDomain({ resolver: make({ code: 'ETIMEOUT' }) })('a@zavod.ru'), '');
});

describe('регистрация целиком', () => {
  let srv; let smtp;
  before(async () => {
    smtp = await startSmtp();
    srv = await startServer({ PUBLIC_URL: 'http://torgana.test', MAIL_TICK_MS: '60', MAIL_DNS: '{"test.local":1}' });
    const admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
    await admin.put('/api/admin/mail', { host: '127.0.0.1', port: smtp.port, security: 'none', user: 'smtp-user', pass: 'smtp-pass', from: 'no-reply@torgana.ru', fromName: 'Торгана' });
  });
  after(async () => { await srv.stop(); smtp.close(); });

  test('опечатка видна на шаге с почтой — и на сайте, и в старых версиях приложения', async () => {
    const c = client(srv.base);
    const r = await c.post('/api/auth/start', { email: 'anna@gmail.con' });
    assert.equal(r.status, 400); assert.match(r.data.error, /Может быть, gmail.com/);
    assert.equal((await c.post('/api/auth/register', { name: 'Анна', email: 'anna@mail.ry', password: 'Password123', consent: true })).status, 400);
    assert.equal(smtp.inbox.length, 0);
  });
  test('два письма: подходит код и из первого, и из второго; третий раз — уже нет', async () => {
    const c = client(srv.base); const codes = () => smtp.inbox.filter((x) => x.to === 'anna@test.local' && /код подтверждения/.test(x.subject));
    await c.post('/api/auth/start', { email: 'anna@test.local' });
    await smtp.waitFor((x) => x.to === 'anna@test.local');
    const db = new DatabaseSync(require('node:path').join(srv.tmp, 'data', 'torgana.db'));
    db.prepare('UPDATE signups SET sent_at = sent_at - 61000').run(); db.close();
    assert.equal((await c.post('/api/auth/code/resend', { email: 'anna@test.local' })).data.ok, true);
    for (let i = 0; i < 60 && codes().length < 2; i++) await pause(50);
    assert.equal(codes().length, 2);
    const [first, second] = codes().map(codeOf);
    assert.ok((await c.post('/api/auth/start/code', { email: 'anna@test.local', code: first })).data.ticket, 'первое письмо пришло позже — код всё равно верный');
    assert.equal((await c.post('/api/auth/start/code', { email: 'anna@test.local', code: second })).status, 400, 'одного кода достаточно, второй погашен');
  });
});
