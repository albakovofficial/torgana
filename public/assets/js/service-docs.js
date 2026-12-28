// Документы на услуги (1.144.0, макет владельца 28.12): плашка «Проверен» в объявлении — лицензия именно на эту услугу,
// «Документы проверены» в профиле — все лицензии человека; по нажатию — что проверено. Поля документа — для подачи и настроек.
import { $, $$, api, dateLong, html, plural, raw } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';

// ---------- рисунок: медаль и сетка, как на бланках лицензий ----------
const curve = (n, at) => { let d = ''; for (let t = 0; t <= n; t += 1) { const [x, y] = at(t / n); d += `${t ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; } return d; };
const mesh = (w, h, n = 9) => raw(`<span class="dv-net" aria-hidden="true"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${Array.from({ length: n }, (_, k) => `<path d="${curve(60, (t) => [t * w, h / 2 + h * 0.42 * (0.55 + 0.45 * Math.sin(t * Math.PI * 3)) * Math.sin(t * Math.PI * 5 + (k * Math.PI * 2) / n)])}"/>`).join('')}</svg></span>`);
const ROSE = Array.from({ length: 4 }, (_, k) => `<path d="${curve(120, (t) => { const a = t * Math.PI * 2; const r = 26.5 + 4 * Math.sin(a * 12 + (k * Math.PI) / 2); return [32 + r * Math.cos(a), 32 + r * Math.sin(a)]; })}Z"/>`).join('');
let medalN = 0; // у каждой медали свой градиент: общий ломается, если первая на странице скрыта
export function docMedal(size = 56) {
  const g = `dv${++medalN}`;
  return raw(`<svg class="dv-medal" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#2FB98A"/><stop offset=".55" stop-color="#0F7A58"/><stop offset="1" stop-color="#0A5440"/></linearGradient></defs>
    <circle class="dv-base" cx="32" cy="32" r="30.5"/><g class="dv-rose">${ROSE}</g><circle cx="32" cy="32" r="21.5" fill="url(#${g})"/><circle cx="32" cy="32" r="18.6" fill="none" stroke="#fff" stroke-opacity=".38"/>
    <path class="dv-check" d="M23.5 32.8l6 6 11.5-12.6"/></svg>`);
}
// lic: false — не лицензия, а аттестация, аккредитация или запись в реестре: так и называем (1.145.0).
const many = (list, n = list.length) => (list.every((d) => d.lic) ? `${n} ${plural(n, 'лицензия', 'лицензии', 'лицензий')}` : `${n} ${plural(n, 'документ', 'документа', 'документов')}`);
const badgeOf = (d) => d.badge || ['Проверен', d.lic ? 'Лицензия на эту услугу' : 'Документ на эту услугу'];
export const docMark = () => html`<span class="dv-mark">${docMedal(20)}Документ проверен</span>`;

/** Плашка. kind — вид документа этого объявления; без него — профиль. */
export function docBadge(docs, kind = '') {
  if (!docs || (kind && !docs.list.some((d) => d.kind === kind))) return '';
  const [t, s] = kind ? badgeOf(docs.list.find((d) => d.kind === kind)) : ['Документы проверены', docs.list.length === 1 ? docs.list[0].title : many(docs.list)];
  return html`<button type="button" class="dv-badge" data-docs="${kind || 'all'}">${mesh(360, 74)}${docMedal(56)}<span class="dv-t"><b>${t}</b><small>${s}</small></span>${ic('right', 20, 2.2)}</button>`;
}
const head = (t, s) => html`<div class="dv-head">${mesh(360, 170, 11)}${docMedal(84)}<h2>${t}</h2><p>${s}</p></div>`;
const line = (t, s) => html`<li><i>${ic('check', 14, 3)}</i><span><b>${t}</b>${s ? html`<small>${s}</small>` : ''}</span></li>`;
const facts = (d) => html`${d.registry ? `${d.registry[0].toUpperCase()}${d.registry.slice(1)}, ` : ''}№ ${d.number}<br>На кого: ${d.holder}`;
const person = (docs) => html`${docs.biz ? line(docs.biz, 'По ИНН в реестре ФНС') : ''}${docs.email ? line('Почта подтверждена', 'Кодом из письма') : ''}`;
const registry = (d, cls) => (d.url ? html`<a class="${cls}" href="${d.url}" target="_blank" rel="noopener">${ic('search', 18, 2)}Посмотреть в реестре</a>` : '');
const sheet = (content, onMount) => openModal(String(content), (m, close) => {
  m.classList.add('sheet', 'dv-sheet'); m.parentElement.classList.add('sheet-back');
  $$('[data-x]', m).forEach((b) => { b.onclick = close; });
  if (onMount) onMount(m, close);
});
function openOne(docs, kind) {
  const d = docs.list.find((x) => x.kind === kind); const more = docs.list.length - 1;
  sheet(html`${d.badge ? head(...d.badge) : head('Исполнитель проверен', d.lic ? 'Есть лицензия на эту услугу' : 'Есть документ на эту услугу')}
    <ul class="dv-list">${line(d.doc, facts(d))}${line('Документы сверил модератор', dateLong(d.at))}${person(docs)}</ul>
    ${registry(d, 'btn btn-soft btn-block')}${more ? html`<button type="button" class="btn btn-soft btn-block" data-more>Ещё ${many(docs.list, more)}</button>` : ''}
    <p class="dv-foot">Мы проверили документы, а не качество услуги: о нём расскажут отзывы. Сам файл видит только модератор.</p>
    <button type="button" class="btn btn-dark btn-block" data-x>Понятно</button>`, (m, close) => { const b = $('[data-more]', m); if (b) b.onclick = () => { close(); openAll(docs); }; });
}
function openAll(docs) {
  const one = docs.list.length === 1;
  sheet(html`${head('Документы проверены', one ? 'Документ сверил модератор Торганы' : 'Каждый документ сверил модератор')}
    <div class="dv-lics">${docs.list.map((d) => html`<details ${one ? raw('open') : ''}><summary>${docMedal(40)}<span><b>${d.title}</b><small>Проверено ${dateLong(d.at)}</small></span>${ic('right', 18, 2.2)}</summary>
      <div><b>${d.doc}</b><p>${facts(d)}</p>${registry(d, 'dv-link')}</div></details>`)}</div>
    ${docs.biz || docs.email ? html`<ul class="dv-list">${person(docs)}</ul>` : ''}
    <p class="dv-foot">Документ относится только к своей услуге. Мы проверили документы, а не качество работы.</p>
    <button type="button" class="btn btn-dark btn-block" data-x>Понятно</button>`);
}
export function bindDocBadge(root, docs) {
  $$('[data-docs]', root).forEach((b) => { b.onclick = () => (b.dataset.docs === 'all' ? openAll(docs) : openOne(docs, b.dataset.docs)); });
}

// ---------- поля документа: подача объявления и настройки ----------
export const DOC_STATUS = { pending: ['wait', 'На проверке'], verified: ['ok', 'Проверен'], rejected: ['bad', 'Не подошёл'], '': ['off', 'Не указан'] };
export const fileData = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Не удалось прочитать файл')); r.readAsDataURL(f); });
export const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`);
const fileRow = (x) => html`<div class="tm-doc"><span class="tm-doc-ic">${ic(x.mime === 'application/pdf' ? 'list' : 'image', 18, 2)}</span><span><b>${x.name || 'Файл'}</b><small>${fmtSize(x.size)}</small></span>
  <a class="btn btn-soft btn-sm" href="/api/me/service-files/${x.id}" target="_blank" rel="noopener">Открыть</a><button type="button" class="btn btn-line btn-sm" data-dvf-del="${x.id}">Удалить</button></div>`;
/** Запись в реестре, которую закон велит показывать в самом объявлении (гиды, гостиницы). */
export const docEntry = (e) => (e ? html`<p class="lb-warn">${e.text}. ${e.url ? html`<a href="${e.url}" target="_blank" rel="noopener nofollow">Открыть запись</a>` : ''}</p>` : '');
export const docFields = (doc, rule = {}) => html`<div class="field"><label for="dv-num">Номер документа</label><input id="dv-num" class="input" maxlength="80" autocomplete="off" value="${doc.number || ''}" placeholder="Как в реестре"></div>
  <div class="field"><label for="dv-who">На кого выдан</label><input id="dv-who" class="input" maxlength="160" autocomplete="off" value="${doc.holder || ''}" placeholder="${rule.link ? 'Фамилия, имя и отчество' : 'ИП или название организации'}"></div>
  ${rule.link ? html`<div class="field"><label for="dv-link">Ссылка на запись в реестре</label><input id="dv-link" class="input" type="url" inputmode="url" maxlength="300" autocomplete="off" value="${doc.link || ''}" placeholder="https://"></div>` : ''}
  <div class="dv-files" data-dv-files></div>
  <label class="btn btn-soft dv-add">${ic('plus', 18, 2.2)}Приложить файл<input type="file" class="sr" accept="application/pdf,image/jpeg,image/png,image/webp" data-dv-file></label>
  <p class="dv-hint">Файл — по желанию, его видит только модератор. После проверки номер и на кого выдан документ увидят покупатели. Паспорт присылать не нужно.</p>`;
/** Файлы: загрузка и удаление сразу; номер и владелец сохраняются вместе с объявлением или кнопкой в настройках. */
export function bindDocFields(root, kind, files) {
  const box = $('[data-dv-files]', root); const inp = $('[data-dv-file]', root); const add = $('.dv-add', root);
  const draw = (list) => {
    files.splice(0, files.length, ...list);
    box.innerHTML = String(html`${list.map(fileRow)}`); add.classList.toggle('hidden', list.length >= 3);
    $$('[data-dvf-del]', box).forEach((b) => { b.onclick = async () => { try { draw((await api('DELETE', `/api/me/service-files/${b.dataset.dvfDel}`)).files); } catch (e) { toast(e.message, true); } }; });
  };
  draw([...files]);
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast('Файл больше 8 МБ', true); inp.value = ''; return; }
    add.classList.add('busy');
    try { draw((await api('POST', `/api/me/service-docs/${kind}/file`, { name: f.name, data: await fileData(f) })).files); toast('Файл приложен'); } catch (e) { toast(e.message, true); }
    add.classList.remove('busy'); inp.value = '';
  };
}
const vals = (root) => ({ number: $('#dv-num', root).value.trim(), holder: $('#dv-who', root).value.trim(), link: $('#dv-link', root) ? $('#dv-link', root).value.trim() : '' });
export const docEmpty = (root) => !Object.values(vals(root)).some(Boolean);
export const docErr = (root) => { const v = vals(root); return v.number.length < 3 || !/\d/.test(v.number) ? ['Укажите номер документа — как в реестре.', '#dv-num'] : v.holder.length < 3 ? ['Укажите, на кого выдан документ: ИП или организация.', '#dv-who'] : $('#dv-link', root) && !/^https:\/\/\S+\.\S+/.test(v.link) ? ['Вставьте ссылку на запись в реестре: она начинается с https://', '#dv-link'] : null; };
export const docPut = (root, kind) => api('PUT', `/api/me/service-docs/${kind}`, vals(root));
