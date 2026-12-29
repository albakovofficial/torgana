// Поддержка у человека (29.12, владелец: «как у других компаний», «упростить», «измени дизайн с нуля»). Вопрос — талон с номером: корешок
// в цвете состояния, у закрытого — оторван. Пишет сразу: тему сервер узнаёт по словам, готовый ответ подсказываем по ходу
// (lib/support-topics.js). Один открытый вопрос открывается сам.
// Адреса: /messages/support, ?t=12 — вопрос, ?all=1 — поле и мои талоны, ?new=1 — то же, но с приложенным (&about=l12 — объявление, u5 — продавец, p… — платёж; &prev=12 — продолжение).
import { $, $$, S, api, dateShort, hm, html, raw, shortWhen } from './core.js';
import { ic } from './icons.js';
import { toast } from './ui.js';
import { attachButton, bindAttach } from './chat-attach.js';
import { mountChat } from './chat-view.js';
import { buddy, face } from './support-art.js';
import { go } from './router.js';

const HOME = '/messages/support';
// «Ждёт ответа» и «Разбираемся» человеку — одно: отвечаем мы.
const STATE = { waiting: 'Отвечаем', work: 'Отвечаем', answered: 'Есть ответ', closed: 'Закрыт' };
const kind = (state) => ({ waiting: 'wait', work: 'wait', answered: 'ok', closed: 'off' }[state]);
const dayOf = (ts) => new Date(ts).toDateString();
const day = (ts) => (dayOf(ts) === dayOf(Date.now()) ? 'сегодня' : dayOf(ts) === dayOf(Date.now() + 86400000) ? 'завтра' : dateShort(ts));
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
  if (q.get('t')) return question(box, Number(q.get('t')), onActivity);
  let gone = false; let stop = () => {};
  api('GET', '/api/support/questions').then((d) => {
    if (gone) return;
    const open = d.items.filter((x) => x.state !== 'closed');
    if (open.length === 1 && !q.has('all') && !q.has('new')) { history.replaceState({}, '', `${HOME}?t=${open[0].id}`); stop = question(box, open[0].id, onActivity); return; }
    stop = home(box, d, { onActivity, about: q.get('about') || '', prev: d.items.find((x) => x.id === Number(q.get('prev'))) });
  }).catch((e) => toast(e.message, true));
  return () => { gone = true; stop(); };
}

// ---------- поле «Что случилось?» и мои талоны ----------
const ticket = (x) => html`<a class="sqt ${kind(x.state)} ${x.unread ? 'unread' : ''}" href="${HOME}?t=${x.id}" aria-label="Вопрос № ${x.no}, ${STATE[x.state]}: ${x.text}">
    <span class="sqt-stub"><small>№</small><b>${x.no}</b></span>
    <span class="sqt-body"><b>${x.text || 'Вопрос'}</b><span class="sqt-st"><i>${STATE[x.state]}</i>${x.state === 'closed' ? dateShort(x.closedAt) : x.closesAt ? `закроется ${day(x.closesAt)}` : shortWhen(x.at)}</span></span>
    ${x.unread ? html`<span class="sqt-new" title="Новый ответ"></span>` : ''}</a>`;
const answers = (faq, title) => (faq.length ? html`<h2>${title}</h2><div class="sq-faq">${faq.map(([a, b]) => html`<details><summary>${a}${ic('down', 18, 2.4)}</summary><p>${b}</p></details>`)}</div>` : '');

function home(box, d0, { onActivity, about = '', prev = null }) {
  const name = String(S.user.name || '').split(' ')[0];
  box.innerHTML = String(html`<div class="sq">
    <section class="sq-hero"><a href="/messages" class="sq-back only-m" aria-label="Назад">${ic('left', 20, 2.4)}</a>
      <div class="sq-say"><h1>${prev ? `Что осталось по вопросу № ${prev.no}?` : name && name.length < 14 ? `${name}, что случилось?` : 'Что случилось?'}</h1><p>${prev ? 'Прошлую переписку модератор увидит' : 'Отвечают люди, а не боты'}</p></div>
      <div class="sq-pad">${buddy()}<form class="sq-form" data-form><div data-about></div><label class="sr" for="chat-body">Ваш вопрос</label><textarea id="chat-body" rows="3" maxlength="2000" placeholder="Напишите своими словами"></textarea>
        <div class="sq-files" data-files></div>
        <div class="sq-send">${attachButton('docs')}<button class="btn btn-accent btn-lg" type="submit" disabled>Отправить</button></div></form></div></section>
    <div class="sq-body"><div data-tip></div><div data-list></div><div data-faq>${prev || about ? '' : answers((S.config.supportFaq || []).slice(0, 5), 'Частые вопросы')}</div></div></div>`);
  const ta = $('#chat-body', box); const send = $('.sq-send .btn-accent', box); const tip = $('[data-tip]', box); const hero = $('.sq-hero', box);
  let card = about; let files = []; let timer = null; let asked = 0; let was = '';
  const list = (d) => {
    const now = JSON.stringify(d); if (now === was) return; was = now;
    const open = d.items.filter((x) => x.state !== 'closed'); const closed = d.items.filter((x) => x.state === 'closed');
    $('[data-list]', box).innerHTML = String(html`${open.length ? html`<h2>Ваши вопросы</h2><div class="sq-list">${open.map(ticket)}</div>` : ''}${closed.length ? html`<h2>Закрытые</h2><div class="sq-list">${closed.map(ticket)}</div>` : ''}`);
  };
  const ready = () => { send.disabled = !ta.value.trim() && !files.length; hero.classList.toggle('is-typing', !!ta.value.trim()); };
  const paintTip = (r) => { tip.innerHTML = String(html`${r.topic === 'fraud' ? html`<p class="sq-warn">${ic('shield', 20, 2)}<span>Не переводите деньги и не называйте коды из СМС. Приложите снимок переписки.</span></p>` : ''}${answers(r.faq, 'Возможно, ответ уже есть')}`); $('[data-faq]', box).hidden = !!(r.faq.length || r.topic === 'fraud'); };
  const paintAbout = (a) => { $('[data-about]', box).innerHTML = String(aboutCard(a, '', html`<button type="button" class="icon-btn sq-x" aria-label="Убрать">${ic('close', 17, 2.4)}</button>`)); const x = $('.sq-x', box); if (x) x.onclick = () => { card = ''; paintAbout(null); }; };
  const paintFiles = () => {
    $('[data-files]', box).innerHTML = String(html`${files.map((f, i) => html`<span class="sq-file">${f.photo ? html`<img src="/uploads/${f.photo}" alt="Фото">` : html`${ic('doc', 18, 2)}Файл`}<button type="button" data-off="${i}" aria-label="Убрать">${ic('close', 13, 2.8)}</button></span>`)}`);
    $$('[data-off]', box).forEach((b) => { b.onclick = () => { files.splice(Number(b.dataset.off), 1); paintFiles(); ready(); }; });
  };
  ta.oninput = () => {
    ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 260)}px`; ready();
    clearTimeout(timer); const n = ++asked; const v = ta.value.trim();
    if (v.length < 4) { paintTip({ faq: [] }); return; }
    timer = setTimeout(() => api('GET', `/api/support/hint?q=${encodeURIComponent(v.slice(0, 300))}`).then((r) => { if (n === asked) paintTip(r); }).catch(() => {}), 350);
  };
  // Фото и файлы ждут кнопки «Отправить»: вопрос без слов не уйдёт случайно.
  bindAttach(box, { ta, deliver: async ({ body, photo, file }) => { ta.value = body || ''; files.push(photo ? { photo } : { file }); paintFiles(); ready(); } });
  $('[data-form]', box).onsubmit = async (e) => {
    e.preventDefault();
    send.disabled = true;
    try {
      const [head = {}, ...rest] = files;
      const r = await api('POST', '/api/support/messages', { body: ta.value.trim(), ...head, new: true, ...(card ? { about: card } : {}), ...(prev ? { prev: prev.id } : {}) });
      for (const f of rest) await api('POST', '/api/support/messages', { ...f, t: r.t });
      onActivity(); go(`${HOME}?t=${r.t}`, true);
    } catch (ex) { toast(ex.message, true); ready(); }
  };
  list(d0);
  if (about) api('GET', `/api/support/hint?about=${encodeURIComponent(about)}`).then((r) => { if (r.about) paintAbout(r.about); else card = ''; }).catch(() => {});
  if (about || prev || !d0.items.length) ta.focus({ preventScroll: true });
  const iv = setInterval(() => { if (!document.hidden) api('GET', '/api/support/questions').then(list).catch(() => {}); }, 10000);
  return () => { clearTimeout(timer); clearInterval(iv); };
}

// ---------- один вопрос ----------
const WHY = { quiet: 'Мы ответили, но 3 дня не было сообщений. Вопрос закрылся сам.', user: 'Рады, что помогли!', staff: 'Поддержка отметила вопрос решённым.' };
const yesNo = (a, b) => html`<div class="sq-two"><button type="button" ${a}>${face(true)}Да</button><button type="button" class="no" ${b}>${face(false)}Нет</button></div>`;
const bar = (x) => {
  if (x.state === 'answered') return html`<div class="sq-ask"><p><b>Помогло?</b><span>Закроется сам ${day(x.closesAt)} в ${hm(x.closesAt)}</span></p>${yesNo(raw('data-yes'), raw('data-no'))}</div>`;
  if (x.state !== 'closed') return html`<p class="sq-note">Ответим здесь и пришлём уведомление.<br>Сам вопрос не закроется.</p>`;
  const ask = x.topicKey && x.why !== 'user' && x.helped === null;
  return html`<div class="sq-end"><div class="sqt off big"><span class="sqt-stub"><small>№</small><b>${x.no}</b></span><span class="sqt-body"><b>Закрыт ${dateShort(x.closedAt)}</b><span class="sqt-st">${WHY[x.why] || WHY.staff}</span></span></div>
    ${ask ? html`<p class="sq-q">Мы помогли?</p>${yesNo(raw('data-help="1"'), raw('data-help=""'))}` : x.why !== 'user' && x.helped !== null ? html`<p class="sq-q">${x.helped ? 'Спасибо, приятно слышать!' : 'Жаль. Напишите, что осталось'}</p>` : ''}
    <a class="btn ${ask ? 'btn-soft' : 'btn-accent'} btn-lg btn-block" href="${HOME}?new=1${x.helped === false ? `&prev=${x.id}` : ''}">${x.helped === false ? 'Написать ещё раз' : 'Задать новый вопрос'}</a></div>`;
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
    box.dataset.st = kind(x.state);
    $('[data-sq-n]', box).textContent = `№ ${x.no}`; $('[data-sq-s]', box).textContent = STATE[x.state];
    $('[data-sq-a]', box).innerHTML = String(aboutCard(x.about));
    if (x.others !== undefined) { const b = $('.chat-back', box); b.href = x.others ? `${HOME}?all=1` : '/messages'; b.classList.toggle('only-m', !x.others); }
    $('[data-sq]', box).innerHTML = String(bar(x));
    if (end) msgs.scrollTop = msgs.scrollHeight;
    const on = (q, fn) => { const b = $(q, box); if (b) b.onclick = fn; };
    on('[data-yes]', () => act('close'));
    // «Нет» — обычное сообщение: вопрос снова у модератора, а человек дописывает, что осталось.
    on('[data-no]', async (e) => { e.currentTarget.disabled = true; try { await say({ body: 'Не помогло' }); const ta = $('#chat-body', box); ta.placeholder = 'Что осталось нерешённым?'; ta.focus(); } catch (ex) { toast(ex.message, true); } });
    $$('[data-help]', box).forEach((b) => { b.onclick = () => act('helped', { yes: !!b.dataset.help }); });
  };
  const stop = mountChat(box, {
    head: html`<button type="button" class="sq-hd" data-copy title="Скопировать номер"><span>Вопрос <b data-sq-n></b></span><small data-sq-s></small></button><a class="icon-btn sq-plus" href="${HOME}?new=1" aria-label="Новый вопрос" title="Новый вопрос">${ic('plus', 20, 2.4)}</a>`,
    top: html`<div data-sq-a></div>`, tools: html`<div data-sq></div>`,
    back: '/messages', files: 'docs', placeholder: 'Сообщение…', receipts: true,
    load: (after) => api('GET', `/api/support?t=${t}&after=${after}`), onData: (r) => paint(r.question), send: say, onActivity
  });
  $('[data-copy]', box).onclick = async () => { const n = $('[data-sq-n]', box).textContent; try { await navigator.clipboard.writeText(n); toast('Номер скопирован'); } catch { toast(n); } };
  $('.chat-back', box).classList.remove('hidden'); // на компьютере общий чат прячет стрелку, а здесь она ведёт к списку вопросов
  return stop;
}
