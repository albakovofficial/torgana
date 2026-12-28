// Портфолио «Работы» (1.147.0, макет владельца 28.12, вид «Лента»): полка в профиле и примеры в объявлении, все работы мастера (/u/N/works)
// и работа крупно (/w/N) с ползунком «До и после» и кнопкой «Хочу так же». Сервер — lib/works.js.
import { $, $$, S, api, app, ava, html, plural, rub } from './core.js';
import { ic } from './icons.js';
import { reasonModal, toast } from './ui.js';
import { photoViewer } from './photos.js';
import { chatDraft } from './chat-view.js';
import { statusLine, bindSeller } from './seller-status.js';
import { go, setTitle } from './router.js';

const many = (n) => `${n} ${plural(n, 'работа', 'работы', 'работ')}`;
const photosWord = (w) => `${w.photos} фото${w.ba ? ', до и после' : ''}`;
/** Карточка-снимок: фото, название, метки. */
export const workCard = (w) => html`<a class="wk" href="/w/${w.id}" aria-label="${w.title}">${w.photo ? html`<img src="${w.photo}" alt="" loading="lazy">` : ''}
  ${w.pinned ? html`<span class="wk-tag" aria-label="Закреплена">${ic('pushpin', 15, 2)}</span>` : w.video ? html`<span class="wk-tag">${ic('play', 14, 0)}Видео</span>` : ''}${w.deal ? html`<span class="wk-tag r">${ic('check', 14, 2.6)}Заказ на Торгане</span>` : ''}
  <span class="wk-cap"><b>${w.title}</b><small>${photosWord(w)}</small></span></a>`;
const rail = (items) => html`<div class="wk-rail">${items.map(workCard)}</div>`;
const secChips = (list, cur) => html`<div class="wk-secs" role="group" aria-label="Виды работ"><button type="button" class="${cur ? '' : 'on'}" data-wk-sec="" aria-pressed="${cur ? 'false' : 'true'}">Все</button>${list.map((s) => html`<button type="button" class="${cur === s.label ? 'on' : ''}" data-wk-sec="${s.label}" aria-pressed="${cur === s.label ? 'true' : 'false'}">${s.label}</button>`)}</div>`;

/** Профиль: полка «Работы». w — с сервера (lib/works.js ofUser); нет работ — ничего. */
export const worksShelf = (w, uid) => (w ? html`<section class="wk-sec" data-wk-shelf><div class="wk-head"><h2>Работы<span>${w.total}</span></h2>${w.total > 1 ? html`<a href="/u/${uid}/works">Все</a>` : ''}</div>
  ${w.sections.length ? secChips(w.sections, '') : ''}<div data-wk-rail>${rail(w.items)}</div></section>` : '');
export function bindShelf(root, w, uid) {
  const box = $('[data-wk-shelf]', root); if (!box || !w.sections.length) return;
  let all = null; // виды работ у магазина: остальное догружаем по первому нажатию
  $$('[data-wk-sec]', box).forEach((b) => {
    b.onclick = async () => {
      try { if (!all) all = w.total > w.items.length ? (await api('GET', `/api/users/${uid}/works`)).items : w.items; } catch (e) { toast(e.message, true); return; }
      const k = b.dataset.wkSec; $$('[data-wk-sec]', box).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      $('[data-wk-rail]', box).innerHTML = String(rail(k ? all.filter((x) => x.kind === k) : w.items));
    };
  });
}
/** Объявление: «Примеры работ» того же вида услуги. */
export const worksInListing = (w, uid) => (w ? html`<section class="lb-card wk-ex"><div class="wk-head"><h2 class="h2">Примеры работ<span>${w.count}</span></h2>${w.total > w.count || w.count > 2 ? html`<a href="/u/${uid}/works">Все ${w.total}</a>` : ''}</div>${rail(w.items)}</section>` : '');

/** Лента и поиск: под обложкой услуги — две работы мастера и сколько их. */
export const cardWorks = (main, w) => html`${main}<span class="wk-mini n${w.photos.length}">${w.photos.map((src, i) => html`<span><img src="${src}" alt="" loading="lazy">${i === w.photos.length - 1 ? html`<em>${many(w.n)}</em>` : ''}</span>`)}</span>`;

/** Все работы мастера. */
export async function viewWorks(id) {
  const { name, items } = await api('GET', `/api/users/${id}/works`);
  setTitle(`Работы: ${name}`);
  const kinds = [...new Set(items.map((w) => w.kind))]; let cur = '';
  app.innerHTML = String(html`<div class="wrap wk-page"><div class="wk-bar"><button type="button" class="icon-btn" data-wk-back aria-label="Назад">${ic('left', 20, 2.2)}</button><div><h1>Работы</h1><a href="/u/${id}">${name}, ${many(items.length)}</a></div></div><div id="wk-box"></div></div>`);
  $('[data-wk-back]').onclick = () => (S.from ? history.back() : go(`/u/${id}`));
  const paint = () => {
    $('#wk-box').innerHTML = String(items.length ? html`${kinds.length > 1 ? secChips(kinds.map((label) => ({ label })), cur) : ''}<div class="wk-grid">${items.filter((w) => !cur || w.kind === cur).map(workCard)}</div>`
      : html`<div class="empty"><h3>Работ пока нет</h3><p>Мастер ещё не добавил примеры.</p></div>`);
    $$('[data-wk-sec]').forEach((b) => { b.onclick = () => { cur = b.dataset.wkSec; paint(); }; });
  };
  paint();
}

// ---------- работа крупно ----------
const half = (a, b, x = 50) => html`<span class="wk-half" style="--x:${x}%"><img src="${b}" alt="После"><img class="old" src="${a}" alt="До"></span>`;
/** Главный снимок: «До и после», фото или видео. */
const stage = (f, x) => (f.t === 'ba' ? html`${half(f.a, f.b, x)}<input type="range" min="0" max="100" value="${x}" aria-label="Сравнить: до и после" data-wk-ba><span class="wk-kn" aria-hidden="true">${ic('left', 15, 2.8)}${ic('right', 15, 2.8)}</span><span class="wk-tag b">До</span><span class="wk-tag b r">После</span>`
  : f.t === 'video' ? html`<video src="${f.src}" controls playsinline preload="metadata" controlslist="nodownload"></video>` : html`<button type="button" class="wk-open" data-wk-open aria-label="Открыть фото крупно"><img src="${f.src}" alt=""></button>`);
const framesOf = (w) => [...(w.ba ? [{ t: 'ba', a: w.photos[0], b: w.photos[1] }] : []), ...(w.video ? [{ t: 'video', src: w.video }] : []), ...(w.ba ? w.photos.slice(2) : w.photos).map((src) => ({ t: 'ph', src })), ...(w.ba ? w.photos.slice(0, 2).map((src) => ({ t: 'ph', src })) : [])];
/** Показ работы с миниатюрами; он же — у модератора (admin-works.js). */
export const workMedia = (w) => { const f = framesOf(w); return html`<div class="wk-media"><div class="wk-stage" style="--x:50%">${stage(f[0], 50)}</div>
  ${f.length > 1 ? html`<div class="wk-thumbs">${f.map((x, i) => html`<button type="button" class="${i ? '' : 'on'}" data-wk-f="${i}" aria-label="${x.t === 'ba' ? 'До и после' : x.t === 'video' ? 'Видео' : `Фото ${i + 1}`}">${x.t === 'ba' ? half(x.a, x.b) : x.t === 'video' ? html`<span class="wk-play">${ic('play', 20, 0)}</span>` : html`<img src="${x.src}" alt="" loading="lazy">`}</button>`)}</div>` : ''}</div>`; };
export function bindMedia(root, w) {
  const f = framesOf(w); const box = $('.wk-stage', root); let cur = 0;
  const bind = () => {
    const r = $('[data-wk-ba]', box); if (r) r.oninput = () => { box.style.setProperty('--x', `${r.value}%`); $('.wk-half', box).style.setProperty('--x', `${r.value}%`); };
    const o = $('[data-wk-open]', box); if (o) o.onclick = () => { const all = f.filter((x) => x.t === 'ph').map((x) => x.src); photoViewer(all, all.indexOf(f[cur].src), w.title); };
  };
  $$('[data-wk-f]', root).forEach((b) => { b.onclick = () => { cur = Number(b.dataset.wkF); box.style.setProperty('--x', '50%'); box.innerHTML = String(stage(f[cur], 50)); $$('[data-wk-f]', root).forEach((x) => x.classList.toggle('on', x === b)); bind(); }; });
  bind();
}
export const monthWord = (d) => { if (!d) return ''; const [y, m] = d.split('-').map(Number); const nom = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'][m - 1]; return y === new Date().getFullYear() ? nom : `${nom} ${y}`; };
export const workFacts = (w) => { const f = [['Срок', w.days], ['Стоимость', w.price ? rub(w.price).replace(/ /g, '\u00a0') : ''], ['Когда', monthWord(w.done)]].filter((x) => x[1]); return f.length ? html`<dl class="wk-facts n${f.length}">${f.map(([a, b]) => html`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl>` : ''; };
const REASONS = ['Это не его работа', 'Это мои фото', 'Телефон или ссылка на фото', 'Оскорбительное или запрещённое'];

export async function viewWork(id) {
  const { work: w, seller: s, canAsk } = await api('GET', `/api/works/${id}`);
  setTitle(w.title);
  const state = w.own && w.status !== 'active' ? html`<div class="banner ${w.status === 'rejected' ? 'danger' : 'soft'}">${w.status === 'rejected' ? html`<strong>Исправьте работу.</strong> ${w.note}` : html`<strong>На проверке.</strong> Клиенты увидят работу, когда её одобрит модератор.`}</div>` : '';
  const r = w.review;
  app.innerHTML = String(html`<div class="wrap wk-page wk-one ${canAsk ? 'has-dock' : ''}">
    <div class="wk-bar"><button type="button" class="icon-btn" data-wk-back aria-label="Назад">${ic('left', 20, 2.2)}</button><div></div><button type="button" class="icon-btn" data-wk-share aria-label="Поделиться">${ic('share', 20)}</button></div>${state}
    <div class="wk-cols">${workMedia(w)}<div class="wk-info">
      ${w.askMe ? html`<section class="lb-card wk-ask"><h2 class="h2">Это ваш заказ?</h2><p>Мастер хочет показать, что эту работу заказали на Торгане. Рядом будет ваше имя и отзыв, если вы его оставляли.</p><div class="wk-two"><button type="button" class="btn btn-dark" data-wk-yes>Разрешить</button><button type="button" class="btn btn-soft" data-wk-no>Не показывать</button></div></section>` : ''}
      <section class="lb-card"><h1>${w.title}</h1><p class="wk-kind">${w.kind}</p>${w.text ? html`<p class="desc">${w.text}</p>` : ''}${workFacts(w)}</section>
      ${r ? html`<section class="lb-card wk-deal"><span class="wk-ok">${ic('check', 22, 2.8)}</span><div><h2 class="h2">Заказ на Торгане</h2><small>Сделку подтвердили обе стороны</small>${r.stars ? html`${r.text ? html`<p>«${r.text}»</p>` : ''}<small>${r.name}, ${r.stars} из 5</small>` : html`<small>Клиент: ${r.name}</small>`}</div></section>` : ''}
      <section class="lb-card wk-who"><a href="/u/${s.id}">${ava(s)}<span><b>${s.name}</b><small>${many(s.total)}</small></span>${ic('right', 18, 2.2)}</a>${statusLine(s.status)}</section>
      ${canAsk && !w.askMe ? html`<div class="wk-dock"><button type="button" class="btn btn-accent btn-lg btn-block" data-wk-same>${ic('chat', 20)}Хочу так же</button></div>` : ''}
      ${w.own ? html`<a class="btn btn-soft btn-block" href="/profile/works/${w.id}">${ic('edit', 18, 2)}Изменить работу</a>` : html`<button type="button" class="lb-report wk-rep" data-wk-report>${ic('warn', 16, 2)}Пожаловаться на работу</button>`}
    </div></div></div>`);
  bindMedia(app, w); bindSeller(app, s);
  $('[data-wk-back]').onclick = () => (S.from ? history.back() : go(`/u/${s.id}`));
  $('[data-wk-share]').onclick = async () => { const url = `${location.origin}/w/${w.id}`; try { if (navigator.share) await navigator.share({ title: w.title, url }); else { await navigator.clipboard.writeText(url); toast('Ссылка скопирована'); } } catch { /* отменили */ } };
  const login = () => { if (S.user) return true; go(`/login?next=${encodeURIComponent(`/w/${w.id}`)}`); return false; };
  const same = $('[data-wk-same]');
  if (same) same.onclick = async () => {
    if (!login()) return; same.disabled = true;
    try { const { id: cid } = await api('POST', `/api/works/${w.id}/chat`, {}); chatDraft.set(cid, 'Здравствуйте! Хочу так же. Сколько это будет стоить и когда можете начать?', { id: w.id, title: w.title }); go(`/messages/${cid}`); } catch (e) { toast(e.message, true); same.disabled = false; }
  };
  const answer = (ok) => async () => { try { await api('POST', `/api/works/${w.id}/deal`, { ok }); toast(ok ? 'Спасибо! Отметка уже видна' : 'Хорошо, отметку не покажем'); viewWork(id); } catch (e) { toast(e.message, true); } };
  if (w.askMe) { $('[data-wk-yes]').onclick = answer(true); $('[data-wk-no]').onclick = answer(false); }
  const rep = $('[data-wk-report]');
  if (rep) rep.onclick = () => { if (login()) reasonModal({ title: 'Пожаловаться на работу', hint: 'Модератор проверит. Мастер не узнает, кто пожаловался.', url: `/api/works/${w.id}/report`, okLabel: 'Отправить', reasons: REASONS, placeholder: 'Что не так', done: () => {} }); };
}
