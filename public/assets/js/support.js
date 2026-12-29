// Поддержка у человека (29.12, владелец: «как у других компаний», потом «упростить»). Пишет сразу: тему сервер узнаёт по словам, готовый
// ответ подсказываем по ходу (lib/support-topics.js). Один открытый вопрос открывается сам, список — только когда вопросов несколько.
// Адреса: /messages/support, ?t=12 — вопрос, ?all=1 — список, ?new=1 — новый (&about=l12 — к объявлению, u5 — к продавцу, p… — к платежу; &prev=12 — продолжение).
import { $, $$, S, api, dateShort, hm, html, shortWhen } from './core.js';
import { ic } from './icons.js';
import { toast } from './ui.js';
import { attachButton, bindAttach } from './chat-attach.js';
import { mountChat, supportAva, supportName } from './chat-view.js';
import { go } from './router.js';

const HOME = '/messages/support';
// «Ждёт ответа» и «Разбираемся» человеку — одно: отвечаем мы.
const STATE = { waiting: ['Отвечаем', 'wait'], work: ['Отвечаем', 'wait'], answered: ['Есть ответ', 'ok'], closed: ['Закрыт', 'off'] };
const dayOf = (ts) => new Date(ts).toDateString();
const till = (ts) => `${dayOf(ts) === dayOf(Date.now()) ? 'сегодня' : dayOf(ts) === dayOf(Date.now() + 86400000) ? 'завтра' : dateShort(ts)} в ${hm(ts)}`;
const chip = (state) => html`<span class="sq-st ${STATE[state][1]}">${STATE[state][0]}</span>`;
const page = (back, body, cls = '') => String(html`<div class="chat-head"><div class="chat-row"><a href="${back}" class="pc-back chat-back ${cls}" aria-label="Назад">${ic('left', 20, 2.2)}</a>${supportAva(44)}<div class="sq-hd"><div class="support-name">${supportName()}</div><small>Отвечают люди, а не боты</small></div></div></div>
  <div class="sq">${body}</div>`);
/** К чему приложен вопрос: объявление, продавец или платёж. Та же карточка — у модератора (admin-support.js). */
export const aboutCard = (a, url = a && a.url, end = ic('right', 18, 2.2)) => {
  if (!a) return '';
  const body = html`<span class="sq-ph ${a.kind}">${a.photo ? html`<img src="${a.photo}" alt="">` : ic({ listing: 'tag', user: 'user', pay: 'card' }[a.kind], 20, 2)}</span><span class="sq-ab"><b>${a.title}</b><small>${a.sub}</small></span>`;
  return url ? html`<a class="ch-item sq-about" href="${url}">${body}${end}</a>` : html`<div class="ch-item sq-about">${body}${end}</div>`;
};

/** Раздел в правой части «Сообщений» (на телефоне — весь экран). onActivity — обновить счётчики и строку поддержки. */
export function mountSupport(box, onActivity) {
  const q = new URLSearchParams(location.search);
  box.classList.add('sq-box');
  let gone = false; let stop = () => {};
  const show = (d) => {
    const open = d.items.filter((x) => x.state !== 'closed');
    if (!d.items.length) return compose(box, { onActivity, first: true });
    if (open.length === 1 && !q.has('all')) { history.replaceState({}, '', `${HOME}?t=${open[0].id}`); return question(box, open[0].id, onActivity); }
    return list(box, d);
  };
  if (q.get('t')) stop = question(box, Number(q.get('t')), onActivity);
  else if (q.has('new')) stop = compose(box, { onActivity, about: q.get('about') || '', prev: Number(q.get('prev')) || 0 });
  else api('GET', '/api/support/questions').then((d) => { if (!gone) stop = show(d); }).catch((e) => toast(e.message, true));
  return () => { gone = true; stop(); };
}

// ---------- мои вопросы ----------
const row = (x) => html`<a class="sq-row ${x.unread ? 'unread' : ''}" href="${HOME}?t=${x.id}">
    <span class="sq-r1"><b>${x.text || 'Вопрос'}</b>${x.unread ? html`<b class="badge">${x.unread}</b>` : ''}</span>
    <span class="sq-r3">${chip(x.state)}<span>${x.state === 'closed' ? dateShort(x.closedAt) : x.closesAt ? `закроется ${till(x.closesAt)}` : shortWhen(x.at)}</span></span></a>`;
function list(box, d0) {
  let was = '';
  const paint = (d) => {
    const now = JSON.stringify(d);
    if (now === was) return;
    was = now;
    const open = d.items.filter((x) => x.state !== 'closed'); const closed = d.items.filter((x) => x.state === 'closed');
    box.innerHTML = page('/messages', html`
      ${d.open >= d.max ? html`<p class="sq-full">${ic('info', 18, 2)}<span>Открыто ${d.max} вопроса, это предел. Допишите в одном из них или закройте решённый.</span></p>` : html`<a class="btn btn-accent btn-lg btn-block" href="${HOME}?new=1">${ic('plus', 19, 2.4)}Задать вопрос</a>`}
      ${open.length ? html`<h2>Открытые</h2><div class="sq-list">${open.map(row)}</div>` : ''}
      ${closed.length ? html`<h2>Закрытые</h2><div class="sq-list is-off">${closed.map(row)}</div>` : ''}`, 'only-m');
  };
  paint(d0);
  const iv = setInterval(() => { if (!document.hidden) api('GET', '/api/support/questions').then(paint).catch(() => {}); }, 10000);
  return () => clearInterval(iv);
}

// ---------- новый вопрос: одно поле ----------
const answers = (faq, title) => (faq.length ? html`<h2>${title}</h2><div class="help-faq">${faq.map(([a, b]) => html`<details><summary>${a}${ic('down', 18, 2.2)}</summary><p>${b}</p></details>`)}</div>` : '');
function compose(box, { onActivity, about = '', prev = 0, first = false }) {
  box.innerHTML = page(first ? '/messages' : HOME, html`<h2 class="sq-big">${prev ? 'Что осталось нерешённым?' : 'Что случилось?'}</h2>
    ${prev ? html`<p class="sq-sub">Прошлую переписку модератор увидит.</p>` : ''}
    <div data-about></div>
    <form class="sq-form" data-form><label class="sr" for="chat-body">Ваш вопрос</label><textarea id="chat-body" rows="4" maxlength="2000" placeholder="Напишите своими словами"></textarea>
      <div class="sq-files" data-files></div>
      <div class="sq-send">${attachButton('docs')}<button class="btn btn-accent btn-lg" type="submit" disabled>Отправить</button></div></form>
    <div data-tip></div>`, first ? 'only-m' : '');
  const ta = $('#chat-body', box); const send = $('.sq-send .btn-accent', box); const tip = $('[data-tip]', box);
  let card = about; let files = []; let timer = null; let asked = 0;
  const ready = () => { send.disabled = !ta.value.trim() && !files.length; };
  const paintTip = (r) => { tip.innerHTML = String(html`${r.topic === 'fraud' ? html`<p class="lb-safe">${ic('shield', 18, 2)}<span>Не переводите деньги и не называйте коды из СМС. Приложите снимок переписки.</span></p>` : ''}${answers(r.faq, r.title || 'Возможно, ответ уже есть')}`); };
  const common = () => paintTip(prev || about ? { faq: [] } : { faq: (S.config.supportFaq || []).slice(0, 4), title: 'Частые вопросы' });
  const paintAbout = (a) => { $('[data-about]', box).innerHTML = String(aboutCard(a, '', html`<button type="button" class="icon-btn sq-x" aria-label="Убрать">${ic('close', 17, 2.4)}</button>`)); const x = $('.sq-x', box); if (x) x.onclick = () => { card = ''; paintAbout(null); }; };
  const paintFiles = () => {
    $('[data-files]', box).innerHTML = String(html`${files.map((f, i) => html`<span class="sq-file">${f.photo ? html`<img src="/uploads/${f.photo}" alt="Фото">` : html`${ic('doc', 18, 2)}Файл`}<button type="button" data-off="${i}" aria-label="Убрать">${ic('close', 13, 2.8)}</button></span>`)}`);
    $$('[data-off]', box).forEach((b) => { b.onclick = () => { files.splice(Number(b.dataset.off), 1); paintFiles(); ready(); }; });
  };
  ta.oninput = () => {
    ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 260)}px`; ready();
    clearTimeout(timer); const n = ++asked; const v = ta.value.trim();
    if (v.length < 4) { common(); return; }
    timer = setTimeout(() => api('GET', `/api/support/hint?q=${encodeURIComponent(v.slice(0, 300))}`).then((r) => { if (n === asked) paintTip(r); }).catch(() => {}), 350);
  };
  // Фото и файлы ждут кнопки «Отправить»: вопрос без слов не уйдёт случайно.
  bindAttach(box, { ta, deliver: async ({ body, photo, file }) => { ta.value = body || ''; files.push(photo ? { photo } : { file }); paintFiles(); ready(); } });
  $('[data-form]', box).onsubmit = async (e) => {
    e.preventDefault();
    send.disabled = true;
    try {
      const [head = {}, ...rest] = files;
      const r = await api('POST', '/api/support/messages', { body: ta.value.trim(), ...head, new: true, ...(card ? { about: card } : {}), ...(prev ? { prev } : {}) });
      for (const f of rest) await api('POST', '/api/support/messages', { ...f, t: r.t });
      onActivity(); go(`${HOME}?t=${r.t}`, true);
    } catch (ex) { toast(ex.message, true); ready(); }
  };
  common();
  if (about) api('GET', `/api/support/hint?about=${encodeURIComponent(about)}`).then((r) => { if (r.about) paintAbout(r.about); else card = ''; }).catch(() => {});
  ta.focus({ preventScroll: true });
  return () => clearTimeout(timer);
}

// ---------- один вопрос ----------
const WHY = { quiet: ['Вопрос закрылся сам', 'Мы ответили, но 3 дня не было сообщений.'], user: ['Вопрос закрыт', 'Рады, что помогли.'], staff: ['Вопрос закрыт', 'Поддержка отметила его решённым.'] };
const bar = (x) => {
  if (x.state === 'answered') return html`<div class="sq-ask"><span><b>Помогло?</b><small>Закроется сам ${till(x.closesAt)}</small></span><button type="button" class="btn btn-tint" data-yes>Да</button><button type="button" class="btn btn-soft" data-no>Нет</button></div>`;
  if (x.state !== 'closed') return html`<p class="sq-note">${ic('clock', 16, 2.1)}Ответим здесь и пришлём уведомление. Сам вопрос не закроется.</p>`;
  const [t, sub] = WHY[x.why] || WHY.staff;
  const rate = x.topicKey && x.why !== 'user' ? html`<div class="sq-rate">${x.helped === null ? html`<span>Мы помогли?</span><button type="button" class="btn btn-soft" data-help="1">Да</button><button type="button" class="btn btn-soft" data-help="">Нет</button>`
    : html`<span class="sq-thx">${x.helped ? html`${ic('check', 17, 2.6)}Спасибо за оценку` : 'Жаль. Напишите, что осталось'}</span>`}</div>` : '';
  return html`<div class="sq-end"><b>${t}</b><p>${sub}</p>${rate}<a class="btn btn-accent btn-lg btn-block" href="${HOME}?new=1${x.helped === false ? `&prev=${x.id}` : ''}">${ic('chat', 19, 2)}${x.helped === false ? 'Написать ещё раз' : 'Задать новый вопрос'}</a></div>`;
};
function question(box, t, onActivity) {
  let was = '';
  const act = async (path, body) => { try { paint((await api('POST', `/api/support/${t}/${path}`, body)).question); } catch (e) { toast(e.message, true); } };
  const say = async (msg) => { const m = (await api('POST', '/api/support/messages', { ...msg, t })).message; setTimeout(() => stop.poll().catch(() => {}), 0); return m; };
  const paint = (x) => {
    const now = JSON.stringify(x);
    if (!x || now === was) return;
    const msgs = $('[data-msgs]', box); const end = !was || msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 80;
    was = now;
    box.classList.toggle('is-closed', x.state === 'closed');
    $('[data-sq-s]', box).innerHTML = String(chip(x.state));
    $('[data-sq-a]', box).innerHTML = String(aboutCard(x.about));
    if (x.others !== undefined) { const b = $('.chat-back', box); b.href = x.others ? `${HOME}?all=1` : '/messages'; b.classList.toggle('only-m', !x.others); }
    $('[data-sq]', box).innerHTML = String(bar(x));
    if (end) msgs.scrollTop = msgs.scrollHeight;
    const on = (q, fn) => { const b = $(q, box); if (b) b.onclick = fn; };
    on('[data-yes]', () => act('close'));
    // «Нет» — обычное сообщение: вопрос снова у модератора, а человек дописывает, что осталось.
    on('[data-no]', async (e) => { e.target.disabled = true; try { await say({ body: 'Не помогло' }); const ta = $('#chat-body', box); ta.placeholder = 'Что осталось нерешённым?'; ta.focus(); } catch (ex) { toast(ex.message, true); } });
    $$('[data-help]', box).forEach((b) => { b.onclick = () => act('helped', { yes: !!b.dataset.help }); });
  };
  const stop = mountChat(box, {
    head: html`${supportAva(44)}<div class="sq-hd"><div class="support-name">${supportName()}</div><small data-sq-s></small></div><a class="icon-btn" href="${HOME}?new=1" aria-label="Новый вопрос" title="Новый вопрос">${ic('plus', 20, 2.2)}</a>`,
    top: html`<div data-sq-a></div>`, tools: html`<div data-sq></div>`,
    back: '/messages', files: 'docs', placeholder: 'Сообщение…', receipts: true,
    load: (after) => api('GET', `/api/support?t=${t}&after=${after}`), onData: (r) => paint(r.question), send: say, onActivity
  });
  $('.chat-back', box).classList.remove('hidden'); // на компьютере общий чат прячет стрелку, а здесь она ведёт к списку вопросов
  return stop;
}
