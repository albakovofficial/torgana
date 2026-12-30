'use strict';
// Вёрстка (24.12, владелец: «слишком долгие проверки»): телефон и компьютер — одновременно, двумя процессами.
//   npm run test:ui   — все страницы: крупные изменения и проверка на GitHub.
//   npm run test:fast — главные страницы и те, чей код менялся (по сравнению с origin/main): мелкие правки.
// UI_ONLY=home,search — только названные страницы.
const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path');

// Проверяем всегда: главные экраны покупателя, продавца и модератора.
const MAIN = ['home', 'home-near', 'search', 'category', 'section-sub', 'listing', 'user', 'login', 'register', 'new', 'profile', 'messages', 'chat', 'favorites', 'settings', 'admin', 'business'];
// Код → ещё страницы. Порядок не важен, совпасть может несколько строк.
const BY_FILE = [
  [/js\/(search|section-page|cards|home|near)\.js/, ['home-near-map', 'search-map', 'search-city', 'search-filters', 'search-trusted', 'search-transport', 'search-cars-filters', 'section-sub-city', 'category-city', 'home-cat', 'search-ad']],
  [/js\/(listing|listing-variants|variants|video-player|photos|sale|price-hint)/, ['listing-reply', 'listing-guest-long', 'listing-pending', 'listing-car', 'listing-car-video', 'listing-offer-modal']],
  [/js\/(editor|catguess|rules)/, ['edit', 'new-errors', 'edit-car', 'edit-flat']],
  [/js\/(auth|authflow|authcard|authsheet|burst|figures|code|figdone|forgot|motion)/, ['login', 'register', 'confirm', 'confirm-code', 'forgot', 'reset-expired', 'settings-login']],
  [/js\/(messages|chat)/, ['chat-rep', 'chat-deal', 'chat-deleted', 'chat-ask', 'chat-risk', 'chat-help-sheet', 'chat-link-leave', 'chat-support', 'support-chat', 'support-new', 'chat-offer-seller', 'chat-offer-modal', 'chat-replies-modal']],
  [/js\/(profile|mylist|myarchive|settings|seller|reviews|badges|trades)/, ['profile-listings', 'my-drafts', 'my-archive', 'profile-rejected', 'profile-empty', 'profile-shop', 'reviews-mine', 'user-rep', 'stats', 'profile-following', 'user-follow', 'menu', 'settings-brand']],
  [/js\/(business|plans|boost|company)/, ['business-pro', 'business-seller', 'biz-hub', 'biz-hub-empty', 'biz-shop', 'biz-stats', 'storefront', 'promote-modal', 'listing-promo', 'pay-ok', 'pay-wait']],
  [/js\/pages\.js/, ['help-page', 'sell-page', 'safety-page', 'support-page', 'rules', 'terms', 'contacts']],
  [/js\/(layout|navbar|footer|router|main)\.js/, ['menu', 'menu-admin', 'menu-guest', 'cookie', 'not-found']],
  [/js\/admin/, ['admin-pending', 'admin-check', 'admin-reports', 'admin-support', 'admin-users', 'admin-user', 'admin-settings', 'admin-log', 'admin-chats', 'admin-home', 'admin-ads', 'admin-payments']]
];

function changed() {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean);
  return [...new Set([...git('diff', '--name-only', 'origin/main'), ...git('ls-files', '--others', '--exclude-standard')])];
}

const env = { ...process.env };
if (process.argv.includes('--fast') && !env.UI_ONLY) {
  const files = changed();
  const names = new Set(MAIN);
  for (const f of files) for (const [re, list] of BY_FILE) if (re.test(f)) list.forEach((n) => names.add(n));
  env.UI_ONLY = [...names].join(',');
  console.log(`Короткая проверка: ${names.size} страниц × телефон и компьютер (изменено файлов: ${files.length}).`);
}

const run = (kind) => new Promise((done) => {
  let out = '';
  const p = spawn(process.execPath, [path.join(__dirname, 'mobile.check.js')], { env: { ...env, UI_KIND: kind } });
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => { process.stdout.write(`\n=== ${kind === 'mobile' ? 'Телефон' : 'Компьютер'}\n${out}`); done(code || 0); });
});
Promise.all([run('mobile'), run('desktop')]).then((codes) => process.exit(codes.some(Boolean) ? 1 : 0));
