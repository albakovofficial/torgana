// Тарифы «Магазин» и «Магазин Про»: срок, цена, что даёт, кнопка. Страница /business и «Для бизнеса» в профиле —
// 1.79.0: как в приложении, тарифы прямо в разделе (раньше только кнопка «Выбрать тариф»).
import { $, $$, S, api, dateShort, html, plural, rub } from './core.js';
import { ic } from './icons.js';
import { tileIc } from './cover.js';
import { confirmModal, toast } from './ui.js';
import { go } from './router.js';
import { tariffFx } from './plansfx.js';
import { refreshMe } from './main.js';

export const PLAN_NAME = { shop: 'Магазин', pro: 'Магазин Про' };
// 1.93.0 (видео владельца «Pro features fall off»): одна карточка с переключателем «Магазин | Магазин Про».
// 1.94.0: понятно, что в каком тарифе — под ценой «для кого», плитки «Что входит» (BASE, есть в обоих) и раздел
// «Только в «Магазин Про»» (PRO; пять — чтобы карточка и стопка помещались на экране). Всё — то, что работает в коде:
// lib/business.js (витрина, закреплённые, статистика, бюджет), lib/deals.js (шаблоны 12/30), lib/shoptools.js
// (сотрудники, автоответ), lib/promo.js (скидка), lib/support.js (очередь «Про» первой). Так же — в приложении.
const BASE = [['store', 'blue', 'Витрина', 'обложка, часы, адрес'], ['badge', 'teal', 'Значок «Магазин»', 'у вашего имени'],
  ['chart', 'green', 'Статистика', 'и выгрузка в Excel'], ['reply', 'purple', '30 шаблонов', 'ответов в чате'],
  ['sale', 'red', 'Скидки на товары', 'ставите сами — на любой товар и срок']]; // 1.95.0 (lib/sale.js)
const BASE_LAB = { shop: 'Что входит', pro: 'Всё, что в «Магазине»' };
const WHO = { shop: 'Для тех, кто продаёт постоянно', pro: 'Для магазина с командой и рекламой' };
const promoText = (pr) => [pr.proBudget ? `${rub(pr.proBudget)}/мес` : '', pr.proDiscount ? `−${pr.proDiscount}%` : ''].filter(Boolean).join(' и ');
const PRO = (pr) => [
  { t: '3 сотрудника в чатах', ic: 'users', tone: 'purple' },
  ...(pr.proBudget || pr.proDiscount ? [{ t: `${promoText(pr)} на рекламу`, ic: 'wallet', tone: 'yellow' }] : []),
  { t: 'Путь покупателя до сделки', ic: 'trend', tone: 'blue' },
  { t: 'Автоответ, когда закрыто', ic: 'moon', tone: 'teal' },
  { t: '3 закреплённых на витрине', ic: 'pushpin', tone: 'green' }
];
// Полное сравнение — под ссылкой «Сравнить все тарифы»: что есть без тарифа, в «Магазине» и в «Про».
const CMP = (pr) => [
  ['Без тарифа тоже есть'], ['Объявления, чат и торг', 1, 1, 1], ['Статистика объявления', 1, 1, 1], ['Шаблоны ответов', '12', '30', '30'],
  ['Магазин'], ['Витрина с обложкой', 0, 1, 1], ['Значок «Магазин» у имени', 0, 1, 1], ['Статистика магазина и Excel', 0, 1, 1], ['Скидки на товары', 0, 1, 1],
  ['Только «Про»'], ['Путь покупателя', 0, 0, 1], ['Сотрудники в чатах', 0, 0, 'до 3'], ['Автоответ', 0, 0, 1], ['Закреплённые на витрине', 0, 0, '3'],
  ...(pr.proBudget ? [['На продвижение', 0, 0, `${rub(pr.proBudget)}/мес`]] : []), ...(pr.proDiscount ? [['Реклама над поиском', 0, 0, `−${pr.proDiscount}%`]] : []),
  ['Поддержка', 'обычная', 'обычная', 'первыми']
];
const cmpCell = (v, col) => html`<td class="c${col}${v === 0 ? ' no' : v === 1 ? ' yes' : ''}">${v === 0 ? '—' : v === 1 ? ic('check', 15, 2.6) : v}</td>`;
const cmpTable = (pr) => html`<details class="tf-cmp"><summary>Сравнить все тарифы${ic('down', 16, 2)}</summary>
  <table><colgroup><col class="c0"><col><col><col></colgroup>
  <tr><th></th><th class="c1">Без тарифа</th><th class="c2">Магазин</th><th class="c3">Про</th></tr>
  ${CMP(pr).map((r) => (r.length === 1 ? html`<tr class="g"><td colspan="4">${r[0]}</td></tr>` : html`<tr><td>${r[0]}</td>${cmpCell(r[1], 1)}${cmpCell(r[2], 2)}${cmpCell(r[3], 3)}</tr>`))}</table></details>`;
// Значки строк — как в меню (tileIc): цветная плитка; то, чего нет на «Магазине», — серая.

// Раздел «Тарифы»: переключатель срока и карточка (её рисует bindPlans).
export const plansSection = ({ pr, free, st }) => html`<section class="biz-sec" id="plans">
      <div class="biz-sec-head"><div><h2>Тарифы</h2>${free ? html`<span class="bz-free">${ic('gift', 15, 2)}Первым ${st.limit} — ${st.days} ${plural(st.days, 'день', 'дня', 'дней')} бесплатно · осталось ${st.left} ${plural(st.left, 'место', 'места', 'мест')}</span>` : ''}</div>
        <div class="seg" role="tablist" aria-label="Срок">${[[1, '1 месяц'], [3, '3 месяца'], [12, '12 месяцев']].map(([m, t]) => html`<button type="button" role="tab" data-m="${m}">${t}</button>`)}</div></div>
      ${pr.autoDiscount ? html`<p class="bz-auto">${ic('repeat', 15, 2.2)}<span>С автопродлением — ещё <b>−${pr.autoDiscount}%</b> на каждый платёж</span></p>` : ''}
      <div class="tf" id="plan-card"></div>
      ${cmpTable(pr)}
      <p class="muted biz-small">Без тарифа всё бесплатно: объявления без лимитов, чат, торг и статистика каждого объявления.</p>
    </section>`;

// Карточка тарифов в root: цена за выбранный срок, бесплатный старт, оплата (payModal — из business.js).
export function bindPlans(root, { pr, plan, ready, st, free, months: start = 1, payModal, onMonths = null }) {
  let months = start;
  let key = plan ? plan.id : 'pro';
  const box = $('#plan-card', root);
  const rows = PRO(pr);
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
  box.innerHTML = String(html`<div class="tf-card">
      <div class="tf-seg" role="tablist" aria-label="Тариф"><i class="tf-pill" aria-hidden="true"></i>${['shop', 'pro'].map((k) => html`<button type="button" role="tab" data-k="${k}">${k === 'pro' ? ic('crown', 15, 2.2) : ''}${PLAN_NAME[k]}${plan && plan.id === k ? html`<em>ваш</em>` : ''}</button>`)}</div>
      <div class="tf-price" aria-live="polite"><span class="tf-num">${priceHtml(key)}</span></div>
      <p class="tf-who">${WHO[key]}</p>
      <div class="tf-lab base">${BASE_LAB[key]}</div>
      <div class="tf-base">${BASE.map(([i, t, b, sub]) => html`<div class="tf-bt${i === 'sale' ? ' wide' : ''}">${tileIc(i, t, 15)}<span><b>${b}</b><small>${sub}</small></span></div>`)}</div>
      <div class="tf-pro"><div class="tf-lab">${ic('crown', 14, 2.2)}Только в «Магазин Про»</div>
        <ul class="tf-rows">${rows.map((r, i) => html`<li class="tf-row lose" data-n="${i}" aria-hidden="true"></li>`)}</ul></div>
      <div class="tf-act">${cta(key)}</div></div>
    <div class="tf-foot"><p></p></div>
    ${rows.map((r, i) => html`<button type="button" class="tf-chip" data-n="${i}" aria-label="${r.t} — есть в «Магазин Про»">${tileIc(r.ic, r.tone, 15)}<span>${r.t}</span><em>Про</em></button>`)}`);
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
    key = k; box.dataset.k = k; paintSeg(); setPrice(animate); setAct(animate); $('.tf-who', box).textContent = WHO[k]; $('.tf-lab.base', box).textContent = BASE_LAB[k]; const cmp = $('.tf-cmp', root); if (cmp) cmp.dataset.k = k; fx.set(k, animate);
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
