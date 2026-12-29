'use strict';

// Поломки, найденные полной проверкой 29.12 (1.150.0), — сценарии в настоящем браузере, чтобы они не вернулись.
// Запуск: node --test tests/scenarios.check.js (нужен playwright; на GitHub — вместе с подачей объявления).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer, registerUser, publish } = require('./helpers');

let srv; let browser; let admin; let anna; let id;
before(async () => {
  srv = await startServer({});
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  anna = await registerUser(srv.base, { name: 'Анна', email: 'anna@test.local' });
  id = await publish(anna, admin, { title: 'Диван угловой', category: 'home', city: 'Казань', price: 9000 });
  browser = await chromium.launch();
});
after(async () => { await browser.close(); await srv.stop(); });

async function page({ user = anna, width = 390, height = 844, store = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'ru-RU' });
  if (user) { const [k, v] = user.cookie.split('='); await ctx.addCookies([{ name: k, value: v, url: srv.base }]); }
  await ctx.addInitScript((o) => { try { localStorage.setItem('tg_cookie', 'necessary'); if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); } } catch { /* нет хранилища */ } }, store);
  await ctx.route((u) => !u.href.startsWith(srv.base), (r) => r.fulfill({ status: 200, body: '' }));
  const p = await ctx.newPage();
  p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  p.open = async (u) => { await p.goto(srv.base + u, { waitUntil: 'networkidle' }); };
  return p;
}

test('ушёл с оплаты и передумал: «Проверяем оплату» — один раз, дальше Торгана работает как обычно', async () => {
  const p = await page({ store: { tg_pay: JSON.stringify({ id: '11111111-2222-3333-4444-555555555555', at: Date.now() }) } });
  await p.open('/');
  assert.match(p.url(), /\/pay\/1111/, 'первый раз показываем, чем закончилась оплата');
  await p.open('/');
  assert.equal(new URL(p.url()).pathname, '/');
  await p.open('/search');
  assert.equal(new URL(p.url()).pathname, '/search');
  await p.context().close();
});

test('подача: сервер не отвечает на подбор названия — не больше трёх попыток', async () => {
  const p = await page({ width: 1280 });
  let asked = 0;
  await p.route('**/api/listings/title', (r) => { asked += 1; r.abort(); });
  await p.open('/new');
  await p.click('[data-cat="electronics"]'); await p.click('#subs [data-sub="phones"]');
  await p.waitForTimeout(1800);
  assert.ok(asked >= 1 && asked <= 2, `за 1,8 с — ${asked}`);
  await p.waitForTimeout(9000);
  assert.ok(asked <= 3, `всего ${asked}`);
  await p.context().close();
});

test('планшет стоя (768): в поиске, разделе и объявлении есть строка поиска и город; на главной — одна', async () => {
  const p = await page({ width: 768, height: 1024 });
  for (const u of ['/search', '/c/home', `/l/${id}`]) {
    await p.open(u);
    assert.ok(await p.locator('.header-search input').isVisible(), `${u}: нет строки поиска`);
    assert.ok(await p.locator('.header-search [data-city-btn]').isVisible(), `${u}: нет города`);
  }
  await p.open('/');
  assert.equal(await p.locator('form.search:visible').count(), 1);
  await p.context().close();
});

test('телефон: последняя кнопка страницы — над нижним меню', async () => {
  const p = await page();
  for (const [u, text] of [['/profile/settings', 'Выйти'], ['/page/terms', 'Реквизиты и контакты']]) {
    await p.open(u);
    const gap = await p.evaluate(async (t) => {
      window.scrollTo(0, 1e6); await new Promise((r) => setTimeout(r, 200));
      const e = [...document.querySelectorAll('#app a, #app button')].filter((x) => x.innerText.trim() === t && x.getClientRects().length).pop();
      return document.querySelector('#bottom-nav').getBoundingClientRect().top - e.getBoundingClientRect().bottom;
    }, text);
    assert.ok(gap >= 0, `${u}: «${text}» на ${-gap} под меню`);
  }
  await p.context().close();
});

test('профиль скрыт: на экране «Профиль скрыт» нет колокольчика, ошибок нет', async () => {
  const boris = await registerUser(srv.base, { name: 'Борис', email: 'boris@test.local' });
  assert.equal((await boris.post('/api/me/deactivate', {})).status, 200);
  assert.equal((await boris.post('/api/auth/login', { email: 'boris@test.local', password: 'Password123' })).status, 200);
  const p = await page({ user: boris, width: 1280 });
  await p.open('/');
  await p.getByRole('heading', { name: 'Профиль скрыт' }).waitFor();
  assert.equal(await p.locator('[data-bell]').count(), 0);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('у «Диалог не найден» нет слов про объявление', async () => {
  const p = await page({ width: 1280 });
  await p.open('/messages/999999');
  assert.ok(!/объявление сняли|уже продали/.test(await p.locator('#app').innerText()));
  await p.context().close();
});

test('реклама пришла чуть позже объявлений — карточки не прыгают', async () => {
  const p = await page();
  const ad = (await (await fetch(`${srv.base}/api/listings`)).json()).items[0];
  await p.route('**/api/ads?*', async (r) => { await new Promise((ok) => setTimeout(ok, 250)); await r.fulfill({ json: { items: [{ ...ad, promo: true }] } }); });
  // где карточка появилась впервые (вместо заглушки) — там и должна остаться
  await p.addInitScript(() => { const look = () => { const e = document.querySelector('#results .card a'); if (e) window.tgTop = Math.round(e.getBoundingClientRect().top); else requestAnimationFrame(look); }; requestAnimationFrame(look); });
  await p.open('/search');
  assert.ok(await p.locator('.ads-row').isVisible());
  const [was, now] = await p.evaluate(() => [window.tgTop, Math.round(document.querySelector('#results .card a').getBoundingClientRect().top)]);
  assert.ok(Math.abs(was - now) <= 2, `карточка уехала: ${was} → ${now}`);
  await p.context().close();
});

test('открыли и закрыли десять объявлений — обработчиков окна не прибавилось', async () => {
  const p = await page();
  await p.addInitScript(() => {
    window.tgSubs = 0; const add = window.addEventListener.bind(window); const rm = window.removeEventListener.bind(window);
    window.addEventListener = (t, ...a) => { if (t === 'resize') window.tgSubs += 1; return add(t, ...a); };
    window.removeEventListener = (t, ...a) => { if (t === 'resize') window.tgSubs -= 1; return rm(t, ...a); };
  });
  await p.open('/search');
  const was = await p.evaluate(() => window.tgSubs);
  for (let i = 0; i < 10; i++) {
    await p.locator('#results .card a').first().click(); await p.waitForSelector('.buy-bar, .price-lg, #gal', { timeout: 5000 }).catch(() => {});
    await p.goBack(); await p.waitForSelector('#results .card');
  }
  assert.equal(await p.evaluate(() => window.tgSubs), was);
  await p.context().close();
});

test('поддержка: чистый лист → вопрос с номером → «Нет» и «Да» → закрыт → новый с начала, прошлый в архиве; у модератора «Ещё разбираемся» и объявление', async () => {
  const p = await page(); const m = await page({ user: admin, width: 1280 }); const state = (t) => p.locator('[data-hd] .sq-st', { hasText: t }).waitFor();
  await p.open(`/messages/support?about=l${id}`); await p.locator('[data-about] .sq-about').waitFor(); await p.locator('.sq-hi').waitFor(); assert.equal(await p.locator('.sq-arch').isVisible(), false, 'архива ещё нет');
  await p.fill('#chat-body', 'Почему отклонили объявление?'); await p.locator('[data-tip] summary', { hasText: 'отклонили' }).waitFor();
  await p.click('.chat-send'); await p.waitForURL(/support\?t=\d+/); await p.locator('[data-top] .sq-about').waitFor(); await state('Открыт'); assert.equal(await p.locator('[data-about] .sq-about, .sq-hi').count(), 0);
  const t = Number(new URL(p.url()).searchParams.get('t')); assert.match(await p.locator('[data-copy]').innerText(), new RegExp(`№ ${1000 + t}`));
  await m.open(`/admin?status=support&t=${t}`); assert.match(await m.locator('.sq-about').getAttribute('href'), new RegExp(`/admin/l/${id}`));
  await m.click('[data-quick="0"]'); assert.equal(await m.locator('[data-work]').getAttribute('aria-pressed'), 'true');
  await m.click('.chat-send'); await p.locator('.msg.in').waitFor(); assert.equal(await p.locator('.sq-ask').count(), 0, 'ещё разбираемся — «Помогло?» не спрашиваем');
  assert.equal(await m.locator('[data-work]').getAttribute('aria-pressed'), 'false');
  await m.fill('#chat-body', 'Уже опубликовали'); await m.click('.chat-send'); await state('Есть ответ');
  await p.click('[data-yes=""]'); await p.locator('.msg.out', { hasText: 'Не помогло' }).waitFor(); await state('Открыт');
  await m.fill('#chat-body', 'Обновите страницу'); await m.click('.chat-send');
  await p.click('[data-yes="1"]'); await p.locator('.sq-end', { hasText: 'Рады, что помогли' }).waitFor(); assert.equal(await p.locator('.chat-form').isVisible(), false, 'в закрытый не пишут');
  await p.click('.sq-end .btn-accent'); await p.locator('.sq-hi').waitFor(); assert.equal(await p.locator('.msg').count(), 0, 'новый — с чистого листа');
  await p.click('.sq-arch'); await p.locator('.sq-row', { hasText: `№ ${1000 + t}, закрыт` }).click(); await p.locator('.sq-end').waitFor(); await p.click('.chat-back'); await p.locator('.sq-list').waitFor();
  assert.deepEqual([...p.errors, ...m.errors], []);
  await p.context().close(); await m.context().close();
});

test('«Поделиться»: название, цена с городом и адрес — по строкам; отменили — ничего не копируем', async () => {
  const p = await page({ user: null });
  await p.addInitScript(() => {
    window.copied = []; window.shared = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.copied.push(t); } } });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.shared.push(d.text); throw Object.assign(new Error('отмена'), { name: 'AbortError' }); } });
  });
  await p.open(`/l/${id}`);
  await p.locator('[data-share]:visible').first().click(); await p.waitForFunction(() => window.shared.length === 1);
  const want = ['Диван угловой', '9 000 ₽, Казань', `${srv.base}/l/${id}`];
  const lines = (t) => t.replace(/\s/g, (c) => (c === '\n' ? c : ' ')).split('\n');
  assert.deepEqual(lines(await p.evaluate(() => window.shared[0])), want);
  await p.waitForTimeout(200); assert.equal(await p.evaluate(() => window.copied.length), 0, 'отмена — не копируем');
  await p.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }));
  await p.locator('[data-share]:visible').first().click(); await p.waitForFunction(() => window.copied.length === 1);
  assert.deepEqual(lines(await p.evaluate(() => window.copied[0])), want);
  await p.context().close();
});
