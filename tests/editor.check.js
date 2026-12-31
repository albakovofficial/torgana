'use strict';

// Размещение объявления в настоящем браузере (Chromium через Playwright): фото и видео, раздел и характеристики,
// название из характеристик (1.71.0 — везде, своего нет), VIN, черновик, правка, ошибки без обязательных полей. Запуск: npm run test:ui.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer, registerUser, client } = require('./helpers');

const PHOTO = path.join(__dirname, 'fixtures/photo.jpg');
const PHOTO2 = path.join(__dirname, 'fixtures/photo2.jpg');
// Видео из нужных коробок MP4: длительность сервер берёт из mvhd.
function box(type, body) { const b = Buffer.alloc(8); b.writeUInt32BE(8 + body.length, 0); b.write(type, 4, 'latin1'); return Buffer.concat([b, body]); }
function mp4(seconds) {
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(Math.round(seconds * 1000), 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom\0\0\x02\0isomiso2mp41', 'latin1')), box('mdat', Buffer.alloc(3000, 7)), box('moov', box('mvhd', mvhd))]);
}

let srv; let browser; let seller;
before(async () => {
  assert.ok(fs.existsSync(PHOTO) && fs.existsSync(PHOTO2), 'нет tests/fixtures/photo*.jpg');
  srv = await startServer({});
  await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Олег', email: 'oleg@test.local' });
  browser = await chromium.launch();
});
after(async () => { await browser.close(); await srv.stop(); });

// keep — не убирать черновики прошлой проверки (иначе /new сначала спросит «Продолжить черновик?»).
async function page({ keep = false } = {}) {
  if (!keep) for (const d of (await seller.get('/api/my/drafts')).data.items) await seller.del(`/api/my/draft?id=${d.id}`);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
  const [k, v] = seller.cookie.split('; ').find((x) => x.startsWith('tg_sid=')).split('=');
  await ctx.addCookies([{ name: k, value: v, url: srv.base }]);
  await ctx.addInitScript(() => { try { localStorage.setItem('tg_cookie', 'all'); localStorage.setItem('tg_greet', '1e9'); } catch { /* нет хранилища */ } });
  await ctx.route((u) => !u.href.startsWith(srv.base), (r) => r.fulfill({ status: 200, body: '' }));
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  return p;
}
// На телефоне шаги листают кнопки нижней панели: «Далее» и «На проверку»/«Сохранить».
const next = (p) => p.click('#dock-next');
const send = (p) => p.click('#dock-send');
// 23.12: пять шагов, как в приложении: раздел → фото → характеристики → цена и описание → проверка.
// Выбрали подраздел — редактор сам переходит к фото.
const pick = async (p, cat, sub) => { await p.click(`[data-cat="${cat}"]`); await p.click(`#subs [data-sub="${sub}"]`); await p.locator('#s-photos.cur').waitFor(); };
const at = (p, sid) => p.locator(`#${sid}.cur`).waitFor();
const listing = async (id) => (await seller.get(`/api/listings/${id}`)).data.listing;
// Новое объявление: ответ сервера — и экран «Отправили на проверку» с двумя кнопками (1.134.0).
const sent = async (p) => {
  const [r] = await Promise.all([p.waitForResponse((x) => x.url().endsWith('/api/listings') && x.request().method() === 'POST'), send(p)]);
  const { id } = await r.json();
  await p.getByRole('heading', { name: 'Отправили на проверку' }).waitFor();
  assert.deepEqual(await p.locator('.fd-btns .btn').allTextContents(), ['Мои объявления', 'Подать ещё']);
  return id;
};

test('новое объявление: раздел, два фото и видео, характеристики, цена, город, описание — уходит на проверку', async () => {
  const p = await page();
  await p.goto(`${srv.base}/new`);
  await pick(p, 'hobby', 'books');
  await p.setInputFiles('#file', [PHOTO, PHOTO2]);
  await p.waitForFunction(() => document.querySelectorAll('#photos img').length >= 2);
  await p.setInputFiles('#vfile', { name: 'clip.mp4', mimeType: 'video/mp4', buffer: mp4(5) });
  await p.waitForFunction(() => !document.querySelector('#video-slot .ed-video.uploading, #photos .ed-video.uploading'), null, { timeout: 15000 });
  await next(p); await at(p, 's-specs');
  await p.fill('#at-bookTitle', 'Собрание сочинений');
  await p.fill('#at-author', 'Антон Чехов');
  await p.waitForFunction(() => /Собрание сочинений/.test(document.querySelector('#auto-title').textContent));
  await next(p); await at(p, 's-price');
  await p.fill('#price', '3500');
  await p.fill('#city', 'Казань');
  await p.press('#city', 'Escape');
  await p.fill('#desc', 'Двенадцать томов, издание 1985 года, все в хорошем состоянии.');
  await next(p); await at(p, 's-publish');
  assert.deepEqual(await p.locator('#rv-check li.bad').allTextContents(), [], 'на «Проверке» нет незаполненного обязательного');
  const l = await listing(await sent(p));
  assert.equal(l.title.replace(/\s/g, ' '), '«Собрание сочинений» · Антон Чехов', 'своего названия нет — из характеристик (1.71.0)');
  assert.equal(l.price, 3500);
  assert.equal(l.category, 'hobby');
  assert.equal(l.subcategory, 'books');
  assert.equal(l.city, 'Казань');
  assert.equal(l.status, 'pending');
  assert.equal(l.photos.length, 2);
  assert.ok(l.video, 'видео прикрепилось');
  assert.equal((await seller.get('/api/my/draft')).data.draft, null, 'после отправки черновика нет');
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('машина: раздел по словам, характеристики, название собирается само, VIN', async () => {
  const p = await page();
  await p.goto(`${srv.base}/new`);
  await p.fill('#cat-q', 'продаю машину');
  await p.locator('.ed-guess.best').waitFor();
  assert.match(await p.textContent('.ed-guess.best'), /Автомобили/);
  await p.click('.ed-guess.best');
  await at(p, 's-photos');
  await p.setInputFiles('#file', PHOTO);
  await p.waitForFunction(() => document.querySelectorAll('#photos img').length >= 1);
  await next(p); await at(p, 's-specs');
  await p.click('[data-field="brand"] [data-av="Kia"]');
  await p.fill('#at-model', 'Rio');
  await p.fill('#at-year', '2017');
  await p.fill('#at-mileage', '90000');
  await p.click('[data-field="gearbox"] [data-av="Автомат"]');
  await p.waitForFunction(() => /Kia Rio/.test(document.querySelector('#auto-title').textContent));
  await p.click('#ed-more > summary');
  await p.fill('#vin', 'хта 2190001234567 8'); // русская раскладка и пробелы — поле само приводит к виду VIN
  await next(p); await at(p, 's-price');
  await p.fill('#price', '950000');
  await p.fill('#city', 'Москва');
  await p.press('#city', 'Escape');
  await next(p);
  const l = await listing(await sent(p));
  assert.equal(l.title.replace(/\s/g, ' '), 'Kia Rio · 2017 · автомат');
  assert.equal(l.attrs.mileage, 90000);
  assert.equal(l.vin, 'XTA21900012345678');
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('без раздела дальше не пускает и показывает, что заполнить', async () => {
  const p = await page();
  await p.goto(`${srv.base}/new`);
  await next(p); // на шаге «Что продаёте?» ничего не выбрано
  await assert.doesNotReject(p.locator('#s-cat .ed-err:not([hidden])').waitFor({ timeout: 3000 }));
  assert.match(await p.textContent('#s-cat .ed-err'), /раздел/i);
  assert.equal(await p.locator('#s-cat.cur').count(), 1);
  await p.context().close();
});

test('черновик на сервере: после перезагрузки страница возвращает введённое и шаг; «Удалить» — чистая форма', async () => {
  const p = await page();
  await p.goto(`${srv.base}/new`);
  await pick(p, 'hobby', 'music');
  await p.setInputFiles('#file', PHOTO);
  await p.waitForFunction(() => document.querySelectorAll('#photos img').length >= 1);
  await next(p); await at(p, 's-specs');
  await p.click('[data-field="instrument"] [data-av="Гитара"]');
  await p.fill('#at-model', 'Yamaha F310');
  for (let k = 0; k < 50; k++) { const d = (await seller.get('/api/my/draft')).data.draft; if (d && d.attrs && d.attrs.model === 'Yamaha F310') break; await new Promise((r) => setTimeout(r, 150)); }
  const d = (await seller.get('/api/my/draft')).data.draft;
  assert.equal(d.attrs.model, 'Yamaha F310'); assert.equal(d.step, 2); assert.equal(d.source, 'web');
  await p.reload();
  await p.waitForSelector('#draft-drop');
  await at(p, 's-specs');
  assert.equal(await p.inputValue('#at-model'), 'Yamaha F310');
  await p.click('#draft-drop');
  await p.waitForFunction(() => !document.querySelector('#draft-drop') && document.querySelector('#s-cat.cur'));
  assert.equal((await seller.get('/api/my/draft')).data.draft, null);
  await p.context().close();
});

test('черновик с iPhone открывается на сайте с тем же шагом', async () => {
  await seller.put('/api/my/draft', { source: 'ios', draft: { category: 'hobby', subcategory: 'music', attrs: { instrument: 'Гитара', model: 'Cort AD810' }, city: 'Казань', price: '9000', step: 3 } });
  const p = await page({ keep: true });
  await p.goto(`${srv.base}/new`);
  await p.click('.mls-pick [data-d]'); // «Продолжить черновик?»
  await p.waitForSelector('#draft-drop');
  assert.match(await p.textContent('.ed-draft'), /с iPhone/);
  await at(p, 's-price');
  assert.equal((await p.inputValue('#price')).replace(/\s/g, ''), '9000');
  await p.click('#draft-drop');
  await p.waitForFunction(() => !document.querySelector('#draft-drop'));
  await p.context().close();
});

// 1.139.0: «Черновики» и «Архив» в «Моих объявлениях».
test('черновики и архив: ушли с подачи — черновик в списке; сняли и вернули, «Опубликовать снова» с автопубликацией', async () => {
  const p = await page();
  await p.goto(`${srv.base}/new`);
  await pick(p, 'hobby', 'bikes'); await at(p, 's-photos');
  await p.click('[data-ed-back]'); await at(p, 's-cat'); // «‹» — на шаг назад, с первого шага — выйти (как в приложении, 1.150.0)
  await p.click('[data-ed-back]');
  await p.waitForSelector('.toast:has-text("Сохранено в Черновиках")');
  await p.goto(`${srv.base}/profile?status=drafts`);
  assert.match(await p.innerText('.mls-row'), /Без названия · Велосипеды[\s\S]*Заполнено 1 из 5[\s\S]*Осталось: фото, характеристики, цена и описание/);
  await p.click('.mls-row .air-lact.go');
  await at(p, 's-cat'); // открывается там, где остановились
  const admin = client(srv.base);
  await admin.post('/api/auth/login', { email: 'admin@test.local', password: 'Password123' });
  const id = (await seller.post('/api/listings', { title: 'Самокат', category: 'hobby', city: 'Казань', price: '3000', description: 'Почти новый', draftId: 0 })).data.id;
  await admin.post(`/api/admin/listings/${id}/restore`);
  await p.goto(`${srv.base}/profile`);
  await p.click(`[data-off="${id}"]`);
  await p.click('.rm-sheet [data-r="pause"]'); // 31.12: «Почему снимаете?» — «Сниму на время»
  await p.click('.toast button'); // «Вернуть»
  await p.waitForSelector(`[data-off="${id}"]`);
  await p.click(`[data-off="${id}"]`);
  await p.click('.rm-sheet [data-r="keep"]');
  await p.waitForSelector('.toast.has-act');
  await p.click('.my-seg [data-st="archived"]');
  await p.click(`[data-repost="${id}"]`);
  await p.click('.mls-re .switch');
  await p.click('.mls-re [data-ok]');
  await p.waitForSelector('.toast:has-text("Опубликовано до")');
  const l = await listing(id);
  assert.deepEqual([l.status, l.autoRenew], ['active', true]);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('правка: открывается на «Проверке», новая цена сохраняется, объявление снова на проверке', async () => {
  const id = (await seller.post('/api/listings', { title: 'Велосипед Stels Navigator', category: 'hobby', subcategory: 'bikes', attrs: { bikeType: 'Горный' }, city: 'Казань', price: '15000', description: 'Почти новый' })).data.id;
  const p = await page();
  await p.goto(`${srv.base}/edit/${id}`);
  await at(p, 's-publish');
  // Своё название старого объявления — до правки; в правке поля «Название» нет, оно собирается из характеристик.
  assert.equal(await p.locator('#title').count(), 0);
  await p.click('[data-step="2"]'); await at(p, 's-specs');
  await p.fill('#at-model', 'Stels Navigator 500');
  await p.waitForFunction(() => /Stels Navigator 500/.test(document.querySelector('#auto-title').textContent));
  await p.click('[data-step="3"]'); await at(p, 's-price');
  await p.fill('#price', '13000');
  await send(p);
  await p.waitForURL(new RegExp(`/l/${id}`));
  const l = await listing(id);
  assert.equal(l.title, 'Горный велосипед Stels Navigator 500');
  assert.equal(l.price, 13000);
  assert.equal(l.status, 'pending');
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('видео длиннее минуты: окно обрезки, край двигается, на сервер уходит выбранный кусок', async () => {
  const s = await startServer({ FFMPEG_PATH: 'ffmpeg' }); const long = path.join(s.tmp, 'long.mp4');
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=180x320:r=5:d=90', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuv420p', long]); // VP9: H.264 в тестовом браузере нет
    const u = await registerUser(s.base, { name: 'Олег', email: 'oleg@test.local' });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' }); const [k, v] = u.cookie.split('; ').find((x) => x.startsWith('tg_sid=')).split('=');
    await ctx.addCookies([{ name: k, value: v, url: s.base }]); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`${s.base}/new`); await pick(p, 'electronics', 'phones');
    await p.setInputFiles('#vfile', long); await p.locator('.vt-win').waitFor();
    const t = (x) => p.locator(`[data-t="${x}"]`).textContent();
    assert.deepEqual([await t('a'), await t('b')], ['0:00', '1:00'], 'сначала — первая минута');
    const h = await p.locator('[data-h="a"]').boundingBox(); const w = (await p.locator('.vt-strip').boundingBox()).width;
    await p.mouse.move(h.x + 7, h.y + 30); await p.mouse.down(); await p.mouse.move(h.x + 7 + w * (30 / 90), h.y + 30, { steps: 5 }); await p.mouse.up();
    assert.deepEqual([await t('a'), await t('b')], ['0:30', '1:00']);
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith('/api/videos') && r.method() === 'POST'), p.click('.vt [data-ok]')]);
    const { from, to } = req.postDataJSON(); assert.ok(Math.abs(from - 30) < 1 && Math.abs(to - 60) < 1, `${from}–${to}`);
    await p.locator('[data-vcut]').waitFor(); assert.match(await p.locator('.ed-vinfo').textContent(), /0:(29|30)/);
    await p.click('[data-vcut]'); await p.locator('.vt-win').waitFor(); await p.keyboard.press('Escape'); await p.locator('.vt-win').waitFor({ state: 'detached' });
    assert.equal(await p.locator('.ed-video').count(), 1, 'передумали обрезать ещё раз — видео на месте'); assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await s.stop(); }
});
