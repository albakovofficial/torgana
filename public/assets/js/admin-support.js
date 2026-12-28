// Модерация → Поддержка (1.81.0, холст «Торгана — поддержка в модерации»).
// Телефон: список → переписка → «Кто пишет» шторкой. Компьютер: три колонки — список, переписка, карточка.
import { $, $$, NF, api, ava, esc, html, plural, shortWhen, when } from './core.js';
import { ic } from './icons.js';
import { confirmModal, openModal, toast } from './ui.js';
import { mountChat, supportAva, tickMark } from './chat-view.js';
import { avaSeen, seenFull, seenLine } from './presence.js';
import { go, setCleanup } from './router.js';
import { bindModActions, statusLabel } from './admin.js';

const FILTERS = [['waiting', 'Ждут ответа'], ['all', 'Все'], ['closed', 'Закрытые']];
// Быстрые ответы: подставляются в поле, модератор может поправить перед отправкой.
const QUICK = [
  ['Здравствуйте! Разбираемся', (n) => `Здравствуйте${n ? `, ${n}` : ''}! Разбираемся, скоро ответим.`],
  ['Пришлите скриншот', () => 'Пришлите, пожалуйста, скриншот — так разберёмся быстрее.'],
  ['Готово', () => 'Готово! Если что-то ещё — пишите.']
];
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const since = (t) => { const d = new Date(t); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const dur = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? `${m} мин` : m < 1440 ? `${Math.round(m / 60)} ч` : `${Math.round(m / 1440)} дн`; };
const ago = (t) => dur(Date.now() - t);
const left = (t) => dur(t - Date.now());
const late = (t) => Date.now() - t >= 3600 * 1000;
const ads = (n) => `${NF.format(n)} ${plural(n, 'объявление', 'объявления', 'объявлений')}`;
const fmtPhone = (p) => { const d = String(p).replace(/\D/g, ''); return d.length === 11 ? `+7 ${d.slice(1, 4)} ••• •• ${d.slice(9)}` : p; };

const listingsText = (l) => {
  const parts = [['активных', l.active], ['на проверке', l.pending], ['на исправлении', l.rejected], ['отклонено', l.declined || 0], ['других', l.other]].filter(([, n]) => n).map(([k, n]) => `${k} ${n}`);
  return !l.total ? 'нет' : parts.length === 1 ? ads(l.total) + (l.active === l.total ? ', все активные' : ` · ${parts[0]}`) : `${l.total}: ${parts.join(' · ')}`;
};
const stateText = (x) => (x.waiting ? `ждёт ответа ${ago(x.waitSince)}` : x.closed ? 'закрыто' : 'отвечено');
const chip = (x) => (x.waiting ? html`<span class="sp-wait ${late(x.waitSince) ? 'late' : ''}">ждёт ${ago(x.waitSince)}</span>`
  : html`<span class="sp-wait ${x.closed ? '' : 'ok'}">${x.closed ? 'закрыто' : 'отвечено'}</span>`);
const meta = (x) => (x.guest ? `${x.waiting ? '' : `${shortWhen(x.updatedAt)} · `}ещё без аккаунта` : x.waiting ? [x.rating, x.biz, ads(x.listings)].filter(Boolean).join(' · ')
  : x.closed ? `закрыто · ${shortWhen(x.updatedAt)}` : `${shortWhen(x.updatedAt)} · закроется само через ${left(x.closesAt)}`);

export async function renderSupportAdmin(box, q) {
  const f = FILTERS.some(([k]) => k === q.get('f')) ? q.get('f') : 'waiting';
  const s = q.get('q') || '';
  const tid = Number(q.get('t')) || 0;
  const url = (o) => { const p = new URLSearchParams({ status: 'support', f, ...(s ? { q: s } : {}), ...o }); for (const [k, v] of [...p]) if (!v) p.delete(k); return `/admin?${p}`; };
  const get = () => api('GET', `/api/admin/support?f=${f}&q=${encodeURIComponent(s)}`);
  let d = await get();
  box.classList.add('sp-box');

  const summary = () => (d.counts.waiting ? `${d.counts.waiting} ${plural(d.counts.waiting, 'ждёт', 'ждут', 'ждут')} ответа · самое старое — ${ago(d.oldest)}` : 'Все ответы даны');
  const row = (x) => html`<a href="${url({ t: x.id })}" class="sp-row ${x.id === tid ? 'on' : ''}" data-tid="${x.id}">
      ${avaSeen(x.user, x.seen)}
      <span class="sp-rb">
        <span class="sp-r1"><b>${x.user.name}</b>${x.pro ? html`<span class="pro-mark">Магазин Про</span>` : ''}<span class="sp-gap"></span>${chip(x)}</span>
        <span class="sp-tx">${x.lastStaff ? html`${tickMark(x.lastRead)} Вы: ` : ''}${x.lastBody || '—'}</span>
        <span class="sp-meta"><span>${meta(x)}</span>${x.unread ? html`<b class="badge">${x.unread}</b>` : ''}</span>
      </span></a>`;
  const empty = () => html`<div class="sp-empty">${s ? 'Ничего не нашлось.' : f === 'waiting' ? 'Все ответы даны — никто не ждёт.' : f === 'closed' ? 'Закрытых обращений нет.' : 'Обращений пока нет. Пользователи пишут в закреплённый диалог «Поддержка Торганы».'}</div>`;
  const seg = () => html`${FILTERS.map(([k, t]) => html`<a href="${url({ f: k, t: '' })}" class="${k === f ? 'on' : ''}">${t}${k === 'waiting' && d.counts.waiting ? html` <b class="sp-n">${d.counts.waiting}</b>` : ''}</a>`)}`;

  box.innerHTML = String(html`<p class="sp-sum" data-sum>${summary()}</p>
    <div class="sp ${tid ? 'has-chat' : ''}">
      <aside class="sp-list">
        <div class="sp-top">
          <form class="sp-search" role="search" data-search>${ic('search', 18, 2.2)}<label class="sr" for="sp-q">Поиск</label><input id="sp-q" name="q" type="search" value="${s}" placeholder="Имя, почта или текст" autocomplete="off"></form>
          <nav class="seg sp-seg" data-seg>${seg()}</nav>
        </div>
        <div class="sp-rows" data-rows>${d.items.length ? d.items.map(row) : empty()}</div>
      </aside>
      <section class="chat sp-chat" id="support-chat">${tid ? html`<div class="loader" style="flex:1"></div>` : html`<div class="chat-empty"><div>${supportAva(56)}<p>Выберите обращение слева.</p></div></div>`}</section>
      <aside class="sp-side" data-side></aside>
    </div>`);
  $('[data-search]', box).onsubmit = (e) => { e.preventDefault(); go(url({ q: $('#sp-q', box).value.trim(), t: '' }), true); };
  const redraw = async () => {
    try { d = await get(); } catch { return; }
    $('[data-sum]', box).textContent = summary();
    $('[data-seg]', box).innerHTML = String(seg());
    $('[data-rows]', box).innerHTML = String(html`${d.items.length ? d.items.map(row) : empty()}`);
  };
  const iv = setInterval(redraw, 30000);
  if (!tid) { setCleanup(() => clearInterval(iv)); return; }

  let first;
  try { first = await api('GET', `/api/admin/support/${tid}`); } catch (e) { $('#support-chat').innerHTML = String(html`<div class="chat-empty"><p>${e.message}</p></div>`); setCleanup(() => clearInterval(iv)); return; }
  const u = first.user;
  let th = first.thread;
  const firstName = (u.name || '').split(' ')[0];
  const head = () => html`<button type="button" class="sp-who" data-who aria-label="Кто пишет">${avaSeen(u, th.seen)}<span class="sp-wt"><b>${u.name}</b><span>${seenLine(th.seen)} · ${stateText(th)}</span></span></button>
    <button type="button" class="icon-btn sp-info" data-who aria-label="Кто пишет">${ic('info', 20, 2)}</button>
    <button type="button" class="btn btn-sm ${th.closed ? 'btn-line' : 'sp-done'}" data-done>${th.closed ? 'Открыть снова' : html`${ic('check', 16, 2.6)}Решено`}</button>`;
  // Последнее слово за поддержкой: прочитал ли его человек.
  const readLine = () => (!th.reply ? '' : html`${tickMark(!!th.reply.readAt)}${th.reply.readAt ? `Прочитано ${when(th.reply.readAt)}` : 'Ещё не прочитано'}`);
  let headWas = '';
  const paint = () => { const now = String(head()); if (now !== headWas) { headWas = now; bindHead(); } const p = $('[data-read]', box); if (p) p.innerHTML = String(html`${readLine()}`); const s2 = $('[data-seen]', box); if (s2) s2.textContent = seenFull(th.seen); };
  const mark = async (id, act) => { const m = (await api('POST', `/api/admin/support/${tid}/messages/${id}/${act}`)).message; redraw(); return m; };
  const stop = mountChat($('#support-chat'), {
    back: url({ t: '' }),
    head: html`<div class="sp-head" data-head>${head()}</div>`,
    tools: html`<p class="sp-read" data-read>${readLine()}</p><div class="chat-quick sp-quick">${QUICK.map(([t], i) => html`<button type="button" class="chip" data-quick="${i}">${t}</button>`)}</div>`,
    load: async (after) => { const r = await api('GET', `/api/admin/support/${tid}?after=${after}`); th = r.thread; return r; },
    onData: () => paint(),
    send: async (msg) => { const m = (await api('POST', `/api/admin/support/${tid}/messages`, msg)).message; th = { ...th, waiting: false, closed: false, waitSince: null, reply: { at: m.createdAt, readAt: null } }; paint(); redraw(); return m; },
    receipts: true,
    manage: {
      remove: async (id) => (await confirmModal('Удалить сообщение?', 'У пользователя оно пропадёт из чата. У модераторов останется с пометкой, вернуть можно в любой момент.', 'Удалить', true) ? mark(id, 'remove') : null),
      restore: (id) => mark(id, 'restore')
    },
    placeholder: 'Ответ поддержки…'
  });
  setCleanup(() => { clearInterval(iv); stop(); });

  // «Кто пишет»: колонка справа на широком экране, шторка — на остальных.
  // 28.12: пишет человек без аккаунта (не пришёл код) — что с регистрацией и ушло ли письмо.
  const SG = u.signup || {};
  const guestCard = () => html`<div class="sp-card">
      <div class="sp-ch">${ava(u)}<div><b>${u.name}</b><span>Ещё без аккаунта</span></div></div>
      <div class="sp-badges"><span class="sp-b">${SG.going ? 'Регистрация не закончена' : 'Регистрации нет'}</span></div>
      <dl class="sp-dl">
        <div><dt>В Торгане</dt><dd data-seen>${seenFull(th.seen)}</dd></div>
        <div><dt>Почта</dt><dd>${u.email}</dd></div>
        <div><dt>Последнее письмо</dt><dd class="${SG.error ? 'bad' : ''}">${SG.error ? `не ушло: ${SG.error}` : { sent: 'отправлено', pending: 'отправляется', failed: 'не ушло' }[SG.letter] || 'не отправляли'}</dd></div>
        <div><dt>Написал(а)</dt><dd>${shortWhen(u.since)}</dd></div>
      </dl>
      <p class="muted sp-hint">Ответ придёт в этот чат и на почту. Частые причины: письмо в «Спаме» или опечатка в адресе — тогда пусть нажмёт «Изменить» на экране с кодом.</p>
    </div>`;
  const card = () => (u.guest ? guestCard() : html`<div class="sp-card">
      <div class="sp-ch">${ava(u)}<div><b>${u.name}</b><span>На Торгане с ${since(u.since)}${u.city ? ` · ${u.city}` : ''}</span></div></div>
      <div class="sp-badges">
        ${u.rating ? html`<span class="sp-b ok">${u.rating}${u.deals ? ` · ${u.deals} ${plural(u.deals, 'сделка', 'сделки', 'сделок')}` : ''}</span>` : ''}
        <span class="sp-b ${u.phoneVerified ? 'ok' : ''}">Телефон ${u.phoneVerified ? 'подтверждён' : 'не подтверждён'}</span>
        <span class="sp-b ${u.plan ? 'pro' : ''}">${u.plan || 'Без тарифа'}</span>
        ${u.biz ? html`<span class="sp-b ok">${u.biz}</span>` : ''}
        ${u.blocked ? html`<span class="sp-b bad">Заблокирован</span>` : ''}
      </div>
      <dl class="sp-dl">
        <div><dt>В Торгане</dt><dd data-seen>${seenFull(th.seen)}</dd></div>
        <div><dt>Почта</dt><dd>${u.email}${u.emailVerified ? ' · подтверждена' : ' · не подтверждена'}</dd></div>
        ${u.phone ? html`<div><dt>Телефон</dt><dd>${fmtPhone(u.phone)}</dd></div>` : ''}
        <div><dt>Объявления</dt><dd>${listingsText(u.listings)}</dd></div>
        <div><dt>Жалобы на объявления</dt><dd class="${u.complaints ? 'bad' : ''}">${u.complaints || 'нет'}</dd></div>
        <div><dt>Обращений в поддержку</dt><dd>${u.asks || 1}</dd></div>
      </dl>
      ${u.last.length ? html`<div class="sp-h">Объявления</div><div class="sp-ads">${u.last.map((l) => html`<a href="/admin/l/${l.id}" class="sp-ad"><b>${l.title || 'Без названия'}</b>
        <span class="st-${esc(l.status)}">${statusLabel(l)}${l.status === 'rejected' && l.reason ? `: ${l.reason}` : l.status === 'active' ? ` · ${NF.format(l.views)} ${plural(l.views, 'просмотр', 'просмотра', 'просмотров')}` : ''}</span></a>`)}</div>` : ''}
      <div class="sp-acts">
        <a class="btn btn-soft" href="/admin/u/${u.id}">Профиль в модерации</a>
        ${u.blocked ? '' : html`<button type="button" class="btn btn-danger" data-block="${u.id}">Заблокировать</button>`}
      </div>
    </div>`);
  const side = $('[data-side]', box);
  side.innerHTML = String(card());
  bindModActions(side);
  const openCard = () => {
    if (getComputedStyle(side).display !== 'none') return;
    openModal(String(html`<button type="button" class="icon-btn modal-x" data-x aria-label="Закрыть">${ic('close', 18, 2.4)}</button>${card()}`), (m, close) => {
      $('[data-x]', m).onclick = close;
      bindModActions(m);
    });
  };
  function bindHead() {
    const h = $('[data-head]', box);
    if (!h) return;
    h.innerHTML = String(head());
    $$('[data-who]', h).forEach((b) => { b.onclick = openCard; });
    $('[data-done]', h).onclick = async () => {
      try {
        await api('POST', `/api/admin/support/${tid}/${th.closed ? 'reopen' : 'close'}`);
        th = { ...th, closed: !th.closed, waiting: th.closed ? th.waiting : false };
        toast(th.closed ? 'Обращение закрыто' : 'Обращение снова открыто');
        bindHead(); redraw();
      } catch (e) { toast(e.message, true); }
    };
  }
  bindHead();
  $$('[data-quick]', box).forEach((b) => {
    b.onclick = () => { const ta = $('#chat-body', box); ta.value = QUICK[b.dataset.quick][1](firstName); ta.focus(); ta.dispatchEvent(new Event('input')); };
  });
}

