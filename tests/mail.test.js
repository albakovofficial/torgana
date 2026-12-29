'use strict';

// Письма: подключение почты в модерации, подтверждение email, восстановление пароля,
// уведомления о сообщениях и решениях модерации, отписка, ошибки почтового сервиса.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, startSmtp, client, registerUser, publish, codeOf } = require('./helpers');

let srv; let smtp; let admin; let anna; let boris;
const link = (mail, path) => {
  const m = new RegExp(`https?://[^"\\s]+${path}\\?[^"\\s<]+`).exec(mail.html);
  assert.ok(m, `в письме нет ссылки ${path}`);
  return new URL(m[0].replace(/&amp;/g, '&'));
};

before(async () => {
  smtp = await startSmtp();
  srv = await startServer({ PUBLIC_URL: 'http://torgana.test', MAIL_TICK_MS: '150', CHAT_NOTIFY_DELAY_MS: '300', CHAT_NOTIFY_GAP_MS: '60000' });
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
});
after(async () => { await srv.stop(); await smtp.close(); });

const mailCfg = (over = {}) => ({ host: '127.0.0.1', port: smtp.port, security: 'none', user: smtp.user, pass: smtp.pass, from: 'no-reply@torgana.test', fromName: 'Торгана', ...over });

test('пока почта не подключена — восстановление пароля недоступно и скрыто', async () => {
  const g = client(srv.base);
  assert.equal((await g.get('/api/config')).data.mail, false);
  assert.equal((await g.post('/api/auth/forgot', { email: 'admin@test.local' })).status, 503);
});

test('раздел «Почта»: только модератор, пароль не возвращается, проверка письмом', async () => {
  assert.equal((await client(srv.base).put('/api/admin/mail', mailCfg())).status, 401);
  assert.equal((await admin.put('/api/admin/mail', mailCfg({ from: 'не-почта' }))).status, 400);
  const saved = await admin.put('/api/admin/mail', mailCfg());
  assert.equal(saved.status, 200);
  assert.equal(saved.data.config.pass, undefined);
  assert.equal(saved.data.config.hasPass, true);
  assert.equal((await client(srv.base).get('/api/config')).data.mail, true);

  // Пустой пароль при повторном сохранении не стирает сохранённый.
  await admin.put('/api/admin/mail', mailCfg({ pass: '' }));
  const t = await admin.post('/api/admin/mail/test', { to: 'owner@test.local' });
  assert.equal(t.status, 200);
  const m = await smtp.waitFor((x) => x.to === 'owner@test.local');
  assert.equal(m.subject, 'Проверка почты Торганы');
  assert.match(m.from, /Торгана <no-reply@torgana\.test>/);
  assert.match(m.html, /Почта работает/);
  assert.match(m.text, /Почта работает/);
  const st = await admin.get('/api/admin/mail');
  assert.ok(st.data.stats.recent.some((r) => r.kind === 'test' && r.status === 'sent'));
});

test('уведомления с no-reply: ответы уходят в поддержку, в шапке логотип, в подвале адрес поддержки', async () => {
  assert.equal((await admin.get('/api/admin/mail')).data.config.replyTo, 'support@test.local', 'по умолчанию — SUPPORT_EMAIL');
  await admin.post('/api/admin/mail/test', { to: 'reply@test.local' });
  let m = await smtp.waitFor((x) => x.to === 'reply@test.local');
  assert.match(m.headers, /^Reply-To: <support@test\.local>$/m);
  assert.match(m.html, /<img src="cid:tg-logo" width="34" height="34" alt="Т"/, 'логотип вложен в письмо');
  assert.match(m.headers, /^Content-Type: multipart\/related; type="multipart\/alternative"/m);
  assert.match(m.html, /mailto:support@test\.local/);
  assert.match(m.text, /ответьте на это письмо или напишите на support@test\.local/);
  const logo = await fetch(`${srv.base}/assets/icons/mail-logo.png`);
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get('content-type'), 'image/png');

  // Свой адрес для ответов; неверный — понятная ошибка; адрес поддержки снова — значит «по умолчанию».
  assert.equal((await admin.put('/api/admin/mail', mailCfg({ replyTo: 'не-почта' }))).status, 400);
  assert.equal((await admin.put('/api/admin/mail', mailCfg({ replyTo: 'Help@Test.local' }))).data.config.replyTo, 'help@test.local');
  await admin.post('/api/admin/mail/test', { to: 'reply2@test.local' });
  m = await smtp.waitFor((x) => x.to === 'reply2@test.local');
  assert.match(m.headers, /^Reply-To: <help@test\.local>$/m);
  await admin.put('/api/admin/mail', mailCfg({ replyTo: 'support@test.local' }));
  assert.equal((await admin.get('/api/admin/mail')).data.config.replyTo, 'support@test.local');
});

test('если адрес для ответов совпадает с отправителем — Reply-To не добавляется', () => {
  const { buildMessage } = require('../lib/smtp');
  const raw = buildMessage({ from: 'support@torgana.ru', replyTo: 'support@torgana.ru', to: 'a@b.ru', subject: 'x', text: 'x', html: 'x' });
  assert.doesNotMatch(raw, /Reply-To/);
  assert.match(buildMessage({ from: 'no-reply@torgana.ru', replyTo: 'support@torgana.ru', to: 'a@b.ru', subject: 'x', text: 'x', html: 'x' }), /\r\nReply-To: <support@torgana\.ru>\r\n/);
});

test('неверный пароль почты — понятная ошибка', async () => {
  await admin.put('/api/admin/mail', mailCfg({ pass: 'wrong' }));
  const r = await admin.post('/api/admin/mail/test', { to: 'owner@test.local' });
  assert.equal(r.status, 502);
  assert.match(r.data.error, /не принял логин или пароль/);
  await admin.put('/api/admin/mail', mailCfg());
});

test('регистрация: без кода из письма войти нельзя; код — 6 цифр, логотип внутри письма, только кнопки', async () => {
  const c = client(srv.base);
  const r = await c.post('/api/auth/register', { name: 'Анна', email: 'anna@test.local', password: 'Password123', consent: true });
  assert.deepEqual(r.data, { needCode: true, email: 'anna@test.local' });
  assert.ok(!/tg_sid/.test(c.cookie), 'сессии нет до кода');
  assert.equal((await c.get('/api/me')).data.user, null);
  const m = await smtp.waitFor((x) => x.to === 'anna@test.local' && /код подтверждения/.test(x.subject));
  const code = codeOf(m);
  assert.match(m.html, new RegExp(`>${code}<`));
  assert.match(m.html, /src="cid:tg-logo"/);
  assert.match(m.headers, /multipart\/related/);
  assert.ok(!/Если кнопка не нажимается/.test(m.html));
  assert.equal((await c.post('/api/auth/login', { email: 'anna@test.local', password: 'Password123' })).data.needCode, true, 'вход тоже просит код');
  const wrong = code === '000000' ? '111111' : '000000';
  assert.equal((await c.post('/api/auth/code', { email: 'anna@test.local', code: wrong })).status, 400);
  const ok = await c.post('/api/auth/code', { email: 'anna@test.local', code });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.emailVerified, true);
  assert.equal((await client(srv.base).post('/api/auth/code', { email: 'anna@test.local', code })).status, 400, 'код одноразовый: почта уже подтверждена');
  anna = c;
  const again = client(srv.base);
  assert.ok((await again.post('/api/auth/login', { email: 'anna@test.local', password: 'Password123' })).data.user, 'подтверждённая почта — вход сразу');
});

test('код: 5 неверных попыток, повторная отправка не чаще раза в минуту', async () => {
  const c = client(srv.base);
  await c.post('/api/auth/register', { name: 'Борис', email: 'boris@test.local', password: 'Password123', consent: true });
  const m = await smtp.waitFor((x) => x.to === 'boris@test.local' && /код/.test(x.subject));
  const wait = await c.post('/api/auth/code/resend', { email: 'boris@test.local' });
  assert.ok(wait.data.wait > 0 && wait.data.wait <= 60);
  const n = smtp.inbox.filter((x) => x.to === 'boris@test.local').length;
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(smtp.inbox.filter((x) => x.to === 'boris@test.local').length, n, 'раньше минуты новый код не шлём');
  const wrong = codeOf(m) === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) assert.match((await c.post('/api/auth/code', { email: 'boris@test.local', code: wrong })).data.error, /Неверный код/);
  assert.match((await c.post('/api/auth/code', { email: 'boris@test.local', code: wrong })).data.error, /Слишком много попыток/);
  assert.equal((await c.post('/api/auth/code', { email: 'boris@test.local', code: codeOf(m) })).status, 400, 'после 5 ошибок верный код тоже не принимается');
  // 28.12: отправлять нечего — говорим прямо; раньше отвечали «отправили», и человек ждал письма зря.
  assert.match((await c.post('/api/auth/code/resend', { email: 'nobody@test.local' })).data.error, /введите почту ещё раз/);
  // Начал заново в другом браузере — сразу новый код.
  boris = client(srv.base);
  await boris.post('/api/auth/register', { name: 'Борис', email: 'boris@test.local', password: 'Password123', consent: true });
  let last; for (let i = 0; i < 60; i++) { last = smtp.inbox.filter((x) => x.to === 'boris@test.local'); if (last.length > n) break; await new Promise((r) => setTimeout(r, 50)); }
  assert.equal((await boris.post('/api/auth/code', { email: 'boris@test.local', code: codeOf(last.at(-1)) })).data.user.emailVerified, true);
});

test('восстановление пароля', async () => {
  const g = client(srv.base);
  const other = client(srv.base);
  await other.post('/api/auth/login', { email: 'anna@test.local', password: 'Password123' });

  const n = smtp.inbox.length;
  const yes = await g.post('/api/auth/forgot', { email: 'ANNA@test.local' });
  const no = await g.post('/api/auth/forgot', { email: 'nobody@test.local' });
  assert.equal(yes.data.ok, true);
  assert.equal(no.status, 404);
  assert.match(no.data.error, /Аккаунта с такой почтой нет/, 'письма не будет — так и скажем (28.12)');
  const m = await smtp.waitFor((x) => smtp.inbox.indexOf(x) >= n && x.to === 'anna@test.local' && /пароля/.test(x.subject));
  assert.ok(!smtp.inbox.slice(n).some((x) => x.to === 'nobody@test.local'));
  const token = link(m, '/reset').searchParams.get('token');

  assert.equal((await g.get(`/api/auth/reset?token=${token}`)).data.valid, true);
  assert.equal((await g.get(`/api/auth/reset?token=${'0'.repeat(64)}`)).data.valid, false);
  assert.equal((await g.post('/api/auth/reset', { token, password: '123' })).status, 400);
  // 1.153.0: раньше входил через Apple — после своего пароля привязки больше нет.
  const db = new DatabaseSync(path.join(srv.tmp, 'data', 'torgana.db')); db.exec('PRAGMA busy_timeout = 5000');
  db.prepare("INSERT INTO oauth_accounts (provider, provider_id, user_id, email, created_at) SELECT 'apple', 'a1', id, email, 0 FROM users WHERE email = 'anna@test.local'").run(); db.close();
  const ok = await g.post('/api/auth/reset', { token, password: 'New-password-1' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.data.user.oauth, []);
  assert.equal(ok.data.user.email, 'anna@test.local');
  assert.equal((await g.post('/api/auth/reset', { token, password: 'Another-pass1' })).status, 400, 'ссылка одноразовая');
  assert.equal((await other.get('/api/me')).data.user, null, 'другие сессии завершены');
  assert.equal((await client(srv.base).post('/api/auth/login', { email: 'anna@test.local', password: 'Password123' })).status, 401);
  assert.equal((await anna.post('/api/auth/login', { email: 'anna@test.local', password: 'New-password-1' })).status, 200);
});

test('восстановление пароля по коду из письма (1.92.0)', async () => {
  await registerUser(srv.base, { name: 'Вера', email: 'vera@test.local', smtp });
  const g = client(srv.base);
  const n = smtp.inbox.length;
  const sent = await g.post('/api/auth/forgot', { email: 'vera@test.local' });
  assert.equal(sent.data.wait, 30);
  const m = await smtp.waitFor((x) => smtp.inbox.indexOf(x) >= n && x.to === 'vera@test.local' && /нового пароля/.test(x.subject));
  const code = codeOf(m);
  assert.match(code, /^\d{6}$/);
  assert.ok(link(m, '/reset'), 'в письме есть и запасная ссылка');
  const again = await g.post('/api/auth/forgot', { email: 'vera@test.local' });
  assert.ok(again.data.wait > 0 && again.data.wait <= 30, 'раньше 30 секунд новый код не шлём');
  // Нет такого аккаунта — тот же ответ, что на неверный код.
  assert.match((await g.post('/api/auth/forgot/code', { email: 'nobody@test.local', code })).data.error, /Неверный код/);
  const wrong = code === '000000' ? '111111' : '000000';
  assert.match((await g.post('/api/auth/forgot/code', { email: 'vera@test.local', code: wrong })).data.error, /Неверный код/);
  const ok = await g.post('/api/auth/forgot/code', { email: 'vera@test.local', code });
  assert.match(ok.data.token, /^[a-f0-9]{64}$/);
  assert.equal((await g.post('/api/auth/forgot/code', { email: 'vera@test.local', code })).status, 400, 'код одноразовый');
  const r = await g.post('/api/auth/reset', { token: ok.data.token, password: 'Code-reset-26' });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.email, 'vera@test.local');
  assert.equal((await client(srv.base).post('/api/auth/login', { email: 'vera@test.local', password: 'Code-reset-26' })).status, 200);
});

test('новое сообщение → одно письмо получателю, не чаще раза в 15 минут', async () => {
  const lid = await publish(anna, admin, { title: 'Детская коляска Cybex', category: 'personal', city: 'Казань', price: '12000' });
  const c = await boris.post('/api/conversations', { listingId: lid });
  const n = smtp.inbox.length;
  await boris.post(`/api/conversations/${c.data.id}/messages`, { body: 'Здравствуйте! Ещё продаётся?' });
  const m = await smtp.waitFor((x) => smtp.inbox.indexOf(x) >= n && x.to === 'anna@test.local' && /Новое сообщение/.test(x.subject));
  assert.match(m.html, /Ещё продаётся/);
  assert.match(m.html, /Борис/);
  assert.match(m.html, new RegExp(`http://torgana\\.test/messages/${c.data.id}"`));
  assert.match(m.headers, /List-Unsubscribe: <http:\/\/torgana\.test\/api\/unsubscribe\?t=[a-f0-9]{32}&k=messages>/);
  assert.match(m.headers, /List-Unsubscribe-Post: List-Unsubscribe=One-Click/);

  await boris.post(`/api/conversations/${c.data.id}/messages`, { body: 'И доставка возможна?' });
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(smtp.inbox.slice(n).filter((x) => x.to === 'anna@test.local' && /Новое сообщение/.test(x.subject)).length, 1);

  // Прочитанное до отправки письма — не дублируем на почту.
  const c2 = await anna.post('/api/conversations', { listingId: await publish(boris, admin, { title: 'Велосипед', category: 'hobby', city: 'Казань' }) });
  await anna.post(`/api/conversations/${c2.data.id}/messages`, { body: 'Добрый день' });
  await boris.get(`/api/conversations/${c2.data.id}`);
  await new Promise((r) => setTimeout(r, 900));
  assert.ok(!smtp.inbox.slice(n).some((x) => x.to === 'boris@test.local' && /Новое сообщение/.test(x.subject)));
});

test('решения модерации приходят письмом; отписка в один клик', async () => {
  let n = smtp.inbox.length;
  const id = (await anna.post('/api/listings', { title: 'Ремонт квартир', category: 'services', city: 'Казань' })).data.id;
  await admin.post(`/api/admin/listings/${id}/restore`);
  await smtp.waitFor((x) => smtp.inbox.indexOf(x) >= n && /Объявление опубликовано: Ремонт квартир/.test(x.subject));
  n = smtp.inbox.length;
  await admin.post(`/api/admin/listings/${id}/reject`, { reason: 'Контакты в тексте объявления' });
  const rej = await smtp.waitFor((x) => smtp.inbox.indexOf(x) >= n && /Объявление нужно исправить: Ремонт квартир/.test(x.subject));
  assert.match(rej.html, /Контакты в тексте объявления/);
  assert.match(rej.html, /\/edit\//);

  await anna.post(`/api/listings/${id}/appeal`, { text: 'В тексте нет контактов, это название компании.' });
  n = smtp.inbox.length;
  assert.equal((await admin.post(`/api/admin/listings/${id}/appeal-deny`, { reason: 'Номер телефона в третьей строке' })).status, 200);
  const den = await smtp.waitFor((x) => smtp.inbox.indexOf(x) >= n && /Апелляция отклонена/.test(x.subject));
  assert.match(den.html, /Номер телефона в третьей строке/);
  const own = (await anna.get(`/api/listings/${id}`)).data.listing;
  assert.equal(own.appealReply, 'Номер телефона в третьей строке');
  assert.equal((await anna.post(`/api/listings/${id}/appeal`, { text: 'Ещё раз прошу пересмотреть решение.' })).status, 400, 'повторная апелляция после ответа — нет');

  // Отписка «в один клик» из почтового клиента
  const u = new URL(/List-Unsubscribe: <([^>]+)>/.exec(den.headers)[1]);
  const r = await fetch(`${srv.base}${u.pathname}${u.search}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal(r.status, 200);
  assert.equal((await anna.get('/api/me')).data.user.notifyModeration, false);
  n = smtp.inbox.length;
  await admin.post(`/api/admin/listings/${id}/restore`);
  await new Promise((r2) => setTimeout(r2, 600));
  assert.ok(!smtp.inbox.slice(n).some((x) => x.to === 'anna@test.local'), 'после отписки писем о модерации нет');

  // Включить обратно в настройках
  await anna.patch('/api/me', { notifyModeration: true });
  n = smtp.inbox.length;
  await admin.post(`/api/admin/listings/${id}/reject`, { reason: 'Неверная категория' });
  await admin.post(`/api/admin/listings/${id}/restore`);
  await smtp.waitFor((x) => smtp.inbox.indexOf(x) >= n && /Объявление снова опубликовано/.test(x.subject));
  assert.equal((await client(srv.base).post('/api/unsubscribe', { t: 'x', k: 'all' })).status, 400);
});

test('письмо не ушло — повтор, затем «не доставлено» в журнале', async () => {
  // Новый человек: у Бориса код для нового пароля уже был меньше 30 секунд назад — второй не уйдёт (1.92.0).
  await registerUser(srv.base, { name: 'Глеб', email: 'gleb@test.local', smtp });
  await admin.put('/api/admin/mail', mailCfg({ port: 1 }));
  await boris.post('/api/me/verify').catch(() => {});
  await client(srv.base).post('/api/auth/forgot', { email: 'gleb@test.local' });
  await new Promise((r) => setTimeout(r, 500));
  const st = (await admin.get('/api/admin/mail')).data.stats;
  const r = st.recent.find((x) => x.kind === 'reset' && x.to_email === 'gleb@test.local');
  assert.ok(r && r.status === 'pending' && r.attempts >= 1 && /Нет связи/.test(r.last_error), JSON.stringify(r));
  await admin.put('/api/admin/mail', mailCfg());
});

// 1.47.2: отзывы убраны с сайта — ни писем о них, ни шаблона, ни отписки «от отзывов».
test('писем об отзывах нет', async () => {
  const { T } = require('../lib/emails');
  assert.equal(T.review, undefined);
  const me = (await boris.get('/api/me')).data.user;
  assert.equal(me.notifyReviews, undefined);
});

// 1.41.0: подборка за день без сохранённых поисков — кнопка ведёт туда, о чём письмо.
test('подборка за день: снижение цен — кнопка «Избранное», подписки — «Мои подписки»', () => {
  const { T } = require('../lib/emails');
  const row = { listing_id: 7, title: 'Велосипед', price: 9000, city: 'Казань', photo: '' };
  const base = { base: 'https://torgana.test', support: 'support@test.local', name: 'Анна', unsubscribe: 'https://torgana.test/unsubscribe?t=x' };
  const prices = T.digest({ ...base, prices: [{ ...row, old: 12000 }] });
  assert.equal(prices.subject, 'Цена снижена: Велосипед');
  assert.match(prices.html, /https:\/\/torgana\.test\/favorites/);
  assert.doesNotMatch(prices.html + prices.text, /поиск/i);
  const follow = T.digest({ ...base, prices: [], follows: [{ id: 3, name: 'Борис', unsubscribe: 'u', items: [row] }] });
  assert.equal(follow.subject, 'Новое у продавца Борис: 1');
  assert.match(follow.html, /\/profile\/following/);
  const both = T.digest({ ...base, prices: [{ ...row, old: 12000 }], follows: [{ id: 3, name: 'Борис', unsubscribe: 'u', items: [row] }] });
  assert.equal(both.subject, 'Новое в подписках (1) и снижение цен');
});
