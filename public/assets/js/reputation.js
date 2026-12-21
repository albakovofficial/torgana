// Сделки в чате, «Мои сделки», «Что-то пошло не так». 21.12: после сделки покупатель оценивает продавца (reviews.js).
import { $, $$, api, dateShort, html, raw } from './core.js';
import { reviewModal, starsRow } from './reviews.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';
import { torganaAva } from './chat-view.js';
import { verifiedSeal } from './badges.js';

// 21.12 (владелец): уровни, медали и задания убраны — вместо них отзывы о продавце (reviews.js).
// Здесь остаются сделки в чате («Сделка состоялась?»), «Мои сделки» и «Что-то пошло не так».

// 1.77.0: «Мои сделки» на своей странице репутации — какие засчитаны, а какие нет и почему (видит только продавец).
const DEAL_ST = { counted: ['ok', 'Засчитана'], wait: ['wait', 'Засчитается'], review: ['wait', 'На проверке'], off: ['off', 'Не засчитана'], removed: ['off', 'Снята'] };
const DEAL_TABS = [['all', 'Все'], ['counted', 'Засчитаны'], ['off', 'Не засчитаны'], ['review', 'На проверке']];
const dealIn = (tab, x) => tab === 'all' || x.status === tab || (tab === 'off' && x.status === 'removed') || (tab === 'review' && x.status === 'wait');
function dealRow(x) {
  const note = x.reason || (x.repeat ? html`<b>Повторная покупка</b> — уже покупал(а) у вас` : x.newBuyer ? html`<b>Новый покупатель</b> — засчитано сразу` : '');
  return html`<li class="my-deal"><a href="/messages/${x.conversationId}"><span class="md-top"><b>${x.title || 'Объявление удалено'}</b><span class="ml-tag ${DEAL_ST[x.status][0]}"><i></i>${DEAL_ST[x.status][1]}</span></span>
    <small>${x.buyer.name} · ${dateShort(x.at)}</small>${note ? html`<span class="md-note">${note}</span>` : ''}</a></li>`;
}
export async function paintMyDeals(box) {
  const d = await api('GET', '/api/my/deals');
  if (!d.items.length) { box.innerHTML = ''; return; }
  let tab = 'all';
  const paint = () => {
    box.innerHTML = String(html`<h2>Мои сделки</h2>
      <div class="chips md-tabs" role="tablist">${DEAL_TABS.map(([k, t]) => html`<button type="button" role="tab" class="chip ${tab === k ? 'on' : ''}" aria-selected="${tab === k ? 'true' : 'false'}" data-dt="${k}">${t}<b>${d.counts[k]}</b></button>`)}</div>
      <ul class="my-deals">${d.items.filter((x) => dealIn(tab, x)).map(dealRow)}</ul>
      <p class="md-hint">${ic('info', 16, 2)}Причины видите только вы. Отзыв по сделке идёт в оценку, только если сделка засчитана.</p>`);
    $$('[data-dt]', box).forEach((b) => { b.onclick = () => { tab = b.dataset.dt; paint(); }; });
  };
  paint();
}
// В чате: «Сделка состоялась?» → покупателю «Оцените продавца» (21.12); «Что-то пошло не так» → модератору.
const REVIEW_ST = { pending: 'Отзыв на проверке', ok: 'Ваш отзыв опубликован', rejected: 'Отзыв не прошёл проверку' };
export function dealBar(st) {
  if (!st) return '';
  const issue = st.issue ? html`<span class="deal-issue">${ic('warn', 14, 2)}${{ open: 'Жалоба у модератора', confirmed: 'Жалоба подтверждена', dismissed: 'Жалоба не подтвердилась' }[st.issue.status]}</span>` : '';
  const problem = st.canIssue && !st.issue ? html`<button type="button" class="link-btn deal-problem" data-deal-issue>Что-то пошло не так</button>` : '';
  const rv = st.review;
  if (st.confirmed && rv && !rv.mine && rv.can) {
    return html`<div class="deal-bar"><b>${ic('check', 16, 2.6)}Сделка состоялась. Оцените продавца</b>
      <div class="deal-acts"><button type="button" class="btn btn-accent btn-sm" data-review>${ic('star', 16, 2)}Оценить</button>${problem}${issue}</div></div>`;
  }
  if (st.confirmed && rv && rv.mine) {
    return html`<div class="deal-bar slim"><span class="deal-rv ${rv.mine.status}">${starsRow(rv.mine.stars, 14)}${REVIEW_ST[rv.mine.status]}</span>
      ${rv.can ? html`<button type="button" class="link-btn" data-review>${rv.mine.status === 'rejected' ? 'Исправить' : 'Изменить'}</button>` : ''}${problem}${issue}</div>`;
  }
  if (st.confirmed) return issue || problem ? html`<div class="deal-bar slim">${issue}${problem}</div>` : '';
  if (!st.ready || st.mine === 'no') return issue || (st.mine === 'no' && problem) ? html`<div class="deal-bar slim">${issue}${problem}</div>` : '';
  if (st.mine === 'yes') return html`<div class="deal-bar slim"><span class="muted">${ic('clock', 14, 2)}Ждём, когда подтвердит ${st.role === 'buyer' ? 'продавец' : 'покупатель'}</span>${problem}${issue}</div>`;
  return html`<div class="deal-bar ask"><b>Сделка состоялась?${st.other ? html` <span class="muted">${st.role === 'buyer' ? 'Продавец' : 'Покупатель'} уже подтвердил</span>` : ''}</b>
    <div class="deal-acts"><button type="button" class="btn btn-dark btn-sm" data-deal="yes">Да</button><button type="button" class="btn btn-soft btn-sm" data-deal="no">Нет</button>${problem}${issue}</div></div>`;
}
// 1.47.2: экран «Сделка состоялась» — один раз на сделку, когда её подтвердили обе стороны
// (тому, кто подтвердил вторым, — сразу; первому — когда откроет чат). Что уже показали — в localStorage.
const DW_KEY = 'tg-deal-wow';
const dealWowSeen = (id) => { try { return (localStorage.getItem(DW_KEY) || '').split(',').includes(String(id)); } catch { return false; } };
const dealWowMark = (id) => { try { const a = (localStorage.getItem(DW_KEY) || '').split(',').filter(Boolean); a.push(String(id)); localStorage.setItem(DW_KEY, a.slice(-200).join(',')); } catch { /* приватный режим */ } };
// Картинка экрана: аватарка Торганы (как у «Поддержки Торганы») и наша галочка проверки, мягкое свечение и искры.
const dealWowArt = () => raw(`<svg class="dw-svg" viewBox="0 0 240 210" width="240" height="210" aria-hidden="true">
    <defs>
      <radialGradient id="dwH" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#DCE6FF"/><stop offset=".6" stop-color="#ECE8FF" stop-opacity=".7"/><stop offset="1" stop-color="#F3F1FF" stop-opacity="0"/></radialGradient>
      <filter id="dwS" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#3D4FB8" flood-opacity=".28"/></filter>
    </defs>
    <circle cx="120" cy="104" r="104" fill="url(#dwH)"/>
    <g class="dw-rings" fill="none" stroke="#B9B4F5"><circle cx="120" cy="104" r="86" stroke-opacity=".35"/><circle cx="120" cy="104" r="72" stroke-opacity=".5" stroke-dasharray="2 6" stroke-linecap="round"/></g>
    <g class="dw-ava" filter="url(#dwS)">${String(torganaAva(112)).replace('<svg ', '<svg x="64" y="48" ')}</g>
    <g class="dw-seal"><circle cx="164" cy="146" r="29" fill="#fff"/>${String(verifiedSeal(50)).replace('<svg class="vseal"', '<svg class="vseal" x="139" y="121"')}</g>
    <g class="dw-sp"><path d="M200 50l3.5 8.5 8.5 3.5-8.5 3.5-3.5 8.5-3.5-8.5-8.5-3.5 8.5-3.5z" fill="#8FA8FF"/><path d="M38 136l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#B3A4F7"/><path d="M48 40l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" fill="#9CC0FF"/><circle cx="206" cy="122" r="3.5" fill="#C9BEFF"/><circle cx="70" cy="178" r="3" fill="#9CC0FF"/></g>
  </svg>`);
export function dealWow(convId, st, slot) {
  if (!st || !st.confirmed || dealWowSeen(convId) || $('.dw')) return;
  dealWowMark(convId);
  const back = document.createElement('div');
  back.className = 'dw';
  back.innerHTML = String(html`<div class="dw-card" role="dialog" aria-modal="true" aria-labelledby="dw-t" tabindex="-1">
    <button type="button" class="dw-x" data-dw-x aria-label="Закрыть">${ic('close', 24, 2)}</button>
    <div class="dw-art">${dealWowArt()}</div>
    <h2 id="dw-t">Сделка состоялась</h2>
    <p>Вы оба подтвердили её в чате. ${st.review && st.review.can && !st.review.mine ? 'Оцените продавца — отзыв поможет другим покупателям' : 'Спасибо!'}</p>
    <div class="dw-acts">${st.review && st.review.can && !st.review.mine ? html`<button type="button" class="btn btn-soft" data-dw-x>Позже</button><button type="button" class="btn btn-accent" data-dw-praise>${ic('star', 18, 2)}Оценить продавца</button>`
      : html`<button type="button" class="btn btn-accent" data-dw-x>Вернуться в чат</button>`}</div>
  </div>`);
  document.body.appendChild(back);
  document.documentElement.classList.add('dw-open');
  const prev = document.activeElement;
  const close = () => { back.remove(); document.documentElement.classList.remove('dw-open'); document.removeEventListener('keydown', onKey); if (prev && prev.focus) prev.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  $$('[data-dw-x]', back).forEach((b) => { b.onclick = close; });
  const pr = $('[data-dw-praise]', back);
  if (pr) pr.onclick = () => { close(); const t = slot && $('[data-review]', slot); if (t) t.click(); };
  $('.dw-card', back).focus(); // фокус в окне, без рамки на кнопке; Tab — к кнопкам
}
export function bindDeal(slot, convId, reset, seller = null) {
  const answer = async (yes, variant) => {
    try { const r = await api('POST', `/api/conversations/${convId}/deal`, { answer: yes ? 'yes' : 'no', ...(variant ? { variant } : {}) }); if (yes && !(r && r.deal && r.deal.confirmed)) toast('Отмечено'); reset(); } catch (e) { toast(e.message, true); }
  };
  $$('[data-deal]', slot).forEach((b) => {
    b.onclick = () => {
      const yes = b.dataset.deal === 'yes';
      const stock = yes ? JSON.parse(slot.dataset.state).stock : null; // 1.77.0: продавец отмечает, что продал, — минус штука
      if (stock && stock.length) stockModal(stock, (v) => answer(true, v)); else answer(yes);
    };
  });
  const rb = $('[data-review]', slot);
  if (rb) rb.onclick = () => reviewModal(convId, JSON.parse(slot.dataset.state).review, seller, reset);
  const pb = $('[data-deal-issue]', slot);
  if (pb) pb.onclick = () => issueModal(convId, JSON.parse(slot.dataset.state).reasons, reset);
}
// 1.77.0: «Что продали?» — вариант с остатком; после сделки его станет на штуку меньше.
function stockModal(stock, done) {
  openModal(String(html`<h2>Что продали?</h2><p class="muted" style="margin:0 0 12px">Отметим — после сделки этого варианта станет на одну штуку меньше.</p>
    <div class="rv-reasons">${stock.map((x, i) => html`<label><input type="radio" name="sold" value="${i}"${i === 0 ? raw(' checked') : ''}><span>${x.label} <span class="muted">· ${x.qty} шт.</span></span></label>`)}
      <label><input type="radio" name="sold" value=""><span>Не отмечать</span></label></div>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-dark" data-ok>Сделка состоялась</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = close;
    $('[data-ok]', m).onclick = () => { const v = $('input[name="sold"]:checked', m).value; close(); done(v === '' ? null : { color: stock[Number(v)].color, size: stock[Number(v)].size }); };
  });
}
function issueModal(convId, reasons, done) {
  openModal(String(html`<h2>Что случилось?</h2><p class="muted" style="margin:0 0 12px">Увидит только модератор. Вторая сторона сможет объясниться.</p>
    <div class="rv-reasons">${reasons.map((r, i) => html`<label><input type="radio" name="reason" value="${r}"${i === 0 ? raw(' checked') : ''}><span>${r}</span></label>`)}</div>
    <div class="field" style="margin-top:12px"><label for="is-text">Подробности — по желанию</label><textarea id="is-text" class="textarea" maxlength="500"></textarea></div>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-dark" data-ok>Отправить</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = close;
    $('[data-ok]', m).onclick = async () => {
      try { await api('POST', `/api/conversations/${convId}/issue`, { reason: $('input[name="reason"]:checked', m).value, text: $('#is-text', m).value.trim() }); close(); toast('Отправлено модератору'); done(); } catch (e) { toast(e.message, true); }
    };
  });
}
