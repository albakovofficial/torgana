'use strict';

// 1.157.0: push сразу на все телефоны человека — iPhone (lib/apns.js) и Android (lib/android-push.js).
// Тем, кто шлёт уведомления (alerts, пробные из модерации), всё равно, какой у человека телефон.
module.exports = function push({ apns, android }) {
  const all = [apns, android];
  /** Почему человеку сейчас не отправить: '' — хотя бы один его телефон уведомление получит. */
  function blocked(userId) {
    const mine = all.filter((p) => p.count(userId)); const why = (mine.length ? mine : [apns]).map((p) => p.blocked(userId));
    return why.includes('') ? '' : why[0];
  }
  const lastError = () => all.map((p) => p.lastError()).filter(Boolean).sort((a, b) => b.at - a.at)[0] || null;
  return {
    send: async (userId, msg) => (await Promise.all(all.map((p) => p.send(userId, msg)))).reduce((a, b) => a + b, 0),
    count: (userId) => all.reduce((n, p) => n + p.count(userId), 0),
    blocked, lastError, setBadge: (fn) => all.forEach((p) => p.setBadge(fn))
  };
};
