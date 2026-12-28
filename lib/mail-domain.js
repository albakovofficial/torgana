'use strict';
// Опечатка в адресе — самая частая причина «код не пришёл»: письмо уходит на gmial.com или mail.ry. Перед отправкой
// кода (28.12) проверяем, что такая почта бывает: у домена есть почтовый сервер. Не ответил справочник — не мешаем.
const dns = require('node:dns').promises;

const POPULAR = ['gmail.com', 'mail.ru', 'yandex.ru', 'ya.ru', 'bk.ru', 'inbox.ru', 'list.ru', 'icloud.com', 'rambler.ru', 'outlook.com', 'hotmail.com', 'yahoo.com', 'yandex.com', 'internet.ru'];
// Похожи на популярные, но настоящие — не переспрашиваем.
const REAL = new Set([...POPULAR, 'mail.com', 'email.com', 'email.ru', 'ymail.com', 'xmail.ru', 'gmx.com', 'live.com', 'live.ru', 'me.com', 'mac.com', 'vk.com', 'hotmail.ru', 'yahoo.ru', 'yandex.by', 'yandex.kz', 'yandex.uz', 'yandex.ua', 'mail.ua', 'mail.kz', 'mail.by', 'tut.by']);
const ALIAS = { 'gmail.ru': 'gmail.com', 'icloud.ru': 'icloud.com', 'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com', 'yandex.con': 'yandex.com' };

/** Сколько правок между словами: замена, пропуск, лишняя буква, перестановка соседних. */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
function near(domain, max) {
  if (ALIAS[domain]) return ALIAS[domain];
  const best = POPULAR.map((p) => [distance(domain, p), p]).filter(([n, p]) => n <= max && p.length >= 7).sort((a, b) => a[0] - b[0])[0];
  return best ? best[1] : '';
}

/** fake — справочник для тестов: { домен: 1 }; остальных доменов нет. off — не проверять. */
module.exports = function mailDomain({ off = false, fake = null, resolver = new dns.Resolver({ timeout: 1500, tries: 2 }) } = {}) {
  const known = new Map(); // домен → { ok, until }
  const asked = new Map(); // «может быть, gmail.com?» — один раз: нажал ещё раз, значит, адрес верный

  const NONE = ['ENOTFOUND', 'ENODATA'];
  const found = (p) => p.then((a) => a.length > 0, (e) => !NONE.includes(e.code)); // справочник не ответил — считаем, что есть
  const hasIp = async (host) => (await found(resolver.resolve4(host))) || found(resolver.resolve6(host));
  /** Есть почтовый сервер и у него есть адрес (у jmail.com запись есть, а сервера за ней нет — письма вернулись). */
  async function lookup(domain) {
    let mx;
    try { mx = (await resolver.resolveMx(domain)).map((x) => x.exchange).filter((x) => x && x !== '.'); } catch (e) {
      if (e.code === 'ENOTFOUND') return false;
      return e.code === 'ENODATA' ? hasIp(domain) : true;
    }
    return (await Promise.all(mx.slice(0, 3).map(hasIp))).some(Boolean);
  }
  async function exists(domain) {
    if (fake) return !!fake[domain];
    const was = known.get(domain); if (was && was.until > Date.now()) return was.ok;
    const ok = await lookup(domain);
    // Отказываем, только если справочник в порядке: не знает и gmail.com — значит, врёт он, а не человек.
    if (!ok && !(await resolver.resolveMx('gmail.com').then((a) => a.length > 0, () => false))) return true;
    if (known.size > 2000) known.clear();
    known.set(domain, { ok, until: Date.now() + 3600 * 1000 });
    return ok;
  }

  /** Что не так с адресом: текст для человека или ''. */
  return async function check(email, who = '') {
    if (off) return '';
    const domain = email.split('@')[1] || '';
    if (POPULAR.includes(domain)) return '';
    if (!(await exists(domain))) { const n = near(domain, 2); return `Почты «${domain}» не бывает. ${n ? `Может быть, ${n}?` : 'Проверьте адрес.'}`; }
    const n = REAL.has(domain) ? '' : near(domain, 1);
    if (!n) return '';
    const key = `${who}|${email}`; const t = Date.now();
    if (asked.get(key) > t) return '';
    if (asked.size > 2000) asked.clear();
    asked.set(key, t + 10 * 60 * 1000);
    return `Проверьте адрес: «${domain}». Может быть, ${n}? Если всё верно, нажмите ещё раз.`;
  };
};
module.exports.distance = distance;
