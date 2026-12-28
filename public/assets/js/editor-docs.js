// Подача объявления, шаг «Цена и описание»: услуге по закону нужна лицензия — просим номер прямо здесь (1.144.0). С 1.145.0 — и в других разделах (скупка, гостиницы).
// Какие слова требуют документа, решает сервер (lib/doc-rules.js); тот же список проверит объявление при отправке.
import { $, api, html } from './core.js';
import { ic } from './icons.js';
import { bindDocFields, docEmpty, docErr, docFields, docPut } from './service-docs.js';

export function docsPart(ed) {
  const { form, l } = ed;
  const box = $('#ed-doc');
  let need = null; let key = ''; let timer = null; let files = []; let run = 0;
  const open = () => need && !['pending', 'verified'].includes(need.doc.status); // ещё не указан или не подошёл
  // soft — зависит от подробностей (1.145.0): пустые поля не мешают отправить, решит модератор.
  const bad = () => (open() && !(need.soft && docEmpty(box)) ? docErr(box) : null);
  const flat = (t) => t.toLowerCase().replace(/ё/g, 'е');
  // «Показать в тексте»: выделяем первое слово, из-за которого нужен документ, — человек правит сам.
  const find = () => {
    for (const w of need.words) {
      const el = form.description; const i = flat(el.value).indexOf(flat(w));
      if (i >= 0) { el.focus(); el.setSelectionRange(i, i + w.length); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    }
    ed.goStep(2); // слово — в названии
  };
  function draw() {
    box.classList.toggle('hidden', !need);
    if (!need) { box.innerHTML = ''; return; }
    const r = need.rule; const d = need.doc;
    box.className = `ed-doc ${open() ? (need.soft ? 'soft' : '') : 'ok'}`;
    if (!open()) { box.innerHTML = String(html`<div class="ed-doc-h">${ic('shield', 24, 2)}<div><b>${d.status === 'verified' ? 'Документ проверен' : 'Документ отправлен на проверку'}</b><p>${r.doc}, № ${d.number}. Указывать снова не нужно.</p></div></div>`); return; }
    box.innerHTML = String(html`<div class="ed-doc-h">${ic('shield', 24, 2)}<div><b>${need.soft ? 'Возможно, нужен' : 'Нужен'} документ: ${r.doc[0].toLowerCase()}${r.doc.slice(1)}</b>
        <p>${need.words.length ? html`В тексте есть ${need.words.map((w, i) => html`${i ? ', ' : ''}<mark>${w}</mark>`)}. ` : ''}${need.by === 'moderator' ? 'Документ запросил модератор.' : need.soft ? 'Если для вашей услуги он обязателен, укажите его. Если нет, отправляйте так: модератор проверит.' : `Такие услуги оказывают по документу: ${r.law}.`}</p></div></div>
      ${d.note ? html`<div class="banner danger"><strong>Прошлый не подошёл:</strong> ${d.note}</div>` : ''}
      ${need.odd ? html`<p class="dv-odd">Такую лицензию выдают только ИП и компаниям. Укажите статус: «Настройки» → <a href="/profile/settings#s-biz" target="_blank">«Статус продавца»</a>.</p>` : ''}${docFields(d, r)}
      <details class="ed-doc-no"><summary>У меня нет такого документа</summary><p>${r.without}</p>${need.words.length ? html`<button type="button" class="btn btn-soft btn-sm" data-doc-find>Показать слова в тексте</button>` : ''}</details>`);
    files = [...(d.files || [])]; bindDocFields(box, r.id, files);
    box.oninput = () => ed.changed();
    const f = $('[data-doc-find]', box); if (f) f.onclick = find;
  }
  async function ask(b) {
    const n = ++run; const sent = { id: l ? l.id : 0, category: b.category, subcategory: b.subcategory, title: b.title, description: b.description, attrs: b.attrs };
    let r; try { r = await api('POST', '/api/me/service-docs/check', sent); } catch { return; } // не ответил — проверит сервер при отправке
    if (n !== run || !form.isConnected) return;
    const same = need && r.need && need.rule.id === r.need.rule.id && need.doc.status === r.need.doc.status && !!need.soft === !!r.need.soft && !!need.odd === !!r.need.odd && need.words.join() === r.need.words.join();
    if (same) return;
    // Слова поменялись, а документ тот же — введённое не теряем.
    const keep = open() && r.need && need.rule.id === r.need.rule.id ? ['num', 'who', 'link'].map((x) => ($(`#dv-${x}`, box) || { value: '' }).value) : null;
    need = r.need; if (keep) Object.assign(need.doc, { number: keep[0], holder: keep[1], link: keep[2], files });
    draw(); ed.changed();
  }
  const keyOf = (b) => JSON.stringify([b.category, b.subcategory, b.title, b.description, b.attrs]);
  function docSoon(b) {
    if (!b.category || b.category === 'jobs' || !(b.title || b.description)) { if (need) { need = null; run += 1; draw(); } key = ''; return; }
    const k = keyOf(b); if (k === key) return;
    key = k; clearTimeout(timer); timer = setTimeout(() => ask(b), 500);
  }
  return {
    docSoon,
    docNeed: () => !!need,
    docMsg: () => { const e = bad(); return e ? e[0] : ''; },
    docFocus: () => { const e = bad(); return e ? $(e[1], box) : null; },
    /** Перед отправкой: свежий ответ сервера и сохранение документа. */
    docNow: async (b) => { if (b.category === 'jobs') return; clearTimeout(timer); key = keyOf(b); await ask(b); },
    docSave: async () => { if (open() && !(need.soft && docEmpty(box))) await docPut(box, need.rule.id); }
  };
}
