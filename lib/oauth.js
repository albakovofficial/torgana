'use strict';

// Вход через сторонние сервисы закрыт: Яндекс ID и VK ID — с 1.79.0 (13 декабря), Apple — с 1.154.0 (решение владельца
// 29 и 30 декабря). Вход — только почтой и паролем. Осталось одно: прежние привязки к Apple. Они помогают удалить аккаунт без
// пароля (lib/account.js) и стираются, когда человек задаёт свой пароль (lib/session.js), отвязывает Apple или удаляет аккаунт.
module.exports = function oauth({ route, db, h }) {
  const { HttpError, rateLimit, readJson } = h;
  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_accounts (
      provider TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      PRIMARY KEY (provider, provider_id)
    );
    CREATE INDEX IF NOT EXISTS idx_oauth_user ON oauth_accounts(user_id);
    DROP TABLE IF EXISTS oauth_states;
  `);
  db.prepare("DELETE FROM oauth_accounts WHERE provider IN ('yandex', 'vk')").run(); // 1.79.0: Яндекс ID и VK ID убраны

  // Приложения до 2.3 (221) ещё показывают «Войти с Apple». Сначала они просят одноразовый код: откажи мы здесь — приложение
  // напишет «Нет связи». Поэтому код отдаём пустышкой, а объясняем вторым шагом. Токен Apple не читаем и не храним.
  const closed = (ctx) => {
    rateLimit(`oauth:${ctx.ip}`, 30, 10 * 60 * 1000);
    throw new HttpError(400, 'Вход через Apple больше не работает. Войдите по почте: нажмите «Забыли пароль?» и задайте новый');
  };
  route('POST', '/api/auth/apple/nonce', async (ctx) => {
    if ((await readJson(ctx.req)).link) closed(ctx); // «Привязать Apple ID» в настройках — ошибку показывает сразу
    return { nonce: 'closed' };
  });
  route('POST', '/api/auth/apple', closed);

  // Привязанные сервисы — для настроек; отвязать можно, если остаётся пароль или другой сервис (пароль есть всегда).
  const linkedOf = (userId) => db.prepare('SELECT provider FROM oauth_accounts WHERE user_id = ?').all(userId).map((r) => r.provider);
  route('POST', '/api/auth/oauth/:provider/unlink', (ctx) => {
    const u = h.requireUser(ctx);
    db.prepare('DELETE FROM oauth_accounts WHERE user_id = ? AND provider = ?').run(u.id, ctx.params.provider);
    return { linked: linkedOf(u.id) };
  });

  return { linkedOf };
};
