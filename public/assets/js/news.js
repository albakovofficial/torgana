// 1.112.0: «Что нового» — новости Торганы в колокольчике, капсула «Торгана» (владелец 18.12): картинка на всю ширину
// карточки, новость без картинки — просто текст. Длинный текст сворачивается, «Подробнее» раскрывает его на месте.
import { $$, api, html } from './core.js';

const dayOf = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

const card = (n) => html`<article class="nw-card ${n.image ? 'pic' : 'txt'}">
  ${n.image ? html`<img src="${n.image}" alt="" loading="lazy" decoding="async">` : ''}
  <div class="nw-in"><small>${dayOf(n.at)}</small><b>${n.title}</b>${n.body ? html`<p>${n.body}</p><button type="button" class="nw-more" hidden>Подробнее</button>` : ''}</div>
</article>`;

// Лента новостей в box; data — ответ /api/news. Открыли — всё прочитано (точка на капсуле гаснет).
export function paintNews(box, data) {
  box.innerHTML = String(data.items.length ? html`<div class="nw-list">${data.items.map(card)}</div>`
    : html`<div class="nt-empty"><b>Новостей пока нет</b><p>Здесь появится, что нового на Торгане.</p></div>`);
  $$('.nw-card p', box).forEach((p) => {
    const b = p.nextElementSibling;
    if (p.scrollHeight > p.clientHeight + 2) b.hidden = false;
    b.onclick = () => { const open = p.classList.toggle('open'); b.textContent = open ? 'Свернуть' : 'Подробнее'; };
  });
  if (data.fresh) api('POST', '/api/news/seen', {}).catch(() => {});
}

export const loadNews = () => api('GET', '/api/news').catch(() => ({ items: [], fresh: 0 }));
