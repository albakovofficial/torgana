// Тарифы «Магазин» и «Магазин Про»: срок, цена, что даёт, кнопка. Страница /business и «Для бизнеса» в профиле —
// 1.79.0: как в приложении, тарифы прямо в разделе (раньше только кнопка «Выбрать тариф»).
import { $, $$, S, api, dateShort, html, plural, rub } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { go } from './router.js';
import { refreshMe } from './main.js';

export const PLAN_NAME = { shop: 'Магазин', pro: 'Магазин Про' };
// Что даёт каждый тариф — ровно то, что работает в коде (lib/business.js, lib/deals.js, lib/shoptools.js, lib/promo.js).
// 1.72.0 (тарифы 2.0): [значок, текст, новое]. Порядок — от дешёвого к дорогому, на телефоне листаются свайпом.
const planFeatures = (key, pr) => ({
  shop: [['store', 'Витрина: обложка, поиск и разделы, «О магазине»'], ['badge', 'Значок «Магазин» у имени и в объявлениях'], ['chart', 'Статистика всех объявлений и выгрузка в Excel'],
    ['chat', 'До 30 шаблонов ответов в чате (без тарифа — 12)']],
  pro: [['check', 'Всё, что есть в «Магазине»'], ['users', 'Сотрудники: до 3 человек отвечают в чатах', true], ...(pr.proBudget ? [['wallet', `${rub(pr.proBudget)} на продвижение каждый месяц`, true]] : []),
    ['moon', 'Автоответ, пока магазин закрыт', true], ['trend', 'Путь покупателя: от показа до чата и сделки', true], ['pushpin', 'До 3 закреплённых объявлений на витрине'],
    ...(pr.proDiscount ? [['tag', `Скидка ${pr.proDiscount}% на рекламу над поиском`]] : [])]
})[key];
// Что есть только в «Про» — подсказка на карточке «Магазина».
const proOnly = (pr) => ['Сотрудники в чатах', ...(pr.proBudget ? [`${rub(pr.proBudget)} на продвижение каждый месяц`] : []), 'Автоответ, пока закрыто', 'Путь покупателя до сделки'];
// Цена, зачёркнутая «от руки» (1.45.0): неровная линия рисуется при появлении.
const handStrike = (text) => html`<span class="hand-strike">${text}<svg viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><path pathLength="100" d="M3 15.5c13-2.6 27-5.4 43-6.4 17-1.1 33 .3 47-1.6 9.6-1.3 16-3.1 24-5.2"/><path pathLength="100" class="hs2" d="M8 19.5c18-3.3 39-6.1 61-6.3 15-.2 29 .4 46-3.9"/></svg></span>`;

// Раздел «Тарифы»: переключатель срока и карточки (их рисует bindPlans).
export const plansSection = ({ pr, free, st }) => html`<section class="biz-sec" id="plans">
      <div class="biz-sec-head"><div><h2>Тарифы</h2>${free ? html`<span class="bz-free">${ic('gift', 15, 2)}Первым ${st.limit} — ${st.days} ${plural(st.days, 'день', 'дня', 'дней')} бесплатно · осталось ${st.left} ${plural(st.left, 'место', 'места', 'мест')}</span>` : ''}</div>
        <div class="seg" role="tablist" aria-label="Срок">${[[1, '1 месяц'], [3, '3 месяца'], [12, '12 месяцев']].map(([m, t]) => html`<button type="button" role="tab" data-m="${m}">${t}</button>`)}</div></div>
      ${pr.autoDiscount ? html`<p class="bz-auto">${ic('repeat', 15, 2.2)}<span>С автопродлением — ещё <b>−${pr.autoDiscount}%</b> на каждый платёж</span></p>` : ''}
      <div class="plans two" id="plan-cards"></div>
      <div class="plan-dots" aria-hidden="true"><i class="on"></i><i></i><span>Свайп влево — «Магазин Про»</span></div>
      <p class="muted biz-small">Без тарифа всё бесплатно: объявления без лимитов, чат, торг и статистика каждого объявления.</p>
    </section>`;

// Карточки тарифов в root: цена за выбранный срок, бесплатный старт, оплата (payModal — из business.js).
export function bindPlans(root, { pr, plan, ready, st, free, months: start = 1, payModal, onMonths = null }) {
  let months = start;
  const paint = () => {
    $$('[data-m]', root).forEach((b) => { b.classList.toggle('on', Number(b.dataset.m) === months); b.setAttribute('aria-selected', Number(b.dataset.m) === months ? 'true' : 'false'); });
    const save = (key) => { const full = pr[key][1] * months; return full > pr[key][months] ? Math.round((1 - pr[key][months] / full) * 100) : 0; };
    const perMonth = (key) => Math.round(pr[key][months] / months);
    const cta = (key) => {
      const cls = key === 'pro' ? 'btn-accent' : 'btn-dark';
      if (!S.user) return html`<a class="btn ${cls} btn-block" href="/login?next=/business">${free ? 'Войти и начать бесплатно' : 'Войти и подключить'}</a>`;
      if (free && !plan) return html`<button type="button" class="btn ${cls} btn-block" data-trial="${key}">Начать бесплатно</button>`;
      if (!ready) return html`<button type="button" class="btn btn-soft btn-block" disabled>Оплата скоро</button>`;
      return html`<button type="button" class="btn ${cls} btn-block" data-buy="${key}">${plan && plan.id === key ? `Продлить на ${months} мес.` : plan ? `Перейти на «${PLAN_NAME[key]}»` : 'Подключить'}</button>`;
    };
    const price = (key) => (free ? html`
          <div class="plan-price is-free"><b>0 ₽</b>${handStrike(rub(perMonth(key)))}</div>
          <p class="plan-then">${st.days} ${plural(st.days, 'день', 'дня', 'дней')} бесплатно, далее <b>${rub(perMonth(key))}</b> в месяц</p>`
      : html`
          <div class="plan-price"><b>${rub(perMonth(key))}</b><span>в месяц</span></div>
          <p class="plan-then">${months > 1 ? html`${rub(pr[key][months])} за ${months} мес.${save(key) ? html` · <span class="plan-save">выгода ${save(key)}%</span>` : ''}` : key === 'shop' ? 'Витрина и статистика' : 'Для тех, у кого много товаров'}</p>`);
    $('#plan-cards', root).innerHTML = String(html`
      ${['shop', 'pro'].map((key) => html`<div class="plan ${key} ${plan && plan.id === key ? 'current' : ''}">
        ${key === 'pro' ? html`<span class="plan-ribbon">${ic('star', 13, 2.4)}Выбирают магазины</span>` : ''}
        <div class="plan-top"><h3><span class="plan-ic">${ic(key === 'pro' ? 'crown' : 'store', 22, 2)}</span>${PLAN_NAME[key]}${plan && plan.id === key ? html`<span class="plan-cur">ваш тариф</span>` : ''}</h3>${price(key)}</div>
        ${key === 'pro' && pr.proBudget ? html`<div class="plan-gift">${ic('gift', 18, 2)}<span><b>${rub(pr.proBudget)} на продвижение</b> каждый месяц уже внутри тарифа</span></div>` : ''}
        <ul>${planFeatures(key, pr).map(([icn, f, isNew]) => html`<li><span class="pl-ic">${ic(icn, 15, 2.3)}</span><span>${f}${isNew ? html` <em class="pl-new">Новое</em>` : ''}</span></li>`)}</ul>
        ${key === 'shop' ? html`<div class="plan-more"><b>Есть в «Магазин Про»</b>${proOnly(pr).map((x) => html`<span>${ic('lock', 14, 2.2)}${x}</span>`)}</div>` : ''}
        ${cta(key)}</div>`)}`);
    // На телефоне карточки листаются: точки под ними показывают, какая сейчас.
    const cards = $('#plan-cards', root);
    const dots = $$('.plan-dots i', root); const hint = $('.plan-dots span', root);
    cards.onscroll = () => {
      const i = cards.scrollLeft > cards.scrollWidth / 4 ? 1 : 0;
      dots.forEach((d, k) => d.classList.toggle('on', k === i));
      if (hint) hint.textContent = i ? 'Свайп вправо — «Магазин»' : 'Свайп влево — «Магазин Про»';
    };
    $$('[data-trial]', root).forEach((b) => {
      b.onclick = async () => {
        const key = b.dataset.trial;
        if (!(await confirmModal(`«${PLAN_NAME[key]}» бесплатно на ${st.days} ${plural(st.days, 'день', 'дня', 'дней')}?`, `Без оплаты и без карты. Дальше — ${rub(pr[key][1])} в месяц, только если продлите сами. Бесплатный период — один раз.`, 'Начать бесплатно'))) return;
        b.disabled = true;
        try { await api('POST', '/api/my/plan/trial', { plan: key }); await refreshMe(); toast(`«${PLAN_NAME[key]}» подключён — оформите витрину`); go('/profile/business/shop'); } catch (ex) { toast(ex.message, true); b.disabled = false; }
      };
    });
    $$('[data-buy]', root).forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.buy;
        const start = plan && plan.id === key && !plan.trial ? plan.until : Date.now();
        payModal({ title: `Тариф «${PLAN_NAME[key]}»`, amount: pr[key][months], url: '/api/my/plan/pay', body: { plan: key, months },
          auto: pr.autoDiscount ? { discount: pr.autoDiscount, next: start + months * 30 * 86400000 - 86400000 } : null,
          lines: [['Срок', `${months} мес. (${months * 30} дней)`], ...(plan && plan.id !== key ? [[plan.trial ? `Бесплатный «${plan.name}»` : `Остаток «${plan.name}»`, plan.trial ? 'закончится, новый тариф — с сегодня' : 'пересчитаем по цене месяца']] : plan ? [['Начало', `с ${dateShort(plan.until)}${plan.trial ? ', после бесплатного' : ''}`]] : [])] });
      };
    });
  };
  $$('[data-m]', root).forEach((b) => { b.onclick = () => { months = Number(b.dataset.m); if (onMonths) onMonths(months); paint(); }; });
  paint();
}
