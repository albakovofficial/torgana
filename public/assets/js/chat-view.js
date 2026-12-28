// Окно переписки — одно на весь сайт: диалоги по объявлениям, поддержка у пользователя и у модератора.
// Вынесено из messages.js (1.75.0); здесь же аватарка Торганы и галочки «отправлено / прочитано».
import { $, $$, S, api, hm, html, raw, shortWhen } from './core.js';
import { MARK, ic } from './icons.js';
import { verifiedSeal } from './badges.js';
import { toast } from './ui.js';
import { resizeImage } from './photos.js';
import { confirmLeave, linked, riskCard, supportMsg, sysLine } from './chat-safety.js';
// 1.47.2: аватарка Торганы — объёмный круг «небо → сирень» с бликом и знаком (та же, что на экране «Сделка состоялась»).
export const torganaAva = (size) => {
  // 1.68.0: белый круг со знаком «В слове» — как иконка приложения.
  return raw(`<svg width="${size}" height="${size}" viewBox="0 0 112 112" aria-hidden="true">
    <circle cx="56" cy="56" r="56" fill="#fff"/><circle cx="56" cy="56" r="55.5" fill="none" stroke="#101828" stroke-opacity=".08"/>
    <g transform="translate(30.45 26.3) scale(.7)">${MARK}</g></svg>`);
};
export const supportAva = (size = 52) => html`<span class="conv-img support-ava" style="width:${size}px;height:${size}px" aria-hidden="true">${torganaAva(size)}</span>`;

// Поддержка: имя с галочкой и приветствие — в чате поддержки и у гостя на экране с кодом (guest-support.js).
export const supportName = () => html`<span class="support-nm">Поддержка Торганы</span><span class="name-seal" title="Официальный аккаунт Торганы">${verifiedSeal(18)}</span>`;
export const supportWelcome = (topics, name = '') => html`<div class="msg in support-hello">
    <strong>Здравствуйте${name ? `, ${name}` : ''}!</strong> Это поддержка Торганы. Напишите вопрос — ответит человек, а не бот.
    Никогда не сообщайте пароль и коды из писем и СМС — мы их не спрашиваем.
    <span class="chat-quick">${topics.map((t) => html`<button type="button" class="chip" data-topic="${t}">${t}</button>`)}</span></div>`;

// 1.55.0: галочки у своих сообщений — ✓ отправлено, ✓✓ (синие) прочитано.
export const tickSvg = (read) => raw(read
  ? '<svg width="17" height="11" viewBox="0 0 17 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 6l3 3 6.5-7.5"/><path d="M7.2 8.4l.6.6 6.7-7.5"/></svg>'
  : '<svg width="12" height="11" viewBox="0 0 12 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 6l3 3 6.5-7.5"/></svg>');
export const tickMark = (read) => html`<i class="tk ${read ? 'rd' : ''}" data-tk role="img" aria-label="${read ? 'Прочитано' : 'Отправлено'}">${tickSvg(read)}</i>`;

// Один чат на весь сайт: диалоги по объявлениям, поддержка у пользователя и у модератора.
// load(after) → { messages }, send(body) → message; сообщения { id, mine, body, createdAt }.
// decorate(m) → { cls, body } — особый вид сообщения (предложение цены); onData(r) — после каждой загрузки;
// tools — над полем ввода (быстрые ответы); left — кнопка слева от поля (₽ — предложить цену).
// 1.54.0: reply — { other: имя собеседника } включает ответ на конкретное сообщение: кнопка у сообщения (мышь),
// свайп вправо или долгое нажатие (телефон); над полем — «Ответ …», в сообщении — цитата, нажатие ведёт к оригиналу.
// 1.75.0: safety — { onHelp() }: под последним предупреждением кнопка «Позвать поддержку».
// 1.76.0: ссылки в тексте (m.links) кликаются, перед переходом — предупреждение (confirmLeave).
// 1.55.0: как в мессенджерах — у своих сообщений ✓ (отправлено) и ✓✓ синим (прочитано, r.readUpTo), строка
// «… печатает» (r.typing) и отметка собеседнику, пока я набираю (typing — функция, шлёт не чаще раза в 3 секунды).
// 28.12: manage — { remove(m), restore(m) } — модератор в поддержке: у каждого сообщения корзина; удалённое остаётся у него
// с пометкой, у пользователя пропадает (r.gone — номера удалённых).
// 27.11: шапка — обложка, как у внутренних страниц: строка «‹ … » (head) и под ней top (карточка объявления).
// «печатает…» показывается в шапке на месте строки с оценкой (класс .is-typing у чата).
// 1.70.0: черновик первого сообщения — «Интересует: чёрный, M» со страницы объявления с вариантами.
// Кладут перед переходом в диалог, забирает поле ввода этого диалога (один раз).
export const chatDraft = {
  set(cid, text) { S.chatDraft = { cid: Number(cid), text }; },
  take(cid) { const d = S.chatDraft; S.chatDraft = null; return d && d.cid === Number(cid) ? d.text : ''; }
};

export function mountChat(box, { head, files = true, top = '', below = '', load, send, safety = null, empty, placeholder = 'Сообщение…', onActivity, back = '/messages', decorate, onData, tools = '', left = '', reply = null, typing = null, receipts = false, draft = '', manage = null }) {
  box.classList.toggle('can-manage', !!manage);
  box.innerHTML = String(html`
    <div class="chat-head">
      <div class="chat-row"><a href="${back}" class="pc-back chat-back" aria-label="Назад">${ic('left', 20, 2.2)}</a>${head}</div>
      ${top}
    </div>
    ${below}
    <div class="chat-msgs" data-msgs></div>
    ${tools}
    ${reply ? html`<div class="chat-reply hidden" data-reply-bar><span class="cr-ic">${ic('reply', 18, 2.2)}</span><div class="cr-tx"><b data-rb-who></b><span data-rb-text></span></div><button type="button" class="icon-btn cr-x" data-rb-x aria-label="Отменить ответ">${ic('close', 18, 2)}</button></div>` : ''}
    <form class="chat-form" data-send>
      ${left}
      ${files ? html`<label class="icon-btn chat-attach" title="Отправить фото"><input type="file" accept="image/jpeg,image/png,image/webp" data-photo hidden>${ic('camera', 20)}<span class="sr">Отправить фото</span></label>` : ''}
      <label class="sr" for="chat-body">Сообщение</label>
      <textarea id="chat-body" rows="1" maxlength="4000" placeholder="${placeholder}"></textarea>
      <button class="btn chat-send" type="submit" aria-label="Отправить">${ic('right', 20, 2.2)}<span class="chat-send-t">Отправить</span></button>
    </form>`);
  const msgs = $('[data-msgs]', box);
  const ta = $('#chat-body', box);
  const form = $('[data-send]', box);
  let lastId = 0;
  let lastDay = '';
  const known = new Map(); // id → сообщение (для цитаты в ответе)
  const qText = (q) => (q.body ? q.body : q.photo ? 'Фото' : q.video ? 'Видео' : q.file ? 'Файл' : q.kind === 'offer' ? 'Предложение цены' : 'Сообщение');
  // 1.57.0: видео и файл (присылают из приложения для iPhone), «изменено» у поправленного сообщения.
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`);
  const attachHtml = (m) => html`${m.video ? html`<video class="msg-video" src="${m.video}" controls playsinline preload="metadata"></video>` : ''}${m.file ? html`<a class="msg-file" href="${m.file.url}" target="_blank" rel="noopener" download="${m.file.name}">${ic('download', 20, 2)}<span><b>${m.file.name}</b><small>${kb(m.file.size)}</small></span></a>` : ''}`;
  // Время стоит сбоку от пузыря (app.css, .msg .t), места там мало — «изменено» сокращаем.
  const edMark = (m) => html`<span class="msg-ed ${m.editedAt ? '' : 'hidden'}" data-ed title="Изменено"><span aria-hidden="true">изм. · </span><span class="sr">изменено, </span></span>`; // не .ed — это форма объявления
  const quote = (q) => html`<button type="button" class="msg-q" data-goto="${q.id}"><b>${q.mine ? 'Вы' : reply.other}</b><span>${q.photo ? ic('camera', 13, 2) : ''}${qText(q)}</span></button>`;
  const rpBtn = () => (reply ? html`<button type="button" class="msg-rp" data-rp aria-label="Ответить">${ic('reply', 16, 2.2)}</button>` : '');
  const delBtn = () => html`<button type="button" class="msg-del" data-del aria-label="Удалить сообщение" title="Удалить">${ic('trash', 15, 2)}</button>`;
  // Удалено модератором: видно только модераторам. Прочитанное до удаления отмечаем — человек его видел.
  const goneBar = (m) => html`<span class="msg-gone">${ic('eyeOff', 14, 2)}<span>${m.removed.readAt ? 'Удалено, но пользователь успел прочитать' : 'Удалено, пользователь не видит'}</span><button type="button" data-back>Вернуть</button></span>`;
  const bubble = (m) => {
    const tm = html`<span class="t">${manage && !m.removed ? delBtn() : ''}${edMark(m)}${hm(m.createdAt)}${receipts && m.mine && !m.removed ? tickMark(m.read) : ''}</span>`;
    if (m.support) return String(supportMsg(m, supportAva(30), tm)); // на сообщение поддержки не отвечают
    const d2 = decorate ? decorate(m) : null;
    const q = reply && m.reply ? quote(m.reply) : '';
    const can = reply && m.kind !== 'offer' ? 'can-rp' : ''; // на карточку предложения не отвечают — у неё свои кнопки
    // 1.72.0: автоответ магазина и подпись сотрудника (её видит только магазин)
    const auto = m.auto ? html`<span class="msg-auto">${ic('bolt', 12, 2.4)}Автоответ</span><br>` : '';
    const by = m.by ? html`<span class="msg-by">${ic('users', 12, 2.2)}Ответ: ${m.by} · видно только магазину</span>` : '';
    return d2 ? String(html`<div class="msg ${m.mine ? 'out' : 'in'} ${d2.cls} ${can} ${m.editedAt ? 'msg-edited' : ''}" data-mid="${m.id}">${q}${d2.body}${tm}${can ? rpBtn() : ''}</div>`)
      : String(html`<div class="msg ${m.mine ? 'out' : 'in'} ${m.photo ? 'has-photo' : ''} ${q ? 'has-q' : ''} ${m.body ? '' : 'no-text'} ${m.editedAt ? 'msg-edited' : ''} ${can} ${m.removed ? 'is-gone' : ''}" data-mid="${m.id}">${q}${auto}${m.photo ? html`<a class="msg-photo" href="${m.photo}" target="_blank" rel="noopener" data-pv-src="${m.photo}" data-pv-group="chat"><img src="${m.photo}" alt="Фото" loading="lazy"></a>` : ''}${attachHtml(m)}<span data-mb>${linked(m.body, m.links)}</span>${m.removed ? goneBar(m) : ''}${tm}${can ? rpBtn() : ''}${by}</div>`);
  };
  const append = (list) => {
    if (!list.length) return;
    const e = $('[data-empty]', msgs); if (e) e.remove();
    const nearBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 120;
    // Кнопка «Позвать поддержку» — только под последним предупреждением.
    const actsAt = safety ? (list.findLast((m) => m.risk) || {}).id : null;
    if (actsAt) $$('.msg-risk-acts', msgs).forEach((x) => x.remove());
    let out = '';
    for (const m of list) {
      const d = new Date(m.createdAt).toDateString();
      if (d !== lastDay) { lastDay = d; out += String(html`<div class="chat-day">${shortWhen(m.createdAt)}</div>`); }
      lastId = Math.max(lastId, m.id);
      if (m.kind === 'sys') { out += String(sysLine(m)); continue; } // 1.75.0: строки поддержки и системы
      if (!m.support) known.set(m.id, { id: m.id, mine: m.mine, body: m.body, photo: !!m.photo, video: !!m.video, file: !!m.file, kind: m.kind || '' });
      out += bubble(m);
      if (m.risk) out += String(riskCard(m.risk, m.id === actsAt)); // 1.75.0: предупреждение считает сервер
    }
    msgs.insertAdjacentHTML('beforeend', out);
    if (nearBottom || list.some((m) => m.mine)) msgs.scrollTop = msgs.scrollHeight;
  };
  const repaint = (m) => { const el = $(`[data-mid="${m.id}"]`, msgs); if (el) el.outerHTML = bubble(m); };
  // Модератор удалил или вернул сообщение, пока чат открыт: у пользователя оно пропадает, у другого модератора меняется пометка.
  const applyGone = async (r) => {
    const gone = new Set(r.gone || []); const at = (el) => Number(el.dataset.mid);
    if (manage) {
      const diff = $$('.msg[data-mid]', msgs).filter((el) => gone.has(at(el)) !== el.classList.contains('is-gone')).map(at);
      if (diff.length) (await load(0)).messages.filter((m) => diff.includes(m.id)).forEach(repaint);
      return;
    }
    if (!gone.size) return;
    $$('.msg[data-mid]', msgs).filter((el) => gone.has(at(el))).forEach((el) => el.remove());
    $$('.chat-day', msgs).filter((el) => !el.nextElementSibling || el.nextElementSibling.matches('.chat-day')).forEach((el) => { if (!el.nextElementSibling) lastDay = ''; el.remove(); });
    if (!msgs.children.length && empty) msgs.innerHTML = String(html`<div data-empty>${empty}</div>`);
  };
  if (manage) msgs.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del], [data-back]'); if (!b) return;
    const id = Number(b.closest('[data-mid]').dataset.mid);
    try { const m = await (b.dataset.del === undefined ? manage.restore(id) : manage.remove(id)); if (m) repaint(m); } catch (ex) { toast(ex.message, true); }
  });
  // Прочитано: все мои сообщения до readUpTo — ✓✓. Печатает: класс у чата (шапка — «печатает…»).
  const live = (r) => {
    if (receipts && r.readUpTo) $$('.msg.out[data-mid] [data-tk]:not(.rd)', msgs).forEach((t) => { if (Number(t.closest('[data-mid]').dataset.mid) <= r.readUpTo) { t.classList.add('rd'); t.innerHTML = String(tickSvg(true)); t.setAttribute('aria-label', 'Прочитано'); } });
    if (typing && r.typing !== undefined) box.classList.toggle('is-typing', !!r.typing);
  };
  // Правки: сервер присылает изменённые после прошлого опроса (r.edited; время — r.now).
  let editsSince = 0;
  const applyEdits = (list) => (list || []).forEach((e) => {
    const el = $(`[data-mid="${e.id}"]`, msgs);
    const k = known.get(e.id); if (k) k.body = e.body;
    if (!el) return;
    const b = $('[data-mb]', el); if (b) b.innerHTML = String(html`${linked(e.body, e.links)}`);
    const ed = $('[data-ed]', el); if (ed) ed.classList.remove('hidden');
    el.classList.add('msg-edited'); el.classList.toggle('no-text', !e.body); // под «изм.» рядом с временем нужно больше места
  });
  const poll = async () => { const r = await load(lastId, editsSince); if (r.messages.length) { append(r.messages); if (onActivity) onActivity(); } applyEdits(r.edited); if (r.now) editsSince = r.now; await applyGone(r); live(r); if (onData) onData(r); return r; };
  let tpSent = 0;
  ta.oninput = () => {
    ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
    if (typing && ta.value.trim() && Date.now() - tpSent > 3000) { tpSent = Date.now(); typing().catch(() => {}); }
  };
  if (draft) { ta.value = draft; ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`; } // не отправляем сами — человек может поправить
  ta.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    if (e.key === 'Escape' && replyTo) { e.preventDefault(); setReply(null); }
  };
  // Ответ на сообщение: полоса над полем ввода, отмена — крестиком или Esc.
  let replyTo = null;
  const bar = $('[data-reply-bar]', box);
  const setReply = (id) => {
    const m = id ? known.get(Number(id)) : null;
    replyTo = m ? m.id : null;
    if (!bar) return;
    bar.classList.toggle('hidden', !m);
    if (!m) return;
    $('[data-rb-who]', bar).textContent = m.mine ? 'Ответ себе' : `Ответ ${reply.other}`;
    $('[data-rb-text]', bar).textContent = qText(m);
    ta.focus();
  };
  if (bar) $('[data-rb-x]', bar).onclick = () => setReply(null);
  msgs.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-ext]');
    if (a) { e.preventDefault(); confirmLeave(a.href); return; }
    if (safety && e.target.closest('[data-help]')) safety.onHelp();
  });
  if (reply) {
    msgs.addEventListener('click', (e) => {
      const rp = e.target.closest('[data-rp]');
      if (rp) { setReply(rp.closest('[data-mid]').dataset.mid); return; }
      const g = e.target.closest('[data-goto]');
      if (g) {
        const t = $(`[data-mid="${g.dataset.goto}"]`, msgs);
        if (!t) { toast('Это сообщение было давно — пролистайте переписку выше', true); return; }
        t.scrollIntoView({ behavior: 'smooth', block: 'center' });
        t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
      }
    });
    // Телефон: свайп вправо или долгое нажатие на сообщении — ответить.
    let sw = null;
    msgs.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      const el = e.target.closest('.msg.can-rp');
      if (!el || e.target.closest('a, button')) return;
      sw = { el, x: e.clientX, y: e.clientY, dx: 0, lp: setTimeout(() => { if (sw && Math.abs(sw.dx) < 8) { navigator.vibrate?.(10); setReply(el.dataset.mid); sw = null; } }, 480) };
    });
    msgs.addEventListener('pointermove', (e) => {
      if (!sw) return;
      const dx = e.clientX - sw.x; const dy = e.clientY - sw.y;
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { clearTimeout(sw.lp); sw.el.style.transform = ''; sw = null; return; }
      sw.dx = dx;
      if (Math.abs(dx) > 8) clearTimeout(sw.lp);
      if (dx > 0) { sw.el.style.transform = `translateX(${Math.min(dx, 72)}px)`; sw.el.classList.toggle('rp-ready', dx > 56); }
    });
    const end = () => {
      if (!sw) return;
      clearTimeout(sw.lp);
      const { el, dx } = sw; sw = null;
      el.style.transition = 'transform .18s ease'; el.style.transform = '';
      setTimeout(() => { el.style.transition = ''; el.classList.remove('rp-ready'); }, 200);
      if (dx > 56) { navigator.vibrate?.(10); setReply(el.dataset.mid); }
    };
    msgs.addEventListener('pointerup', end);
    msgs.addEventListener('pointercancel', end);
    msgs.addEventListener('contextmenu', (e) => { if (e.target.closest('.msg.can-rp') && matchMedia('(hover: none)').matches) e.preventDefault(); });
  }
  // send получает { body, photo, replyTo }: текст, фото (имя файла из /api/uploads) или и то и другое.
  const deliver = async (msg) => { append([await send(replyTo ? { ...msg, replyTo } : msg)]); setReply(null); if (onActivity) onActivity(); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = ta.value.trim();
    if (!body) return;
    ta.value = ''; ta.style.height = 'auto';
    try { await deliver({ body }); } catch (ex) { ta.value = body; toast(ex.message, true); }
  };
  // Фото: уменьшаем в браузере, загружаем и отправляем вместе с набранным текстом.
  const pick = $('[data-photo]', box);
  if (pick) pick.onchange = async () => {
    const file = pick.files[0];
    pick.value = '';
    if (!file) return;
    const attach = pick.parentElement;
    attach.classList.add('busy');
    try {
      const up = await api('POST', '/api/uploads', await resizeImage(file, 1600));
      const body = ta.value.trim();
      ta.value = ''; ta.style.height = 'auto';
      await deliver({ body, photo: up.file });
    } catch (ex) { toast(ex.message, true); } finally { attach.classList.remove('busy'); }
  };
  // Быстрые темы в приветствии: подставляют текст в поле.
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-topic]');
    if (!b) return;
    ta.value = b.dataset.topic;
    // Быстрый вопрос покупателя: текст — в поле (можно дописать и отправить), остальные вопросы убираем.
    const asks = b.closest('.chat-asks'); if (asks) asks.remove();
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.oninput();
  });
  // Пока переписка на экране — раз в 2,5 секунды (галочки и «печатает» почти сразу); свёрнута — раз в 10 секунд.
  let ticks = 0;
  const timer = setInterval(() => { ticks += 1; if (!document.hidden || ticks % 4 === 0) poll().catch(() => {}); }, 2500);
  const onVis = () => { if (!document.hidden) poll().catch(() => {}); };
  document.addEventListener('visibilitychange', onVis);
  (async () => {
    const r = await load(0);
    if (!r.messages.length && empty) msgs.innerHTML = String(html`<div data-empty>${empty}</div>`);
    append(r.messages);
    live(r);
    if (onData) onData(r);
    msgs.scrollTop = msgs.scrollHeight;
    if (onActivity) onActivity();
  })().catch((e) => toast(e.message, true));
  if (window.matchMedia('(min-width: 901px)').matches) $('.chat-back', box).classList.add('hidden');
  ta.focus();
  const stop = () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  stop.poll = poll;
  stop.fill = (text) => { ta.value = text; ta.focus(); ta.oninput(); };
  return stop;
}
