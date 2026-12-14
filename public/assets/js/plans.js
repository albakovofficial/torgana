// Тарифы «Магазин» и «Магазин Про»: срок, цена, что даёт, кнопка. Страница /business и «Для бизнеса» в профиле —
// 1.79.0: как в приложении, тарифы прямо в разделе (раньше только кнопка «Выбрать тариф»).
import { $, $$, S, api, dateShort, html, plural, raw, rub } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { go } from './router.js';
import { tariffFx } from './plansfx.js';
import { refreshMe } from './main.js';

export const PLAN_NAME = { shop: 'Магазин', pro: 'Магазин Про' };
// 1.93.0 (видео владельца «Pro features fall off»): одна карточка с переключателем «Магазин | Магазин Про».
// Строки — то, что работает в коде (lib/business.js, lib/deals.js, lib/shoptools.js, lib/promo.js); у строк «Про»
// есть пара — как это на «Магазине» (b). Такой же список — в приложении (TariffCards.swift).
const ROWS = (pr) => [
  { t: 'Витрина: обложка, часы, адрес' },
  { t: '3 сотрудника в чатах', b: 'В чатах — только вы' },
  ...(pr.proBudget ? [{ t: `Продвижение на ${rub(pr.proBudget)}/мес`, b: 'Продвижение — отдельно' }] : []),
  { t: 'Статистика и выгрузка в Excel' },
  { t: 'Автоответ, когда закрыто', b: 'Без автоответа' },
  { t: 'Путь покупателя до сделки', b: 'Без пути покупателя' }
];
// Значки строк: зелёная галочка, плашка «Про» (галочка, в стопке — плюс), прочерк у того, чего нет на «Магазине».
const svgIc = (body) => raw(`<svg class="tf-ic" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">${body}</svg>`);
const IC_OK = svgIc('<circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6.6 10.2l2.3 2.3 4.5-4.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>');
const IC_NO = svgIc('<circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6.5 10h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>');
const IC_CHIP = svgIc('<circle cx="10" cy="10" r="9" class="tf-dot"/><path class="tf-tick" d="M6.4 10.2l2.4 2.4 4.8-4.9"/><path class="tf-plus" d="M10 6v8M6 10h8"/>');

// Раздел «Тарифы»: переключатель срока и карточка (её рисует bindPlans).
export const plansSection = ({ pr, free, st }) => html`<section class="biz-sec" id="plans">
      <div class="biz-sec-head"><div><h2>Тарифы</h2>${free ? html`<span class="bz-free">${ic('gift', 15, 2)}Первым ${st.limit} — ${st.days} ${plural(st.days, 'день', 'дня', 'дней')} бесплатно · осталось ${st.left} ${plural(st.left, 'место', 'места', 'мест')}</span>` : ''}</div>
        <div class="seg" role="tablist" aria-label="Срок">${[[1, '1 месяц'], [3, '3 месяца'], [12, '12 месяцев']].map(([m, t]) => html`<button type="button" role="tab" data-m="${m}">${t}</button>`)}</div></div>
      ${pr.autoDiscount ? html`<p class="bz-auto">${ic('repeat', 15, 2.2)}<span>С автопродлением — ещё <b>−${pr.autoDiscount}%</b> на каждый платёж</span></p>` : ''}
      <div class="tf" id="plan-card"></div>
      <p class="muted biz-small">Без тарифа всё бесплатно: объявления без лимитов, чат, торг и статистика каждого объявления.</p>
    </section>`;

// Карточка тарифов в root: цена за выбранный срок, бесплатный старт, оплата (payModal — из business.js).
export function bindPlans(root, { pr, plan, ready, st, free, months: start = 1, payModal, onMonths = null }) {
  let months = start;
  let key = plan ? plan.id : 'pro';
  const box = $('#plan-card', root);
  const rows = ROWS(pr);
  const save = (k) => { const full = pr[k][1] * months; return full > pr[k][months] ? Math.round((1 - pr[k][months] / full) * 100) : 0; };
  const perMonth = (k) => Math.round(pr[k][months] / months);
  const cta = (k) => {
    if (!S.user) return html`<a class="btn tf-cta" href="/login?next=/business">${free ? 'Войти и начать бесплатно' : 'Войти и подключить'}</a>`;
    if (free && !plan) return html`<button type="button" class="btn tf-cta" data-trial="${k}">Начать бесплатно</button>`;
    if (!ready) return html`<button type="button" class="btn tf-cta" disabled>Оплата скоро</button>`;
    return html`<button type="button" class="btn tf-cta" data-buy="${k}">${plan && plan.id === k ? `Продлить на ${months} мес.` : plan ? `Перейти на «${PLAN_NAME[k]}»` : 'Подключить'}</button>`;
  };
  const footText = (k) => (plan && plan.id === k ? `Ваш тариф${plan.trial ? ', бесплатный период' : ''} — до ${dateShort(plan.until)}`
    : free ? `${st.days} ${plural(st.days, 'день', 'дня', 'дней')} бесплатно, без карты · далее ${rub(perMonth(k))} в месяц`
      : months > 1 ? `${rub(pr[k][months])} за ${months} мес.${save(k) ? ` · выгода ${save(k)}%` : ''}` : 'Оплата за месяц · продлеваете, когда удобно');
  const priceHtml = (k) => (free && !plan ? html`<b>0 ₽</b><span>${st.days} ${plural(st.days, 'день', 'дня', 'дней')}</span>` : html`<b>${rub(perMonth(k))}</b><span>/ мес</span>`);
  let n = 0;
  box.innerHTML = String(html`<div class="tf-card">
      <div class="tf-seg" role="tablist" aria-label="Тариф"><i class="tf-pill" aria-hidden="true"></i>${['shop', 'pro'].map((k) => html`<button type="button" role="tab" data-k="${k}">${PLAN_NAME[k]}${plan && plan.id === k ? html`<em>ваш</em>` : ''}</button>`)}</div>
      <div class="tf-price" aria-live="polite"><span class="tf-num">${priceHtml(key)}</span></div>
      <ul class="tf-rows">${rows.map((r) => (r.b ? html`<li class="tf-row lose" data-n="${n++}">${IC_NO}<span>${r.b}</span></li>` : html`<li class="tf-row">${IC_OK}<span>${r.t}</span></li>`))}</ul>
      <div class="tf-act">${cta(key)}</div></div>
    <div class="tf-foot"><p></p></div>
    ${rows.filter((r) => r.b).map((r, i) => html`<button type="button" class="tf-chip" data-n="${i}" aria-label="${r.t} — есть в «Магазин Про»">${IC_CHIP}<span>${r.t}</span><em>Про</em></button>`)}`);
  const fx = tariffFx(box, { onPick: (k) => select(k), footText: (k) => footText(k) });

  // Цена меняется «счётчиком»: старая уходит вверх, новая приходит снизу.
  const setPrice = (animate) => {
    const num = $('.tf-num:not(.gone)', box);
    if (!animate) { num.innerHTML = String(priceHtml(key)); return; }
    const old = num.firstElementChild ? num : null;
    const next = document.createElement('span'); next.className = 'tf-num in'; next.innerHTML = String(priceHtml(key));
    if (old) { old.classList.add('gone'); setTimeout(() => old.remove(), 260); }
    $('.tf-price', box).appendChild(next);
    requestAnimationFrame(() => requestAnimationFrame(() => next.classList.remove('in')));
  };
  const setAct = (animate) => {
    const act = $('.tf-act', box);
    act.innerHTML = String(cta(key));
    if (animate) { act.classList.remove('in'); void act.offsetWidth; act.classList.add('in'); }
    bindButtons();
  };
  const paintSeg = () => $$('.tf-seg [data-k]', box).forEach((b) => { const on = b.dataset.k === key; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  function select(k, animate = true) {
    if (k === key && animate) return;
    key = k; box.dataset.k = k; paintSeg(); setPrice(animate); setAct(animate); fx.set(k, animate);
  }
  const bindButtons = () => {
    $$('[data-trial]', box).forEach((b) => {
      b.onclick = async () => {
        const k = b.dataset.trial;
        if (!(await confirmModal(`«${PLAN_NAME[k]}» бесплатно на ${st.days} ${plural(st.days, 'день', 'дня', 'дней')}?`, `Без оплаты и без карты. Дальше — ${rub(pr[k][1])} в месяц, только если продлите сами. Бесплатный период — один раз.`, 'Начать бесплатно'))) return;
        b.disabled = true;
        try { await api('POST', '/api/my/plan/trial', { plan: k }); await refreshMe(); toast(`«${PLAN_NAME[k]}» подключён — оформите витрину`); go('/profile/business/shop'); } catch (ex) { toast(ex.message, true); b.disabled = false; }
      };
    });
    $$('[data-buy]', box).forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.buy;
        const begin = plan && plan.id === k && !plan.trial ? plan.until : Date.now();
        payModal({ title: `Тариф «${PLAN_NAME[k]}»`, amount: pr[k][months], url: '/api/my/plan/pay', body: { plan: k, months },
          auto: pr.autoDiscount ? { discount: pr.autoDiscount, next: begin + months * 30 * 86400000 - 86400000 } : null,
          lines: [['Срок', `${months} мес. (${months * 30} дней)`], ...(plan && plan.id !== k ? [[plan.trial ? `Бесплатный «${plan.name}»` : `Остаток «${plan.name}»`, plan.trial ? 'закончится, новый тариф — с сегодня' : 'пересчитаем по цене месяца']] : plan ? [['Начало', `с ${dateShort(plan.until)}${plan.trial ? ', после бесплатного' : ''}`]] : [])] });
      };
    });
  };
  $$('.tf-seg [data-k]', box).forEach((b) => { b.onclick = () => select(b.dataset.k); });
  const paintMonths = () => $$('[data-m]', root).forEach((b) => { const on = Number(b.dataset.m) === months; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  $$('[data-m]', root).forEach((b) => { b.onclick = () => { months = Number(b.dataset.m); if (onMonths) onMonths(months); paintMonths(); setPrice(false); setAct(false); fx.refresh(); }; });
  paintMonths();
  select(key, false);
}
