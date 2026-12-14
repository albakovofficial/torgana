// Тарифы «Магазин» и «Магазин Про»: срок, цена, что даёт, кнопка. Страница /business и «Для бизнеса» в профиле —
// 1.79.0: как в приложении, тарифы прямо в разделе (раньше только кнопка «Выбрать тариф»).
import { $, $$, S, api, dateShort, html, plural, rub } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { playCheckout } from './checkout.js';
import { refreshMe } from './main.js';

export const PLAN_NAME = { shop: 'Магазин', pro: 'Магазин Про' };
// Полное сравнение — под ссылкой «Сравнить все тарифы»: что есть без тарифа, в «Магазине» и в «Про».
const CMP = (pr) => [
  ['Без тарифа тоже есть'], ['Объявления, чат и торг', 1, 1, 1], ['Статистика объявления', 1, 1, 1], ['Шаблоны ответов', '12', '30', '30'],
  ['Магазин'], ['Витрина с обложкой', 0, 1, 1], ['Значок «Магазин» у имени', 0, 1, 1], ['Статистика магазина и Excel', 0, 1, 1],
  ['Только «Про»'], ['Путь покупателя', 0, 0, 1], ['Сотрудники в чатах', 0, 0, 'до 3'], ['Автоответ', 0, 0, 1], ['Закреплённые на витрине', 0, 0, '3'],
  ...(pr.proBudget ? [['На продвижение', 0, 0, `${rub(pr.proBudget)}/мес`]] : []), ...(pr.proDiscount ? [['Реклама над поиском', 0, 0, `−${pr.proDiscount}%`]] : []),
  ['Поддержка', 'обычная', 'обычная', 'первыми']
];
const cmpCell = (v, col) => html`<td class="c${col}${v === 0 ? ' no' : v === 1 ? ' yes' : ''}">${v === 0 ? '—' : v === 1 ? ic('check', 15, 2.6) : v}</td>`;
const cmpTable = (pr) => html`<details class="tf-cmp"><summary>Сравнить все тарифы${ic('down', 16, 2)}</summary>
  <table><colgroup><col class="c0"><col><col><col></colgroup>
  <tr><th></th><th class="c1">Без тарифа</th><th class="c2">Магазин</th><th class="c3">Про</th></tr>
  ${CMP(pr).map((r) => (r.length === 1 ? html`<tr class="g"><td colspan="4">${r[0]}</td></tr>` : html`<tr><td>${r[0]}</td>${cmpCell(r[1], 1)}${cmpCell(r[2], 2)}${cmpCell(r[3], 3)}</tr>`))}</table></details>`;

// Раздел «Тарифы»: переключатель срока и карточка (её рисует bindPlans).
export const plansSection = ({ pr, free, st }) => html`<section class="biz-sec" id="plans">
      <div class="biz-sec-head"><div><h2>Тарифы</h2>${free ? html`<span class="bz-free">${ic('gift', 15, 2)}Первым ${st.limit} — ${st.days} ${plural(st.days, 'день', 'дня', 'дней')} бесплатно · осталось ${st.left} ${plural(st.left, 'место', 'места', 'мест')}</span>` : ''}</div>
        <div class="seg" role="tablist" aria-label="Срок">${[[1, '1 месяц'], [3, '3 месяца'], [12, '12 месяцев']].map(([m, t]) => html`<button type="button" role="tab" data-m="${m}">${t}</button>`)}</div></div>
      ${pr.autoDiscount ? html`<p class="bz-auto">${ic('repeat', 15, 2.2)}<span>С автопродлением — ещё <b>−${pr.autoDiscount}%</b> на каждый платёж</span></p>` : ''}
      <div class="tf" id="plan-card"></div>
      ${cmpTable(pr)}
      <p class="muted biz-small">Без тарифа всё бесплатно: объявления без лимитов, чат, торг и статистика каждого объявления.</p>
    </section>`;

// Карточка тарифов в root (1.95.0, по видео «Payment checkout V5»): переключатель «Магазин | Магазин Про», в карточке —
// все возможности тарифа, способ оплаты и кнопка. Бесплатный старт подключается прямо здесь — с анимацией
// подключения (checkout.js); оплата — через окно ЮKassa (payModal из business.js).
export function bindPlans(root, { pr, plan, ready, st, free, months: start = 1, payModal, onMonths = null }) {
  let months = start;
  let key = plan ? plan.id : 'pro';
  const box = $('#plan-card', root);
  const save = (k) => { const full = pr[k][1] * months; return full > pr[k][months] ? Math.round((1 - pr[k][months] / full) * 100) : 0; };
  const perMonth = (k) => Math.round(pr[k][months] / months);
  const trial = free && !plan;
  const PERKS = {
    shop: ['Витрина с обложкой, часами и адресом', 'Значок «Магазин» у вашего имени', 'Статистика магазина и выгрузка в Excel', '30 шаблонов ответов в чате'],
    pro: ['Всё, что есть в «Магазине»', '3 сотрудника отвечают в ваших чатах', ...(pr.proBudget ? [`${rub(pr.proBudget)} в месяц на продвижение`] : []),
      ...(pr.proDiscount ? [`−${pr.proDiscount}% на рекламу над поиском`] : []), 'Путь покупателя — от показа до сделки', 'Автоответ, когда магазин закрыт',
      '3 закреплённых объявления на витрине', 'Поддержка отвечает вам первыми']
  };
  const sub = (k) => (trial ? `${st.days} ${plural(st.days, 'день', 'дня', 'дней')} бесплатно, потом ${rub(perMonth(k))} в месяц`
    : months > 1 ? `${rub(pr[k][months])} за ${months} мес.${save(k) ? ` · выгода ${save(k)}%` : ''}` : `${rub(perMonth(k))} в месяц`);
  const goBtn = (k) => {
    if (!S.user) return html`<a class="ck-go" href="/login?next=/business">${trial ? 'Войти и начать бесплатно' : 'Войти и подключить'}</a>`;
    if (trial) return html`<button type="button" class="ck-go" data-trial="${k}">Начать бесплатно</button>`;
    if (!ready) return html`<button type="button" class="ck-go" disabled>Оплата скоро</button>`;
    return html`<button type="button" class="ck-go" data-buy="${k}">${plan && plan.id === k ? `Продлить на ${months} мес.` : plan ? `Перейти на «${PLAN_NAME[k]}»` : `Подключить «${PLAN_NAME[k]}»`}</button>`;
  };
  const pay = () => (trial ? html`<span class="ck-chip free">0 ₽</span><span>Без карты — бесплатный период</span>`
    : html`<span class="ck-chip">ЮKassa</span><span>Карта или СБП</span>${pr.autoDiscount ? html`<em>автопродление −${pr.autoDiscount}%</em>` : ''}`);
  const body = (k) => html`<span class="ck-ic">${ic(k === 'pro' ? 'crown' : 'store', 22, 2)}</span>
      <h3>${PLAN_NAME[k]}${plan && plan.id === k ? html`<em>ваш тариф</em>` : ''}</h3>
      <p class="ck-sub">${sub(k)}</p>
      <ul class="ck-list">${PERKS[k].map((t, n) => html`<li class="${k === 'pro' && n === 0 ? 'all' : ''}">${ic('check', 15, 2.6)}<span>${t}</span></li>`)}</ul>
      <div class="ck-pay">${pay()}</div>
      ${goBtn(k)}
      <p class="ck-note">${plan && plan.id === k ? `Действует до ${dateShort(plan.until)}` : 'Продлеваете, когда удобно · без скрытых платежей'}</p>`;
  const okBody = (k, until) => html`<span class="ck-ic ok">${ic('check', 26, 3)}</span>
      <h3>Тариф подключён</h3>
      <p class="ck-sub">«${PLAN_NAME[k]}» уже работает — оформите витрину</p>
      <ul class="ck-rows">
        <li><span>Тариф</span><b>${PLAN_NAME[k]}</b></li>
        <li><span>Действует до</span><b>${dateShort(until)}</b></li>
        <li><span>Оплата</span><b>0 ₽ · бесплатно</b></li>
        <li><span>Дальше</span><b>${rub(pr[k][1])} в месяц, если продлите</b></li></ul>
      <a class="ck-go" href="/profile/business/shop">Оформить витрину</a>
      <p class="ck-note">Без карты и автосписаний</p>`;

  box.innerHTML = String(html`<div class="tf-seg" role="tablist" aria-label="Тариф"><i class="tf-pill" aria-hidden="true"></i>${['shop', 'pro'].map((k) => html`<button type="button" role="tab" data-k="${k}">${k === 'pro' ? ic('crown', 15, 2.2) : ''}${PLAN_NAME[k]}</button>`)}</div>
    <div class="ck-card"><div class="ck-fx" aria-hidden="true"><i class="ck-tint"></i><i class="ck-aurora"></i><i class="ck-ring"></i><i class="ck-glow"></i></div><div class="ck-body">${body(key)}</div></div>`);
  const card = $('.ck-card', box);
  const paintSeg = () => $$('.tf-seg [data-k]', box).forEach((b) => { const on = b.dataset.k === key; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  // Смена тарифа: содержимое уходит и приходит, высота карточки меняется плавно.
  const paint = (animate) => {
    const el = $('.ck-body', card);
    if (!animate) { el.innerHTML = String(body(key)); bindButtons(); return; }
    const h0 = card.offsetHeight;
    el.classList.add('swap');
    setTimeout(() => {
      el.innerHTML = String(body(key)); bindButtons();
      card.style.height = 'auto'; const h1 = card.offsetHeight;
      card.style.height = `${h0}px`; void card.offsetHeight; card.style.height = `${h1}px`;
      el.classList.remove('swap');
      setTimeout(() => { card.style.height = ''; }, 380);
    }, 170);
  };
  const select = (k, animate = true) => { if (k === key && animate) return; key = k; box.dataset.k = k; paintSeg(); const cmp = $('.tf-cmp', root); if (cmp) cmp.dataset.k = k; paint(animate); };
  const bindButtons = () => {
    $$('[data-trial]', box).forEach((b) => {
      b.onclick = async () => {
        const k = b.dataset.trial;
        if (!(await confirmModal(`«${PLAN_NAME[k]}» бесплатно на ${st.days} ${plural(st.days, 'день', 'дня', 'дней')}?`, `Без оплаты и без карты. Дальше — ${rub(pr[k][1])} в месяц, только если продлите сами. Бесплатный период — один раз.`, 'Начать бесплатно'))) return;
        b.disabled = true; b.innerHTML = '<i class="ck-spin"></i>Подключаем…';
        let until = Date.now() + st.days * 86400000;
        const work = api('POST', '/api/my/plan/trial', { plan: k }).then((r) => { if (r && r.plan && r.plan.until) until = r.plan.until; });
        try { await playCheckout(card, work, () => String(okBody(k, until))); refreshMe(); } catch (ex) { toast(ex.message, true); paint(false); }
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
  $$('[data-m]', root).forEach((b) => { b.onclick = () => { months = Number(b.dataset.m); if (onMonths) onMonths(months); paintMonths(); paint(false); }; });
  paintMonths();
  box.dataset.k = key; paintSeg(); paint(false);
}
