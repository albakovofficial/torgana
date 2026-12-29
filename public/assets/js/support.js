// Поддержка у человека (29.12, владелец: «как у других компаний»): список вопросов → переписка по одному вопросу → новый вопрос.
// Состояния считает сервер (lib/support-life.js). Адреса: /messages/support, ?t=12 — вопрос, ?new=1 — темы, &topic= — пишем, &prev= — продолжение.
import { $, $$, PAY, S, api, dateShort, hm, html, shortWhen } from './core.js';
import { ic } from './icons.js';
import { tileIc } from './cover.js';
import { toast } from './ui.js';
import { mountChat, supportAva, supportName } from './chat-view.js';
import { go } from './router.js';

const HOME = '/messages/support';
const TONE = { ads: 'blue', acc: 'gray', fraud: 'red', deal: 'green', pay: 'purple', other: 'blue' };
const STATE = { waiting: ['Ждёт ответа', 'wait'], work: ['Разбираемся', 'work'], answered: ['Есть ответ', 'ok'], closed: ['Закрыт', 'off'] };
const topics = () => (S.config.supportTopics || []).filter((x) => PAY || !x.money);
const dayOf = (ts) => new Date(ts).toDateString();
const till = (ts) => `${dayOf(ts) === dayOf(Date.now()) ? 'сегодня' : dayOf(ts) === dayOf(Date.now() + 86400000) ? 'завтра' : dateShort(ts)} в ${hm(ts)}`;
const chip = (state) => html`<span class="sq-st ${STATE[state][1]}">${STATE[state][0]}</span>`;
const backBtn = (href, cls = '') => html`<a href="${href}" class="pc-back chat-back ${cls}" aria-label="Назад">${ic('left', 20, 2.2)}</a>`;
const page = (back, body, cls = '') => String(html`<div class="chat-head"><div class="chat-row">${backBtn(back, cls)}${supportAva(44)}<div class="sq-hd"><div class="support-name">${supportName()}</div><small>Отвечают люди, а не боты</small></div></div></div>
  <div class="sq">${body}</div>`);

/** Раздел в правой части «Сообщений» (на телефоне — весь экран). onActivity — обновить счётчики и строку поддержки. */
export function mountSupport(box, onActivity) {
  const q = new URLSearchParams(location.search);
  const t = Number(q.get('t')) || 0;
  const topic = topics().find((x) => x.k === q.get('topic'));
  box.classList.add('sq-box');
  if (t) return question(box, t, onActivity);
  if (topic) return compose(box, topic, Number(q.get('prev')) || 0, onActivity);
  if (q.has('new')) { pickTopic(box, HOME); return () => {}; }
  return home(box);
}

// ---------- мои вопросы ----------
const row = (x) => html`<a class="sq-row ${x.unread ? 'unread' : ''}" href="${HOME}?t=${x.id}">
    <span class="sq-r1"><b>${x.topic}</b>${chip(x.state)}</span>
    <span class="sq-r2">${x.text}</span>
    <span class="sq-r3">№ ${x.id} · ${x.state === 'closed' ? `закрыт ${dateShort(x.closedAt)}` : x.closesAt ? `закроется сам ${till(x.closesAt)}` : shortWhen(x.at)}${x.unread ? html`<b class="badge">${x.unread}</b>` : ''}</span></a>`;
function home(box) {
  let was = '';
  const paint = async () => {
    const d = await api('GET', '/api/support/questions');
    const now = JSON.stringify(d);
    if (now === was) return;
    was = now;
    if (!d.items.length) { pickTopic(box, '/messages', 'only-m'); return; }
    const open = d.items.filter((x) => x.state !== 'closed'); const closed = d.items.filter((x) => x.state === 'closed');
    box.innerHTML = page('/messages', html`
      ${d.open >= d.max ? html`<p class="sq-full">${ic('info', 18, 2)}<span>Открыто ${d.max} вопроса, это предел. Допишите в одном из них или закройте решённый.</span></p>` : html`<a class="btn btn-accent btn-lg btn-block" href="${HOME}?new=1">${ic('plus', 19, 2.4)}Задать вопрос</a>`}
      ${open.length ? html`<h2>Открытые</h2><div class="sq-list">${open.map(row)}</div>` : ''}
      ${closed.length ? html`<h2>Закрытые</h2><div class="sq-list is-off">${closed.map(row)}</div>` : ''}`, 'only-m');
  };
  paint().catch((e) => toast(e.message, true));
  const iv = setInterval(() => { if (!document.hidden) paint().catch(() => {}); }, 10000);
  return () => clearInterval(iv);
}

// ---------- новый вопрос ----------
function pickTopic(box, back, cls = '') {
  box.innerHTML = page(back, html`<h2 class="sq-big">С чем помочь?</h2>
    <div class="sq-topics">${topics().map((x) => html`<a href="${HOME}?new=1&topic=${x.k}">${tileIc(x.icon, TONE[x.k])}<span><b>${x.t}</b><small>${x.sub}</small></span>${ic('right', 18, 2)}</a>`)}</div>
    <a class="sq-help" href="/page/help">${ic('info', 18, 2)}Частые вопросы и советы</a>`, cls);
}
// Сначала готовые ответы по теме: часто писать уже не нужно.
function compose(box, topic, prev, onActivity) {
  const faq = topic.faq.map((i) => (S.config.supportFaq || [])[i]).filter(Boolean);
  const stop = mountChat(box, {
    head: html`${tileIc(topic.icon, TONE[topic.k])}<div class="sq-hd"><div class="support-name">${topic.t}</div><small>${prev ? `Продолжение вопроса № ${prev}` : 'Новый вопрос'}</small></div>`,
    back: `${HOME}?new=1`, files: 'docs', placeholder: 'Опишите вопрос…',
    load: async () => ({ messages: [] }),
    send: async (msg) => { const r = await api('POST', '/api/support/messages', { ...msg, topic: topic.k, ...(prev ? { prev } : {}) }); onActivity(); go(`${HOME}?t=${r.t}`, true); return r.message; },
    empty: html`<div class="sq-pre">${faq.length && !prev ? html`<h2>Может, ответ уже есть</h2><div class="help-faq">${faq.map(([a, b]) => html`<details><summary>${a}${ic('down', 18, 2.2)}</summary><p>${b}</p></details>`)}</div>` : ''}
      <p>${prev ? 'Что осталось нерешённым? Прошлую переписку модератор увидит.' : topic.k === 'fraud' ? 'Приложите снимок переписки или ссылку на объявление. Не переводите деньги и не называйте коды из СМС.' : `${faq.length ? 'Не помогло? ' : ''}Напишите, что случилось. Можно приложить снимок экрана.`}</p></div>`
  });
  showBack(box);
  return stop;
}
const showBack = (box) => { const b = $('.chat-back', box); if (b) b.classList.remove('hidden'); }; // на компьютере общий чат прячет стрелку, а здесь она ведёт к списку вопросов

// ---------- один вопрос ----------
const WHY = { quiet: ['Вопрос закрылся сам', 'Мы ответили, но 3 дня не было сообщений.'], user: ['Вы закрыли вопрос', 'Рады, что получилось.'], staff: ['Вопрос закрыт', 'Поддержка отметила его решённым.'] };
const bar = (x) => {
  if (x.state !== 'closed') return x.state === 'answered' ? html`<div class="sq-ask"><span><b>Вопрос решён?</b><small>Закроется сам ${till(x.closesAt)}</small></span><button type="button" class="btn btn-tint" data-solve>${ic('check', 17, 2.6)}Да, решён</button></div>`
    : html`<p class="sq-note">${ic('clock', 16, 2.1)}${x.state === 'work' ? 'Разбираемся. Вопрос открыт, пока не ответим.' : 'Ответим здесь и пришлём уведомление. Сам вопрос не закроется.'}</p>`;
  const [t, sub] = WHY[x.why] || WHY.staff;
  const rate = x.topicKey && x.why ? html`<div class="sq-rate">${x.helped === null ? html`<span>Мы помогли?</span><button type="button" class="btn btn-soft" data-help="1">Да</button><button type="button" class="btn btn-soft" data-help="">Нет</button>`
    : html`<span class="sq-thx">${x.helped ? html`${ic('check', 17, 2.6)}Спасибо за оценку` : 'Жаль. Напишите, что осталось, вернёмся к этому'}</span>`}</div>` : '';
  const same = x.helped === false && topics().some((k) => k.k === x.topicKey);
  return html`<div class="sq-end"><b>${t}</b><p>${sub}</p>${rate}<a class="btn btn-accent btn-lg btn-block" href="${same ? `${HOME}?new=1&topic=${x.topicKey}&prev=${x.id}` : `${HOME}?new=1`}">${ic('chat', 19, 2)}${same ? 'Написать ещё раз' : 'Задать новый вопрос'}</a></div>`;
};
function question(box, t, onActivity) {
  let was = '';
  const paint = (x) => {
    const now = JSON.stringify(x);
    if (!x || now === was) return;
    const msgs = $('[data-msgs]', box); const end = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 80;
    was = now;
    box.classList.toggle('is-closed', x.state === 'closed');
    $('[data-sq-t]', box).textContent = x.topic;
    $('[data-sq-s]', box).innerHTML = String(html`№ ${x.id} ${chip(x.state)}`);
    $('[data-sq]', box).innerHTML = String(bar(x));
    if (end) msgs.scrollTop = msgs.scrollHeight;
    const act = async (path, body) => { try { paint((await api('POST', `/api/support/${t}/${path}`, body)).question); } catch (e) { toast(e.message, true); } };
    const s = $('[data-solve]', box); if (s) s.onclick = () => act('close');
    $$('[data-help]', box).forEach((b) => { b.onclick = () => act('helped', { yes: !!b.dataset.help }); });
  };
  const stop = mountChat(box, {
    head: html`${supportAva(44)}<div class="sq-hd"><div class="support-name" data-sq-t>Вопрос</div><small data-sq-s>№ ${t}</small></div>`,
    back: HOME, files: 'docs', placeholder: 'Сообщение…', receipts: true,
    tools: html`<div data-sq></div>`,
    load: (after) => api('GET', `/api/support?t=${t}&after=${after}`),
    onData: (r) => paint(r.question),
    send: async (msg) => { const m = (await api('POST', '/api/support/messages', { ...msg, t })).message; setTimeout(() => stop.poll().catch(() => {}), 0); return m; },
    onActivity
  });
  showBack(box);
  return stop;
}
