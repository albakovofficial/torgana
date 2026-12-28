'use strict';
// Кто продаёт (1.146.0, макет владельца 28.12, вид «Плитки»): частное лицо, самозанятый, ИП или компания — плашка в профиле и строка
// в объявлении. ИП и компания — заявка и проверка в lib/trust.js (как раньше). Самозанятый — здесь: ИНН и справка о постановке на учёт
// из «Мой налог»; статус подтверждает сама налоговая (открытый сервис ФНС, ответ «является/не является» по ИНН и дате), имя со справкой
// сверяет модератор. Раз в неделю спрашиваем снова: сняли с учёта — плашка пропадает. Сервис ФНС принимает не больше двух запросов
// в минуту с одного адреса, поэтому запросы идут по очереди; не ответил — модератор проверяет статус сам на npd.nalog.ru.
// Правила (владелец 28.12: «красиво и логически грамотно»): один ИНН — один аккаунт; самозанятый сменил имя, и оно не из справки, — снова
// к модератору; ИП и компании раз в год — на повторную сверку (плашка остаётся); лицензии выдают только ИП и компаниям, поэтому с
// проверенной лицензией «Частное лицо» не пишем; пока заявка не решена, покупатель статуса не видит.
// Частному лицу подтверждать нечего: спокойная строка без печати. Тексты плашки и окна — отсюда, одни для сайта и приложения.
const DAY = 24 * 3600 * 1000;
const FILE = 'npd'; // справка лежит рядом с документами на услуги (service_files): закрытая папка, видят автор и модератор
const FORMS = /^\s*(ООО|ПАО|АО|ЗАО|НАО|АНО|НКО|ГУП|МУП|ФГУП)(?![А-Яа-яЁёA-Za-z])/i;
const NO = 'Налоговая ответила, что этот ИНН не состоит на учёте как самозанятый. Проверьте номер. Если вы встали на учёт сегодня, отправьте заявку завтра.';

module.exports = function sellerStatus({ route, db, h, mailer, npdUrl = 'https://statusnpd.nalog.ru/api/v1/tracker/taxpayer_status', gap = 31000, retry = 60 * 60 * 1000 }) {
  const { HttpError, readJson, rateLimit, requireUser, str, now } = h;
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('npd')) db.exec("ALTER TABLE users ADD COLUMN npd TEXT NOT NULL DEFAULT ''; ALTER TABLE users ADD COLUMN npd_at INTEGER; ALTER TABLE users ADD COLUMN npd_name TEXT NOT NULL DEFAULT ''");
  const userOf = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const day = (t) => new Date(t).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s*г\.$/, '');
  const since = (t) => day(t).split(' ').slice(1).join(' ');

  // ---------- налоговая ----------
  let free = 0; const tried = new Map();
  /** yes — самозанятый, no — нет, down — не ответила (error — почему). */
  async function ask(inn) {
    if (npdUrl === 'off') return { state: 'down', error: 'выключено' };
    const at = Math.max(Date.now(), free); free = at + gap; // не чаще двух запросов в минуту
    if (at > Date.now()) await new Promise((r) => { setTimeout(r, at - Date.now()).unref(); });
    try {
      const r = await fetch(npdUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60000),
        body: JSON.stringify({ inn, requestDate: new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10) }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.status === true) return { state: 'yes' };
      if (r.ok && d.status === false && /не является/i.test(d.message || '')) return { state: 'no' };
      return { state: 'down', error: String(d.message || d.code || `ответ ${r.status}`).slice(0, 160) };
    } catch (e) { return { state: 'down', error: String((e.cause && e.cause.code) || e.name) }; }
  }
  /** Спросить о человеке и записать ответ. quiet — человек сейчас видит ответ на экране, уведомлять не нужно. */
  async function refresh(uid, quiet = () => false) {
    const was = userOf(uid); if (!was || was.biz_kind !== 'self') return;
    tried.set(uid, now());
    const a = await ask(was.biz_inn); const u = userOf(uid);
    if (!u || u.biz_kind !== 'self' || u.biz_inn !== was.biz_inn || !['pending', 'verified'].includes(u.biz_status)) return; // пока ждали, заявку отозвали
    if (a.state === 'down') { if (u.npd !== 'yes') db.prepare('UPDATE users SET npd = ? WHERE id = ?').run(`down: ${a.error}`, uid); console.error('npd:', a.error); return; }
    db.prepare('UPDATE users SET npd = ?, npd_at = ? WHERE id = ?').run(a.state, now(), uid);
    if (a.state === 'yes') return;
    db.prepare("UPDATE users SET biz_status = 'rejected', biz_note = ?, biz_at = ? WHERE id = ?").run(NO, now(), uid);
    if (quiet()) return;
    mailer.notifyAccount(uid, 'biz-rejected', NO);
    h.alerts.notify(uid, 'biz-no', { компания: 'Самозанятый', причина: NO }, { url: '/profile/settings#s-biz', tag: 'biz', icon: 'shield', tone: 'bad' });
  }
  /** Раз в 10 минут: кто давно не проверялся или чью заявку налоговая не успела подтвердить. Справки старше 30 дней после решения стираем. */
  async function tick() {
    for (const { id } of db.prepare("SELECT id FROM users WHERE biz_kind = 'self' AND biz_status IN ('verified', 'rejected') AND biz_at < ? AND id IN (SELECT user_id FROM service_files WHERE kind = ?)").all(now() - 30 * DAY, FILE)) h.serviceDocs.dropFiles(id, FILE);
    const due = db.prepare("SELECT id FROM users WHERE biz_kind = 'self' AND deleted_at IS NULL AND ((biz_status = 'pending' AND npd != 'yes') OR (biz_status = 'verified' AND COALESCE(npd_at, 0) < ?)) ORDER BY npd_at LIMIT 20").all(now() - 7 * DAY)
      .filter(({ id }) => now() - (tried.get(id) || 0) > retry).slice(0, 6);
    for (const { id } of due) await refresh(id);
  }
  function run(ms = 10 * 60 * 1000) { setInterval(() => { tick().catch((e) => console.error('seller-status:', e.message)); }, ms).unref(); }

  /** Имя из профиля — из справки? Порядок слов и отчество не важны, инициалы подходят. */
  const words = (t) => String(t).toLowerCase().replace(/ё/g, 'е').split(/[^а-яa-z-]+/).filter(Boolean);
  const sameName = (name, full) => { const f = words(full); const w = words(name); return w.length > 0 && w.every((x) => (x.length === 1 ? f.some((y) => y[0] === x) : f.includes(x))); };
  /** Имя в профиле поменяли: не из справки — плашка пропадает, пока не посмотрит модератор. */
  function renamed(uid) {
    const u = userOf(uid);
    if (u.biz_kind !== 'self' || u.biz_status !== 'verified' || sameName(u.name, u.npd_name)) return;
    db.prepare("UPDATE users SET biz_status = 'pending', biz_at = ? WHERE id = ?").run(now(), uid);
    h.alerts.notifyAdmins('adm-biz', { компания: `Самозанятый сменил имя: ${u.name}`, инн: u.biz_inn }, { url: `/admin/u/${uid}` }, uid);
  }
  /** Один ИНН — один аккаунт. */
  const taken = (inn, uid) => { if (db.prepare("SELECT 1 FROM users WHERE biz_inn = ? AND biz_status = 'verified' AND id != ?").get(inn, uid)) throw new HttpError(409, 'Этот ИНН уже подтверждён у другого аккаунта. Если он ваш, напишите в поддержку'); };

  // ---------- заявка самозанятого ----------
  route('POST', '/api/me/business/self', async (ctx) => {
    const u = requireUser(ctx); rateLimit(`biz:${u.id}`, 10, 60 * 60 * 1000);
    const b = await readJson(ctx.req, 12 * 1024 * 1024); const inn = String(b.inn || '').replace(/\D/g, '');
    const full = str(b.name, 120).replace(/\s+/g, ' ');
    if (words(full).length < 2 || words(full).some((x) => x.length < 2)) throw new HttpError(400, 'Укажите фамилию, имя и отчество — как в справке');
    if (inn.length !== 12 || !h.trust.innValid(inn)) throw new HttpError(400, 'Проверьте ИНН: у самозанятого в нём 12 цифр');
    taken(inn, u.id);
    if (b.file && b.file.data) h.serviceDocs.saveFile(u.id, FILE, b.file, 1);
    if (!h.serviceDocs.filesOf(u.id, FILE).length) throw new HttpError(400, 'Приложите справку о постановке на учёт — её можно скачать в приложении «Мой налог»');
    if (u.tm_status) h.trust.clearTm(u.id); // галочка бренда — у ИП и компаний
    db.prepare("UPDATE users SET biz_kind = 'self', biz_name = '', biz_inn = ?, biz_ogrn = '', biz_status = 'pending', biz_note = '', biz_at = ?, npd = '', npd_at = NULL, npd_name = ? WHERE id = ?").run(inn, now(), full, u.id);
    let shown = true; // ответ налоговой обычно приходит за секунды — ждём его, но не дольше девяти
    await Promise.race([refresh(u.id, () => shown), new Promise((r) => { setTimeout(r, 9000).unref(); })]); shown = false;
    const x = userOf(u.id);
    if (x.biz_status === 'pending') h.alerts.notifyAdmins('adm-biz', { компания: `Самозанятый ${u.name}`, инн: inn }, { url: `/admin/u/${u.id}` }, u.id);
    return { business: h.trust.bizOf(x) };
  });
  /** Заявку отозвали или отправили как ИП: справка и ответ налоговой больше не нужны. */
  const clear = (uid) => { h.serviceDocs.dropFiles(uid, FILE); db.prepare("UPDATE users SET npd = '', npd_at = NULL, npd_name = '' WHERE id = ?").run(uid); };
  /** Ответ налоговой и справка — автору и модератору. */
  const detailOf = (u) => (u.biz_kind === 'self' ? { fullName: u.npd_name, npd: { state: u.npd.split(':')[0], at: u.npd_at, error: u.npd.startsWith('down') ? u.npd.slice(6) : '' }, files: h.serviceDocs.filesOf(u.id, FILE) } : {});
  /** Что модератор отмечает перед подтверждением самозанятого. */
  const checks = (u) => ({ ...(u.npd === 'yes' ? {} : { npd: 'Проверил на npd.nalog.ru: статус самозанятого действует' }), name: 'Имя в профиле и в справке принадлежит одному человеку', inn: 'ИНН и ФИО в справке те же, что в заявке' });
  /** ИП и компании раз в год сверяем с реестром заново: плашка остаётся, модератор видит их в «Бизнесе» (условие для таблицы users). */
  const RECHECK = "(biz_status = 'verified' AND biz_kind IN ('ip', 'org') AND biz_at < CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 31536000000)";
  const stale = (u) => u.biz_status === 'verified' && u.biz_kind !== 'self' && u.biz_at < now() - 365 * DAY;
  const isBiz = (u) => ['ip', 'org'].includes(u.biz_kind) && ['pending', 'verified'].includes(u.biz_status);

  // ---------- покупателю ----------
  const titleOf = (u) => {
    if (u.biz_kind === 'self') return 'Самозанятый'; if (u.biz_kind === 'ip') return 'ИП';
    const m = FORMS.exec(u.biz_name); if (m) return m[1].toUpperCase();
    return /ограниченной ответственностью/i.test(u.biz_name) ? 'ООО' : /акционерное общество/i.test(u.biz_name) ? 'АО' : 'Компания';
  };
  const REG = 'https://egrul.nalog.ru/index.html'; const NOTE = 'Статус относится к продавцу. Как оформят покупку, уточните в чате.';
  /** Плашка, строка и окно: { kind, title, sub, ok, facts, tip, foot, url }. Ничего не известно (заявка на проверке, пример, магазин) — null. */
  function publicOf(u) {
    if (!u || u.is_demo || h.business.isOfficial(u)) return null;
    if (u.biz_status === 'verified') {
      const title = titleOf(u);
      if (u.biz_kind === 'self') {
        return { kind: 'self', title, ok: true, sub: u.npd === 'yes' ? 'Подтвердила налоговая' : 'Проверил модератор', url: '', foot: `ИНН видит только модератор. ${NOTE}`, tip: 'Самозанятый даёт покупателю чек. Попросите его после оплаты.',
          facts: [['Платит налог как самозанятый', u.npd_at ? `Ответ налоговой от ${day(u.npd_at)}` : 'Сверил модератор'], ['Имя совпало со справкой', `Сверил модератор ${day(u.biz_at)}`], ['Проверяем каждую неделю', 'Если статус снимут, плашка исчезнет']] };
      }
      const ip = u.biz_kind === 'ip'; const reg = ip ? 'ЕГРИП' : 'ЕГРЮЛ';
      return { kind: ip ? 'ip' : 'org', title, ok: true, sub: `Есть в реестре ${reg}`, url: REG, foot: NOTE, tip: `С ${ip ? 'предпринимателем' : 'компанией'} можно заключить договор. Попросите чек после оплаты.`,
        facts: [[u.biz_name, `${ip ? 'ОГРНИП' : 'ОГРН'} ${u.biz_ogrn}`], ['Данные сверил модератор', `С реестром ${reg}, ${day(u.biz_at)}`]] };
    }
    if (u.biz_status || h.business.planOf(u) || h.serviceDocs.bizOnly(u.id)) return null; // заявка не решена, магазин или есть лицензия (её выдают ИП и компаниям): частным лицом не называем
    const sold = db.prepare("SELECT COUNT(*) AS n FROM listings WHERE user_id = ? AND status = 'sold'").get(u.id).n;
    const mail = !!u.email_verified; const tel = !!u.phone_verified;
    return { kind: 'priv', title: 'Частное лицо', ok: false, url: '', foot: 'Почту и телефон покупателям не показываем.',
      sub: mail && tel ? 'Почта и телефон подтверждены' : mail ? 'Почта подтверждена' : tel ? 'Телефон подтверждён' : `На Торгане с ${since(u.created_at)}`,
      facts: [...(mail ? [['Почта подтверждена', 'Кодом из письма']] : []), ...(tel ? [['Телефон подтверждён', 'При входе через Яндекс или VK']] : []), [`На Торгане с ${since(u.created_at)}`, sold ? `Продано: ${sold}` : 'Пока без продаж']],
      tip: 'Статус самозанятого, ИП или компании не указан. Проверьте товар или работу до оплаты: магазинные правила возврата на частных продавцов не действуют.' };
  }
  return { RECHECK, stale, isBiz, renamed, taken, publicOf, detailOf, checks, clear, refresh, tick, run, titleOf };
};
