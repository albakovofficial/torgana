'use strict';
// 28.12 (владелец: «обязательно проверь дублирующие функции»): одинаковых коротких функций в разных местах быть не должно.
// Общие: сервер — lib/util.js, браузер — public/assets/js/core.js и ui.js.
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.js')).map((f) => [`${dir}/${f}`, fs.readFileSync(path.join(ROOT, dir, f), 'utf8')]);

/** Однострочные «const имя = (а, б) => …;» — тело с обезличенными параметрами. */
function shortFns(files) {
  const by = new Map();
  for (const [file, src] of files) src.split('\n').forEach((line, i) => {
    const m = /^\s*(?:export )?const (\w+) = (?:async )?(?:\(([\w, ]*)\)|(\w+)) => (.{30,});(?:\s*\/\/.*)?$/.exec(line); if (!m) return;
    let body = m[4]; (m[2] || m[3] || '').split(',').map((x) => x.trim()).filter(Boolean).forEach((p, k) => { body = body.replace(new RegExp(`(?<![\\w.$])${p}(?!\\w)`, 'g'), `$${k}`); });
    by.set(body, [...(by.get(body) || []), `${m[1]} ${file}:${i + 1}`]);
  });
  return [...by.values()].filter((x) => x.length > 1);
}

test('одинаковых коротких функций нет ни на сервере, ни в браузере', () => {
  assert.deepEqual(shortFns([...read('lib'), ['server.js', fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8')]]), []);
  assert.deepEqual(shortFns(read('public/assets/js')), []);
});
