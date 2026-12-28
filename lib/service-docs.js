'use strict';
// Документы на услуги (1.144.0, владелец 28.12: «сделай, что в каких-то объявлениях требуем документы»).
// Список услуг и слова — lib/doc-rules.js. Документ — у человека, а не у объявления: указал и проверили один раз, дальше все его
// объявления этого вида выходят без вопросов. Достаточно номера и на кого выдан (модератор сверяет с открытым реестром);
// скан — по желанию, лежит в закрытой папке и стирается через 30 дней после решения.
// Автор: без номера объявление не отправить — или убрать слова, из-за которых он нужен. Модератор: «Документ в порядке»,
// «Не подходит» (объявления — на исправление), «Запросить документы» у любого объявления, «Документы не нужны» (слова обманули).
// listings.doc_kind — какой нужен; doc_by: '' — по словам, moderator — запросил модератор, waived — модератор снял требование.
const { REASON_MAX } = require('./constants');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { RULES, OTHER, RULE, docRuleOf, noticeOf, publicRule } = require('./doc-rules');
const RULES_V = 2; // список изменился — перечитать уже поданные объявления (run)
const docFile = require('./doc-file');

const KEEP_FILES = 30 * 24 * 3600 * 1000;
const MAX_FILES = 3;
const STATUS = { pending: 'на проверке', verified: 'проверен', rejected: 'не подошёл' };

module.exports = function serviceDocs({ route, db, h, dataDir }) {
  const { HttpError, readJson, rateLimit, requireUser, requireAdmin, str, now } = h;
  const on = process.env.DOC_RULES !== '0'; // тесты других разделов
  const DIR = path.join(dataDir, 'service-docs'); // не публичная папка: отдаём только владельцу и модератору
  fs.mkdirSync(DIR, { recursive: true });
  db.exec(`CREATE TABLE IF NOT EXISTS service_docs (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, number TEXT NOT NULL, holder TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, decided_at INTEGER, UNIQUE(user_id, kind));
    CREATE TABLE IF NOT EXISTS service_files (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, file TEXT NOT NULL, mime TEXT NOT NULL,
      size INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_service_files ON service_files(user_id, kind);`);
  if (!db.prepare('PRAGMA table_info(listings)').all().some((c) => c.name === 'doc_kind')) db.exec("ALTER TABLE listings ADD COLUMN doc_kind TEXT NOT NULL DEFAULT ''; ALTER TABLE listings ADD COLUMN doc_by TEXT NOT NULL DEFAULT ''");

  // 1.145.0: ссылка на запись в реестре — у гидов и гостиниц её требует закон.
  if (!db.prepare('PRAGMA table_info(service_docs)').all().some((c) => c.name === 'link')) db.exec("ALTER TABLE service_docs ADD COLUMN link TEXT NOT NULL DEFAULT ''");

  const attrsOf = (l) => { try { return JSON.parse(l.attrs || '{}'); } catch { return {}; } };
  const ruleFor = (l) => (on ? docRuleOf({ category: l.category, subcategory: l.subcategory, title: l.title, description: l.description, attrs: typeof l.attrs === 'string' ? attrsOf(l) : l.attrs }) : null);
  const row = (uid, kind) => db.prepare('SELECT * FROM service_docs WHERE user_id = ? AND kind = ?').get(uid, kind);
  const filesOf = (uid, kind) => db.prepare('SELECT id, name, mime, size FROM service_files WHERE user_id = ? AND kind = ? ORDER BY id').all(uid, kind);
  const view = (d, uid, kind) => (d ? { id: d.id, kind, number: d.number, holder: d.holder, link: d.link, status: d.status, statusText: STATUS[d.status], note: d.note, at: d.created_at, decidedAt: d.decided_at, files: filesOf(uid, kind) } : { kind, status: '', files: filesOf(uid, kind) });

  /** Что с документами у этого объявления: { rule, words, by, doc } или null. */
  function needOf(l) {
    if (!l || !l.doc_kind || !RULE[l.doc_kind]) return null;
    const auto = ruleFor(l);
    return { rule: publicRule(RULE[l.doc_kind]), words: auto && auto.rule.id === l.doc_kind ? auto.words : [], by: l.doc_by, soft: !!(auto && auto.soft && auto.rule.id === l.doc_kind && l.doc_by !== 'moderator'), odd: odd(RULE[l.doc_kind], userOf(l.user_id)), doc: view(row(l.user_id, l.doc_kind), l.user_id, l.doc_kind) };
  }
  /** Перед сохранением: документ указан (или уже не нужен)? Иначе — ошибка с подсказкой; data.needDoc — для карточки на сайте. */
  function check(u, v, l = null) {
    const hit = ruleFor({ category: v.category, subcategory: v.subcategory, title: v.title, description: v.description, attrs: v.attrs || (l ? attrsOf(l) : {}) });
    const same = l && l.title === v.title && l.description === v.description;
    const kind = l && l.doc_by === 'moderator' ? l.doc_kind : l && l.doc_by === 'waived' && same ? '' : hit ? hit.rule.id : '';
    if (!kind) return;
    if (hit && hit.soft && hit.rule.id === kind && !(l && l.doc_by === 'moderator')) return; // зависит от подробностей — решит модератор
    const d = row(u.id, kind);
    if (d && d.status !== 'rejected') return;
    const rule = RULE[kind]; const words = hit && hit.rule.id === kind ? hit.words : [];
    const e = new HttpError(400, `${rule.title}: нужен документ — ${rule.doc[0].toLowerCase()}${rule.doc.slice(1)}. ${d ? `Прошлый не подошёл: ${d.note}. ` : ''}Укажите его номер на torgana.ru: «Настройки» → «Документы»${words.length ? ` или уберите из текста: ${words.map((x) => `«${x}»`).join(', ')}` : ''}.`);
    e.extra = { needDoc: kind }; throw e;
  }
  /** После сохранения: записать, какой документ нужен. */
  function apply(id, keep = false) {
    const l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
    if (!l || l.is_demo) return;
    if (l.doc_by === 'moderator') return; // просил модератор — решит он
    const hit = ruleFor(l);
    if (l.doc_by === 'waived' && hit && hit.rule.id === l.doc_kind && keep) return;
    db.prepare("UPDATE listings SET doc_kind = ?, doc_by = '' WHERE id = ?").run(hit ? hit.rule.id : '', id);
  }
  /** Правка: требование модератора «не нужны» живёт, пока текст прежний. */
  function edited(was, id) {
    const l = db.prepare('SELECT title, description FROM listings WHERE id = ?').get(id);
    if (was.doc_by === 'waived' && was.title === l.title && was.description === l.description) return;
    apply(id);
  }
  /** Публикация: документ должен быть проверен. */
  function assertReady(l) {
    const need = needOf(l);
    if (need && need.by !== 'waived' && need.doc.status !== 'verified') throw new HttpError(400, `Сначала проверьте документ: ${need.rule.doc}. Не нужен — нажмите «Документ не нужен».`);
  }
  /** Покупателю в объявлении — вид проверенного документа (сам он — в ofUser) и предупреждение, которого требует закон. */
  function publicOf(l) {
    const need = needOf(l);
    const ok = need && need.by !== 'waived' && need.doc.status === 'verified'; const rule = need && RULE[need.rule.id];
    const warning = (need && need.by !== 'waived' && rule.warning) || (on ? noticeOf(l) : ''); // предупреждение закон требует и без плашки
    if (!ok) return warning ? { kind: '', warning } : null;
    return { kind: rule.id, warning, entry: rule.link ? { text: `Запись в реестре № ${need.doc.number}, ${need.doc.holder}`, url: need.doc.link } : null };
  }
  /** Покупателю о человеке: проверенные документы, ИП и почта — для плашек «Проверен» и «Документы проверены». Нет документов — null. */
  function ofUser(u) {
    const list = db.prepare("SELECT * FROM service_docs WHERE user_id = ? AND status = 'verified' ORDER BY decided_at DESC").all(u.id)
      .map((d) => { const r = RULE[d.kind]; return { kind: d.kind, title: r.title, doc: r.doc, number: d.number, holder: d.holder, registry: r.registry, url: d.link || r.url || '', at: d.decided_at, lic: !r.paper, badge: r.badge || null }; });
    if (!list.length) return null;
    const { biz } = h.trust.badgesOf(u);
    return { list, biz: biz ? `${{ 'ИП': 'ИП подтверждён', 'Самозанятый': 'Статус самозанятого подтверждён' }[biz.kind] || 'Компания подтверждена'}` : '', email: !!u.email_verified };
  }
  /** Есть проверенная лицензия, которую выдают только ИП и компаниям. */
  const bizOnly = (uid) => db.prepare("SELECT kind FROM service_docs WHERE user_id = ? AND status = 'verified'").all(uid).some((d) => RULE[d.kind] && RULE[d.kind].biz);
  /** Лицензия нужна, а человек не указал, что он ИП или компания: подсказка автору и модератору. */
  const odd = (rule, u) => !!rule.biz && !h.sellerStatus.isBiz(u);
  const userOf = (id) => db.prepare('SELECT biz_kind, biz_status FROM users WHERE id = ?').get(id);
  /** Модератору в карточке человека. */
  const forAdmin = (uid) => db.prepare('SELECT * FROM service_docs WHERE user_id = ? ORDER BY id').all(uid).map((d) => ({ ...view(d, uid, d.kind), rule: publicRule(RULE[d.kind]) }));

  // ---------- автор ----------
  const mine = (u) => ({ rules: RULES.map(publicRule), other: publicRule(OTHER), docs: db.prepare('SELECT * FROM service_docs WHERE user_id = ? ORDER BY id').all(u.id).map((d) => view(d, u.id, d.kind)) });
  route('GET', '/api/me/service-docs', (ctx) => mine(requireUser(ctx)));
  // Подсказка редактору: нужен ли документ этому тексту. Пустой ответ — не нужен.
  route('POST', '/api/me/service-docs/check', async (ctx) => {
    const u = requireUser(ctx); rateLimit(`docs-check:${u.id}`, 600, 60 * 60 * 1000);
    const b = await readJson(ctx.req);
    const l = b.id ? db.prepare('SELECT * FROM listings WHERE id = ? AND user_id = ?').get(parseInt(b.id, 10), u.id) : null;
    const hit = ruleFor({ category: str(b.category, 40), subcategory: str(b.subcategory, 40), title: str(b.title, 200), description: str(b.description, 4000), attrs: b.attrs && typeof b.attrs === 'object' ? b.attrs : {} });
    const kind = l && l.doc_by === 'moderator' ? l.doc_kind : l && l.doc_by === 'waived' && l.description === str(b.description, 4000) ? '' : hit ? hit.rule.id : '';
    if (!kind) return { need: null };
    return { need: { rule: publicRule(RULE[kind]), words: hit && hit.rule.id === kind ? hit.words : [], by: l ? l.doc_by : '', soft: !!(hit && hit.soft && hit.rule.id === kind && !(l && l.doc_by === 'moderator')), odd: odd(RULE[kind], u), doc: view(row(u.id, kind), u.id, kind) } };
  });
  const kindOf = (ctx) => { const k = String(ctx.params.kind); if (!RULE[k]) throw new HttpError(404, 'Такого документа нет в списке'); return k; };
  route('PUT', '/api/me/service-docs/:kind', async (ctx) => {
    const u = requireUser(ctx); rateLimit(`docs:${u.id}`, 40, 60 * 60 * 1000);
    const kind = kindOf(ctx); const b = await readJson(ctx.req);
    const number = str(b.number, 80); const holder = str(b.holder, 160); const link = str(b.link, 300);
    if (number.length < 3 || !/\d/.test(number)) throw new HttpError(400, 'Укажите номер документа — как в реестре');
    if (holder.length < 3) throw new HttpError(400, 'Укажите, на кого выдан документ: название организации или ИП');
    if (link && !/^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$/.test(link)) throw new HttpError(400, 'Ссылка на запись в реестре начинается с https://');
    if (RULE[kind].link && !link) throw new HttpError(400, 'Вставьте ссылку на запись в реестре — её требует закон');
    const d = row(u.id, kind);
    if (d && d.number === number && d.holder === holder && d.link === link && d.status !== 'rejected') return mine(u);
    db.prepare(`INSERT INTO service_docs (user_id, kind, number, holder, link, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)
      ON CONFLICT(user_id, kind) DO UPDATE SET number = excluded.number, holder = excluded.holder, link = excluded.link, status = 'pending', note = '', created_at = excluded.created_at, decided_at = NULL`).run(u.id, kind, number, holder, link, now());
    return mine(u);
  });
  route('DELETE', '/api/me/service-docs/:kind', (ctx) => {
    const u = requireUser(ctx); const kind = kindOf(ctx);
    if (db.prepare("SELECT 1 FROM listings WHERE user_id = ? AND doc_kind = ? AND doc_by != 'waived' AND status IN ('active', 'pending', 'scheduled')").get(u.id, kind)) throw new HttpError(409, 'Документ нужен вашим объявлениям — сначала снимите их');
    dropFiles(u.id, kind); db.prepare('DELETE FROM service_docs WHERE user_id = ? AND kind = ?').run(u.id, kind);
    return mine(u);
  });
  route('POST', '/api/me/service-docs/:kind/file', async (ctx) => {
    const u = requireUser(ctx); rateLimit(`docs-file:${u.id}`, 30, 60 * 60 * 1000);
    const kind = kindOf(ctx); const b = await readJson(ctx.req, 12 * 1024 * 1024);
    saveFile(u.id, kind, b);
    return { files: filesOf(u.id, kind) };
  });
  /** Положить файл в закрытую папку; max = 1 — новый вместо прежнего (справка самозанятого, lib/seller-status.js). */
  function saveFile(uid, kind, b, max = MAX_FILES) {
    const f = docFile(b.data, HttpError);
    if (max === 1) dropFiles(uid, kind); else if (filesOf(uid, kind).length >= max) throw new HttpError(400, `Не больше ${max} файлов — удалите лишние`);
    const file = `${uid}-${crypto.randomBytes(12).toString('hex')}.${f.ext}`;
    fs.writeFileSync(path.join(DIR, file), f.buf, { mode: 0o600 });
    db.prepare('INSERT INTO service_files (user_id, kind, file, mime, size, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(uid, kind, file, f.mime, f.buf.length, str(b.name, 120), now());
  }
  const fileRow = (id, uid) => db.prepare(`SELECT * FROM service_files WHERE id = ?${uid ? ' AND user_id = ?' : ''}`).get(...[parseInt(id, 10), uid].filter((x) => x));
  const send = (f) => {
    let body; try { body = f && fs.readFileSync(path.join(DIR, f.file)); } catch { /* стёрт */ }
    if (!body) throw new HttpError(404, 'Файл не найден');
    return h.file(f.mime, body, `torgana-doc-${f.id}.${f.file.split('.').pop()}`);
  };
  route('GET', '/api/me/service-files/:id', (ctx) => { const u = requireUser(ctx); return send(fileRow(ctx.params.id, u.id)); });
  route('DELETE', '/api/me/service-files/:id', (ctx) => {
    const u = requireUser(ctx); const f = fileRow(ctx.params.id, u.id);
    if (!f) throw new HttpError(404, 'Файл не найден');
    remove([f]); return { files: filesOf(u.id, f.kind) };
  });
  function remove(files) { for (const f of files) { fs.rm(path.join(DIR, f.file), { force: true }, () => {}); db.prepare('DELETE FROM service_files WHERE id = ?').run(f.id); } }
  const dropFiles = (uid, kind) => remove(db.prepare(`SELECT id, file FROM service_files WHERE user_id = ?${kind ? ' AND kind = ?' : ''}`).all(...[uid, kind].filter(Boolean)));

  // ---------- модератор ----------
  route('GET', '/api/admin/service-files/:id', (ctx) => {
    const admin = requireAdmin(ctx); const f = fileRow(ctx.params.id);
    if (f) h.audit(admin, 'service-doc-viewed', { userId: f.user_id }, { kind: f.kind });
    return send(f);
  });
  route('POST', '/api/admin/service-docs/:id/decide', async (ctx) => {
    const admin = requireAdmin(ctx); const b = await readJson(ctx.req);
    const d = db.prepare('SELECT * FROM service_docs WHERE id = ?').get(parseInt(ctx.params.id, 10));
    if (!d) throw new HttpError(404, 'Документ не найден');
    const ok = b.ok === true; const note = str(b.reason, REASON_MAX);
    if (!ok && note.length < 3) throw new HttpError(400, 'Напишите, что не так, — это увидит автор');
    db.prepare('UPDATE service_docs SET status = ?, note = ?, decided_at = ? WHERE id = ?').run(ok ? 'verified' : 'rejected', ok ? '' : note, now(), d.id);
    h.audit(admin, ok ? 'service-doc-ok' : 'service-doc-no', { userId: d.user_id }, { title: RULE[d.kind].doc, number: d.number, ...(ok ? {} : { reason: note }) });
    let back = 0; const push = { документ: RULE[d.kind].doc, вид: RULE[d.kind].title, причина: note };
    if (!ok) for (const { id } of db.prepare("SELECT id FROM listings WHERE user_id = ? AND doc_kind = ? AND doc_by != 'waived' AND status IN ('active', 'pending', 'scheduled')").all(d.user_id, d.kind)) { h.rejectListing(admin, id, `${RULE[d.kind].doc}: ${note}`); back += 1; }
    if (ok || !back) h.alerts.notify(d.user_id, ok ? 'doc-ok' : 'doc-no', push, { url: '/profile/settings#s-docs', tag: `doc-${d.kind}`, icon: 'shield', tone: ok ? 'ok' : 'bad' }); // вернули объявления — причина уже в них
    return { ok: true, status: ok ? 'verified' : 'rejected', returned: back };
  });
  // Запросить документы: объявление — на исправление, причина — официальным текстом; kind — из списка или «другое».
  route('POST', '/api/admin/listings/:id/request-doc', async (ctx) => {
    const admin = requireAdmin(ctx); const id = parseInt(ctx.params.id, 10); const b = await readJson(ctx.req);
    const l = db.prepare("SELECT * FROM listings WHERE id = ? AND status NOT IN ('deleted')").get(id);
    if (!l) throw new HttpError(404, 'Объявление не найдено');
    const kind = RULE[b.kind] ? b.kind : ''; const reason = str(b.reason, REASON_MAX);
    if (!kind) throw new HttpError(400, 'Выберите, какой документ нужен');
    if (reason.length < 3) throw new HttpError(400, 'Напишите, что исправить — это увидит автор');
    const hit = ruleFor(l);
    db.prepare('UPDATE listings SET doc_kind = ?, doc_by = ? WHERE id = ?').run(kind, hit && hit.rule.id === kind ? '' : 'moderator', id);
    h.rejectListing(admin, id, reason, { doc: RULE[kind].doc });
    return { ok: true };
  });
  route('POST', '/api/admin/listings/:id/waive-doc', (ctx) => {
    const admin = requireAdmin(ctx); const id = parseInt(ctx.params.id, 10);
    const l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
    if (!l || !l.doc_kind) throw new HttpError(404, 'Документ и так не нужен');
    db.prepare("UPDATE listings SET doc_by = 'waived' WHERE id = ?").run(id);
    h.audit(admin, 'service-doc-waived', { listingId: id }, { title: l.title, doc: RULE[l.doc_kind].doc });
    return { ok: true };
  });
  /** Опубликованы, а документа нет: кому написать в первую очередь. */
  const MISSING = "l.doc_kind != '' AND l.doc_by != 'waived' AND l.status = 'active' AND NOT EXISTS (SELECT 1 FROM service_docs d WHERE d.user_id = l.user_id AND d.kind = l.doc_kind AND d.status = 'verified')";

  /** Документ прислали из настроек, без объявления на проверке: модератор найдёт человека в «Бизнесе» (условие для таблицы users). */
  const WAITING = "id IN (SELECT d.user_id FROM service_docs d WHERE d.status = 'pending' AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.user_id = d.user_id AND l.doc_kind = d.kind AND l.status = 'pending'))";

  // Раз в 6 часов: сканы, по которым решение принято больше 30 дней назад, стираем — остаётся номер.
  function tick() { remove(db.prepare('SELECT f.id, f.file FROM service_files f JOIN service_docs d ON d.user_id = f.user_id AND d.kind = f.kind WHERE d.decided_at < ?').all(now() - KEEP_FILES)); }
  function run() {
    if (on && db.setting('doc_rules') !== RULES_V) { // новый список — один раз по уже поданным: из поиска не снимаем, модератор видит их в «Без документов»
      for (const { id } of db.prepare("SELECT id FROM listings WHERE status != 'deleted' AND is_demo = 0").all()) apply(id, true);
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('doc_rules', JSON.stringify(RULES_V));
    }
    setInterval(() => { try { tick(); } catch (e) { console.error('service-docs:', e.message); } }, 6 * 3600 * 1000).unref();
  }
  /** Аккаунт стёрт навсегда (lib/account.js). */
  const drop = (uid) => { dropFiles(uid); db.prepare('DELETE FROM service_docs WHERE user_id = ?').run(uid); };
  return { bizOnly, filesOf, saveFile, dropFiles, check, apply, edited, needOf, assertReady, publicOf, ofUser, forAdmin, drop, run, tick, MISSING, WAITING };
};
