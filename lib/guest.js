'use strict';
// 28.12: метка человека без аккаунта — случайная кука браузера или приложения на 30 дней. По ней сервер узнаёт свою
// начатую регистрацию (lib/signup.js) и переписку гостя с поддержкой (lib/support.js). Храним только хеш.
const crypto = require('node:crypto');
const COOKIE = 'tg_guest';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** guest(ctx) — метка или ''; guest(ctx, true) — завести, если ещё нет. */
module.exports = ({ secureCookies }) => function guest(ctx, make = false) {
  const have = ctx.cookies[COOKIE];
  if (/^[a-f0-9]{32}$/.test(have || '')) return sha(have);
  if (!make) return '';
  const raw = crypto.randomBytes(16).toString('hex');
  ctx.cookies[COOKIE] = raw;
  ctx.setCookie(`${COOKIE}=${raw}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}${secureCookies ? '; Secure' : ''}`);
  return sha(raw);
};
