// Поддержка у человека — один чат (29.12, владелец: «пользователи запутаются, надо по-простому»): открыл, написал, получил ответ.
// Вопросы внутри чата делит сервер (lib/support.js, target), здесь они видны чертой «Вопрос № 1002». Под нашим ответом — «Помогло?».
// Закрылся — следующее сообщение само становится новым вопросом. /messages/support?about=l12 (объявление), u5 (продавец), p… (платёж) — приложить.
import { $, $$, S, api, dateShort, html } from './core.js';
import { ic } from './icons.js';
import { toast } from './ui.js';
import { mountChat, supportAva, supportName } from './chat-view.js';
import { buddy } from './support-art.js';

/** К чему приложен вопрос: объявление, продавец или платёж. Та же карточка — у модератора (admin-support.js). */
export const aboutCard = (a, url = a && a.url, end = ic('right', 18, 2.2)) => {
  if (!a) return '';
  const body = html`<span class="sq-ph ${a.kind}">${a.photo ? html`<img src="${a.photo}" alt="">` : ic({ listing: 'tag', user: 'user', pay: 'card' }[a.kind], 20, 2)}</span><span class="sq-ab"><b>${a.title}</b><small>${a.sub}</small></span>`;
  return url ? html`<a class="ch-item sq-about" href="${url}">${body}${end}</a>` : html`<div class="ch-item sq-about">${body}${end}</div>`;
};

// Состояние словом и цветом — на плашке вопроса, она держится сверху при прокрутке. «Разбираемся» у модератора для человека — тоже «Открыт».
export const STATE = { waiting: ['open', 'Открыт'], work: ['open', 'Открыт'], answered: ['ok', 'Есть ответ'], closed: ['off', 'Закрыт'] };
const WHY = { quiet: '3 дня не было сообщений', user: 'Рады, что помогли!', staff: 'Поддержка отметила его решённым' };
const faqOf = (list) => html`<div class="sq-faq">${list.map(([q, a]) => html`<details><summary>${q}${ic('down', 18, 2.4)}</summary><p>${a}</p></details>`)}</div>`;
const hello = () => {
  const name = String(S.user.name || '').split(' ')[0];
  return html`<div class="sq-hi">${buddy()}<h2>${name && name.length < 14 ? `${name}, что случилось?` : 'Что случилось?'}</h2><p>Напишите внизу, мы ответим здесь же</p>${faqOf((S.config.supportFaq || []).slice(0, 3))}</div>`;
};

/** Чат в правой части «Сообщений» (на телефоне — весь экран). onActivity — обновить счётчики и строку поддержки. */
export function mountSupport(box, onActivity) {
  const qs = new Map(); const tail = new Map(); // вопросы по номеру строки и последнее сообщение каждого
  let last = 0; let about = new URLSearchParams(location.search).get('about') || ''; let was = '';
  const own = new Map(); // сообщение → вопрос
  const know = (r) => { qs.clear(); r.questions.forEach((x) => qs.set(x.id, x)); return r; };
  // Плашка вопроса: номер (нажатие копирует), день, состояние; под ней — то, к чему вопрос приложен.
  const divide = (m, day) => {
    tail.set(m.q, m.id); own.set(m.id, m.q);
    if (m.q === last) return '';
    last = m.q; const x = qs.get(m.q);
    return x ? html`<div class="chat-day sq-no" data-q="${x.id}"><button type="button" data-copy="№ ${x.no}" title="Скопировать номер"><b>${x.name} № ${x.no}</b><small>${day}</small></button><span data-st></span></div>${x.about ? html`<div class="sq-at" data-q="${x.id}">${aboutCard(x.about)}</div>` : ''}` : '';
  };
  const cur = () => { const x = qs.get(last); return x && x.state !== 'closed' ? x : null; };
  const paint = () => {
    const now = JSON.stringify([[...qs.values()], last, tail.get(last)]); if (now === was) return; was = now;
    const msgs = $('[data-msgs]', box); const end = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 160;
    $$('[data-q]', msgs).filter((e) => !qs.has(Number(e.dataset.q))).forEach((e) => e.remove()); // все сообщения вопроса убрал модератор
    $$('.sq-no', msgs).forEach((e) => { const [c, t] = STATE[qs.get(Number(e.dataset.q)).state]; $('[data-st]', e).innerHTML = String(html`<span class="sq-st ${c}">${t}</span>`); });
    $$('.msg[data-mid]', msgs).forEach((e) => { const x = qs.get(own.get(Number(e.dataset.mid))); e.classList.toggle('is-off', !!x && x.state === 'closed'); });
    for (const x of qs.values()) {
      const fin = $(`[data-fin="${x.id}"]`, msgs); const m = $(`[data-mid="${tail.get(x.id)}"]`, msgs);
      if (x.state !== 'closed') { if (fin) fin.remove(); } else if (!fin && m) m.insertAdjacentHTML('afterend', String(html`<p class="sq-fin" data-fin="${x.id}">${ic('lock', 18, 2.2)}<span><b>${x.name} № ${x.no} закрыт${x.name === 'Вопрос' ? '' : x.name === 'Идея' ? 'а' : 'о'}</b>${WHY[x.why] || WHY.staff}</span></p>`));
    }
    const x = cur(); const ask = x && x.name === 'Вопрос' && x.state === 'answered';
    $('[data-sq]', box).innerHTML = String(ask ? html`<div class="sq-ask"><p><b>Помогло?</b><span>Вопрос закроется ${dateShort(x.closesAt).replace(' ', '\u00a0')}</span></p><button type="button" class="btn" data-yes="1">Да</button><button type="button" class="btn" data-yes="">Нет</button></div>`
      : x && x.state === 'waiting' ? html`<p class="sq-note">${ic('clock', 18, 2.2)}<span>Вопрос у нас. Ответим здесь и пришлём уведомление</span></p>` : '');
    $$('[data-yes]', box).forEach((b) => { b.onclick = () => rate(x.id, !!b.dataset.yes); });
    $('#chat-body', box).placeholder = x ? 'Сообщение…' : last ? 'Новый вопрос…' : 'Напишите, что случилось';
    if (end && last) msgs.scrollTop = msgs.scrollHeight;
  };
  const rate = async (id, yes) => {
    $$('[data-yes]', box).forEach((b) => { b.disabled = true; });
    try { const r = await api('POST', `/api/support/${id}/helped`, { yes }); qs.set(id, r.question); await stop.poll(); if (!yes) { const ta = $('#chat-body', box); ta.placeholder = 'Что осталось нерешённым?'; ta.focus(); } } catch (e) { was = ''; paint(); toast(e.message, true); }
  };
  const send = async (msg) => {
    const r = await api('POST', '/api/support/messages', { ...msg, ...(about ? { about } : {}) });
    qs.set(r.question.id, r.question); if (about) attach(null); tip([]); setTimeout(paint, 0);
    return r.message;
  };
  const stop = mountChat(box, {
    head: html`${supportAva(44)}<div class="sq-hd"><div class="support-name">${supportName()}</div><span class="muted">Отвечают люди, а не боты</span></div>`,
    tools: html`<div data-sq></div><div data-tip></div><div data-about></div>`, files: 'docs', receipts: true, empty: hello(), placeholder: 'Напишите, что случилось',
    load: async (after) => know(await api('GET', `/api/support?after=${after}`)), divide, onData: paint, send, onActivity
  });
  box.classList.add('sq-box');
  $('[data-msgs]', box).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Номер скопирован'); } catch { toast(b.dataset.copy); }
  });
  // Приложенное ждёт над полем, пока не отправили.
  const attach = (a) => { if (!a) about = ''; $('[data-about]', box).innerHTML = String(aboutCard(a, '', html`<button type="button" class="icon-btn" data-off aria-label="Убрать">${ic('close', 17, 2.4)}</button>`)); const x = $('[data-off]', box); if (x) x.onclick = () => attach(null); };
  if (about) api('GET', `/api/support/hint?about=${encodeURIComponent(about)}`).then((r) => attach(r.about)).catch(() => attach(null));
  // Новый вопрос: пока человек пишет, показываем готовый ответ. Похоже на обман — сразу предупреждаем.
  const tip = (faq, topic) => { $('[data-tip]', box).innerHTML = String(topic === 'fraud' ? html`<p class="sq-warn">${ic('shield', 20, 2)}<span>Не переводите деньги и не называйте коды из СМС</span></p>` : faq.length ? faqOf(faq.slice(0, 1)) : ''); };
  let timer = null; let n = 0;
  $('#chat-body', box).addEventListener('input', (e) => {
    const v = e.target.value.trim(); const k = ++n; clearTimeout(timer); box.classList.toggle('sq-writing', !!v);
    if (v.length < 4 || cur()) { tip([]); return; }
    timer = setTimeout(() => api('GET', `/api/support/hint?q=${encodeURIComponent(v.slice(0, 300))}`).then((r) => { if (k === n) tip(r.faq, r.topic); }).catch(() => {}), 350);
  });
  return () => { clearTimeout(timer); stop(); };
}
