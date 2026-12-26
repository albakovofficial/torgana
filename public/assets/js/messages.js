// Сообщения: список, переписка, торг, быстрые ответы, подписка на продавца, поддержка.
import { $, $$, MONTHS, NF, S, api, app, ava, hm, html, plural, price, rub, shortWhen } from './core.js';
import { P, ic, svg } from './icons.js';
import { helpSheet, paintHelp } from './chat-safety.js';
import { chatDraft, mountChat, supportAva, tickMark } from './chat-view.js';
import { confirmModal, openModal, pickList, toast } from './ui.js';
import { go, requireAuth, setCleanup, setTitle } from './router.js';
import { bindDeal, dealBar, dealWow } from './trades.js';
import { ratingCard, ratingLine } from './reviews.js';
import { nameSeal, verifiedSeal } from './badges.js';
import { refreshMe } from './main.js';

// Время в строке списка, как в мессенджерах и в приложении: сегодня — «15:17», «вчера», «3 нояб.», давнее — «03.11.25».
const rowWhen = (ts) => {
  const d = new Date(ts);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return hm(ts);
  if (days === 1) return 'вчера';
  const mon = MONTHS[d.getMonth()];
  return days < 300 ? `${d.getDate()} ${mon.length > 3 ? `${mon.slice(0, 3)}.` : mon}` : d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' });
};

// 1.48.0: заблокировать / разблокировать. Возвращает новое состояние (true — заблокирован) или undefined — передумали.
export async function blockFlow(user, blocked) {
  try {
    if (blocked) {
      await api('DELETE', `/api/blocks/${user.id}`);
      toast(`${user.name} разблокирован — снова может вам писать`);
      return false;
    }
    const ok = await confirmModal(`Заблокировать ${user.name}?`, 'Он не сможет писать вам и предлагать цену, а его объявления пропадут из вашей ленты и поиска. Разблокировать можно в любой момент — здесь или в настройках, раздел «Чёрный список».', 'Заблокировать', true);
    if (!ok) return undefined;
    await api('POST', '/api/blocks', { userId: user.id });
    toast('Заблокирован. Если он нарушает правила — напишите в поддержку, модератор разберётся');
    return true;
  } catch (e) { toast(e.message, true); return undefined; }
}
// Функция, а не готовая строка: галочка (verifiedSeal) объявлена ниже и у каждой — свои id градиентов.
const supportName = () => html`<span class="support-nm">Поддержка Торганы</span><span class="name-seal" title="Официальный аккаунт Торганы">${verifiedSeal(18)}</span>`;
const SUPPORT_TOPICS = ['Почему отклонили объявление?', 'Не приходит письмо', 'Подозреваю мошенника', 'Как удалить аккаунт?'];

// ---------- торг: предложение цены ----------
// 1.54.0: сколько ждать проверки — по медиане за 14 дней (lib/admin.js reviewEta); пока решений мало — «несколько часов».
const etaText = (ms) => {
  if (!ms) return 'в течение нескольких часов';
  const m = Math.max(5, Math.round(ms / 60000 / 5) * 5);
  if (m < 60) return `за ${m} мин`;
  const h = Math.round(m / 60);
  return h <= 1 ? 'примерно за час' : h < 24 ? `примерно за ${h} ${plural(h, 'час', 'часа', 'часов')}` : 'в течение дня';
};
export const reviewLine = (rv) => (rv ? `${rv.night ? 'Ночью модераторы отдыхают — проверим утром' : `Обычно проверяем ${etaText(rv.median)}`}. ${rv.place > 1 ? `В очереди перед вами: ${rv.place - 1}.` : 'Вы первый в очереди.'}` : 'Модератор проверит объявление — обычно это несколько часов.');
// Карточка «На проверке» у своего объявления: срок, место в очереди, три шага и что пришлём, когда проверим.
export function reviewCard(rv, l) {
  const sent = l.updatedAt || l.createdAt;
  return html`<section class="mq-card" aria-label="Объявление на проверке">
    <span class="mq-ic">${ic(rv && rv.night ? 'moon' : 'clock', 22, 2)}</span>
    <div class="mq-main">
      <b class="mq-t">Объявление на проверке</b>
      <span class="mq-s">${rv && rv.night ? 'Ночью модераторы отдыхают — проверим утром.' : html`Обычно проверяем <b>${etaText(rv && rv.median)}</b>.`}
        ${rv ? (rv.place > 1 ? html` Перед вами в очереди: <b>${rv.place - 1}</b>.` : ' Вы первый в очереди.') : ''}</span>
      <ol class="mq-steps">
        <li class="done"><i>${ic('check', 13, 3)}</i><span>Отправлено<small>${shortWhen(sent) === 'сегодня' ? `в ${hm(sent)}` : shortWhen(sent)}</small></span></li>
        <li class="now"><i></i><span>Проверка<small>сейчас</small></span></li>
        <li><i></i><span>Опубликовано<small>после проверки</small></span></li>
      </ol>
      <span class="mq-foot">${ic('bell', 16, 2)}Как только проверим — пришлём уведомление${S.config.mail ? ' и письмо' : ''}.</span>
      ${l.flags ? html`<span class="mq-flag">Объявление похоже на товар из раздела «${l.flags}» <a href="/page/rules">правил</a> — проверим внимательнее.</span>` : ''}
    </div>
  </section>`;
}
// Сумма-подсказка: −5/−10/−15% с округлением до «красивой» (100, 500 или 1000 ₽).
const niceStep = (n) => (n >= 100000 ? 1000 : n >= 10000 ? 500 : 100);
const niceDown = (n) => { const step = niceStep(n); return Math.max(step, Math.floor(n / step) * step); };
// 1.54.0: окно и для первого предложения покупателя, и для встречной цены (counter): тогда сумма — строго между
// low и high (продавец: между предложением и ценой; покупатель: ниже цены продавца), подсказки — середина и четверти.
export function offerModal({ listingPrice, title, onSubmit, counter = null }) {
  const min = listingPrice ? Math.ceil(listingPrice * 0.3) : 1;
  let picks; let head; let note; let ok = 'Предложить';
  if (counter) {
    const { low, high, theirs, bySeller } = counter; // theirs — на что отвечаем; bySeller — отвечает продавец
    const step = niceStep(high || theirs);
    const round = (v) => Math.round(v / step) * step;
    picks = high ? [0.25, 0.5, 0.75].map((k) => round(low + (high - low) * k)).filter((v, i, x) => v > low && v < high && x.indexOf(v) === i) : [];
    head = html`<h2>${bySeller ? 'Ваша цена' : 'Предложить свою'}</h2>
      <p class="muted" style="margin:0 0 14px">${title}${listingPrice ? html` · в объявлении <b style="color:var(--text)">${rub(listingPrice)}</b>` : ''}</p>
      <div class="offer-vs"><span><small>${bySeller ? 'Предлагает покупатель' : 'Цена продавца'}</small><b>${rub(theirs)}</b></span>${ic('right', 18, 2)}<span class="you"><small>${bySeller ? 'Вы уступите до' : 'Вы предложите'}</small><b data-vs>—</b></span></div>`;
    note = bySeller ? `Сумма — больше ${rub(low)}${high ? ` и меньше ${rub(high)}` : ''}. Покупатель сможет согласиться, отказаться или предложить свою.`
      : `Сумма — меньше ${rub(high)}${listingPrice ? `, но не меньше ${rub(min)}` : ''}. Продавец сможет согласиться, отказаться или назвать свою.`;
    ok = 'Отправить';
  } else {
    picks = listingPrice ? [5, 10, 15].map((p) => niceDown(listingPrice * (1 - p / 100))).filter((v, i, a) => v < listingPrice && a.indexOf(v) === i) : [];
    head = html`<h2>Предложить цену</h2><p class="muted" style="margin:0 0 16px">${title}${listingPrice ? html` · сейчас <b style="color:var(--text)">${rub(listingPrice)}</b>` : ''}</p>`;
    note = `Продавец сможет согласиться, отказаться или назвать свою цену — ответ придёт в чат.${listingPrice ? ` Можно предложить от ${rub(min)}.` : ''}`;
  }
  const off = (v) => (listingPrice && v < listingPrice ? html`<span class="cnt">−${Math.round((1 - v / listingPrice) * 100)}%</span>` : '');
  openModal(String(html`${head}
    <div class="ed-money offer-money"><label class="sr" for="of-sum">${counter ? 'Ваша цена' : 'Ваша цена'}</label><input id="of-sum" class="input" inputmode="numeric" autocomplete="off" placeholder="Ваша цена"><span>₽</span></div>
    ${picks.length ? html`<div class="offer-picks">${picks.map((v) => html`<button type="button" class="chip" data-pick-sum="${v}">${rub(v)}${off(v)}</button>`)}</div>` : ''}
    <p class="offer-note">${ic('info', 16, 2)}<span>${note}</span></p>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-accent" data-ok>${ok}</button></div>`), (m, close) => {
    const inp = $('#of-sum', m); const vs = $('[data-vs]', m);
    const show = () => { if (vs) { const d = Number(inp.value.replace(/\D/g, '')); vs.textContent = d ? rub(d) : '—'; } };
    inp.oninput = () => { const d = inp.value.replace(/\D/g, '').slice(0, 11); inp.value = d ? NF.format(Number(d)) : ''; show(); };
    $$('[data-pick-sum]', m).forEach((b) => { b.onclick = () => { inp.value = NF.format(Number(b.dataset.pickSum)); show(); inp.focus(); }; });
    $('[data-x]', m).onclick = close;
    const btn = $('[data-ok]', m);
    btn.onclick = async () => {
      const sum = Number(inp.value.replace(/\D/g, ''));
      if (!sum) { inp.focus(); toast('Укажите сумму', true); return; }
      btn.disabled = true;
      try { await onSubmit(sum); close(); } catch (e) { toast(e.message, true); btn.disabled = false; }
    };
    setTimeout(() => inp.focus(), 50);
  });
}
// Карточка предложения в чате и её низ (кнопки или итог) — низ перерисовывается при каждом опросе.
// 1.54.0: торгуются обе стороны — у карточки свой заголовок (предложение / цена продавца / новое предложение),
// отвечает тот, кому предложили: «Принять», «Своя цена», «Отклонить».
const offerCard = (o, m) => html`<div class="offer-card" data-offer="${m.offerId}">
    <div class="offer-k">${ic('tag', 14, 2.2)}<span data-offer-k>Предложение цены</span></div>
    <div class="offer-sum"><b data-offer-sum></b><s data-offer-was></s><span class="offer-pct" data-offer-off></span></div>
    <div class="offer-foot" data-offer-foot></div></div>`;
// readOnly — сотрудник магазина: на предложения цены отвечает владелец.
function paintOffers(root, offers, role, readOnly = false) {
  for (const o of offers || []) {
    const el = $(`[data-offer="${o.id}"]`, root);
    if (!el || el.dataset.state === o.status) continue;
    el.dataset.state = o.status;
    const mine = (o.bySeller ? 'seller' : 'buyer') === role; // это предложение сделал я
    const them = o.bySeller ? 'Продавец' : 'Покупатель';
    el.classList.toggle('by-seller', o.bySeller);
    $('[data-offer-k]', el).textContent = o.bySeller ? (mine ? 'Ваша цена' : 'Цена продавца') : o.parentId ? 'Новое предложение' : 'Предложение цены';
    $('[data-offer-sum]', el).textContent = rub(o.price);
    $('[data-offer-was]', el).textContent = o.listingPrice ? rub(o.listingPrice) : '';
    $('[data-offer-off]', el).textContent = o.listingPrice && o.price < o.listingPrice ? `−${Math.round((1 - o.price / o.listingPrice) * 100)}%` : '';
    el.closest('.msg').classList.toggle('offer-off', ['withdrawn', 'declined', 'countered'].includes(o.status));
    $('[data-offer-foot]', el).innerHTML = String(o.status === 'pending'
      ? (readOnly ? html`<span class="offer-st wait">${ic('clock', 15, 2)}Ответит владелец магазина</span>` : !mine
        ? html`<button type="button" class="btn btn-accent btn-sm" data-offer-act="accept" data-oid="${o.id}">${ic('check', 16, 2.4)}Принять</button><button type="button" class="btn btn-soft btn-sm" data-offer-act="counter" data-oid="${o.id}">${ic('tag', 16, 2)}Своя цена</button><button type="button" class="offer-link offer-no" data-offer-act="decline" data-oid="${o.id}">Отклонить</button>`
        : html`<span class="offer-st wait">${ic('clock', 15, 2)}Ждём ответа ${o.bySeller ? 'покупателя' : 'продавца'}</span><button type="button" class="offer-link" data-offer-act="withdraw" data-oid="${o.id}">Отозвать</button>`)
      : o.status === 'accepted' ? html`<span class="offer-st ok">${ic('check', 15, 2.6)}Договорились на ${rub(o.price)}</span>`
        : o.status === 'declined' ? html`<span class="offer-st">${mine ? `${them === 'Продавец' ? 'Покупатель' : 'Продавец'} отказался` : 'Вы отказались'}</span>`
          : o.status === 'countered' ? html`<span class="offer-st">${ic('refresh', 15, 2)}${mine ? `${o.bySeller ? 'Покупатель' : 'Продавец'} предложил свою цену` : 'Вы предложили свою цену'}</span>`
            : html`<span class="offer-st">${mine ? 'Вы отозвали или заменили предложение' : `${them} отозвал или заменил предложение`}</span>`);
  }
}

// ---------- быстрые ответы продавца ----------
let qrMax = 12; // сколько шаблонов можно (сервер: 12, с тарифом магазина — 30)
function repliesModal(items, done, place = '') {
  let list = [...items];
  openModal(String(html`<h2>Быстрые ответы</h2><p class="muted" style="margin:0 0 14px">Появляются над полем сообщения — нажмите, чтобы вставить, поправьте и отправьте.</p>
    <label class="qr-place"><span>Место встречи</span><input id="qr-place" class="input" maxlength="200" placeholder="Например: м. Курская, выход к ТЦ «Атриум»" value="${place}"></label>
    <div class="qr-list" id="qr-list"></div>
    <div class="qr-add"><label class="sr" for="qr-new">Новый ответ</label><input id="qr-new" class="input" maxlength="300" placeholder="Например: Отправлю СДЭКом в день оплаты"><button type="button" class="btn btn-dark" data-qr-add>${ic('plus', 18, 2.2)}<span class="sr">Добавить</span></button></div>
    <div class="modal-actions"><button class="btn btn-line" data-qr-reset>Вернуть стандартные</button><span style="flex:1"></span><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-dark" data-ok>Сохранить</button></div>`), (m, close) => {
    const paint = () => {
      $('#qr-list', m).innerHTML = String(list.length ? html`${list.map((t, i) => html`<div class="qr-item"><span>${t}</span><button type="button" class="icon-btn sm" data-qr-rm="${i}" aria-label="Удалить ответ">${ic('trash', 16)}</button></div>`)}`
        : html`<div class="qr-empty">Пока пусто — добавьте свой первый ответ.</div>`);
      $$('[data-qr-rm]', m).forEach((b) => { b.onclick = () => { list.splice(Number(b.dataset.qrRm), 1); paint(); }; });
    };
    paint();
    const add = () => { const v = $('#qr-new', m).value.trim(); if (!v) return; if (list.length >= qrMax) { toast(`Не больше ${qrMax} ответов`, true); return; } list.push(v); $('#qr-new', m).value = ''; paint(); };
    $('[data-qr-add]', m).onclick = add;
    $('#qr-new', m).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('[data-x]', m).onclick = close;
    const placeVal = () => $('#qr-place', m).value.trim();
    $('[data-qr-reset]', m).onclick = async () => { try { const r = await api('PUT', '/api/my/replies', { reset: true, place: placeVal() }); close(); done(r.items, r.max, r.place); toast('Вернули стандартные ответы'); } catch (e) { toast(e.message, true); } };
    $('[data-ok]', m).onclick = async () => {
      const pending = $('#qr-new', m).value.trim(); if (pending) list.push(pending);
      try { const r = await api('PUT', '/api/my/replies', { items: list, place: placeVal() }); close(); done(r.items, r.max, r.place); toast('Ответы сохранены'); } catch (e) { toast(e.message, true); }
    };
  });
}
// Быстрые вопросы покупателя — под это объявление: торг — если продавец разрешил, доставка — если отправляет.
// 1.136.0: «Ещё актуально?» — только в начале; уже заданные вопросы не повторяем, а когда дошло до сделки — вопросов нет.
const buyerAsks = (l, mine = []) => ['Здравствуйте! Ещё актуально?', 'Где и когда можно посмотреть?',
  ...(l.price && l.bargain ? ['Торг возможен?'] : []), ...(l.delivery ? ['Отправите по России?'] : []), 'Пришлёте ещё фото?'].filter((t, i) => !(mine.length && i === 0) && !mine.includes(t));
// readOnly — сотрудник магазина (1.72.0): шаблоны магазина только вставляет, правит владелец.
// 23.12: «Место встречи» — первой плашкой, если продавец его указал.
const meetText = (place) => `Встретиться можно здесь: ${place}`;
const repliesRow = (items, readOnly = false, place = '') => html`${place ? html`<button type="button" class="chip qr-place-chip" data-topic="${meetText(place)}" title="${meetText(place)}">${ic('pin', 15, 2)}Место встречи</button>` : ''}${items.map((t) => html`<button type="button" class="chip" data-topic="${t}" title="${t}">${t.length > 42 ? `${t.slice(0, 40)}…` : t}</button>`)}${readOnly ? '' : html`<button type="button" class="chip qr-edit" data-qr-edit>${ic('edit', 15, 2)}${items.length ? 'Шаблоны' : 'Добавить шаблон'}</button>`}`;

// ---------- подписка на продавца ----------
const followLabel = (on) => html`${ic(on ? 'check' : 'bell', 18, 2.2)}<span>${on ? 'Вы подписаны' : 'Подписаться'}</span>`;
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-follow]');
  if (!b) return;
  e.preventDefault();
  if (!S.user) { go(`/login?next=${encodeURIComponent(location.pathname + location.search)}`); return; }
  b.disabled = true;
  try {
    const r = await api('POST', `/api/users/${b.dataset.follow}/follow`, { follow: b.getAttribute('aria-pressed') !== 'true' });
    $$(`[data-follow="${b.dataset.follow}"]`).forEach((x) => { x.setAttribute('aria-pressed', r.following ? 'true' : 'false'); x.classList.toggle('on', r.following); x.innerHTML = String(followLabel(r.following)); });
    $$('[data-followers]').forEach((x) => { x.textContent = NF.format(r.followers); const w = x.closest('.lb-fols'); if (w) w.classList.toggle('hidden', !r.followers); });
    $$('[data-followers-w]').forEach((x) => { x.textContent = plural(r.followers, 'подписчик', 'подписчика', 'подписчиков'); });
    toast(r.following ? 'Подписка оформлена — расскажем о новых объявлениях' : 'Вы отписались');
  } catch (ex) { toast(ex.message, true); }
  b.disabled = false;
});
export const followBtn = (id, on, cls = 'btn-soft') => html`<button type="button" class="btn ${cls} btn-block follow-btn ${on ? 'on' : ''}" data-follow="${id}" aria-pressed="${on ? 'true' : 'false'}">${followLabel(on)}</button>`;

const supportWelcome = () => html`<div class="msg in support-hello">
    <strong>Здравствуйте${S.user ? `, ${S.user.name}` : ''}!</strong> Это поддержка Торганы. Напишите вопрос — ответит человек, а не бот.
    Никогда не сообщайте пароль и коды из СМС — мы их не спрашиваем.
    <span class="chat-quick">${SUPPORT_TOPICS.map((t) => html`<button type="button" class="chip" data-topic="${t}">${t}</button>`)}</span></div>`;

// 27.11: нажали на имя в шапке — карточка собеседника (вместо колонки справа): 21.12 — оценка по отзывам,
// «Телефон подтверждён», сделки / ответ / жалобы, комплименты, напоминание о безопасности, ссылка на профиль.
async function repPopover(btn, o, role) {
  const head = btn.closest('.chat-head');
  const old = $('.who-pop', head);
  if (old) { old.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
  const { user } = await api('GET', `/api/users/${o.id}`);
  head.insertAdjacentHTML('beforeend', String(html`<div class="who-pop" role="dialog" aria-label="Отзывы и сделки: ${o.name}">
    ${ratingCard(user.rep, { compact: true, href: `/u/${o.id}?tab=reviews` })}
    ${user.badges && user.badges.phone ? html`<span class="pf-badge ok">${ic('check', 13, 2.4)} Телефон подтверждён</span>` : ''}
    <p class="rp-safe">${ic('shield', 18)}<span>${role === 'buyer' ? 'Не переходите в мессенджеры и не вносите предоплату — общайтесь здесь.' : 'Не называйте коды из СМС и не переходите по ссылкам «для получения оплаты».'}</span></p>
    <a class="rp-more" href="/u/${o.id}">Профиль и все объявления${ic('right', 16, 2.2)}</a>
  </div>`));
  btn.setAttribute('aria-expanded', 'true');
}

// Свайп влево по строке списка открывает красную кнопку «Удалить» справа (как в iOS); длинный свайп — сразу спрашивает.
function swipeRows(box, onDelete) {
  if (!box) return;
  const OPEN = 92;
  let row = null; let x0 = 0; let y0 = 0; let dx = 0; let mode = '';
  const close = (except) => $$('.conv-sw.open', box).forEach((r) => { if (r !== except) { r.classList.remove('open'); r.querySelector('.conv').style.transform = ''; } });
  box.addEventListener('touchstart', (e) => {
    const r = e.target.closest('.conv-sw'); if (!r || e.target.closest('.conv-del')) return;
    row = r; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; mode = '';
    close(r);
  }, { passive: true });
  box.addEventListener('touchmove', (e) => {
    if (!row) return;
    const mx = e.touches[0].clientX - x0; const my = e.touches[0].clientY - y0;
    if (!mode) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; mode = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'; }
    if (mode !== 'x') return;
    const base = row.classList.contains('open') ? -OPEN : 0;
    dx = Math.min(0, Math.max(-row.offsetWidth, base + mx));
    const a = row.querySelector('.conv'); a.style.transition = 'none'; a.style.transform = `translateX(${dx}px)`; row.classList.add('act');
    row.classList.toggle('far', dx < -row.offsetWidth * 0.55);
  }, { passive: true });
  box.addEventListener('touchend', async () => {
    if (!row || mode !== 'x') { row = null; return; }
    const r = row; row = null;
    const a = r.querySelector('.conv'); a.style.transition = ''; r.classList.remove('act');
    r.dataset.swiped = '1'; setTimeout(() => { delete r.dataset.swiped; }, 350);
    if (r.classList.contains('far')) {
      r.classList.remove('far');
      a.style.transform = `translateX(-${OPEN}px)`; r.classList.add('open');
      if (!(await onDelete(Number(r.dataset.sw)))) close();
      return;
    }
    const open = dx < -OPEN / 2;
    r.classList.toggle('open', open); a.style.transform = open ? `translateX(-${OPEN}px)` : '';
  });
  box.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-conv-del]');
    if (d) { e.preventDefault(); if (!(await onDelete(Number(d.dataset.convDel)))) close(); return; }
    const r = e.target.closest('.conv-sw');
    if (r && (r.dataset.swiped || r.classList.contains('open'))) { e.preventDefault(); e.stopPropagation(); close(); }
  }, true);
}

export async function viewMessages(cid) {
  if (!requireAuth()) return;
  setTitle('Сообщения');
  const isSupport = cid === 'support';
  const convId = cid && !isSupport ? Number(cid) : null;
  app.innerHTML = String(html`<div class="wrap"><div class="inbox ${cid ? 'has-chat' : ''}">
    <div class="inbox-list"><h1>Сообщения</h1>
      <div class="inbox-tools"><label class="inbox-q">${ic('search', 17, 2)}<span class="sr">Поиск по перепискам</span><input type="search" id="inbox-q" placeholder="Поиск по перепискам" autocomplete="off"></label>
        <div class="inbox-chips" role="tablist" aria-label="Какие переписки">${[['all', 'Все'], ['unread', 'Новые'], ['buy', 'Покупаю'], ['sell', 'Продаю']].map(([k, t]) => html`<button type="button" role="tab" class="chip ${k === 'all' ? 'on' : ''}" data-inbox-f="${k}">${t}${k === 'unread' ? html` <b data-unread-n></b>` : ''}</button>`)}</div></div>
      <a href="/messages/support" class="conv support ${isSupport ? 'on' : ''}" id="support-row">
        ${supportAva(44)}
        <span class="conv-body">
          <span class="conv-top"><span class="support-name">${supportName()}</span><span class="conv-when" id="support-when"></span></span>
          <span class="conv-bot"><span class="conv-sub" id="support-last">Отвечают люди, а не боты</span><span class="badge hidden" id="support-badge"></span><span class="pin" title="Закреплено">${ic('pushpin', 16)}<span class="sr">Закреплено</span></span></span>
        </span>
      </a>
      <div class="inbox-label">Переписки</div>
      <div id="convs"><div class="loader"></div></div></div>
    <section class="chat" id="chat">${cid ? html`<div class="loader" style="flex:1"></div>` : html`<div class="chat-empty"><div>${svg(P.chat, 40, 1.4)}<p>Выберите диалог слева.<br>Чтобы написать продавцу, откройте объявление.</p></div></div>`}</section>
  </div></div>`);

  // 9.12 (как в приложении): поиск по перепискам и фильтры «Все · Новые · Покупаю · Продаю» — на месте, без запросов.
  // 1.100.0: фильтр — одна полоса из четырёх кнопок на всю ширину («Непрочитанные» → «Новые», счётчик коралловый).
  let all = []; let filter = 'all'; let query = '';
  let support = null; // строка поддержки с сервера: { lastBody, updatedAt, lastMine, unread } или null — сообщений ещё нет
  // Открыта сама поддержка — её ответы читаются на глазах, цифру не показываем.
  const supportUnread = () => (support && !isSupport ? support.unread : 0);
  const shown = () => all.filter((c) => (filter === 'unread' ? c.unread > 0 : filter === 'buy' ? c.role === 'buyer' : filter === 'sell' ? c.role === 'seller' : true)
    && (!query || [c.other && c.other.name, c.title, c.lastBody, c.shop && c.shop.name].some((x) => String(x || '').toLowerCase().includes(query))));
  const loadList = async () => {
    const r = await api('GET', '/api/conversations');
    all = r.items; support = r.support || null;
    paintList();
  };
  const paintList = () => {
    const box = $('#convs');
    if (!box) return;
    const un = all.filter((c) => c.unread > 0).length + (supportUnread() ? 1 : 0);
    const n = $('[data-unread-n]'); if (n) n.textContent = un || '';
    paintSupport();
    const items = shown();
    box.innerHTML = items.length ? String(html`${items.map((c) => html`<div class="conv-sw" data-sw="${c.id}"><button type="button" class="conv-del" data-conv-del="${c.id}" tabindex="-1">${ic('trash', 20, 2)}<span>Удалить</span></button><a href="/messages/${c.id}" class="conv ${c.id === convId ? 'on' : ''}">
        <span class="conv-img">${c.photo ? html`<img src="${c.photo}" alt="" loading="lazy">` : svg(P.image, 22, 1.4)}${ava(c.other, 'xs conv-ava')}</span>
        <span class="conv-body">
          <span class="conv-top"><span class="conv-name">${c.shop ? html`<span class="conv-shop">${ic('store', 11, 2.4)}${c.shop.name}</span>` : ''}${c.other.name}${c.role === 'seller' ? html` <span class="conv-role">· покупатель</span>` : ''}</span><span class="conv-when">${rowWhen(c.updatedAt)}</span></span>
          <span class="conv-title" style="display:block">${c.title} · ${c.status === 'deleted' ? 'объявление удалено' : price(c.price, c.priceUnit)}</span>
          <span class="conv-last" style="display:block">${c.lastMine ? tickMark(c.lastMine === 2) : ''}${c.lastBody || 'Нет сообщений'}</span>
        </span>
        ${c.unread ? html`<span class="badge">${c.unread}</span>` : ''}
      </a></div>`)}`)
      : filter === 'unread' && !query && supportUnread() ? '' // новое — только от поддержки, она показана выше
      : String(html`<div style="padding:8px 22px 22px" class="muted">${all.length ? 'Ничего не нашлось.' : 'Здесь появятся переписки с продавцами и покупателями.'}</div>`);
  };
  // Закреплённая поддержка — как обычный чат: последнее сообщение, время, справа число непрочитанных ответов.
  // В «Новых» её видно, только когда есть непрочитанное.
  const paintSupport = () => {
    const row = $('#support-row');
    if (!row) return;
    const un = supportUnread();
    row.classList.toggle('unread', un > 0);
    row.classList.toggle('hidden', filter === 'unread' && !un);
    $('#support-when').textContent = support ? rowWhen(support.updatedAt) : '';
    $('#support-last').innerHTML = support ? String(html`${support.lastMine ? tickMark(support.lastMine === 2) : ''}${support.lastBody}`) : 'Отвечают люди, а не боты';
    const b = $('#support-badge'); b.textContent = un; b.classList.toggle('hidden', !un);
  };
  // 9.12 (как в приложении): свайп влево по переписке — «Удалить»; чат пропадает только у меня.
  const delConv = async (id) => {
    const ok = await confirmModal('Удалить чат?', 'Переписка пропадёт только у вас. Если собеседник напишет снова — она вернётся.', 'Удалить', true);
    if (!ok) return false;
    try { await api('DELETE', `/api/conversations/${id}`); } catch (e) { toast(e.message, true); return false; }
    all = all.filter((c) => c.id !== id); paintList(); refreshMe().catch(() => {});
    toast('Чат удалён');
    if (id === convId) go('/messages');
    return true;
  };
  swipeRows($('#convs'), delConv);
  { const qi = $('#inbox-q'); if (qi) qi.oninput = () => { query = qi.value.trim().toLowerCase(); paintList(); }; }
  $$('[data-inbox-f]').forEach((b) => { b.onclick = () => { filter = b.dataset.inboxF; $$('[data-inbox-f]').forEach((x) => x.classList.toggle('on', x === b)); paintList(); }; });

  await loadList();
  const listTimer = setInterval(() => loadList().catch(() => {}), 15000);
  let stopChat = () => {};
  let offersNow = []; // предложения цены в открытом диалоге — для «Своя цена»
  setCleanup(() => { clearInterval(listTimer); stopChat(); });
  if (!cid) return;

  if (isSupport) {
    stopChat = mountChat($('#chat'), {
      head: html`${supportAva(44)}<div style="flex:1;min-width:0"><div class="support-name">${supportName()}</div><span class="muted" style="font-size:14px">Отвечают люди, а не боты</span></div>`,
      load: (after) => api('GET', `/api/support?after=${after}`),
      send: async (msg) => (await api('POST', '/api/support/messages', msg)).message,
      empty: supportWelcome(),
      placeholder: 'Опишите вопрос…',
      onActivity: () => { refreshMe(); loadList().catch(() => {}); } // новое сообщение — сразу и в строке списка
    });
    return;
  }
  const data = await api('GET', `/api/conversations/${convId}`);
  const { listing: l, other } = data;
  const role = data.conversation.role;
  const chatEl = $('#chat');
  let safe = data.safety; // 1.75.0: поддержка в чате, закрыт ли чат, причины
  const staffShop = data.conversation.staff ? data.conversation.shop : null; // 1.72.0: я — сотрудник этого магазина
  const canOffer = role === 'buyer' && l.status === 'active' && (l.bargain || l.price === null); // продавец указал «без торга» — кнопки ₽ нет
  const said = []; // что я уже написал в этом чате — по нему подбираются быстрые вопросы
  const paintAsks = (r) => {
    const row = $('.chat-asks', chatEl); if (!row) return;
    said.push(...r.messages.filter((m) => m.mine).map((m) => m.body));
    const list = r.deal && (r.deal.ready || r.deal.confirmed) ? [] : buyerAsks(l, said);
    row.classList.toggle('hidden', !list.length);
    if (row.dataset.n !== String(list.length)) { row.dataset.n = list.length; row.innerHTML = String(html`${list.map((t) => html`<button type="button" class="chip" data-topic="${t}">${t}</button>`)}`); }
  };
  stopChat = mountChat(chatEl, {
    // 27.11 («1+5 · аватар справа»): имя (нажатие — карточка репутации), под ним уровень или «печатает…», ⋮, аватар;
    // ниже — объявление: фото, название, цена или статус.
    head: html`<button type="button" class="ch-who" data-who aria-haspopup="dialog" aria-expanded="false">
        <b class="ch-name">${nameSeal(other.name, other.badges)}</b>
        <span class="ch-rep">${staffShop ? `Чат магазина «${staffShop.name}» · покупатель` : other.rep && String(ratingLine(other.rep.rating)) ? ratingLine(other.rep.rating) : role === 'buyer' ? 'Продавец' : 'Покупатель'}</span>
        <span class="help-pill hidden" data-help-pill></span>
        <span class="ch-typ"><span class="ct-dots" aria-hidden="true"><i></i><i></i><i></i></span>печатает…</span></button>
      <button type="button" class="icon-btn chat-more" data-chat-more aria-label="Ещё" aria-haspopup="menu">${ic('more', 20)}</button>
      <a href="/u/${other.id}" class="ch-ava" aria-label="Профиль: ${other.name}">${ava(other)}</a>`,
    top: (() => {
      const gone = l.status === 'deleted'; const sold = l.status === 'sold';
      const inner = html`<span class="ch-ph ${gone || sold ? 'off' : ''}">${l.photo ? html`<img src="${l.photo}" alt="">` : svg(P.image, 20, 1.4)}</span>
        <span class="ch-tx"><span class="ch-t">${l.title}</span><span class="ch-m">${gone ? html`<span class="ch-st">Объявление удалено — переписка сохранена</span>` : html`<b class="${sold ? 'off' : ''}">${price(l.price, l.priceUnit)}</b>${sold ? html`<span class="ch-st dark">Продано</span>` : ''}`}</span></span>`;
      return gone ? html`<div class="ch-item">${inner}</div>` : html`<a class="ch-item" href="/l/${l.id}">${inner}${ic('right', 18, 2.2)}</a>`;
    })(),
    reply: { other: other.name },
    receipts: true,
    draft: chatDraft.take(convId),
    typing: () => api('POST', `/api/conversations/${convId}/typing`),
    below: html`<div data-deal-slot></div>`,
    load: async (after, edits) => {
      const r = await api('GET', `/api/conversations/${convId}?after=${after}&seen=${document.hidden ? 0 : 1}&edits=${edits || 0}`);
      const slot = $('[data-deal-slot]');
      const paintDeal = (st) => {
        if (!slot || JSON.stringify(st) === slot.dataset.state) return;
        slot.dataset.state = JSON.stringify(st);
        slot.innerHTML = String(dealBar(st));
        bindDeal(slot, convId, async () => { const x = await api('GET', `/api/conversations/${convId}?after=999999999`); slot.dataset.state = ''; paintDeal(x.deal); }, other);
        // 21.12: из баннера «Оцените продавца» — сразу форма отзыва
        if (location.hash === '#review' && st && st.review && st.review.can) { history.replaceState(null, '', location.pathname); const b = $('[data-review]', slot); if (b) b.click(); } else dealWow(convId, st, slot);
      };
      paintDeal(r.deal);
      return r;
    },
    send: async (msg) => { const r = await api('POST', `/api/conversations/${convId}/messages`, msg); loadList().catch(() => {}); return r.message; },
    decorate: (m) => (m.kind === 'offer' ? { cls: 'offer-msg', body: offerCard(null, m) } : m.kind === 'offer-reply' ? { cls: 'offer-reply', body: html`${m.body}` } : null),
    onData: (r) => { offersNow = r.offers || offersNow; paintOffers($('#chat'), r.offers, role, staffShop); if (r.safety) paintSafety(r.safety); paintAsks(r); },
    tools: role === 'seller' ? html`<div class="chat-tools" data-replies></div>`
      : l.status === 'active' ? html`<div class="chat-tools chat-asks hidden" aria-label="Быстрые вопросы"></div>` : '',
    left: canOffer ? html`<button type="button" class="icon-btn chat-offer" data-make-offer title="Предложить цену" aria-label="Предложить цену">₽</button>` : '',
    safety: { onHelp: () => callHelp() },
    empty: html`<div class="chat-day">Напишите первое сообщение — например, уточните состояние или договоритесь о встрече.${canOffer && l.price ? ' Или предложите свою цену кнопкой ₽.' : ''}</div>`,
    onActivity: () => refreshMe()
  });
  // 1.48.0: чёрный список — вместо поля ввода плашка: кто кого заблокировал и что делать.
  // 1.75.0: собеседника заблокировал модератор — «Чат закрыт» (safe.closed).
  let block = data.block || null;
  const paintBlock = () => {
    const f = $('[data-send]', chatEl); const tl = $('.chat-tools', chatEl); const old = $('.chat-blocked', chatEl);
    if (old) old.remove();
    const shut = !!(block || safe.closed);
    chatEl.classList.toggle('is-closed', !!safe.closed);
    if (f) f.classList.toggle('hidden', shut);
    if (tl) tl.classList.toggle('hidden', shut);
    if (!shut) return;
    f.insertAdjacentHTML('beforebegin', String(safe.closed
      ? html`<div class="chat-blocked"><span class="cb-ic">${ic('lock', 18, 2)}</span><div><b>Чат закрыт</b><span>${safe.closed}</span></div></div>`
      : block === 'me'
        ? html`<div class="chat-blocked"><span class="cb-ic">${ic('ban', 18, 2)}</span><div><b>Вы заблокировали ${other.name}</b><span>Он не может писать вам и предлагать цену.</span></div><button type="button" class="btn btn-soft btn-sm" data-unblock>Разблокировать</button></div>`
        : html`<div class="chat-blocked"><span class="cb-ic">${ic('ban', 18, 2)}</span><div><b>Нельзя отправить сообщение</b><span>${other.name} ограничил сообщения от вас.</span></div></div>`));
  };
  function paintSafety(st) {
    const was = safe.closed;
    safe = st;
    if (was !== st.closed) paintBlock();
    paintHelp(chatEl, st);
  }
  const callHelp = () => {
    if (safe.help) { toast(safe.help === 'in' ? 'Поддержка уже в чате' : 'Поддержка уже позвана — скоро подключится'); return; }
    helpSheet(convId, other.name, () => stopChat.poll().catch(() => {}));
  };
  paintBlock();
  paintHelp(chatEl, safe);
  chatEl.addEventListener('click', async (e) => {
    const pop = $('.who-pop', chatEl); // карточка собеседника закрывается нажатием мимо неё
    if (pop && !e.target.closest('.who-pop, [data-who]')) { pop.remove(); $('[data-who]', chatEl).setAttribute('aria-expanded', 'false'); }
    const rb = e.target.closest('[data-who]');
    if (rb) { repPopover(rb, other, role).catch((ex) => toast(ex.message, true)); return; }
    const mb = e.target.closest('[data-chat-more]');
    if (mb) {
      pickList({ anchor: mb, title: other.name, search: false, value: '', items: [
        { value: 'profile', label: 'Профиль собеседника' },
        ...(l.status !== 'deleted' ? [{ value: 'listing', label: 'Открыть объявление' }] : []),
        { value: block === 'me' ? 'unblock' : 'block', label: block === 'me' ? 'Разблокировать' : 'Заблокировать' },
        ...(!safe.closed && !safe.help ? [{ value: 'help', label: 'Позвать поддержку' }] : []),
        { value: 'delete', label: 'Удалить чат' }
      ], onPick: async (v) => {
        if (v === 'delete') { await delConv(convId); return; }
        if (v === 'profile') go(`/u/${other.id}`);
        else if (v === 'listing') go(`/l/${l.id}`);
        else if (v === 'help') callHelp();
        else if (v === 'block' || v === 'unblock') { const r = await blockFlow(other, block === 'me'); if (r !== undefined) { block = r ? 'me' : null; paintBlock(); } }
      } });
      return;
    }
    if (e.target.closest('[data-unblock]')) { const r = await blockFlow(other, true); if (r !== undefined) { block = r ? 'me' : null; paintBlock(); } }
  });
  chatEl.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-offer-act]');
    if (a && a.dataset.offerAct === 'counter') { // 1.54.0: своя цена в ответ
      const o = offersNow.find((x) => String(x.id) === a.dataset.oid);
      if (!o) return;
      const prev = o.parentId ? offersNow.find((x) => x.id === o.parentId) : null; // моё прошлое предложение
      const min = l.price ? Math.ceil(l.price * 0.3) : 1;
      offerModal({ listingPrice: l.price, title: l.title,
        counter: o.bySeller ? { theirs: o.price, bySeller: false, high: o.price, low: Math.max(min, prev ? prev.price : min) }
          : { theirs: o.price, bySeller: true, low: o.price, high: l.price },
        onSubmit: async (sum) => { await api('POST', `/api/offers/${o.id}/counter`, { price: sum }); await stopChat.poll(); loadList().catch(() => {}); toast(o.bySeller ? 'Ваше предложение отправлено продавцу' : 'Ваша цена отправлена покупателю'); } });
      return;
    }
    if (a) {
      a.disabled = true;
      try {
        await api('POST', `/api/offers/${a.dataset.oid}/${a.dataset.offerAct}`);
        await stopChat.poll(); loadList().catch(() => {});
        toast({ accept: `Договорились — ${role === 'seller' ? 'покупатель' : 'продавец'} получит уведомление`, decline: 'Предложение отклонено', withdraw: 'Предложение отозвано' }[a.dataset.offerAct]);
      } catch (ex) { toast(ex.message, true); a.disabled = false; }
      return;
    }
    if (e.target.closest('[data-make-offer]')) {
      offerModal({ listingPrice: l.price, title: l.title, onSubmit: async (sum) => { await api('POST', `/api/conversations/${convId}/offer`, { price: sum }); await stopChat.poll(); loadList().catch(() => {}); toast('Предложение отправлено продавцу'); } });
      return;
    }
    if (e.target.closest('[data-qr-edit]')) repliesModal(qrItems, paintReplies, qrPlace);
  });
  let qrItems = []; let qrPlace = '';
  const paintReplies = (items, max, place) => { qrItems = items; if (max) qrMax = max; if (place !== undefined) qrPlace = place || ''; const row = $('[data-replies]', chatEl); if (row) row.innerHTML = String(repliesRow(items, !!staffShop, qrPlace)); };
  if (role === 'seller') api('GET', `/api/my/replies${staffShop ? `?shop=${staffShop.id}` : ''}`).then((r) => paintReplies(r.items, r.max, r.place)).catch(() => {});
}
