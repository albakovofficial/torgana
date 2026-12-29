// 21.12 (решение владельца): отзывы о продавце вместо уровней репутации — только о продавце, не о товаре.
// Строка оценки (лента, чат, профиль), сводка (объявление, карточка собеседника), вкладка «Отзывы» продавца,
// форма «Оцените продавца» (в чате после сделки и из баннера в ленте), ответ продавца.
import { doneScreen, morph } from './figdone.js';
import { agreeBody, agreeNudge, agreeRow, agreeSent, agreed, bindAgree } from './agree.js';
import { POP, an } from './motion.js';
import { $, $$, NF, api, ava, dateShort, html, plural, raw } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';

const STAR = 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z';
const starSvg = (on, size) => `<svg class="rv-star ${on ? 'on' : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg>`;
// Пять звёзд: n — оценка (округляется до целой), подпись для читалки — словами.
export const starsRow = (n, size = 16) => raw(`<span class="rv-stars" role="img" aria-label="${String(n).replace('.', ',')} из 5">${[1, 2, 3, 4, 5].map((i) => starSvg(i <= Math.round(n), size)).join('')}</span>`);
const avgText = (x) => String(x).replace('.', ',');
const nWord = (n) => `${NF.format(n)}\u00a0${plural(n, 'отзыв', 'отзыва', 'отзывов')}`;

// Строка под именем: «★ 4,9 · 12 отзывов». До трёх отзывов — «2 отзыва» без оценки; без отзывов — пусто
// (или «Пока без отзывов», где строка нужна всегда: объявление, профиль).
export function ratingLine(r, { href = '', empty = false } = {}) {
  const inner = r && r.avg ? html`${raw(starSvg(true, 14))}<b>${avgText(r.avg)}</b><span>·\u00a0${nWord(r.n)}</span>`
    : r && r.n ? html`<span>${nWord(r.n)}</span>` : empty ? html`<span>Пока без отзывов</span>` : '';
  if (!String(inner)) return '';
  return href ? html`<a class="rv-line" href="${href}">${inner}</a>` : html`<span class="rv-line">${inner}</span>`;
}

// Сводка продавца: оценка крупно, звёзды, «12 отзывов · 31 сделка», частые метки. compact — для объявления и чата.
export function ratingCard(rep, { href = '', compact = false } = {}) {
  if (!rep) return '';
  const r = rep.rating || { avg: null, n: 0 };
  const deals = rep.deals ? ` · ${NF.format(rep.deals)}\u00a0${plural(rep.deals, 'сделка', 'сделки', 'сделок')}` : '';
  const head = r.avg ? html`<div class="rv-head"><b class="rv-avg">${avgText(r.avg)}</b><span>${starsRow(r.avg, 17)}<small>${nWord(r.n)}${deals}</small></span></div>`
    : html`<div class="rv-head none"><span><b>${r.n ? nWord(r.n) : 'Пока без отзывов'}</b><small>${r.n ? 'Оценка появится с трёх отзывов' : 'Отзыв оставляет покупатель после сделки'}${deals}</small></span></div>`;
  const tags = (rep.tags || []).slice(0, compact ? 3 : 4);
  return html`<div class="rv-card ${compact ? 'compact' : ''}">${head}
    ${tags.length ? html`<div class="rv-tags">${tags.map((t) => html`<span>${t.tag}<b>${t.n}</b></span>`)}</div>` : ''}
    ${rep.complaints ? html`<p class="rv-bad">${ic('warn', 14, 2)}${rep.complaints} ${plural(rep.complaints, 'подтверждённая жалоба', 'подтверждённые жалобы', 'подтверждённых жалоб')} за год</p>` : ''}
    ${href && r.n ? html`<a class="btn btn-soft btn-block rv-all" href="${href}">Отзывы о продавце · ${NF.format(r.n)}${ic('right', 16, 2.2)}</a>` : ''}
  </div>`;
}

// Сводка вкладки «Отзывы»: оценка, полоски по звёздам.
const summaryBox = (s) => html`<div class="rv-sum">
    <div class="rv-sum-l"><b>${s.avg ? avgText(s.avg) : '—'}</b>${starsRow(s.avg || 0, 14)}<small>${s.n ? nWord(s.n) : 'Пока без отзывов'}</small></div>
    <div class="rv-bars">${[5, 4, 3, 2, 1].map((k) => html`<div><span>${k}</span><i><em style="width:${s.n ? Math.round((s.dist[k - 1] / s.n) * 100) : 0}%"></em></i><span>${s.dist[k - 1]}</span></div>`)}</div>
  </div>
  ${s.avg ? '' : s.n ? html`<p class="muted rv-note">Средняя оценка появится с трёх отзывов.</p>` : ''}
  ${s.tags.length ? html`<div class="rv-tags">${s.tags.map((t) => html`<span>${t.tag}<b>${t.n}</b></span>`)}</div>` : ''}`;

function reviewItem(r, mine) {
  const reply = r.reply ? html`<div class="rv-reply"><b>Ответ продавца</b>${r.reply.text}</div>`
    : mine && mine.myReply && mine.myReply.status === 'pending' ? html`<div class="rv-reply wait"><b>Ваш ответ на проверке</b>${mine.myReply.text}</div>`
      : mine && mine.myReply && mine.myReply.status === 'rejected' ? html`<div class="rv-reply bad"><b>Ответ не прошёл проверку: ${mine.myReply.reason}</b>${mine.myReply.text}</div>` : '';
  return html`<article class="rv-item">
    <div class="rv-who">${ava(r.author, 'sm')}<span class="rv-nm"><b>${r.author.name}</b><small>${dateShort(r.at)}</small></span>${starsRow(r.stars, 15)}</div>
    ${r.text ? html`<p class="rv-text">${r.text}</p>` : ''}
    ${r.tags.length ? html`<div class="rv-chips">${r.tags.map((t) => html`<span>${t}</span>`)}</div>` : ''}
    ${reply}
    ${mine && mine.canReply ? html`<button type="button" class="link-btn rv-answer" data-rv-reply="${r.id}">${ic('reply', 15, 2.2)}Ответить</button>` : ''}
  </article>`;
}

// Вкладка «Отзывы» продавца. mine — своя страница: можно ответить на отзыв (один раз, после проверки модератором).
export async function paintReviews(box, userId, { mine = false } = {}) {
  let f = '';
  let items = [];
  let more = false;
  let sum = null;
  let reset = null;
  const load = async (append) => {
    if (mine) {
      const d = await api('GET', '/api/my/reviews');
      sum = d.summary; reset = d.reset;
      items = d.items.filter((x) => !f || (f === 'text' ? x.text : x.stars <= 4)); more = false;
    } else {
      const d = await api('GET', `/api/users/${userId}/reviews?f=${f}&offset=${append ? items.length : 0}`);
      sum = d.summary; items = append ? items.concat(d.items) : d.items; more = d.more;
    }
  };
  const FILTERS = () => [['', 'Все', sum.n], ['text', 'С текстом', sum.withText], ['low', '4 и ниже', sum.low]];
  const paint = () => {
    box.innerHTML = String(html`<div class="rv-page">
      ${reset ? html`<section class="rv-hidden" role="status"><b>${ic('warn', 18, 2.2)}Оценка скрыта до ${dateShort(reset.until)}</b><p>${reset.note}</p><small>Видите только вы. Покупатели видят «Пока без отзывов».</small></section>` : ''}
      ${summaryBox(sum)}
      ${sum.n ? html`<div class="chips rv-filters" role="tablist">${FILTERS().map(([k, t, n]) => html`<button type="button" role="tab" class="chip ${f === k ? 'on' : ''}" aria-selected="${f === k ? 'true' : 'false'}" data-rvf="${k}">${t}<b>${n}</b></button>`)}</div>` : ''}
      ${items.length ? html`<div class="rv-list">${items.map((r) => reviewItem(r, mine ? r : null))}</div>`
    : html`<div class="empty rv-empty">${ic('star', 28, 2)}<h3>${sum.n ? 'Таких отзывов нет' : 'Пока без отзывов'}</h3><p>${mine ? 'Отзыв оставляет покупатель после сделки, подтверждённой в чате вами обоими.' : 'Отзывы оставляют покупатели после сделки в чате Торганы.'}</p></div>`}
      ${more ? html`<button type="button" class="btn btn-soft btn-block" data-rv-more>Показать ещё</button>` : ''}
      <a class="rv-how" href="/page/deals"><span class="rv-how-q">${ic('info', 16, 2)}</span><b>Как работают отзывы</b>${ic('right', 16, 2.2)}</a>
    </div>`);
    $$('[data-rvf]', box).forEach((b) => { b.onclick = async () => { f = b.dataset.rvf; await load(); paint(); }; });
    const mb = $('[data-rv-more]', box);
    if (mb) mb.onclick = async () => { mb.disabled = true; await load(true); paint(); };
    $$('[data-rv-reply]', box).forEach((b) => { b.onclick = () => replyModal(b.dataset.rvReply, async () => { await load(); paint(); }); });
  };
  await load();
  paint();
}

function replyModal(id, done) {
  openModal(String(html`<h2>Ответ на отзыв</h2><p class="muted" style="margin:0 0 12px">Ответ увидят все в вашем профиле. Ответить можно один раз — после проверки модератором.</p>
    <label class="sr" for="rv-r">Ответ</label><textarea id="rv-r" class="textarea" maxlength="600" placeholder="Например: спасибо за покупку!"></textarea>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-accent" data-ok>Отправить</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = close;
    $('[data-ok]', m).onclick = async () => { try { await api('POST', `/api/reviews/${id}/reply`, { text: $('#rv-r', m).value.trim() }); close(); toast('Ответ отправлен на проверку'); done(); } catch (e) { toast(e.message, true); } };
  });
}

// «Оцените продавца»: звёзды, метки (при 4–5 — что понравилось, при 1–3 — что было не так), текст. st — deal.review из чата.
export function reviewModal(convId, st, seller, done = () => {}) {
  const mine = st.mine || null;
  let stars = mine ? mine.stars : 0;
  let picked = new Set(mine ? mine.tags : []);
  openModal(String(html`<div class="rvf">
    <div class="rvf-who">${ava(seller || {})}<span class="rv-nm"><b>Оцените продавца</b><small>${seller ? seller.name : ''}</small></span></div>
    ${mine && mine.status === 'rejected' ? html`<p class="rvf-bad">${ic('warn', 15, 2)}Отзыв не прошёл проверку: ${mine.reason}. Исправьте и отправьте снова.</p>` : ''}
    <div class="rvf-stars" role="radiogroup" aria-label="Оценка">${[1, 2, 3, 4, 5].map((i) => html`<button type="button" role="radio" aria-checked="false" aria-label="${i} из 5" data-st="${i}">${raw(starSvg(false, 40))}</button>`)}</div>
    <p class="rvf-word" data-word>Нажмите на звезду</p>
    <div data-tags></div>
    <label class="sr" for="rvf-t">Отзыв</label><textarea id="rvf-t" class="textarea" maxlength="1000" placeholder="Как прошла сделка с продавцом? Это поможет другим покупателям">${mine ? mine.text : ''}</textarea>
    <p class="muted rvf-hint">Пишите о продавце, а не о товаре. Текст проверит модератор. Отзыв можно изменить в течение 30 дней после сделки.</p>
    ${agreeRow('отзывы')}
    <div class="modal-actions"><button class="btn btn-soft" data-x>Позже</button><button class="btn btn-accent" data-ok disabled>${mine ? 'Сохранить' : 'Отправить отзыв'}</button></div>
  </div>`), (m, close) => {
    const paint = () => {
      $$('[data-st]', m).forEach((b) => { const on = Number(b.dataset.st) <= stars; b.classList.toggle('on', on); b.setAttribute('aria-checked', Number(b.dataset.st) === stars ? 'true' : 'false'); });
      $('[data-word]', m).textContent = stars ? st.words[stars] : 'Нажмите на звезду';
      const list = stars >= 4 ? st.tagsGood : stars ? st.tagsBad : [];
      picked = new Set([...picked].filter((t) => list.includes(t)));
      $('[data-tags]', m).innerHTML = list.length ? String(html`<p class="rvf-cap">${stars >= 4 ? 'Что понравилось' : 'Что было не так'}</p>
        <div class="rvf-tags">${list.map((t) => html`<button type="button" class="chip ${picked.has(t) ? 'on' : ''}" aria-pressed="${picked.has(t) ? 'true' : 'false'}" data-tag="${t}">${picked.has(t) ? ic('check', 14, 2.6) : ''}${t}</button>`)}</div>`) : '';
      $$('[data-tag]', m).forEach((b) => {
        b.onclick = () => {
          const t = b.dataset.tag;
          if (picked.has(t)) picked.delete(t); else if (picked.size >= 4) { toast('Не больше четырёх', true); return; } else picked.add(t);
          paint();
        };
      });
      $('[data-ok]', m).disabled = !stars;
    };
    $$('[data-st]', m).forEach((b) => {
      b.onclick = () => {
        const was = stars; stars = Number(b.dataset.st); paint();
        $$('[data-st] svg', m).forEach((s, i) => { if (i >= was && i < stars) an(s, [{ opacity: 0.3, transform: 'scale(.3) rotate(-40deg)' }, { opacity: 1, offset: 0.3 }, { opacity: 1, transform: 'none' }], 460, POP, (i - was) * 50); });
        if (!was) $$('[data-tag]', m).forEach((t, i) => an(t, { opacity: [0, 1], transform: ['translateY(12px)', 'none'] }, 380, POP, 60 + i * 50));
      };
    });
    $('[data-x]', m).onclick = close;
    bindAgree(m);
    $('[data-ok]', m).onclick = async () => {
      if (!agreed(m)) { agreeNudge(m); return; }
      const text = $('#rvf-t', m).value.trim();
      try {
        await morph($('[data-ok]', m), () => api('POST', `/api/conversations/${convId}/review`, { stars, tags: [...picked], text, ...agreeBody() }), { aside: [$('[data-x]', m)] });
        agreeSent(); done();
        doneScreen({ host: m, fig: 'star', title: 'Спасибо!', sub: text ? 'Отзыв появится после проверки.' : 'Отзыв уже виден в профиле продавца.', buttons: [['Готово', close]] });
      } catch (e) { toast(e.message, true); }
    };
    paint();
  });
}

// Баннер в ленте: «Оцените продавца» — последняя сделка покупателя без отзыва (30 дней после сделки).
export async function reviewAsk(slot) {
  if (!slot) return;
  let d;
  try { d = await api('GET', '/api/my/review-ask'); } catch { return; }
  if (!d.ask) { slot.innerHTML = ''; return; }
  const a = d.ask;
  slot.innerHTML = String(html`<div class="rv-ask">${ava(a.seller)}<span class="rv-nm"><b>Оцените продавца</b><small>${a.seller.name} · ${a.title}</small></span>
    <a class="btn btn-accent btn-sm" href="/messages/${a.conversationId}#review">Оценить</a></div>`);
}
