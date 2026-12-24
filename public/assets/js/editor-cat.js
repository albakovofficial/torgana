// Редактор объявления, шаг «Что продаёте?» (23.12, пункт 11 — как в приложении 2.0, EditorCategoryStep.swift):
// пишут пару слов — подсказываем подраздел («айфон» → Электроника › Телефоны); или плитка раздела и полка подразделов.
// Выбрали подраздел — сразу шаг «Фото».
import { $, $$, html } from './core.js';
import { ic } from './icons.js';
import { catGuess } from './catguess.js';

export function catPart(ed) {
  const { st } = ed;
  const q = $('#cat-q'); const box = $('#cat-found'); const x = $('#cat-q-x');
  let found = [];
  const choose = (cat, sub) => {
    if (st.category !== cat) ed.setCat(cat);
    ed.setSub(sub);
    setTimeout(() => ed.goStep(1, true), 160);
  };
  const paint = () => {
    const t = q.value.trim();
    x.classList.toggle('hidden', !q.value);
    found = t ? catGuess(t) : [];
    box.classList.toggle('hidden', !t);
    $('#cat-lbl').textContent = t ? 'Все разделы' : 'Или выберите раздел';
    box.innerHTML = !t ? '' : found.length ? String(html`<div class="ed-lbl">Подходит лучше всего</div><div class="ed-found-l">${found.map((h, i) => html`<button type="button" class="ed-guess ${i ? '' : 'best'}" data-guess="${h.cat.id}|${h.sub.id}">
        <img src="/assets/pics/cat-${h.cat.id}.webp" alt="" width="40" height="32" decoding="async"><span><b>${h.sub.name}</b><small>${h.cat.name}</small></span>${ic('right', 16, 2.4)}</button>`)}</div>`)
      : String(html`<div class="ed-lbl">Ничего похожего — выберите раздел ниже</div>`);
    $$('[data-guess]', box).forEach((b) => { b.onclick = () => { const [c, s] = b.dataset.guess.split('|'); choose(c, s); }; });
  };
  q.oninput = paint;
  q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) choose(found[0].cat.id, found[0].sub.id); } };
  x.onclick = () => { q.value = ''; paint(); q.focus(); };
  // Нажали плитку — полка подразделов под плитками: на телефоне докручиваем до неё.
  $$('[data-cat]').forEach((b) => b.addEventListener('click', () => setTimeout(() => {
    const f = $('#sub-field');
    if (f && !f.classList.contains('hidden') && f.getBoundingClientRect().bottom > window.innerHeight - 90) f.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 60)));
  return {};
}
