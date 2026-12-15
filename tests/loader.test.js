'use strict';
// Загрузка Торганы (1.98.0): идёт по кругу, пока данных нет; исчезает только после полной заливки знака;
// данные во время «сереет» — шаг до конца и новая заливка, без разворота назад. Раскадровка как в приложении.
const test = require('node:test');
const assert = require('node:assert');

const load = () => import('../public/assets/js/loader.js');

test('без данных загрузка не тает', async () => {
  const { loaderFrame } = await load();
  for (let t = 500; t <= 60000; t += 37) assert.strictEqual(loaderFrame(t, null, false).out, 0);
});

test('данные во время заливки — докрашивается в том же круге', async () => {
  const { fullAfter, loaderFrame, loaderEnd } = await load();
  const done = 2 * 1800 + 300;
  assert.strictEqual(fullAfter(done), 2 * 1800 + 1000);
  assert.strictEqual(loaderFrame(loaderEnd(done, false), done, false).out, 1);
});

test('данные, пока знак сереет — без разворота, новая полная заливка', async () => {
  const { fullAfter, loaderFrame } = await load();
  const done = 1300;
  assert.strictEqual(fullAfter(done), 1800 + 1000);
  let last = 0;
  for (let t = done; t < 1800; t += 10) {
    const { tail } = loaderFrame(t, done, false);
    assert.ok(tail >= last - 1e-9, `хвост не идёт назад (t = ${t})`);
    last = tail;
  }
});

test('тает только целиком цветной знак', async () => {
  const { loaderFrame, loaderEnd } = await load();
  for (let done = 0; done <= 6000; done += 70) {
    for (let t = done; t <= loaderEnd(done, false); t += 20) {
      const f = loaderFrame(t, done, false);
      if (f.out > 0) assert.ok(Math.abs(f.head - f.tail - 1) < 1e-9);
    }
  }
});
