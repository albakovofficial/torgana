'use strict';
// Российский ли адрес IPv4: диапазоны, выданные России (RIPE, список ipverse/rir-ip, CC0; собран 25.12.2026).
// lib/ru-nets.txt — «отступ от прошлого диапазона . длина» в 36-ричной записи. Адрес не храним, только сравниваем.
const fs = require('node:fs');
const path = require('node:path');

const FROM = []; const TO = [];
let end = 0;
for (const x of fs.readFileSync(path.join(__dirname, 'ru-nets.txt'), 'utf8').trim().split(' ')) {
  const [gap, len] = x.split('.').map((v) => parseInt(v, 36));
  FROM.push(end + gap); end = end + gap + len; TO.push(end);
}

const LOCAL = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/;

/** true — российский или домашний адрес; IPv6 и непонятный адрес тоже true: лишний раз не мешаем. */
function isRussian(ip) {
  const v4 = String(ip || '').replace(/^::ffff:/i, '');
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(v4) || LOCAL.test(v4)) return true;
  const n = v4.split('.').reduce((s, p) => s * 256 + Number(p), 0);
  let a = 0; let b = FROM.length - 1;
  while (a <= b) {
    const m = (a + b) >> 1;
    if (n < FROM[m]) b = m - 1; else if (n > TO[m]) a = m + 1; else return true;
  }
  return false;
}

module.exports = { isRussian, VPN_WALL: process.env.VPN_WALL === '1' };
