// Страница раздела (23.12, вариант А — выбор владельца): плитка на главной открывает /c/<раздел>. Сверху — шапка
// с картинкой и числом объявлений, «Быстрый подбор» (поля — из /api/config sectionPicks, lib/section-picks.js, общие
// с приложением; там же все подразделы — полки на странице нет) и ниже — лента раздела (обычный поиск, search.js).
// Подборок нет (23.12, владелец): они повторяли сортировку и фильтры и отодвигали объявления вниз.
import { $, $$, NF, S, api, catName, html, plural, raw, subOf, subsOf } from './core.js';

const cfgOf = (cat) => (S.config.sectionPicks || {})[cat] || { fields: [{ type: 'sub', label: 'Что ищете' }, { type: 'max', label: 'Цена до' }] };
// Параметры, которыми управляет подбор: при смене их убираем из адреса ленты и ставим заново.
export const pickKeys = (k) => k === 'sub' || k === 'min' || k === 'max' || k.startsWith('a_');
const fieldOf = (sub, key) => ((subOf(sub) || { fields: [] }).fields || []).find((f) => f.key === key);

// Состояние подбора → параметры поиска (те же, что у фильтров: sub, min, max, a_<ключ>, a_<ключ>_min).
function paramsOf(cat, st, city) {
  const p = { category: cat, ...(city ? { city } : {}) };
  if (st.sub) p.sub = st.sub;
  for (const f of cfgOf(cat).fields) {
    if (f.when && f.when !== st.sub) continue;
    const v = st[f.type === 'attr' || f.type === 'attrMin' ? f.key : f.type];
    if (!v) continue;
    if (f.type === 'attr') p[`a_${f.key}`] = v;
    else if (f.type === 'attrMin') p[`a_${f.key}_min`] = v;
    else p[f.type] = v;
  }
  return p;
}

const select = (id, label, opts, value, empty) => html`<div class="sp-f"><label for="${id}">${label}</label>
  <select id="${id}" class="select" data-k="${id.slice(3)}"><option value="">${empty}</option>${opts.map(([v, t]) => html`<option value="${v}" ${v === value ? raw('selected') : ''}>${t}</option>`)}</select></div>`;
const number = (id, label, value, ph) => html`<div class="sp-f"><label for="${id}">${label}</label>
  <input id="${id}" class="input" inputmode="numeric" data-k="${id.slice(3)}" placeholder="${ph}" value="${value || ''}"></div>`;

function fieldsHTML(cat, st) {
  return html`${cfgOf(cat).fields.filter((f) => !f.when || f.when === st.sub).map((f) => {
    if (f.type === 'sub') return select('sp-sub', f.label, subsOf(cat).map((s) => [s.id, s.name]), st.sub, 'Все подразделы');
    if (f.type === 'attr') {
      const fd = fieldOf(st.sub, f.key);
      return fd && fd.options ? select(`sp-${f.key}`, f.label, fd.options.map((o) => [o, o]), st[f.key], 'Любой') : '';
    }
    if (f.type === 'attrMin') return number(`sp-${f.key}`, f.label, st[f.key], 'любой');
    return number(`sp-${f.type}`, f.label, st[f.type], '₽');
  })}`;
}

// Верх страницы раздела: шапка и «Быстрый подбор».
export function sectionTop(cat, city) {
  const cfg = cfgOf(cat);
  // 24.12 (владелец): по умолчанию — «Все подразделы», ни одна вкладка не горит.
  const st = { sub: '' };
  return {
    st,
    html: html`<div class="sp-hero"><div><h1 id="sec-h1">${catName(cat)}${city ? ` · ${city}` : ''}</h1><small><span id="count">&nbsp;</span> · ${city || 'Вся Россия'}</small></div>
        <img src="/assets/cats/${cat}.webp" alt="" width="104" height="84" decoding="async"></div>
      <form class="sp-qp" id="sp-qp" role="search" aria-label="Быстрый подбор">
        <h2>Быстрый подбор</h2>
        ${cfg.tabs ? html`<div class="sp-seg" role="tablist">${cfg.tabs.map(([t, sub]) => html`<button type="button" role="tab" data-tab="${sub}" aria-selected="false">${t}</button>`)}</div>` : ''}
        <div class="sp-fs" id="sp-fs">${fieldsHTML(cat, st)}</div>
        <button type="submit" class="btn btn-dark btn-block sp-go" id="sp-go">Показать объявления</button>
      </form>`,
    after: html`<div class="sp-h sp-all">Все объявления</div>`
  };
}

// Подбор живой: поменяли поле — число на кнопке и лента ниже (onPick) сразу только по выбранному;
// «Показать» — в поиск с этими уточнениями.
export function bindSection(cat, city, st, goSearch, onPick = () => {}) {
  const form = $('#sp-qp'); if (!form) return () => {};
  let timer = null; let seq = 0; let last = JSON.stringify(paramsOf(cat, st, city));
  const count = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const n = ++seq;
      const p = paramsOf(cat, st, city); const key = JSON.stringify(p);
      if (key !== last) { last = key; onPick(p); }
      const d = await api('GET', `/api/listings?${new URLSearchParams({ ...p, limit: 1 })}`).catch(() => null);
      const btn = $('#sp-go');
      if (!d || n !== seq || !btn) return;
      btn.textContent = d.total ? `Показать ${NF.format(d.total)} ${plural(d.total, 'объявление', 'объявления', 'объявлений')}` : 'Пока ничего нет — показать раздел';
    }, 250);
  };
  const repaint = () => { $('#sp-fs').innerHTML = String(fieldsHTML(cat, st)); bindFields(); count(); };
  const bindFields = () => {
    $$('#sp-fs [data-k]').forEach((el) => {
      el.oninput = el.onchange = () => {
        const k = el.dataset.k; const v = el.tagName === 'INPUT' ? el.value.replace(/\D/g, '') : el.value;
        if (el.tagName === 'INPUT' && el.value !== v) el.value = v;
        if (st[k] === v) return;
        st[k] = v;
        if (k === 'sub') { cfgOf(cat).fields.filter((f) => f.type === 'attr' || f.type === 'attrMin').forEach((f) => { st[f.key] = ''; }); paintTabs(); repaint(); } else count();
      };
    });
  };
  // Вкладка горит, когда выбран её подраздел (выбрали в «Что ищете» другой — ни одна не горит).
  const paintTabs = () => $$('[data-tab]', form).forEach((x) => { const on = x.dataset.tab === st.sub; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
  $$('[data-tab]', form).forEach((b) => {
    b.onclick = () => {
      st.sub = st.sub === b.dataset.tab ? '' : b.dataset.tab; // нажали горящую вкладку — снова все подразделы
      cfgOf(cat).fields.filter((f) => f.type === 'attr' || f.type === 'attrMin').forEach((f) => { st[f.key] = ''; });
      paintTabs();
      repaint();
    };
  });
  form.onsubmit = (e) => { e.preventDefault(); goSearch(paramsOf(cat, st, city)); };
  bindFields();
  count();
  return () => clearTimeout(timer);
}
