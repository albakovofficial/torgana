'use strict';

// 23.12: 1.118.0 не вставал на боевой базе — там остался уникальный индекс idx_users_first_no (времён медали),
// а SQLite не удаляет колонку, пока она в индексе. Теперь колонки удаляются вместе со своими индексами (dropColumn).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer } = require('./helpers');

test('старая база: колонки медали и уровня с индексами удаляются при запуске, сайт встаёт', async () => {
  const first = await startServer();
  const file = path.join(first.tmp, 'data', 'torgana.db');
  const db = new DatabaseSync(file);
  db.exec(`ALTER TABLE users ADD COLUMN first_no INTEGER;
    CREATE UNIQUE INDEX idx_users_first_no ON users(first_no);
    ALTER TABLE users ADD COLUMN rep_level INTEGER DEFAULT 0;
    CREATE INDEX idx_users_rep ON users(rep_level);
    ALTER TABLE users ADD COLUMN medal_form TEXT;
    CREATE INDEX idx_users_medal ON users(medal_form, first_no);`);
  db.close();
  const srv = await first.restart();   // перезапуск на той же базе — миграции при старте
  try {
    const check = new DatabaseSync(file);
    const cols = check.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    const idx = check.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'users'").all().map((i) => i.name);
    check.close();
    for (const c of ['first_no', 'rep_level', 'medal_form']) assert.ok(!cols.includes(c), `колонка ${c} удалена`);
    for (const i of ['idx_users_first_no', 'idx_users_rep', 'idx_users_medal']) assert.ok(!idx.includes(i), `индекс ${i} удалён`);
    assert.equal((await fetch(`${srv.base}/api/config`)).status, 200);
  } finally { await srv.stop(); }
});
