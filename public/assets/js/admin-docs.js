// Модерация: документ на услугу — у объявления и в карточке человека (1.144.0).
import { $$, api, dateLong, html, raw } from './core.js';
import { ic } from './icons.js';
import { reasonModal, toast } from './ui.js';
import { DOC_STATUS, fmtSize } from './service-docs.js';
import { reasonTexts } from './admin.js';

const chip = (s) => html`<span class="pf-badge ${{ wait: 'warn', ok: 'ok', bad: 'bad', off: 'bad' }[DOC_STATUS[s][0]]}">${DOC_STATUS[s][1]}</span>`;
const facts = (r, d, soft) => html`<div class="adm-facts"><div><span>${soft ? 'Может понадобиться' : 'Нужен'}</span><b>${r.doc}</b></div>${d.number ? html`<div><span>Номер</span><b>№ ${d.number}</b></div><div><span>Выдан</span><b>${d.holder}</b></div>${d.link ? html`<div><span>Запись</span><b><a href="${d.link}" target="_blank" rel="noopener noreferrer">Открыть в реестре</a></b></div>` : ''}` : ''}</div>
  ${d.files.length ? html`<div class="tm-doc-list">${d.files.map((x) => html`<div class="tm-doc"><span class="tm-doc-ic">${ic(x.mime === 'application/pdf' ? 'list' : 'image', 18, 2)}</span><span><b>${x.name || 'Файл'}</b><small>${fmtSize(x.size)}</small></span><a class="btn btn-soft btn-sm" href="/api/admin/service-files/${x.id}" target="_blank" rel="noopener">Открыть</a></div>`)}</div>` : ''}
  ${d.note ? html`<div class="muted" style="font-size:14px">Что не так: ${d.note}</div>` : ''}`;
const acts = (r, d) => html`${r.url ? html`<a class="btn btn-soft btn-sm" href="${r.url}" target="_blank" rel="noopener">${ic('search', 16)}Реестр</a>` : ''}
  ${d.id && d.status !== 'verified' ? html`<button type="button" class="btn btn-accent btn-sm" data-doc-ok="${d.id}">Документ в порядке</button>` : ''}${d.id && d.status !== 'rejected' ? html`<button type="button" class="btn btn-line btn-sm" data-doc-no="${d.id}">${d.status === 'verified' ? 'Отозвать' : 'Не подходит'}</button>` : ''}`;

/** Блок у объявления. need — из lib/service-docs.js needOf. */
export function docPanel(l) {
  const n = l.needDoc;
  if (!n) return l.category === 'services' && l.status !== 'deleted' ? html`<button type="button" class="btn btn-soft btn-sm adm-doc-ask" data-doc-ask="${l.id}">${ic('doc', 16, 2)}Запросить документ на услугу</button>` : '';
  const waived = n.by === 'waived'; const s = n.doc.status;
  return html`<section class="adm-biz adm-doc ${waived ? '' : s === 'verified' ? 'is-verified' : 'is-pending'}">
    <div class="adm-biz-head"><b>${ic('shield', 18, 2)} Документ на услугу: ${n.rule.title.toLowerCase()}</b>${waived ? html`<span class="pf-badge">Не нужен</span>` : n.soft && !n.doc.id ? html`<span class="pf-badge warn">Решите: нужен или нет</span>` : chip(s)}</div>
    ${n.odd && !waived ? html`<div class="banner warn">Такую лицензию выдают только ИП и компаниям, а человек не указал, что он ИП или компания. Сверьте, на кого она выдана.</div>` : ''}
    ${waived ? '' : html`${n.words.length ? html`<div class="adm-doc-w">Слова в тексте: ${n.words.map((w) => html`<mark>${w}</mark> `)}</div>` : ''}${facts(n.rule, n.doc, n.soft)}
    <div class="muted" style="font-size:13.5px">${n.rule.law}${n.rule.registry ? ` · сверить: ${n.rule.registry}` : ''}${s === 'verified' ? ` · проверен ${dateLong(n.doc.decidedAt)}` : ''}</div>
    <div class="adm-person-act">${acts(n.rule, n.doc)}${n.doc.id ? '' : html`<button type="button" class="btn btn-accent btn-sm" data-doc-ask="${l.id}" data-kind="${n.rule.id}">Запросить документ</button>`}<button type="button" class="btn btn-line btn-sm" data-doc-waive="${l.id}">Документ не нужен</button></div>`}
  </section>`;
}
/** Публиковать рано: документ не проверен. */
export const docWait = (l) => !!(l.needDoc && l.needDoc.by !== 'waived' && l.needDoc.doc.status !== 'verified');
/** Карточка человека: все его документы. */
export const docsPanel = (list) => html`${(list || []).map((d) => html`<div class="adm-biz is-${d.status}"><div class="adm-biz-head"><b>${ic('shield', 18, 2)} ${d.rule.title}</b>${chip(d.status)}</div>${facts(d.rule, d)}<div class="adm-person-act">${acts(d.rule, d)}</div></div>`)}`;

/** again — показать это же заново; after — следующее (объявление вернули автору). */
export function bindDocs(root, again, after = again) {
  const run = (url, body, msg) => async () => { try { await api('POST', url, body); toast(msg); again(); } catch (e) { toast(e.message, true); } };
  $$('[data-doc-ok]', root).forEach((b) => { b.onclick = run(`/api/admin/service-docs/${b.dataset.docOk}/decide`, { ok: true }, 'Документ проверен'); });
  $$('[data-doc-waive]', root).forEach((b) => { b.onclick = run(`/api/admin/listings/${b.dataset.docWaive}/waive-doc`, {}, 'Документ не нужен'); });
  $$('[data-doc-no]', root).forEach((b) => { b.onclick = () => reasonModal({ title: 'Документ не подходит', hint: 'Объявления с этой услугой вернутся автору на исправление.', url: `/api/admin/service-docs/${b.dataset.docNo}/decide`, okLabel: 'Не подходит', extra: { ok: false }, minText: 3,
    reasons: ['Номера нет в реестре', 'Документ выдан другому лицу', 'Лицензия не действует', 'Лицензия на другую услугу', 'На файле ничего не видно'], done: after }); });
  $$('[data-doc-ask]', root).forEach((b) => {
    b.onclick = async () => {
      let docs; try { ({ docs } = await reasonTexts()); } catch (e) { toast(e.message, true); return; }
      const own = docs.find((d) => d.id === b.dataset.kind);
      reasonModal({ title: 'Запросить документ', hint: 'Объявление уйдёт автору на исправление. Без документа он его не отправит.', url: `/api/admin/listings/${b.dataset.docAsk}/request-doc`, okLabel: 'Запросить', danger: false,
        value: own ? own.text : '', extra: own ? { kind: own.id } : {}, texts: own ? null : async () => docs.map((d) => ({ label: d.title, text: d.text, extra: { kind: d.id } })), done: after });
    };
  });
}
export const waitAttr = (l) => (docWait(l) ? raw('disabled title="Сначала проверьте документ на услугу"') : '');
