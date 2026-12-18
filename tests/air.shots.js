'use strict';
// 1.100.0: скриншоты дизайна «Воздух» — свой профиль (без тарифа и «Магазин Про»), страница продавца глазами покупателя,
// окно продвижения, сообщения, меню гостя. Компьютер и телефон, светлая и тёмная тема. Запуск: node tests/air.shots.js <папка>
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const { startServer, registerUser, publish } = require('./helpers');

(async () => {
  const out = process.argv[2] || path.join(__dirname, 'screenshots');
  const only = process.argv[3] ? process.argv[3].split(',') : null;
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
    const shop = await registerUser(srv.base, { name: 'ALBAKOV', email: 'shop@test.local' });
    const plain = await registerUser(srv.base, { name: 'Ирина', email: 'irina@test.local' });
    const buyer = await registerUser(srv.base, { name: 'Михаил', email: 'misha@test.local' });
    await admin.put('/api/admin/billing', { config: { shopId: '123456', secret: 'test_AbCdEfGhIjKlMnOp', receipts: true, vat: 1, mode: 'full_payment' } });
    const r = await shop.post('/api/my/plan/pay', { plan: 'pro', months: 1, auto: true });
    const pid = r.data.url.split('/').pop();
    Object.assign(ykPay.get(pid), { status: 'succeeded', payment_method: { type: 'bank_card', id: 'pm-1', saved: true, card: { last4: '4417' } } });
    await shop.post('/api/pay/yookassa', { object: { id: pid } });
    await shop.put('/api/my/shop', { name: 'ALBAKOV', about: 'Одежда бренда ALBAKOV. Футболки с вышитой монограммой — чёрные, белые и серые.\n\nШьём небольшими партиями из плотного хлопка, вышивку делаем вручную. Размеры от XS до XXL, есть оверсайз.\n\nДоставка по всей России, примерка при получении. Пишите в чат — ответим в течение часа.', address: 'Санкт-Петербург, Невский 1', hours: 'Пн–Пт 10–20', site: 'albakovofficial.ru' });
    await admin.post(`/api/admin/users/${shop.user.id}/shop/review`, { decision: 'approve' }); // 1.108.0: витрина — после проверки
    const l1 = await publish(shop, admin, { title: 'Лонгслив летучая мышь', category: 'personal', city: 'Санкт-Петербург', price: 3199, description: 'Свободный крой, мягкий трикотаж.' });
    await publish(shop, admin, { title: 'Футболка с монограммой', category: 'personal', city: 'Санкт-Петербург', price: 2490 });
    await shop.put('/api/my/shop/pins', { id: l1, pin: true });
    await publish(plain, admin, { title: 'Велосипед детский', category: 'hobby', city: 'Казань', price: 4500 });
    const conv = (await buyer.post('/api/conversations', { listingId: l1 })).data.id;
    await buyer.post(`/api/conversations/${conv}/messages`, { body: 'Здравствуйте! Есть размер M?' });
    const shopId = (await shop.get('/api/me')).data.user.id;
    const plainId = (await plain.get('/api/me')).data.user.id;
    const browser = await chromium.launch();
    const pages = [['me-plain', '/profile', plain], ['me-pro', '/profile', shop], ['pub-shop', `/u/${shopId}`, buyer], ['pub-plain', `/u/${plainId}`, buyer],
      ['promo', '/profile', shop, 'promo'], ['promo-all', '/profile', shop, 'promo-all'], ['messages', '/messages', buyer], ['guest', '/', null, 'menu'],
      ['me-menu', '/profile', shop, 'pmenu'], ['pub-more', `/u/${plainId}`, buyer, 'more'], ['home', '/', buyer], ['home-cats', '/', buyer, 'cats']].filter(([k]) => !only || only.includes(k));
    for (const [dev, vp] of [['desk', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
      for (const scheme of ['light', 'dark']) {
        for (const [name, url, who, act] of pages) {
          const ctx = await browser.newContext({ viewport: vp, isMobile: dev === 'phone', hasTouch: dev === 'phone', deviceScaleFactor: dev === 'phone' ? 2 : 1, locale: 'ru-RU', colorScheme: scheme });
          if (who) { const [k, v] = who.cookie.split('='); await ctx.addCookies([{ name: k, value: v, url: srv.base }]); }
          await ctx.route((u) => !u.href.startsWith(srv.base), (rt) => rt.fulfill({ status: 200, body: '' }));
          await ctx.addInitScript(() => { try { localStorage.setItem('tg_cookie', 'necessary'); } catch { /* нет */ } });
          const pg = await ctx.newPage();
          const errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
          await pg.goto(srv.base + url); await pg.waitForTimeout(1100);
          if (act && act.startsWith('promo')) { await pg.click('[data-boost]'); await pg.waitForTimeout(900); if (act === 'promo-all') { await pg.click('[data-all]'); await pg.waitForTimeout(300); } }
          if (act === 'pmenu') { await pg.click(dev === 'phone' ? '[data-menu-p]' : '[data-menu]'); await pg.waitForTimeout(700); }
          if (act === 'more') { await pg.click('[data-air-more]'); await pg.waitForTimeout(500); }
          if (act === 'menu') { await pg.click(dev === 'phone' ? '.bn [href="/menu"], [data-menu-open], .bn-menu' : '[data-menu]').catch(() => {}); await pg.waitForTimeout(700); }
          if (act === 'cats') { await pg.click('.hb-shelves [data-cat=""]'); await pg.waitForTimeout(500); }
          await pg.screenshot({ path: path.join(out, `${dev}-${scheme}-${name}.png`), fullPage: !act });
          if (errs.length) console.log(dev, scheme, name, errs);
          await ctx.close();
        }
      }
    }
    await browser.close();
  } finally { await srv.stop(); yk.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
