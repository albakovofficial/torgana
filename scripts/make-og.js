'use strict';

// Картинка для ссылок в мессенджерах и соцсетях — assets/og.jpg (1200×630): логотип, слоган «Найдётся всё — и все» (1.71.1),
// «Объявления по всей России» и две капсулы. Справа — крупный бледный знак.
//   NODE_PATH=<папка с playwright> node scripts/make-og.js
// Знак — та же сетка 73 × 86,5, что в шапке (MARK в assets/js/icons.js) и в приложении. Значки (favicon.svg, icons/*.png)
// рисует скрипт приложения ci/brand/make_brand.py (torgana-ios). Шрифт Onest встраивается из assets/fonts — без сети.
const fs = require('node:fs');
const path = require('node:path');

const ASSETS = path.join(__dirname, '..', 'public', 'assets');
const BLUE = '#2F6BFF', SMILE = '#FF5A4E';
const mark = (blue, smile) => `<rect x="2.5" width="68" height="19.5" rx="9.75" fill="${blue}"/><rect x="27" width="19" height="54" rx="9.5" fill="${blue}"/>`
  + `<path d="M6.5 66Q36.5 94 66.5 66" fill="none" stroke="${smile}" stroke-width="13" stroke-linecap="round"/>`;
const font = (file, range) => `@font-face{font-family:Onest;font-weight:400 800;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(ASSETS, 'fonts', file)).toString('base64')}) format('woff2');unicode-range:${range}}`;

const og = () => `<html><head><style>${font('onest-cyrillic.woff2', 'U+0400-045F')}${font('onest-latin.woff2', 'U+0000-00FF,U+2014')}
  body{margin:0}.o{position:relative;width:1200px;height:630px;overflow:hidden;box-sizing:border-box;padding:80px 80px;font-family:Onest,sans-serif;color:#161A2B;
  background:linear-gradient(120deg,#F3F6FF 0%,#E6EDFF 100%)}
  .m{position:absolute;right:70px;top:135px;width:310px;opacity:.22}
  .b{display:flex;align-items:baseline;gap:5px;font-size:44px;font-weight:800;letter-spacing:-.5px}.b svg{width:31px;align-self:flex-start;margin-top:15px}
  h1{margin:58px 0 16px;font-size:96px;line-height:1.02;font-weight:800;letter-spacing:-.04em}
  p{margin:0;font-size:38px;font-weight:500;color:#5A6175;letter-spacing:-.01em}
  .c{display:flex;gap:18px;margin-top:46px}.c span{height:62px;display:flex;align-items:center;gap:12px;padding:0 26px;border-radius:999px;background:#fff;
  font-size:27px;font-weight:600;box-shadow:0 0 0 2px #DFE5F5}.c i{width:14px;height:14px;border-radius:50%}
  </style></head><body><div class="o">
  <svg class="m" viewBox="0 0 73 86.5">${mark('#7FA3FF', '#FF9A92')}</svg>
  <div class="b"><svg viewBox="0 0 73 86.5">${mark(BLUE, SMILE)}</svg>органа</div>
  <h1>Найдётся всё —<br>и все</h1>
  <p>Объявления по всей России</p>
  <div class="c"><span><i style="background:${BLUE}"></i>Бесплатно и без лимитов</span><span><i style="background:${SMILE}"></i>Проверка модератором</span></div>
  </div></body></html>`;

async function main() {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.setContent(og());
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(ASSETS, 'og.jpg'), type: 'jpeg', quality: 90, clip: { x: 0, y: 0, width: 1200, height: 630 } });
    console.log('og.jpg — 1200×630');
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
