// Поддержка у человека (29.12, владелец: «отдельный чат у каждого вопроса и номер», «всё должно по новой начаться», «архив»).
// Есть открытый вопрос — открываем его чат. Нет — чистый лист: «что случилось?» и поле. Закрытые — в архиве, писать в них нельзя.
// Адреса: /messages/support, ?t=12 — вопрос, ?new=1 — новый, ?about=l12 (объявление), u5 (продавец), p… (платёж) — новый с приложенным, ?list=1 — архив.
import { $, $$, S, api, dateShort, html } from './core.js';
import { ic } from './icons.js';
import { toast } from './ui.js';
import { mountChat, supportName } from './chat-view.js';
import { buddy } from './support-art.js';

const HOME = '/messages/support';
const SAY = { mail: 'Нет доступа к почте аккаунта. Прошу изменить её на: ' }; // ?say=… — начало сообщения, человек допишет сам
/** К чему приложен вопрос: объявление, продавец или платёж. Та же карточка — у модератора (admin-support.js). */
export const aboutCard = (a, url = a && a.url, end = ic('right', 18, 2.2)) => {
  if (!a) return '';
  const body = html`<span class="sq-ph ${a.kind}">${a.photo ? html`<img src="${a.photo}" alt="">` : ic({ listing: 'tag', user: 'user', pay: 'card' }[a.kind], 20, 2)}</span><span class="sq-ab"><b>${a.title}</b><small>${a.sub}</small></span>`;
  return url ? html`<a class="ch-item sq-about" href="${url}">${body}${end}</a>` : html`<div class="ch-item sq-about">${body}${end}</div>`;
};

// Состояние словом и цветом. «Разбираемся» у модератора для человека — тоже «Открыт».
export const STATE = { waiting: ['open', 'Открыт'], work: ['open', 'Открыт'], answered: ['ok', 'Есть ответ'], closed: ['off', 'Закрыт'] };
const chip = (state) => html`<span class="sq-st ${STATE[state][0]}">${STATE[state][1]}</span>`;
const WHY = { quiet: '3 дня не было сообщений.', user: 'Рады, что помогли!', staff: 'Мы отметили его решённым.' };
const faqOf = (list) => html`<div class="sq-faq">${list.map(([q, a]) => html`<details><summary>${q}${ic('down', 18, 2.4)}</summary><p>${a}</p></details>`)}</div>`;
const hello = () => {
  const name = String(S.user.name || '').split(' ')[0];
  return html`<div class="sq-hi">${buddy()}<h2>${name && name.length < 14 ? `${name}, что случилось?` : 'Что случилось?'}</h2><p>Напишите внизу, мы ответим здесь же</p>${faqOf((S.config.supportFaq || []).slice(0, 3))}</div>`;
};

/** Раздел в правой части «Сообщений» (на телефоне — весь экран). onActivity — обновить счётчики и строку поддержки. */
export function mountSupport(box, onActivity) {
  const q = new URLSearchParams(location.search); let gone = false; let stop = () => {};
  box.classList.add('sq-box');
  api('GET', '/api/support/questions').then(({ items }) => {
    if (gone) return;
    const open = items.filter((x) => x.state !== 'closed'); const about = q.get('about') || ''; const t = Number(q.get('t')) || 0;
    if (q.has('list') || (open.length > 1 && !t && !about && !q.has('new'))) { stop = archive(box, items); return; }
    stop = chat(box, { t: t || (about || q.has('new') || !open.length ? 0 : open[0].id), about, items, many: open.length > 1, onActivity });
  }).catch((e) => toast(e.message, true));
  return () => { gone = true; stop(); };
}

// ---------- архив: открытые, если их несколько, и закрытые ----------
function archive(box, items) {
  const open = items.filter((x) => x.state !== 'closed'); const old = items.filter((x) => x.state === 'closed');
  const row = (x) => html`<a class="sq-row" href="${HOME}?t=${x.id}"><span><b>${x.text || x.name}</b><small>№ ${x.no}${x.state === 'closed' ? `, закрыт ${dateShort(x.closedAt)}` : ''}</small></span>${x.unread ? html`<i class="sq-new" title="Новый ответ"></i>` : ''}${x.state === 'closed' ? ic('right', 18, 2.2) : chip(x.state)}</a>`;
  const part = (title, list) => (list.length ? html`${title ? html`<h2>${title}</h2>` : ''}<div class="sq-rows">${list.map(row)}</div>` : '');
  box.innerHTML = String(html`<div class="chat-head"><div class="chat-row"><a href="${open.length > 1 ? '/messages' : HOME}" class="pc-back chat-back" aria-label="Назад">${ic('left', 20, 2.2)}</a><div class="sq-hd"><b>${open.length ? 'Мои вопросы' : 'Архив вопросов'}</b></div></div></div>
    <div class="sq-list">${part('Открытые', open)}${part(open.length ? 'Архив' : '', old)}${items.length ? '' : html`<p class="sq-none">Вопросов ещё не было</p>`}</div>
    <div class="sq-foot"><a class="btn btn-accent btn-lg btn-block" href="${HOME}?new=1">${ic('plus', 19, 2.4)}Новый вопрос</a></div>`);
  return () => {};
}

// ---------- чат одного вопроса; t = 0 — чистый лист, номер появится с первым сообщением ----------
function chat(box, { t, about, items, many, onActivity }) {
  let x = null; let was = '';
  const paint = () => {
    const now = JSON.stringify(x); if (!x || now === was) return;
    const msgs = $('[data-msgs]', box); const end = !was || msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 160; was = now;
    $('[data-hd]', box).innerHTML = String(html`<button type="button" data-copy title="Скопировать номер">${x.name} № ${x.no}</button>${chip(x.state)}`);
    $('[data-copy]', box).onclick = async () => { const n = `№ ${x.no}`; try { await navigator.clipboard.writeText(n); toast('Номер скопирован'); } catch { toast(n); } };
    $('[data-top]', box).innerHTML = String(aboutCard(x.about));
    box.classList.toggle('is-closed', x.state === 'closed'); if (x.state === 'closed') $('.sq-arch', box).classList.remove('hidden');
    $('[data-sq]', box).innerHTML = String(x.state === 'closed' ? html`<div class="sq-end">${ic('lock', 20, 2.2)}<p><b>${x.name === 'Идея' ? 'Идея закрыта' : x.name === 'Вопрос' ? 'Вопрос закрыт' : 'Разговор закрыт'}</b>${WHY[x.why] || WHY.staff} Переписка в архиве.</p><a class="btn btn-accent btn-lg btn-block" href="${HOME}?new=1">Задать новый вопрос</a></div>`
      : x.name === 'Вопрос' && x.state === 'answered' ? html`<div class="sq-ask"><p><b>Помогло?</b><span>Вопрос закроется ${dateShort(x.closesAt).replace(' ', '\u00a0')}</span></p><button type="button" class="btn" data-yes="1">Да</button><button type="button" class="btn" data-yes="">Нет</button></div>`
        : x.state === 'waiting' ? html`<p class="sq-note">${ic('clock', 18, 2.2)}<span>Вопрос у нас. Ответим здесь и пришлём уведомление</span></p>` : '');
    $$('[data-yes]', box).forEach((b) => { b.onclick = () => rate(!!b.dataset.yes); });
    if (end) msgs.scrollTop = msgs.scrollHeight;
  };
  const rate = async (yes) => {
    $$('[data-yes]', box).forEach((b) => { b.disabled = true; });
    try { x = (await api('POST', `/api/support/${t}/helped`, { yes })).question; await stop.poll(); paint(); if (!yes) { const ta = $('#chat-body', box); ta.placeholder = 'Что осталось нерешённым?'; ta.focus(); } } catch (e) { was = ''; paint(); toast(e.message, true); }
  };
  let first = null; // пока первое сообщение заводит вопрос, остальные ждут его номера: иначе завелось бы два вопроса
  const send = async (msg) => { if (!t && first) await first.catch(() => {}); const p = post(msg); if (!t) first = p; return p; };
  const post = async (msg) => {
    const r = await api('POST', '/api/support/messages', { ...msg, ...(t ? { t } : { new: true, ...(about ? { about } : {}) }) });
    if (!t) { t = r.question.id; history.replaceState({}, '', `${HOME}?t=${t}`); attach(null); tip([]); $('#chat-body', box).placeholder = 'Сообщение…'; }
    x = r.question; setTimeout(paint, 0);
    return r.message;
  };
  const old = items.some((i) => i.id !== t);
  const stop = mountChat(box, {
    head: html`<div class="sq-hd" data-hd><div class="support-name">${supportName()}</div><span class="muted">Отвечают люди, а не боты</span></div><a class="btn btn-soft sq-arch ${old ? '' : 'hidden'}" href="${HOME}?list=1">${ic('archive', 18, 2)}${many ? 'Вопросы' : 'Архив'}</a>`,
    top: html`<div data-top></div>`, tools: html`<div data-sq></div><div data-tip></div><div data-about></div>`, files: 'docs', receipts: true, empty: t ? '' : hello(), placeholder: t ? 'Сообщение…' : 'Напишите, что случилось',
    back: many ? `${HOME}?list=1` : '/messages', load: async (after) => { if (!t) return { messages: [] }; const r = await api('GET', `/api/support?t=${t}&after=${after}`); x = r.question; return r; }, onData: paint, send, onActivity
  });
  if (many || items.some((i) => i.id === t && i.state === 'closed')) { const b = $('.chat-back', box); b.href = `${HOME}?list=1`; b.classList.remove('hidden'); } // на компьютере общий чат прячет стрелку, а здесь она ведёт к архиву
  // Приложенное ждёт над полем, пока не отправили.
  const attach = (a) => { if (!a) about = ''; $('[data-about]', box).innerHTML = String(aboutCard(a, '', html`<button type="button" class="icon-btn" data-off aria-label="Убрать">${ic('close', 17, 2.4)}</button>`)); const off = $('[data-off]', box); if (off) off.onclick = () => attach(null); };
  if (about) api('GET', `/api/support/hint?about=${encodeURIComponent(about)}`).then((r) => attach(r.about)).catch(() => attach(null));
  // Новый вопрос: пока человек пишет, показываем готовый ответ. Похоже на обман — сразу предупреждаем.
  const tip = (faq, topic) => { $('[data-tip]', box).innerHTML = String(topic === 'fraud' ? html`<p class="sq-warn">${ic('shield', 20, 2)}<span>Не переводите деньги и не называйте коды из СМС</span></p>` : faq.length ? faqOf(faq.slice(0, 1)) : ''); };
  const say = !t && SAY[new URLSearchParams(location.search).get('say')];   let timer = null; let n = 0;
  $('#chat-body', box).addEventListener('input', (e) => {
    const v = e.target.value.trim(); const k = ++n; clearTimeout(timer); box.classList.toggle('sq-writing', !!v);
    if (v.length < 4 || t) { tip([]); return; }
    timer = setTimeout(() => api('GET', `/api/support/hint?q=${encodeURIComponent(v.slice(0, 300))}`).then((r) => { if (k === n && !t) tip(r.faq, r.topic); }).catch(() => {}), 350);
  });
  if (say) { const ta = $('#chat-body', box); ta.value = say; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); }
  return () => { clearTimeout(timer); stop(); };
}
