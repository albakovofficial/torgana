// 1.104.0: «Что изменил продавец» — вкладка «Изменения» в проверке объявления (вариант C, холст 16.12).
// Сводку «было → стало» собирает сервер (lib/edit-diff.js): по каждому пункту — было и стало, для названия и описания —
// разметка по словам (убрано — зачёркнуто красным, добавлено — зелёным), фото — какие были и какие добавлены.
import { ava, html, when } from './core.js';
import { ic } from './icons.js';

const mark = (parts, side) => parts.filter(([op]) => op === '=' || op === side)
  .map(([op, t]) => (op === '=' ? t : op === '-' ? html`<del class="chg-del">${t}</del>` : html`<ins class="chg-ins">${t}</ins>`));

function row(r) {
  const old = r.diff ? mark(r.diff, '-') : r.old;
  const now = r.diff ? mark(r.diff, '+') : html`<b>${r.new}</b>`;
  return html`<div class="chg-row"><b class="chg-k">${r.label}</b><div class="chg-pair">
    <div class="chg-was"><span>Было</span><p>${old}</p></div><span class="chg-arr" aria-hidden="true">${ic('right', 16)}</span>
    <div class="chg-now"><span>Стало</span><p>${now}</p></div></div></div>`;
}

function photos(p) {
  if (p.count) return html`<div class="chg-row"><b class="chg-k">Фото · было ${p.count[0]}, стало ${p.count[1]}</b></div>`;
  const kept = p.now.filter((u) => !p.added.includes(u));
  return html`<div class="chg-row"><b class="chg-k">Фото · было ${p.was.length}, стало ${p.now.length}${p.removed ? ` · убрано ${p.removed}` : ''}</b>
    <div class="chg-photos">${kept.map((u) => html`<img src="${u}" alt="">`)}${p.added.length ? html`${kept.length ? html`<span class="chg-plus">+</span>` : ''}${p.added.map((u) => html`<span class="chg-new"><img src="${u}" alt=""><i>Новое</i></span>`)}` : ''}</div></div>`;
}

// e — d.edit с сервера, u — продавец. Пусто, если с последнего решения ничего не меняли.
export function changesPanel(e, u) {
  if (!e) return '';
  return html`<div class="panel chg-panel">
    <div class="chg-who">${ava(u)}<div><b>${u.name}</b> ${e.times > 1 ? `изменил(а) объявление ${e.times} раза` : 'изменил(а) объявление'}<div class="muted">${when(e.at)}${e.times > 1 ? ' · показано вместе, с последнего решения' : ''}</div></div></div>
    ${e.rows.map(row)}${e.photos ? photos(e.photos) : ''}</div>`;
}
export const changesCount = (e) => (e ? e.count : 0);
