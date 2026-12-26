'use strict';
// «Выключите VPN» (1.131.0): российский ли адрес и что отвечает сервер.
const test = require('node:test');
const assert = require('node:assert/strict');
const { isRussian } = require('../lib/ru-nets');
const { startServer } = require('./helpers');

test('адрес: российские сети, заграничные, домашние и непонятные', () => {
  for (const ip of ['77.88.8.8', '46.148.229.106', '::ffff:77.88.8.8', '2.56.24.0', '2.56.27.255']) assert.equal(isRussian(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2.56.28.0', '2.56.23.255', '188.114.96.1']) assert.equal(isRussian(ip), false, ip);
  for (const ip of ['127.0.0.1', '192.168.1.5', '', undefined, '2a02:6b8::1', 'что-то']) assert.equal(isRussian(ip), true, String(ip));
});

test('/api/net и /api/config; окно выключено, VPN_WALL=1 включает', async () => {
  for (const [env, wall] of [[{}, false], [{ VPN_WALL: '1' }, true]]) {
    const srv = await startServer({ TRUST_PROXY: '1', ...env });
    try {
      const net = (ip) => fetch(`${srv.base}/api/net`, { headers: { 'x-forwarded-for': ip } }).then((r) => r.json());
      assert.deepEqual(await net('8.8.8.8'), { wall, ru: false });
      assert.deepEqual(await net('8.8.8.8, 77.88.8.8'), { wall, ru: true }, 'верим только последнему адресу — его пишет nginx');
      assert.equal((await fetch(`${srv.base}/api/config`).then((r) => r.json())).vpnWall, wall);
    } finally { await srv.stop(); }
  }
});
