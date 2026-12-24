// 23.12 «Полка раскрывается» (как в приложении 2.0, SubShelf.swift): подразделы плашками.
// - На главной: нажали плитку раздела — под её рядом выдвигается полка с язычком к плитке: картинка и название раздела,
//   «N подразделов», крестик, «Все …» и подразделы; на телефоне две колонки, сначала 9 и «Ещё N», на компьютере — все.
// - На странице раздела: блок «Подразделы» теми же плашками вместо строки, которую надо листать вбок.
import { html, plural, raw } from './core.js';
import { ic } from './icons.js';

const ALL = { services: 'Все услуги', realty: 'Вся недвижимость', jobs: 'Вся работа', transport: 'Весь транспорт', electronics: 'Вся электроника',
  personal: 'Все личные вещи', home: 'Всё для дома', hobby: 'Всё для хобби', collectibles: 'Всё коллекционное', animals: 'Все животные', business: 'Всё для бизнеса' };
export const allName = (cat) => ALL[cat] || 'Весь раздел';

/**
 * cat — { id, name }, subs — [{ id, name }], selected — id подраздела ('' — весь раздел).
 * home — шапка с картинкой и крестиком; hrefOf(id) — ссылки (страница раздела) или кнопки data-sub (главная).
 * first — сколько подразделов видно до «Ещё N» (на телефоне; на компьютере — все).
 * editor — в подаче объявления: без «Все …», заголовок «Раздел» (выбрать подраздел обязательно).
 */
export function subShelf({ cat, subs, selected = '', home = false, hrefOf = null, first = 9, editor = false }) {
  const item = (id, name, i) => {
    const on = selected === id;
    const cls = `cx-i ${id ? '' : 'all'} ${on ? 'on' : ''} ${id && i >= first && subs.length > first + 1 && !on ? 'cx-extra' : ''}`;
    const inner = html`<span>${name}</span>${id ? '' : ic('right', 14, 2.4)}`;
    return hrefOf ? html`<a class="${cls}" href="${hrefOf(id)}" ${on ? raw('aria-current="true"') : ''}>${inner}</a>`
      : html`<button type="button" class="${cls}" data-sub="${id}" aria-pressed="${on ? 'true' : 'false'}">${inner}</button>`;
  };
  const more = subs.length > first + 1 ? html`<button type="button" class="cx-more" data-cx-more aria-expanded="false"><span>Ещё ${subs.length - first}</span>${ic('down', 13, 2.8)}</button>` : '';
  const head = home
    ? html`<div class="cx-h"><img src="/assets/pics/cat-${cat.id}.webp" alt="" width="52" height="40" decoding="async"><div><b>${cat.name}</b><small>${subs.length} ${plural(subs.length, 'подраздел', 'подраздела', 'подразделов')}</small></div>
        <button type="button" class="cx-x" data-cx-close aria-label="Свернуть подразделы">${ic('close', 16, 2.4)}</button></div>`
    : html`<div class="cx-h"><b>${editor ? `Раздел в «${cat.name}»` : 'Подразделы'}</b></div>`;
  return html`<div class="cx ${home ? 'cx-home' : 'cx-sec'} ${editor ? 'cx-ed' : ''}">${head}<div class="cx-g">${editor ? '' : item('', allName(cat.id), -1)}${subs.map((s, i) => item(s.id, s.name, i))}</div>${more}</div>`;
}

/** «Ещё N» ⇄ «Свернуть» внутри полки (одна полка — один обработчик). */
export function bindShelfMore(box) {
  const b = box.querySelector('[data-cx-more]');
  if (!b) return;
  const n = box.querySelectorAll('.cx-extra').length;
  b.onclick = () => {
    const open = box.classList.toggle('cx-open');
    b.setAttribute('aria-expanded', String(open));
    b.querySelector('span').textContent = open ? 'Свернуть' : `Ещё ${n}`;
  };
}
