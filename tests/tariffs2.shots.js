'use strict';
// 1.72.0: скриншоты новых экранов «Для бизнеса» (тарифы 2.0) — телефон, светлая и тёмная тема. Запуск: node tests/tariffs2.shots.js <папка>
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const { startServer, registerUser, publish } = require('./helpers');

(async () => {
  const out = process.argv[2] || path.join(__dirname, 'screenshots');
  const ykPay = new Map(); let n = 0;
  const yk = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }).on('end', () => {
      const j = body ? JSON.parse(body) : null; const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.method === 'POST' && req.url === '/payments') { const id = `yk-${++n}`; const p = { id, status: 'pending', amount: j.amount, metadata: j.metadata, confirmation: { type: 'redirect', confirmation_url: `https://yoomoney.test/${id}` } }; ykPay.set(id, p); return send(p); }
      const m = /^\/payments\/(.+)$/.exec(req.url); if (m) return send(ykPay.get(m[1]) || {}); send({});
    });
  });
  await new Promise((r) => yk.listen(0, '127.0.0.1', r));
  const srv = await startServer({ PUBLIC_URL: 'http://torgana.test', YOOKASSA_TEST_BASE: `http://127.0.0.1:${yk.address().port}` });
  try {
    const admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
    const owner = await registerUser(srv.base, { name: 'Котофей', email: 'owner@test.local' });
    const staff = await registerUser(srv.base, { name: 'Анна Кравец', email: 'anna@test.local' });
    const buyer = await registerUser(srv.base, { name: 'Михаил', email: 'misha@test.local' });
    await admin.put('/api/admin/billing', { config: { shopId: '123456', secret: 'test_AbCdEfGhIjKlMnOp', receipts: true, vat: 1, mode: 'full_payment' } });
    const r = await owner.post('/api/my/plan/pay', { plan: 'pro', months: 1, auto: true });
    const id = r.data.url.split('/').pop();
    Object.assign(ykPay.get(id), { status: 'succeeded', payment_method: { type: 'bank_card', id: 'pm-1', saved: true, card: { last4: '4417' } } });
    await owner.post('/api/pay/yookassa', { object: { id } });
    const lid = await publish(owner, admin, { title: 'iPhone 15, 128 ГБ', category: 'electronics', city: 'Казань', price: 64900 });
    await owner.post(`/api/listings/${lid}/boost`, { xl: true, frame: true, tags: ['Как новый'], budget: true });
    await owner.post('/api/my/staff', { email: 'anna@test.local' });
    const inv = (await staff.get('/api/my/staff-invites')).data.items[0];
    await staff.post(`/api/my/staff-invites/${inv.id}/accept`);
    await owner.put('/api/my/autoreply', { on: true });
    const conv = (await buyer.post('/api/conversations', { listingId: lid })).data.id;
    await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Здравствуйте! Есть в наличии?' });
    await staff.post(`/api/conversations/${conv}/messages`, { body: 'Да, в наличии. Можно забрать сегодня до 20:00 или заказать доставку.' });
    await buyer.post(`/api/conversations/${conv}/messages`, { body: 'А доставка в Казань сколько будет стоить?' });
    const browser = await chromium.launch();
    const pages = [['business', '/business', null], ['business-pro', '/business', null, true], ['hub', '/profile/business', owner], ['staff', '/profile/business/staff', owner],
      ['replies', '/profile/business/replies', owner], ['stats', '/profile/business/stats', owner], ['chat-owner', `/messages/${conv}`, owner], ['chat-staff', `/messages/${conv}`, staff], ['hub-staff', '/profile/business', staff]];
    for (const scheme of ['light', 'dark']) {
      for (const [name, url, who, swipe] of pages) {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: scheme });
        if (who) { const [k, v] = who.cookie.split('='); await ctx.addCookies([{ name: k, value: v, url: srv.base }]); }
        await ctx.route((u) => !u.href.startsWith(srv.base), (rt) => rt.fulfill({ status: 200, body: '' }));
        await ctx.addInitScript(() => { try { localStorage.setItem('tg_cookie', 'necessary'); } catch { /* нет */ } });
        const pg = await ctx.newPage();
        const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
        await pg.goto(srv.base + url); await pg.waitForTimeout(900);
        if (name.startsWith('business')) await pg.evaluate(() => document.getElementById('plans').scrollIntoView());
        if (swipe) { await pg.evaluate(() => { const c = document.getElementById('plan-cards'); c.scrollLeft = c.scrollWidth; }); await pg.waitForTimeout(500); }
        await pg.screenshot({ path: path.join(out, `${scheme}-${name}.png`), fullPage: !name.startsWith('chat') && !name.startsWith('business') });
        if (errs.length) console.log(name, scheme, errs);
        await ctx.close();
      }
    }
    // окно оплаты с автопродлением
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'ru-RU' });
    const [k, v] = staff.cookie.split('='); await ctx.addCookies([{ name: k, value: v, url: srv.base }]);
    await ctx.route((u) => !u.href.startsWith(srv.base), (rt) => rt.fulfill({ status: 200, body: '' }));
    const pg = await ctx.newPage(); await pg.goto(`${srv.base}/business`); await pg.waitForTimeout(800);
    await pg.click('[data-buy="pro"]', { force: true }); await pg.waitForTimeout(400); await pg.click('.pay-auto', { force: true }); await pg.waitForTimeout(300);
    await pg.screenshot({ path: path.join(out, 'light-pay.png') });
    await browser.close();
  } finally { await srv.stop(); yk.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
