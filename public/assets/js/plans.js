// Тарифы «Магазин» и «Магазин Про»: срок, цена, что даёт, кнопка. Страница /business и «Для бизнеса» в профиле —
// 1.79.0: как в приложении, тарифы прямо в разделе (раньше только кнопка «Выбрать тариф»).
import { $, $$, S, api, dateShort, html, plural, raw, rub } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { go } from './router.js';
import { refreshMe } from './main.js';

export const PLAN_NAME = { shop: 'Магазин', pro: 'Магазин Про' };
// 1.86.0 (холст «Торгана — меню и код из письма», «Смена тарифа», версия 3): возможности — плитки с объёмными
// значками. pro — только в «Магазин Про»: на «Магазине» плитка серая с замком. Всё — то, что работает в коде
// (lib/business.js, lib/deals.js, lib/shoptools.js, lib/promo.js).
const TILES = (pr) => [
  { ic: 'store', c: 'blue', t: 'Витрина', s: 'обложка, поиск, разделы' },
  { ic: 'users', c: 'violet', t: 'Сотрудники', s: 'до 3 человек в чатах', pro: true },
  ...(pr.proBudget ? [{ ic: 'wallet', c: 'orange', t: `Бюджет ${rub(pr.proBudget)}`, s: 'на продвижение в месяц', pro: true }] : []),
  { ic: 'chart', c: 'green', t: 'Статистика', s: 'и выгрузка в Excel' },
  { ic: 'moon', c: 'indigo', t: 'Автоответ', s: 'пока магазин закрыт', pro: true },
  { ic: 'trend', c: 'coral', t: 'Путь покупателя', s: 'от показа до сделки', pro: true }
];
const ALSO = (key, pr) => (key === 'shop' ? 'Ещё: до 30 шаблонов ответов в чате (без тарифа — 12)'
  : `Ещё: до 3 закреплённых объявлений на витрине${pr.proDiscount ? ` и скидка ${pr.proDiscount}% на рекламу над поиском` : ''}`);
const tile = (x, key, n) => {
  const locked = key === 'shop' && x.pro;
  return html`<div class="pt ${locked ? 'locked' : ''}" ${key === 'pro' && x.pro ? raw(`data-pt="${n}"`) : ''}>
    <span class="ic3d ${locked ? 'grey' : x.c}">${ic(x.ic, 19, 2.2)}${locked ? html`<i class="pt-lock">${ic('lock', 10, 3)}</i>` : ''}</span>
    <b>${x.t}</b><span>${locked ? 'только в «Про»' : x.s}</span></div>`;
};

// Цена, зачёркнутая «от руки» (1.45.0): неровная линия рисуется при появлении.
const handStrike = (text) => html`<span class="hand-strike">${text}<svg viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><path pathLength="100" d="M3 15.5c13-2.6 27-5.4 43-6.4 17-1.1 33 .3 47-1.6 9.6-1.3 16-3.1 24-5.2"/><path pathLength="100" class="hs2" d="M8 19.5c18-3.3 39-6.1 61-6.3 15-.2 29 .4 46-3.9"/></svg></span>`;

// Раздел «Тарифы»: переключатель срока и карточки (их рисует bindPlans).
export const plansSection = ({ pr, free, st }) => html`<section class="biz-sec" id="plans">
      <div class="biz-sec-head"><div><h2>Тарифы</h2>${free ? html`<span class="bz-free">${ic('gift', 15, 2)}Первым ${st.limit} — ${st.days} ${plural(st.days, 'день', 'дня', 'дней')} бесплатно · осталось ${st.left} ${plural(st.left, 'место', 'места', 'мест')}</span>` : ''}</div>
        <div class="seg" role="tablist" aria-label="Срок">${[[1, '1 месяц'], [3, '3 месяца'], [12, '12 месяцев']].map(([m, t]) => html`<button type="button" role="tab" data-m="${m}">${t}</button>`)}</div></div>
      ${pr.autoDiscount ? html`<p class="bz-auto">${ic('repeat', 15, 2.2)}<span>С автопродлением — ещё <b>−${pr.autoDiscount}%</b> на каждый платёж</span></p>` : ''}
      <div class="plans two" id="plan-cards"></div>
      <div class="plan-dots" aria-hidden="true"><i class="on"></i><i></i><span>Свайп влево — «Магазин Про»</span></div>
      <div class="pl-shelf"><p><b>Останется в «Магазин Про»</b> — нажмите, чтобы вернуть</p></div>
      <div class="pl-fall" aria-hidden="true"></div>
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
        <div class="pts">${TILES(pr).map((x, n) => tile(x, key, n))}</div>
        <p class="plan-also">${ALSO(key, pr)}</p>
        ${cta(key)}</div>`)}`);
    // На телефоне карточки листаются: точки под ними показывают, какая сейчас.
    const cards = $('#plan-cards', root);
    const dots = $$('.plan-dots i', root); const hint = $('.plan-dots span', root);
    const shelf = fallFx(root, cards);
    let was = -1;
    cards.onscroll = () => {
      const i = cards.scrollLeft > cards.scrollWidth / 4 ? 1 : 0;
      dots.forEach((d, k) => d.classList.toggle('on', k === i));
      if (hint) hint.textContent = i ? 'Свайп вправо — «Магазин»' : 'Свайп влево — «Магазин Про»';
      if (i !== was) { if (was === 1 && i === 0) shelf.drop(); if (was === 0 && i === 1) shelf.rise(); was = i; }
    };
    // На телефоне начинаем с «Магазин Про»: свайп вправо — и его возможности падают на полку под карточками.
    if (cards.scrollWidth > cards.clientWidth + 8) { cards.scrollLeft = cards.scrollWidth; was = 1; }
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

// Плитки «Про» выскакивают из карточки и падают на полку, кувыркаясь; вернулись на «Про» — встают обратно.
// Только на телефоне, где карточки листаются; «Уменьшение движения» — без полёта.
function fallFx(root, cards) {
  const layer = $('.pl-fall', root);
  const shelf = $('.pl-shelf', root);
  const SPOT = [[0, -8], [0.25, 6], [0.5, -4], [0.75, 8]];
  let flying = [];
  if (layer) layer.innerHTML = '';
  if (shelf) shelf.classList.remove('on');
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const back = () => cards.scrollTo({ left: cards.scrollWidth, behavior: 'smooth' });
  const drop = () => {
    if (!layer || !shelf || flying.length || cards.scrollWidth <= cards.clientWidth + 8) return;
    const base = layer.getBoundingClientRect();
    const tiles = $$('.plan.pro [data-pt]', root);
    flying = tiles.map((t) => {
      const r = t.getBoundingClientRect();
      const c = t.cloneNode(true);
      c.removeAttribute('data-pt');
      c.classList.add('pt-fly');
      Object.assign(c.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left - base.left}px`, top: `${r.top - base.top}px` });
      c.setAttribute('role', 'button'); c.tabIndex = 0;
      c.setAttribute('aria-label', `${$('b', c).textContent} — вернуться на «Магазин Про»`);
      c.onclick = back;
      c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); back(); } };
      layer.appendChild(c);
      t.classList.add('gone');
      return [c, t];
    });
    shelf.classList.add('on');
    layer.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const sr = shelf.getBoundingClientRect();
      [...flying].reverse().forEach(([c], k) => {
        const [fx, rot] = SPOT[k % 4];
        const w = parseFloat(c.style.width);
        c.style.transitionDelay = `${k * 170}ms`;
        c.style.left = `${sr.left - base.left + fx * sr.width + sr.width / 8 - w / 2}px`;
        c.style.top = `${sr.top - base.top + 40 - parseFloat(c.style.height) * 0.19}px`;
        c.style.transform = reduce() ? `scale(.62) rotate(${rot}deg)` : `perspective(800px) rotateX(378deg) rotateY(-14deg) rotate(${rot}deg) scale(.62)`;
        c.classList.add('down');
      });
    }));
  };
  const rise = () => {
    if (!flying.length) return;
    const base = layer.getBoundingClientRect();
    shelf.classList.remove('on');
    flying.forEach(([c, t], k) => {
      const r = t.getBoundingClientRect();
      c.classList.remove('down');
      c.style.transitionDelay = `${(flying.length - 1 - k) * 130}ms`;
      c.style.left = `${r.left - base.left}px`;
      c.style.top = `${r.top - base.top}px`;
      c.style.transform = '';
    });
    const done = flying; flying = [];
    layer.setAttribute('aria-hidden', 'true');
    setTimeout(() => done.forEach(([c, t]) => { c.remove(); t.classList.remove('gone'); }), 1500);
  };
  return { drop, rise };
}
