// Настройки → «Документы»: лицензии на услуги (1.144.0). Указали один раз — действуют для всех объявлений этого вида.
import { $, $$, api, html } from './core.js';
import { ic } from './icons.js';
import { confirmModal, openModal, toast } from './ui.js';
import { DOC_STATUS, bindDocFields, docErr, docFields, docPut } from './service-docs.js';

export async function renderDocs() {
  const box = $('#docs-box'); if (!box) return;
  let d; try { d = await api('GET', '/api/me/service-docs'); } catch (e) { box.innerHTML = String(html`<p class="muted">${e.message}</p>`); return; }
  const ruleOf = (k) => [...d.rules, d.other].find((r) => r.id === k);
  box.innerHTML = String(html`${d.docs.length ? html`<div class="set-list">${d.docs.map((x) => { const [c, t] = DOC_STATUS[x.status]; return html`<div class="set-row dv-row"><span class="set-ic">${ic('doc', 20)}</span><div><span class="set-k">${ruleOf(x.kind).title}</span><span class="set-v">№ ${x.number} · ${x.holder}</span>${x.note ? html`<span class="danger-t" style="font-size:14px">${x.note}</span>` : ''}</div>
      <span class="ml-tag ${c}"><i></i>${t}</span><button type="button" class="btn btn-soft btn-sm" data-dv-edit="${x.kind}">Изменить</button></div>`; })}</div>` : html`<div class="set-note">${ic('doc', 18, 2)}<span>Документов пока нет. Они нужны только там, где закон требует лицензию или запись в реестре: медицина, перевозка пассажиров, охрана, экскурсии и другое.</span></div>`}
    <button type="button" class="btn btn-dark" data-dv-new style="margin-top:14px">${ic('plus', 18, 2.2)}Добавить документ</button>`);
  $$('[data-dv-edit]', box).forEach((b) => { b.onclick = () => edit(ruleOf(b.dataset.dvEdit), d.docs.find((x) => x.kind === b.dataset.dvEdit)); });
  $('[data-dv-new]', box).onclick = () => {
    const left = d.rules.filter((r) => !d.docs.some((x) => x.kind === r.id));
    openModal(String(html`<h2>Для какой услуги документ?</h2><div class="sheet-list">${left.map((r) => html`<button type="button" class="sheet-item" data-k="${r.id}">${r.title}</button>`)}</div>`), (m, close) => {
      $$('[data-k]', m).forEach((b) => { b.onclick = () => { close(); edit(ruleOf(b.dataset.k), null); }; });
    });
  };
}

function edit(r, doc) {
  openModal(String(html`<h2>${r.title}</h2><p class="muted" style="margin:0 0 14px">${r.doc}. Модератор сверит номер с реестром.</p>${docFields(doc || {}, r)}
    <div class="modal-actions">${doc ? html`<button type="button" class="btn btn-line danger-t" data-del>Удалить</button>` : ''}<button type="button" class="btn btn-soft" data-x>Отмена</button><button type="button" class="btn btn-dark" data-ok>Сохранить</button></div>`), (m, close) => {
    bindDocFields(m, r.id, doc ? doc.files : []);
    $('[data-x]', m).onclick = close;
    const del = $('[data-del]', m);
    if (del) del.onclick = async () => {
      if (!(await confirmModal('Удалить документ?', 'Номер и файлы сотрутся, плашка «Проверен» пропадёт.', 'Удалить', true))) return;
      try { await api('DELETE', `/api/me/service-docs/${r.id}`); close(); toast('Документ удалён'); renderDocs(); } catch (e) { toast(e.message, true); }
    };
    $('[data-ok]', m).onclick = async () => {
      const e = docErr(m); if (e) { toast(e[0], true); $(e[1], m).focus(); return; }
      try { await docPut(m, r.id); close(); toast('Отправлено на проверку'); renderDocs(); } catch (ex) { toast(ex.message, true); }
    };
  });
}
