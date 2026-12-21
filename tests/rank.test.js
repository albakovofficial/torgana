'use strict';
// 1.80.0: «Рекомендуемые» (lib/rank.js) — баллы, места продвижения 3, 9, 15…, не больше двух подряд от продавца.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const makeRank = require('../lib/rank');

const DAY = 24 * 3600 * 1000;
const T = Date.UTC(2026, 11, 13, 12);

function base() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, rv_n INTEGER DEFAULT 0, rv_sum INTEGER DEFAULT 0, biz_status TEXT DEFAULT '', avatar TEXT DEFAULT '');
    CREATE TABLE listings (id INTEGER PRIMARY KEY, user_id INTEGER, created_at INTEGER, title TEXT, description TEXT DEFAULT '', attrs TEXT DEFAULT '{}', good_price INTEGER DEFAULT 0, status TEXT DEFAULT 'active');
    CREATE TABLE uploads (file TEXT, listing_id INTEGER);
    CREATE TABLE boosts (listing_id INTEGER, status TEXT, xl INTEGER DEFAULT 0, frame INTEGER DEFAULT 0, tags TEXT DEFAULT '[]');`);
  return db;
}
const add = (db, id, user, ageDays, extra = {}) => {
  db.prepare('INSERT OR IGNORE INTO users (id) VALUES (?)').run(user);
  db.prepare('INSERT INTO listings (id, user_id, created_at, title, description, good_price) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, user, T - ageDays * DAY, extra.title || `Вещь ${id}`, extra.desc || '', extra.good ? 1 : 0);
};
const order = (db, words = []) => makeRank(db).order({ where: "l.status = 'active'", args: [], words, t: T }).ids;

test('свежее выше; хорошее объявление надёжного продавца может обогнать чуть более новое', () => {
  const db = base();
  add(db, 1, 1, 0.1); add(db, 2, 2, 2); add(db, 3, 3, 10);
  assert.deepEqual(order(db), [1, 2, 3]);
  // Объявление 2 (2 дня): фото, описание, «Хорошая цена», продавец с оценкой 4,9 и ИП — выше пустого вчерашнего.
  const db2 = base();
  add(db2, 1, 1, 1); add(db2, 2, 2, 2, { desc: 'Отличное состояние, полный комплект, коробка и чек из магазина', good: true });
  db2.prepare("UPDATE users SET rv_n = 10, rv_sum = 49, biz_status = 'verified', avatar = 'a.jpg' WHERE id = 2").run();
  for (let i = 0; i < 3; i++) db2.prepare('INSERT INTO uploads (file, listing_id) VALUES (?, 2)').run(`f${i}`);
  assert.deepEqual(order(db2), [2, 1]);
});

test('запрос: слово в названии весит больше', () => {
  const db = base();
  add(db, 1, 1, 0.5, { title: 'Шкаф купе' }); add(db, 2, 2, 1, { title: 'Кроссовки Nike' });
  assert.deepEqual(order(db, ['кроссов']), [2, 1]);
});

test('продвижение — на 3-м и 9-м местах; одному продавцу одно платное место на 12', () => {
  const db = base();
  for (let i = 1; i <= 14; i++) add(db, i, 100 + i, i * 0.01); // 14 разных продавцов, 1 — самое новое
  add(db, 50, 7, 20); add(db, 51, 8, 20); // старые, но продвигаемые — разные продавцы
  db.prepare("INSERT INTO boosts (listing_id, status, xl) VALUES (50, 'active', 1), (51, 'active', 1)").run();
  const ids = order(db);
  assert.deepEqual([ids[2], ids[8]].sort(), [50, 51]);
  assert.deepEqual(ids.filter((x) => x < 50), Array.from({ length: 14 }, (_, i) => i + 1), 'остальные — по баллам');
  // Те же два продвигаемых у одного продавца: в первом блоке из 12 — только одно платное место.
  const db2 = base();
  for (let i = 1; i <= 20; i++) add(db2, i, 100 + i, i * 0.01);
  add(db2, 50, 7, 20); add(db2, 51, 7, 20);
  db2.prepare("INSERT INTO boosts (listing_id, status, frame) VALUES (50, 'active', 1), (51, 'active', 1)").run();
  const ids2 = order(db2);
  assert.ok([50, 51].includes(ids2[2]));
  assert.ok(![50, 51].includes(ids2[8]), 'на 9-м месте — не тот же продавец');
  assert.ok([50, 51].includes(ids2[14]), 'второе — в следующем блоке');
});

test('не больше двух подряд от одного продавца', () => {
  const db = base();
  for (let i = 1; i <= 5; i++) add(db, i, 1, i * 0.001); // магазин выложил пять сразу
  add(db, 6, 2, 1); add(db, 7, 3, 1.1);
  const users = order(db).map((id) => (id <= 5 ? 1 : id));
  for (let i = 2; i < users.length; i++) {
    if (users[i] === 1 && users[i - 1] === 1 && users[i - 2] === 1) assert.ok(users.slice(i).every((u) => u === 1), 'три подряд — только когда чужих больше нет');
  }
  assert.deepEqual(users.slice(0, 4), [1, 1, 6, 1]);
});
