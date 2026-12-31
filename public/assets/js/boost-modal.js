// Окно «Продвижение» — 1.100.0, дизайн «Воздух» (утверждён 16.12): сверху «Было — стало» на настоящих карточках ленты
// (обычная и с продвижением: XL на две ячейки, рамка, метки), ниже три тумблера, выбор меток, итог за 7 дней и оплата.
// На телефоне вместо «было — стало» рядом — переключатель «Сейчас / С продвижением».
import { $, $$, S, api, html, raw, rub } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';
import { card } from './cards.js';
import { PROMO_STATUS, budgetPick, fromBudget, promoteModal, siteOnly } from './business.js';
import { boostBusy, boostCard, boostErr, boostPay, boostPrices, boostQuote } from './boost.js';

const KINDS = [['xl', 'XL-карточка', 'На две ячейки, три фото и описание'], ['frame', 'Яркая рамка', 'Синяя обводка вокруг карточки'], ['tags', 'Метки на фото', 'Одна или две, на выбор']];
// Маленькая схема у тумблера: что изменится в ленте.
const mini = (k) => html`<span class="bm2-mini m-${k}" aria-hidden="true"><i></i><i></i><i></i></span>`;

function previewItem(l, st, on) {
  const bo = on && (st.xl || st.frame || (st.tagsOn && st.tags.length))
    ? { xl: st.xl, frame: st.frame, tags: st.tagsOn ? st.tags : [], photos: (l.photos || []).slice(1, 3), more: Math.max(0, (l.photos || []).length - 3), desc: (l.description || '').replace(/\s+/g, ' ').trim().slice(0, 180) }
    : null;
  return { id: l.id, slug: l.slug, title: l.title, price: l.price, priceUnit: l.priceUnit, city: l.city, metro: l.metro, createdAt: l.publishedAt || l.createdAt,
    photo: (l.photos || [])[0] || null, summary: l.summary, variants: l.variants, sale: l.sale, status: 'active', boost: bo, isFav: false };
}

export async function boostModal(listingId, title, promo = null) {
  let d; let l;
  try { [d, { listing: l }] = await Promise.all([api('GET', `/api/listings/${listingId}/boost`), api('GET', `/api/listings/${listingId}`)]); } catch (e) { toast(e.message, true); return; }
  const busy = boostBusy(d.current);
  const pr = boostPrices();
  const sum = pr.xl + pr.frame + pr.tags;
  const st = { xl: false, frame: false, tagsOn: false, tags: [], view: 'after' };
  const all = Object.keys(busy).length >= 3;
  const canAll = !Object.keys(busy).length && pr.all < sum;
  const row = ([k, t, sub]) => html`<label class="bm2-row${busy[k] ? ' busy' : ''}">${mini(k)}
    <span class="bm2-rt"><b>${t}</b><small>${busy[k] ? (busy[k].status === 'waiting' ? 'Уже оплачено — включится с публикацией' : 'Уже включено') : sub}</small>${siteOnly(k)}</span>
    <em>${busy[k] ? '' : rub(pr[k])}</em><input type="checkbox" role="switch" class="bm2-sw" data-k="${k}" ${busy[k] ? raw('disabled checked') : ''} aria-label="${t}"></label>`;
  openModal(String(html`<div class="bm2">
    <div class="bm2-head"><div><h2>Продвижение на ${d.days} дней</h2><p>«${title}»</p></div><button type="button" class="bm2-x" data-x aria-label="Закрыть">${ic('close', 18, 2.2)}</button></div>
    ${boostCard(d.current)}
    ${all ? '' : html`<section class="bm2-prev" aria-label="Так увидят покупатели">
      <div class="bm2-ph"><span>Так увидят покупатели</span><div class="bm2-seg" role="tablist"><button type="button" role="tab" data-view="before">Сейчас</button><button type="button" role="tab" data-view="after">С продвижением</button></div></div>
      <div class="bm2-ba"><div class="bm2-was"><span class="bm2-lab">Сейчас</span><div class="grid bm2-grid one" data-before></div></div>
        <span class="bm2-arrow" aria-hidden="true">${ic('right', 22, 2)}</span>
        <div class="bm2-now"><span class="bm2-lab accent">С продвижением</span><div class="grid bm2-grid" data-after></div></div></div>
      <small class="bm2-note">Место в выдаче не меняется — меняется только вид карточки.</small></section>`}
    ${all || !d.ready ? (d.ready ? '' : html`<p class="muted">Оплата пока не подключена.</p>`) : html`<div class="bm2-rows">${KINDS.map(row)}</div>
      ${canAll ? html`<button type="button" class="bm2-deal" data-all>${ic('bolt', 18, 2.2)}<span>Включите всё — <b>${rub(pr.all)}</b> вместо ${rub(sum)}</span><b class="bm2-deal-go">Включить всё</b></button>
        <div class="bm2-deal ok hidden" data-all-ok>${ic('check', 18, 2.6)}<span>«Всё в одном» — ${rub(pr.all)} вместо ${rub(sum)}, экономия ${rub(sum - pr.all)}</span></div>` : ''}
      <div class="bm2-tags hidden" data-tags role="group" aria-label="Метки на фото"><span class="bm2-th"><span>Какие метки показать на фото</span><span data-tagn>0 из 2</span></span>
        <div class="bm2-chips">${S.config.billing.boostTags.map((t) => html`<button type="button" class="bm2-chip" data-tag="${t}" aria-pressed="false">${t}</button>`)}</div></div>
      ${d.budget ? budgetPick(d.budget) : ''}`}
    <button type="button" class="bm-biz" data-biz>${ic('megaphone', 18, 2)}<span><b>Реклама над поиском</b><small>${promo ? PROMO_STATUS[promo.status][1].toLowerCase() : 'отдельный блок над выдачей'}</small>${siteOnly('promo')}</span>${ic('right', 18, 2)}</button>
    <div class="bm2-foot"><span class="bm2-terms">${all ? 'Все виды продвижения уже включены. ' : 'Оплата на странице ЮKassa, чек придёт на почту из профиля. '}<a href="/page/terms#paid">Условия</a></span>
      ${!all && d.ready ? html`<span class="bm2-total"><small>Итого за ${d.days} дней</small><span><b data-total>0 ₽</b><s class="hidden" data-old>${rub(sum)}</s></span></span>
      <button type="button" class="btn btn-accent bm2-pay" data-ok disabled>Выберите, что включить</button>` : html`<button type="button" class="btn btn-soft" data-x>Закрыть</button>`}</div>
  </div>`), (m, close) => {
    m.classList.add('bm2-modal');
    $$('[data-x]', m).forEach((b) => { b.onclick = close; });
    m.addEventListener('click', (e) => { if (e.target.closest('a[href]')) close(); });
    const bz = $('[data-biz]', m); if (bz) bz.onclick = () => { close(); promoteModal(listingId, title); };
    const paint = () => {
      const b = $('[data-before]', m); const a = $('[data-after]', m);
      if (b) { b.innerHTML = String(card(previewItem(l, st, false))); a.innerHTML = String(card(previewItem(l, st, true))); a.classList.toggle('one', !st.xl); }
      $$('[data-view]', m).forEach((x) => { const on = x.dataset.view === st.view; x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); });
      const ba = $('.bm2-ba', m); if (ba) ba.dataset.view = st.view;
      $$('.bm2-prev a, .bm2-prev button.fav-btn', m).forEach((x) => { x.tabIndex = -1; x.setAttribute('aria-hidden', 'true'); if (x.tagName === 'A') x.removeAttribute('href'); });
    };
    $$('[data-view]', m).forEach((x) => { x.onclick = () => { st.view = x.dataset.view; paint(); }; });
    const ok = $('[data-ok]', m);
    const sync = () => {
      $$('[data-k]', m).forEach((x) => { if (!x.disabled) x.checked = x.dataset.k === 'tags' ? st.tagsOn : !!st[x.dataset.k]; });
      const tg = $('[data-tags]', m);
      if (tg) {
        tg.classList.toggle('hidden', !st.tagsOn);
        $('[data-tagn]', m).textContent = `${st.tags.length} из 2`;
        $$('[data-tag]', m).forEach((c) => { const on = st.tags.includes(c.dataset.tag); c.classList.toggle('on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false'); c.disabled = !on && st.tags.length >= 2; });
      }
      const q = boostQuote(st);
      const full = st.xl && st.frame && st.tagsOn;
      const da = $('[data-all]', m); if (da) { da.classList.toggle('hidden', full); $('[data-all-ok]', m).classList.toggle('hidden', !full); }
      if (ok) {
        const need = st.tagsOn && !st.tags.length;
        ok.disabled = !q.any || need;
        ok.textContent = need ? 'Выберите метки для фото' : q.any ? `Оплатить ${rub(q.amount)}` : 'Выберите, что включить';
        $('[data-total]', m).textContent = rub(q.amount);
        $('[data-old]', m).classList.toggle('hidden', !q.bundle);
      }
      st.view = 'after';
      paint();
    };
    m.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      if (k === 'tags') { st.tagsOn = e.target.checked; if (!st.tagsOn) st.tags = []; else if (!st.tags.length) st.tags = [S.config.billing.boostTags[0]]; } else st[k] = e.target.checked;
      sync();
    });
    m.addEventListener('click', (e) => {
      const c = e.target.closest('[data-tag]');
      if (!c) return;
      const t = c.dataset.tag;
      st.tags = st.tags.includes(t) ? st.tags.filter((x) => x !== t) : [...st.tags, t].slice(0, 2);
      sync();
    });
    const da = $('[data-all]', m);
    if (da) da.onclick = () => { st.xl = st.frame = st.tagsOn = true; if (!st.tags.length) st.tags = [S.config.billing.boostTags[0]]; sync(); };
    sync();
    if (!ok) return;
    ok.onclick = async () => {
      const err = boostErr(st);
      if (err) { toast(err, true); return; }
      ok.disabled = true;
      const body = { xl: st.xl, frame: st.frame, tags: st.tagsOn ? st.tags : [] };
      if (fromBudget(m)) { // 1.72.0: из бюджета «Магазина Про» — без страницы оплаты
        try { await api('POST', `/api/listings/${listingId}/boost`, { ...body, budget: true }); close(); toast(`Продвижение включено — списали ${rub(boostQuote(st).amount)} из бюджета Про`); } catch (ex) { toast(ex.message, true); ok.disabled = false; }
        return;
      }
      ok.textContent = 'Открываем оплату…';
      try { await boostPay(listingId, st); } catch (ex) { toast(ex.message, true); ok.disabled = false; ok.textContent = `Оплатить ${rub(boostQuote(st).amount)}`; }
    };
  });
}
