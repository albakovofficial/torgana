'use strict';
// С какого устройства запрос: «Chrome, Windows», «iPhone 15 Pro». Одно место для входа в аккаунт (lib/sign-in.js) и в модерацию (lib/ops.js).
const { str } = require('./util');

const OS = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Mac OS X|Macintosh/, 'Mac'], [/Windows/, 'Windows'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']];
const BROWSER = [[/YaBrowser/, 'Яндекс Браузер'], [/Edg(e|A|iOS)?\//, 'Edge'], [/OPR\/|OPT\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox\/|FxiOS\//, 'Firefox'], [/Chrome\/|CriOS\//, 'Chrome'], [/Safari\//, 'Safari']];
// Модели iPhone по обозначению Apple: приложение присылает «iPhone16,1», название — здесь, чтобы новые модели не ждали обновления приложения.
const IPHONE = { '10,1': '8', '10,4': '8', '10,2': '8 Plus', '10,5': '8 Plus', '10,3': 'X', '10,6': 'X', '11,2': 'XS', '11,4': 'XS Max', '11,6': 'XS Max', '11,8': 'XR', '12,1': '11', '12,3': '11 Pro', '12,5': '11 Pro Max', '12,8': 'SE',
  '13,1': '12 mini', '13,2': '12', '13,3': '12 Pro', '13,4': '12 Pro Max', '14,4': '13 mini', '14,5': '13', '14,2': '13 Pro', '14,3': '13 Pro Max', '14,6': 'SE', '14,7': '14', '14,8': '14 Plus', '15,2': '14 Pro', '15,3': '14 Pro Max',
  '15,4': '15', '15,5': '15 Plus', '16,1': '15 Pro', '16,2': '15 Pro Max', '17,3': '16', '17,4': '16 Plus', '17,1': '16 Pro', '17,2': '16 Pro Max', '17,5': '16e', '18,3': '17', '18,1': '17 Pro', '18,2': '17 Pro Max', '18,4': 'Air' };
const modelName = (id) => { const m = /^(iPhone|iPad|iPod)(\d+,\d+)$/.exec(id); return m ? (m[1] === 'iPhone' && IPHONE[m[2]] ? `iPhone ${IPHONE[m[2]]}` : m[1]) : id; };
const find = (list, ua, no) => (list.find(([re]) => re.test(ua)) || [0, no])[1];

/** { name, app, phone }: название для человека, приложение ли это и телефон ли. Приложение присылает модель в X-Torgana-Device. */
function deviceOf(req) {
  const ua = String(req.headers['user-agent'] || ''); const os = find(OS, ua, '');
  if (/^TorganaApp\//.test(ua)) {
    let model = '';
    try { model = decodeURIComponent(String(req.headers['x-torgana-device'] || '')); } catch { /* битая кодировка */ }
    return { name: modelName(str(model.replace(/[^\p{L}\p{N} .,()+_-]/gu, ''), 40)) || (os === 'Android' ? 'Android' : 'iPhone'), app: true, phone: true };
  }
  const browser = find(BROWSER, ua, '');
  return { name: [browser, os].filter(Boolean).join(', ') || 'Неизвестное устройство', app: false, phone: /^(iPhone|iPad|Android)$/.test(os) };
}

module.exports = { deviceOf };
