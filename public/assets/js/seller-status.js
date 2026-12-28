// Кто продаёт (1.146.0, макет владельца 28.12, вид «Плитки»): плитка статуса рядом с документами в профиле, строка в объявлении,
// окно по нажатию, раздел настроек «Статус продавца». Слова плашки и окна — с сервера (lib/seller-status.js), одни с приложением.
import { $, $$, S, api, dateLong, html, raw } from './core.js';
import { ic } from './icons.js';
import { docMedal, mesh } from './medal.js';
import { bindDocBadge, docBadge, fileData, line, many, openAll, sheet } from './service-docs.js';
import { confirmModal, toast } from './ui.js';
import { morph } from './figdone.js';
import { refreshMe } from './main.js';

// ---------- покупателю ----------
const plate = (s) => html`<button type="button" class="dv-badge ${s.ok ? 'ss-blu' : 'ss-priv'}" data-st>${s.ok ? mesh(360, 74) : ''}${docMedal(s.ok ? 56 : 48, s.kind)}<span class="dv-t"><b>${s.title}</b><small>${s.sub}</small></span>${ic('right', 20, 2.2)}</button>`;
const tile = (attr, cls, kind, t, s) => html`<button type="button" class="dv-badge dv-tile ${cls}" ${attr}>${mesh(230, 74, 8)}${docMedal(58, kind)}<span class="dv-t"><b>${t}</b><small>${s}</small></span>${ic('right', 20, 2.2)}</button>`;
/** Профиль: статус и документы — две плитки; что-то одно — полоса. */
export function sellerPlates(u) {
  const s = u.status; const d = u.docs;
  if (s && s.ok && d) return html`<div class="dv-set">${tile('data-st', 'ss-blu', s.kind, s.title, s.sub)}${tile('data-docs=all', '', 'doc', 'Документы', `${many(d.list)} ${d.list.length === 1 ? 'проверен'.concat(d.list[0].lic ? 'а' : '') : 'проверены'}`)}</div>`;
  return html`${s ? plate(s) : ''}${d ? docBadge(d) : ''}`;
}
/** Объявление: строка под именем продавца. */
export const statusLine = (s) => (s ? html`<button type="button" class="ss-line ${s.ok ? 'ss-blu' : ''}" data-st>${docMedal(24, s.kind)}${s.title}</button>` : '');
const row = (s) => html`<button type="button" class="ss-row" data-st-row>${docMedal(46, s.kind)}<span><b>${s.title}</b><small>${s.sub}</small></span>${ic('right', 18, 2.2)}</button>`;
function openStatus(s, docs) {
  sheet(html`<div class="dv-head ${s.ok ? 'ss-blu' : 'ss-priv'}">${s.ok ? mesh(360, 170, 11) : ''}${docMedal(84, s.kind)}<h2>${s.title}</h2><p>${s.sub}</p></div>
    <ul class="dv-list ${s.ok ? 'ss-blu' : 'ss-priv'}">${s.facts.map(([a, b]) => line(a, b))}</ul>
    <p class="ss-tip ${s.ok ? 'ss-blu' : ''}">${ic(s.ok ? 'list' : 'shield', 20, 2)}<span>${s.tip}</span></p>
    ${s.url ? html`<a class="btn btn-soft btn-block" href="${s.url}" target="_blank" rel="noopener">${ic('search', 18, 2)}Проверить на сайте налоговой</a>` : ''}
    ${docs ? html`<button type="button" class="ss-row" data-st-docs>${docMedal(46)}<span><b>Документы проверены</b><small>${many(docs.list)}</small></span>${ic('right', 18, 2.2)}</button>` : ''}
    <p class="dv-foot">${s.foot}</p><button type="button" class="btn btn-dark btn-block" data-x>Понятно</button>`, (m, close) => {
    const b = $('[data-st-docs]', m); if (b) b.onclick = () => { close(); openAll(docs, rowOf(s, docs)); };
  });
}
const rowOf = (s, docs) => (s ? { html: row(s), open: () => openStatus(s, docs) } : null);
export function bindSeller(root, u) {
  $$('[data-st]', root).forEach((b) => { b.onclick = () => openStatus(u.status, u.docs); });
  if (u.docs) bindDocBadge(root, u.docs, rowOf(u.status, u.docs));
}

// ---------- настройки: «Статус продавца» ----------
const KINDS = [['priv', 'Частное лицо', 'Продаю свои вещи'], ['self', 'Самозанятый', 'Без ИП, плачу налог в\u00a0приложении «Мой\u00a0налог»'],
  ['ip', 'ИП', 'В том числе на налоге для самозанятых'], ['org', 'ООО или другая компания', 'Продаю от имени компании']];
const nameOf = (k) => (k === 'org' ? 'Компания' : KINDS.find((x) => x[0] === k)[1]);
let ui = { step: 0, kind: '', file: null };
const fld = (id, label, ph, v, extra = '') => html`<div class="field"><label for="${id}">${label}</label><input id="${id}" class="input" autocomplete="off" value="${v || ''}" placeholder="${ph}" ${raw(extra)}></div>`;
const steps = (list) => html`<ul class="dv-list ss-steps">${list.map(([ok, a, b]) => html`<li class="${ok ? '' : 'wait'}"><i>${ic(ok ? 'check' : 'clock', 14, 3)}</i><span><b>${a}</b><small>${b}</small></span></li>`)}</ul>`;
function sentView(b) {
  const npd = b.npd ? b.npd.state : ''; const name = b.kind === 'self' ? 'Самозанятый' : b.title;
  return html`<div class="ss-done">${docMedal(72, b.kind)}<h3>${npd === 'yes' ? 'Налоговая подтвердила статус' : 'Заявка на проверке'}</h3><p>${b.kind === 'self' ? 'Осталось сверить имя со справкой.' : 'Модератор сверит данные с реестром.'}</p></div>
    ${steps([b.kind === 'self' ? [npd === 'yes', 'Статус самозанятого', npd === 'yes' ? 'Ответ налоговой получен' : npd === 'down' ? 'Налоговая пока не ответила, спросим ещё раз' : 'Спрашиваем налоговую'] : [true, 'Данные отправлены', `${b.name}, ${dateLong(b.at)}`],
    [false, 'Проверка модератора', 'Обычно в тот же день'], [false, `Плашка «${name}»`, 'Появится в профиле и объявлениях']])}
    <button type="button" class="btn btn-line" data-biz-del>Отозвать заявку</button>`;
}
function formView(b) {
  const k = ui.kind; const same = b && b.kind === k ? b : {}; const files = same.files || [];
  return html`<form id="bf" class="biz-form" novalidate>
      ${k === 'self' ? html`${fld('b-name', 'Фамилия, имя и отчество', 'Как в справке', same.fullName, 'maxlength="120"')}${fld('b-inn', 'ИНН', '12 цифр', same.inn, 'inputmode="numeric" maxlength="12"')}
        <div class="field"><label>Справка о постановке на учёт</label><div data-st-file>${files.length ? html`<p class="ss-file">${ic('list', 18, 2)}${files[0].name || 'Справка'}</p>` : ''}</div>
        <label class="btn btn-soft dv-add">${ic('plus', 18, 2.2)}<span>${files.length ? 'Заменить файл' : 'Приложить файл'}</span><input type="file" class="sr" accept="application/pdf,image/jpeg,image/png,image/webp" id="b-file"></label>
        <p class="dv-hint">Её можно скачать в приложении «Мой налог». Подойдёт PDF или снимок экрана.</p></div>`
    : html`${fld('b-name', 'Название', k === 'ip' ? 'ИП Иванов Иван Иванович' : 'ООО «Ромашка»', same.name, 'maxlength="120"')}${fld('b-inn', 'ИНН', k === 'ip' ? '12 цифр' : '10 цифр', same.inn, `inputmode="numeric" maxlength="${k === 'ip' ? 12 : 10}"`)}
        ${fld('b-ogrn', k === 'ip' ? 'ОГРНИП' : 'ОГРН', k === 'ip' ? '15 цифр' : '13 цифр', same.ogrn, `inputmode="numeric" maxlength="${k === 'ip' ? 15 : 13}"`)}`}
      <p class="dv-hint">${k === 'self' ? 'ФИО, ИНН и справку видит только модератор. Покупатели видят имя из профиля.' : 'Название и номер из реестра увидят покупатели. ИНН видит только модератор.'}</p>
      <div class="set-btns"><button type="button" class="btn btn-soft" data-st-back>Назад</button><button class="btn btn-dark" type="submit">${k === 'self' ? 'Проверить статус' : 'Отправить на проверку'}</button></div>
    </form>`;
}
function pickView(cur) {
  const k = ui.kind || cur;
  return html`<div class="ss-opts" role="radiogroup" aria-label="Кто вы как продавец">${KINDS.map(([id, t, s]) => html`<button type="button" role="radio" class="ss-opt${id === k ? ' on' : ''}" aria-checked="${id === k ? 'true' : 'false'}" data-st-kind="${id}">${docMedal(52, id)}<span><b>${t}</b><small>${s}</small></span><i>${ic('check', 14, 3.4)}</i></button>`)}</div>
    <p class="dv-hint">${k === 'priv' ? 'Частному лицу подтверждать ничего не нужно.' : 'Плашка бесплатная. Статус проверяем один раз, дальше он стоит во всех объявлениях.'}</p>
    ${k === cur ? '' : html`<div class="set-btns"><button type="button" class="btn btn-dark" data-st-next>${k === 'priv' ? 'Сохранить' : 'Дальше'}</button></div>`}`;
}
/** Раздел: выбор → данные → проверка. status — как плашку видит покупатель. */
export function statusBlock(b, status) {
  const cur = b ? b.kind : 'priv'; const sent = b && b.status === 'pending';
  const lead = b && b.status === 'rejected' ? html`<div class="banner danger"><strong>Статус не подтверждён.</strong> ${b.note}</div>` : '';
  if (sent) return html`<div id="st-box">${sentView(b)}</div>`;
  if (ui.step === 1 && ui.kind !== 'priv') return html`<div id="st-box"><h3 class="ss-h">${nameOf(ui.kind)}</h3>${b && b.kind === ui.kind ? lead : ''}${formView(b)}</div>`;
  const live = b && b.status === 'verified';
  return html`<div id="st-box">${lead}${live && status ? html`<p class="ss-see">Так видят покупатели</p>${plate(status)}` : ''}${pickView(cur)}
    ${b && b.status === 'rejected' && (!ui.kind || ui.kind === cur) ? html`<div class="set-btns"><button type="button" class="btn btn-dark" data-st-next>Исправить данные</button></div>` : ''}</div>`;
}
const RESET = () => { ui = { step: 0, kind: '', file: null }; };
export function bindStatus(reload) {
  const u = S.user; const b = u.business; const box = $('#st-box'); if (!box) return;
  const draw = () => { box.outerHTML = String(statusBlock(S.user.business, S.user.status)); bindStatus(reload); };
  bindSeller(box, u);
  $$('[data-st-kind]', box).forEach((x) => { x.onclick = () => { ui.kind = x.dataset.stKind; draw(); $(`[data-st-kind="${ui.kind}"]`).focus({ preventScroll: true }); }; });
  const drop = async (t, text, yes) => {
    if (!(await confirmModal(t, text, yes, true))) return;
    try { await api('DELETE', '/api/me/business'); RESET(); await refreshMe(); toast('Готово'); reload(); } catch (ex) { toast(ex.message, true); }
  };
  const next = $('[data-st-next]', box); const live = b && b.status === 'verified';
  if (next) next.onclick = async () => {
    if (!ui.kind) ui.kind = b.kind;
    if (ui.kind === 'priv') { drop('Убрать статус?', 'Покупатели увидят «Частное лицо». Если есть галочка бренда, она тоже пропадёт.', 'Убрать'); return; }
    if (live && !(await confirmModal('Сменить статус?', `Плашка «${b.title}» пропадёт, пока мы проверяем новый статус.`, 'Сменить'))) return;
    ui.step = 1; draw();
  };
  const back = $('[data-st-back]', box); if (back) back.onclick = () => { ui.step = 0; draw(); };
  const del = $('[data-biz-del]', box); if (del) del.onclick = () => drop('Отозвать заявку?', 'Данные сотрём. Отправить заявку можно будет заново.', 'Отозвать');
  const file = $('#b-file', box);
  if (file) file.onchange = async () => {
    const f = file.files[0]; if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast('Файл больше 8 МБ', true); file.value = ''; return; }
    ui.file = { name: f.name, data: await fileData(f) };
    $('[data-st-file]', box).innerHTML = String(html`<p class="ss-file">${ic('list', 18, 2)}${f.name}</p>`); $('.dv-add span', box).textContent = 'Заменить файл';
  };
  const form = $('#bf', box);
  if (form) form.onsubmit = async (e) => {
    e.preventDefault(); const v = (id) => ($(id, form) ? $(id, form).value.trim() : ''); const self = ui.kind === 'self';
    try {
      const r = await morph($('[type="submit"]', form), () => (self ? api('POST', '/api/me/business/self', { name: v('#b-name'), inn: v('#b-inn'), file: ui.file }) : api('POST', '/api/me/business', { name: v('#b-name'), inn: v('#b-inn'), ogrn: v('#b-ogrn') })));
      if (r.business.status !== 'rejected') RESET();
      await refreshMe(); reload();
    } catch (ex) { toast(ex.message, true); }
  };
}
