'use strict';
// 1.109.0: подтверждение от самой компании (холст 17.12, решение владельца): к документам и выписке ФНС — доступ к
// почте и сайту компании. Шаги: рабочая почта на домене компании (не бесплатный ящик) → код из письма подтверждается сам;
// домен .ru/.рф/.su — смотрим запись о владельце в реестре доменов (организация совпала с проверенной компанией — готово);
// владелец скрыт или не совпал — TXT-запись «torgana-verify=<код заявки>» в настройках домена: сервер проверяет её сам
// каждую минуту, после подтверждения запись можно удалить. Галочку бренда модератор выдаёт только с подтверждённой почтой
// и доменом (lib/trust.js). Любая смена почты сбрасывает шаги.
const dns = require('node:dns').promises;
const net = require('node:net');

const FREE = new Set(['mail.ru', 'inbox.ru', 'list.ru', 'bk.ru', 'internet.ru', 'gmail.com', 'googlemail.com', 'yandex.ru', 'ya.ru', 'yandex.com', 'yandex.by',
  'yandex.kz', 'narod.ru', 'rambler.ru', 'ro.ru', 'lenta.ru', 'autorambler.ru', 'myrambler.ru', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com',
  'me.com', 'mac.com', 'yahoo.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.net', 'aol.com', 'zoho.com', 'tutanota.com', 'mail.com', 'qip.ru', 'pochta.ru']);
const WHOIS = { ru: 'whois.tcinet.ru', su: 'whois.tcinet.ru', 'xn--p1ai': 'whois.tcinet.ru' };
const DAY = 24 * 3600 * 1000;

// Название для сравнения: без формы (ООО, ИП…), кавычек, регистра и «ё».
function norm(s) {
  return ` ${String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"'“”„.,()]/g, ' ')} `
    .replace(/общество с ограниченной ответственностью|индивидуальный предприниматель|публичное акционерное общество|акционерное общество/g, ' ')
    .replace(/\s(ооо|ип|ао|пао|зао|оао|llc|ltd)(?=\s)/g, ' ').replace(/\s+/g, ' ').trim();
}
const sameName = (a, b) => { const x = norm(a); const y = norm(b); return x.length >= 2 && y.length >= 2 && (x === y || x.includes(y) || y.includes(x)); };

/** Запрос к WHOIS-серверу по порту 43 (зона .ru/.рф/.su). Ответ — текст или '' (нет связи — не страшно, есть DNS-запись). */
function whoisRaw(domain, host, timeout = 8000) {
  return new Promise((resolve) => {
    let out = '';
    const s = net.createConnection({ host, port: 43 });
    const done = () => { s.destroy(); resolve(out); };
    s.setTimeout(timeout, done);
    s.on('connect', () => s.write(`${domain}\r\n`));
    s.on('data', (d) => { out += d.toString('utf8'); if (out.length > 64 * 1024) done(); });
    s.on('end', done); s.on('error', done);
  });
}
/** Владелец домена по реестру: org — организация или '' (частное лицо, скрыт, другая зона). */
async function whoisOrg(domain, raw = whoisRaw) {
  const zone = domain.split('.').pop();
  const host = WHOIS[zone];
  if (!host) return { org: '', zone: false };
  const text = await raw(domain, host);
  const m = /^\s*org:\s*(.+)$/im.exec(text);
  return { org: m ? m[1].trim() : '', zone: true, found: /domain:/i.test(text) };
}

module.exports = function companyVerify({ route, db, h, mailer, deps = {} }) {
  const { HttpError, readJson, requireUser, now } = h;
  // Тесты: без сети — реестр доменов из CV_WHOIS (JSON «домен → ответ»), записи домена — из файла CV_TXT_FILE.
  const fs = require('node:fs');
  const resolveTxt = deps.resolveTxt || (process.env.CV_TXT_FILE ? async (d) => { try { return JSON.parse(fs.readFileSync(process.env.CV_TXT_FILE, 'utf8'))[d] || []; } catch { return []; } } : (d) => dns.resolveTxt(d));
  const raw = deps.whoisRaw || (process.env.CV_WHOIS !== undefined ? async (d) => { try { return JSON.parse(process.env.CV_WHOIS)[d] || ''; } catch { return ''; } } : whoisRaw);
  // Требовать подтверждение компании для галочки бренда (в тестах выключено, кроме tests/company.test.js).
  const required = process.env.COMPANY_CHECK !== '0';
  for (const [c, t] of [['cv_email', "TEXT NOT NULL DEFAULT ''"], ['cv_email_at', 'INTEGER'], ['cv_domain', "TEXT NOT NULL DEFAULT ''"],
    ['cv_whois_org', "TEXT NOT NULL DEFAULT ''"], ['cv_whois_at', 'INTEGER'], ['cv_dns_at', 'INTEGER'], ['cv_started', 'INTEGER']]) {
    if (!db.prepare('SELECT 1 FROM pragma_table_info(\'users\') WHERE name = ?').get(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${t}`);
  }
  const userById = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const recordOf = (u) => `torgana-verify=${h.trust.codeOf(u)}`;
  const companyName = (u) => u.biz_name || u.name;

  /** Состояние для продавца и модератора. */
  function stateOf(u) {
    if (!u.cv_email) return { step: 'email', email: '', record: null };
    const whoisMatch = !!(u.cv_whois_org && sameName(u.cv_whois_org, u.biz_name));
    const domainOk = whoisMatch || !!u.cv_dns_at;
    return {
      step: !u.cv_email_at ? 'code' : domainOk ? 'done' : 'domain',
      email: u.cv_email, emailOk: !!u.cv_email_at, emailAt: u.cv_email_at || null, domain: u.cv_domain,
      whois: u.cv_whois_at ? { org: u.cv_whois_org, match: whoisMatch } : null,
      dnsOk: !!u.cv_dns_at, dnsAt: u.cv_dns_at || null, record: u.cv_email_at && !domainOk ? recordOf(u) : null, domainOk
    };
  }
  const confirmed = (u) => { if (!required) return true; const s = stateOf(u); return !!(s.emailOk && s.domainOk); };

  async function checkWhois(u) {
    try {
      const r = await whoisOrg(u.cv_domain, raw);
      db.prepare('UPDATE users SET cv_whois_org = ?, cv_whois_at = ? WHERE id = ?').run(r.org, now(), u.id);
    } catch { /* реестр недоступен — остаётся запись в домене */ }
  }
  async function checkDns(u) {
    if (!u.cv_domain || u.cv_dns_at) return false;
    let rows = [];
    try { rows = await resolveTxt(u.cv_domain); } catch { return false; }
    const want = recordOf(u);
    if (!rows.some((parts) => parts.join('').trim() === want)) return false;
    db.prepare('UPDATE users SET cv_dns_at = ? WHERE id = ?').run(now(), u.id);
    return true;
  }

  route('GET', '/api/me/company', (ctx) => ({ company: stateOf(userById(requireUser(ctx).id)) }));

  // Шаг 1: почта на домене компании. Нужна заявка на проверку бизнеса (ИНН) — иначе непонятно, чью компанию подтверждаем.
  route('POST', '/api/me/company/email', async (ctx) => {
    const u = userById(requireUser(ctx).id);
    h.rateLimit(`cv:${u.id}`, 10, 60 * 60 * 1000);
    if (!['pending', 'verified'].includes(u.biz_status) || u.biz_kind === 'self') throw new HttpError(400, 'Сначала отправьте данные компании или ИП — ИНН и ОГРН');
    const email = String((await readJson(ctx.req)).email || '').trim().toLowerCase();
    const m = /^[^\s@]+@([a-z0-9.-]+\.[a-zа-яё0-9-]{2,})$/i.exec(email);
    if (!m || email.length > 120) throw new HttpError(400, 'Проверьте адрес почты');
    const domain = m[1].replace(/^www\./, '');
    if (FREE.has(domain)) throw new HttpError(400, 'Это бесплатный ящик — укажите почту на домене вашего сайта, например info@ваш-сайт.ru');
    if (!mailer.ready()) throw new HttpError(503, 'Отправка писем пока не настроена — напишите в поддержку');
    if (email !== u.cv_email) {
      db.prepare('UPDATE users SET cv_email = ?, cv_email_at = NULL, cv_domain = ?, cv_whois_org = \'\', cv_whois_at = NULL, cv_dns_at = NULL, cv_started = ? WHERE id = ?').run(email, domain, now(), u.id);
    }
    const r = mailer.sendCompanyCode(u, email, companyName(u));
    return { sent: r.sent, wait: r.wait, company: stateOf(userById(u.id)) };
  });

  // Шаг 2: код из письма — приложение и сайт отправляют его сами, как только введена шестая цифра.
  route('POST', '/api/me/company/code', async (ctx) => {
    const u = userById(requireUser(ctx).id);
    if (!u.cv_email) throw new HttpError(400, 'Сначала укажите почту компании');
    const r = mailer.checkCompanyCode(u, u.cv_email, String((await readJson(ctx.req)).code || '').trim());
    if (r !== 'ok') throw new HttpError(400, { bad: 'Код не подошёл', expired: 'Код устарел — отправьте новый', tries: 'Слишком много попыток — отправьте новый код', none: 'Отправьте код ещё раз' }[r]);
    db.prepare('UPDATE users SET cv_email_at = ? WHERE id = ?').run(now(), u.id);
    await checkWhois(userById(u.id)); // шаг 3 — сразу: на кого оформлен домен
    await checkDns(userById(u.id));
    return { company: stateOf(userById(u.id)) };
  });

  // Шаг 3, если владелец домена скрыт: запись в домене. Экран спрашивает сам (раз в 20 секунд), сервер — раз в минуту.
  route('POST', '/api/me/company/check', async (ctx) => {
    const u = userById(requireUser(ctx).id);
    h.rateLimit(`cvdns:${u.id}`, 120, 60 * 60 * 1000);
    if (u.cv_email_at) await checkDns(u);
    return { company: stateOf(userById(u.id)) };
  });

  // Раз в минуту — записи в доменах тех, кто начал не позже недели назад и ещё не подтвердил сайт.
  async function tick() {
    const rows = db.prepare('SELECT * FROM users WHERE cv_email_at IS NOT NULL AND cv_dns_at IS NULL AND cv_domain != \'\' AND cv_started > ? LIMIT 50').all(now() - 7 * DAY);
    for (const u of rows) if (!sameName(u.cv_whois_org, u.biz_name)) await checkDns(u);
  }
  if (!deps.noTimer) setInterval(() => { tick().catch(() => {}); }, 60 * 1000).unref();

  return { stateOf, confirmed, tick, norm, sameName, whoisOrg, FREE };
};
module.exports.norm = norm;
module.exports.sameName = sameName;
module.exports.whoisOrg = whoisOrg;
