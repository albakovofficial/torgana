// 1.75.0: Модерация → «Чаты»: зовут на помощь, жалобы на сообщения, ссылки новичков на проверке, рассылки.
// Слева — дела, справа — переписка целиком: модератор подключается от имени «Поддержки Торганы» (сообщения видят
// оба участника), решает дело, завершает разговор или блокирует нарушителя прямо из чата.
import { $, api, hm, html, shortWhen, when } from './core.js';
import { ic } from './icons.js';
import { confirmModal, reasonModal, toast } from './ui.js';
import { setCleanup } from './router.js';
import { BLOCK_REASONS } from './admin.js';

const KIND = { help: ['Зовут на помощь', 'headset', 'accent'], report: ['Жалоба на сообщение', 'flag', 'danger'], link: ['Ссылка на проверке', 'lock', 'warn'], spam: ['Рассылка', 'megaphone', 'danger'] };
const SIDE = { buyer: 'Покупатель', seller: 'Продавец' };
const RISK = { link: 'ссылка', card: 'номер карты', prepay: 'предоплата', messenger: 'мессенджер', code: 'код из СМС' };

const kindTag = (k) => html`<span class="ac-kind ${KIND[k][2]}">${ic(KIND[k][1], 13, 2.4)}${KIND[k][0]}</span>`;
const caseLine = (c) => (c.kind === 'help' ? `${c.author ? c.author.name : 'Модератор'}: ${c.reason.toLowerCase()}`
  : c.kind === 'report' ? `${c.author.name} → ${c.target.name}: ${c.reason}`
    : `${c.target.name}: ${c.reason}`);
const person = (p, side) => html`<div class="ac-person"><span class="muted">${SIDE[side]}</span><a href="/admin/u/${p.id}"><b>${p.name}</b></a>
  <small>${p.phone ? 'телефон подтверждён' : 'без телефона'} · с ${shortWhen(p.createdAt)}${p.blocked ? ' · заблокирован' : ''}${p.holdUntil && p.holdUntil > Date.now() ? ` · диалоги закрыты до ${hm(p.holdUntil)}` : ''}</small>
  ${p.blocked ? '' : html`<button type="button" class="btn btn-line btn-sm" data-ac-block="${p.id}" data-name="${p.name}">${ic('ban', 15, 2)}Заблокировать</button>`}</div>`;

// Решение по делу: ссылка — показать или оставить скрытой; рассылка — снять запрет или закрыть; жалоба — закрыть.
const caseActs = (c) => (c.kind === 'link' ? html`<button class="btn btn-accent btn-sm" data-ac-case="${c.id}" data-d="approved">Показать ссылку</button><button class="btn btn-soft btn-sm" data-ac-case="${c.id}" data-d="dismissed">Оставить скрытой</button>`
  : c.kind === 'spam' ? html`<button class="btn btn-accent btn-sm" data-ac-case="${c.id}" data-d="approved">Снять запрет</button><button class="btn btn-soft btn-sm" data-ac-case="${c.id}" data-d="dismissed">Закрыть</button>`
    : c.kind === 'report' ? html`<button class="btn btn-soft btn-sm" data-ac-case="${c.id}" data-d="dismissed">Закрыть жалобу</button>` : '');

const msgRow = (m, names) => (m.side === 'sys' ? html`<div class="chat-sys"><span><b>${m.body}</b> · ${hm(m.at)}</span></div>`
  : html`<div class="msg ${m.side === 'support' ? 'out msg-sup' : 'in'}"><span class="ms-by">${m.side === 'support' ? 'Поддержка Торганы' : `${SIDE[m.side] || 'Сотрудник магазина'} · ${names[m.side] || ''}`}</span>${m.photo ? html`<a class="msg-photo" href="${m.photo}" target="_blank" rel="noopener"><img src="${m.photo}" alt="Фото" loading="lazy"></a>` : ''}<span>${m.body}</span>${m.held ? html`<span class="msg-held">${ic('lock', 13, 2.3)}Скрыто от собеседника до проверки</span>` : ''}${m.risk ? html`<span class="msg-held ac-risk">${ic('warn', 13, 2.3)}${RISK[m.risk]}</span>` : ''}<span class="t">${hm(m.at)}</span></div>`);

export async function renderChatsAdmin(box, q) {
  const { cases } = await api('GET', '/api/admin/chats');
  const convs = [...new Map(cases.map((c) => [c.conversationId, c])).values()]; // по одной строке на переписку — самое срочное дело
  const id = Number(q.get('c')) || (convs[0] && convs[0].conversationId);
  box.innerHTML = String(html`<div class="adm-head"><h1>Чаты</h1></div><div class="inbox ${q.get('c') ? 'has-chat' : ''}" style="margin-top:0">
    <div class="inbox-list">${convs.length ? convs.map((c) => html`<a href="/admin?status=chats&c=${c.conversationId}" class="conv ac-row ${c.conversationId === id ? 'on' : ''}">
        <span class="conv-body"><span class="conv-top">${kindTag(c.kind)}<span class="conv-when">${shortWhen(c.at)}</span></span>
          <span class="conv-title" style="display:block">${c.listing || 'Объявление удалено'}</span>
          <span class="conv-last" style="display:block">${caseLine(c)}</span></span></a>`)
      : html`<div style="padding:22px" class="muted">Всё разобрано. Сюда попадают чаты, куда позвали поддержку, жалобы на сообщения, ссылки новых аккаунтов и рассылки.</div>`}</div>
    <section class="chat ac-chat" id="ac-chat">${id ? html`<div class="loader" style="flex:1"></div>` : ''}</section></div>`);
  if (id) await mountCase($('#ac-chat'), id);
}

async function mountCase(el, id) {
  let last = '';
  const paint = async () => {
    const d = await api('GET', `/api/admin/chats/${id}`);
    const key = JSON.stringify([d.messages.length && d.messages.at(-1).id, d.help, d.cases.map((c) => c.id), d.buyer.blocked, d.seller.blocked]);
    if (key === last) return;
    last = key;
    const names = { buyer: d.buyer.name, seller: d.seller.name };
    const joined = d.help === 'joined';
    const typed = $('#ac-body', el); const draft = typed ? typed.value : ''; const focused = typed && document.activeElement === typed; // набранное не теряем
    el.innerHTML = String(html`<div class="chat-head ac-head">
        <div class="chat-row"><a href="/admin?status=chats" class="pc-back chat-back" aria-label="Назад">${ic('left', 20, 2.2)}</a>
          <a class="ac-listing" href="/admin/l/${d.listing.id}"><b>${d.listing.title || 'Объявление удалено'}</b><small>диалог № ${d.id}</small></a>
          ${joined ? html`<button class="btn btn-soft btn-sm" data-ac-close>Завершить</button>` : html`<button class="btn btn-accent btn-sm" data-ac-join>${ic('headset', 16, 2)}Подключиться</button>`}</div>
        <div class="ac-people">${person(d.buyer, 'buyer')}${person(d.seller, 'seller')}</div>
        ${d.cases.filter((c) => c.kind !== 'help').map((c) => html`<div class="ac-case">${kindTag(c.kind)}<span>${caseLine(c)}${c.message ? html`<q>${c.message}</q>` : ''} · ${when(c.at)}</span><span class="ac-acts">${caseActs(c)}</span></div>`)}
      </div>
      <div class="chat-msgs" data-ac-msgs>${d.messages.map((m) => msgRow(m, names))}</div>
      ${joined ? html`<form class="chat-form" data-ac-send><label class="sr" for="ac-body">Сообщение от поддержки</label><textarea id="ac-body" rows="1" maxlength="2000" placeholder="Сообщение от имени поддержки — увидят оба"></textarea><button class="btn chat-send" type="submit" aria-label="Отправить">${ic('right', 20, 2.2)}<span class="chat-send-t">Отправить</span></button></form>`
        : html`<p class="muted ac-hint">Подключитесь, чтобы написать в чат: ваши сообщения увидят оба участника от имени «Поддержки Торганы».</p>`}`);
    const msgs = $('[data-ac-msgs]', el); msgs.scrollTop = msgs.scrollHeight;
    if (window.matchMedia('(min-width: 901px)').matches) $('.chat-back', el).classList.add('hidden');
    const form = $('[data-ac-send]', el);
    if (form) {
      const ta = $('#ac-body', form);
      ta.value = draft; if (focused) ta.focus();
      ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const body = ta.value.trim(); if (!body) return;
        ta.value = '';
        try { await act(`/api/admin/chats/${id}/messages`, { body }); } catch (ex) { ta.value = body; toast(ex.message, true); }
      };
    }
  };
  const act = async (url, body) => { await api('POST', url, body); last = ''; await paint(); };
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ac-join], [data-ac-close], [data-ac-case], [data-ac-block]');
    if (!b) return;
    if (b.dataset.acBlock) {
      reasonModal({ title: `Заблокировать ${b.dataset.name}?`, hint: 'В чате появится строка о блокировке, писать в него больше нельзя. Объявления скроются из поиска, войти он не сможет.', url: `/api/admin/chats/${id}/block`,
        okLabel: 'Заблокировать', reasons: BLOCK_REASONS, extra: { userId: Number(b.dataset.acBlock) }, placeholder: 'Причина для пользователя', done: () => { last = ''; paint(); } });
      return;
    }
    if (b.dataset.acClose !== undefined && !(await confirmModal('Завершить разговор?', 'В чате появится строка «Поддержка Торганы завершила разговор». Участники смогут позвать поддержку снова.', 'Завершить'))) return;
    b.disabled = true;
    try {
      if (b.dataset.acJoin !== undefined) await act(`/api/admin/chats/${id}/join`);
      else if (b.dataset.acClose !== undefined) await act(`/api/admin/chats/${id}/close`);
      else await act(`/api/admin/chats/cases/${b.dataset.acCase}`, { decision: b.dataset.d });
    } catch (ex) { toast(ex.message, true); b.disabled = false; }
  });
  await paint();
  const timer = setInterval(() => { if (!document.hidden) paint().catch(() => {}); }, 4000);
  setCleanup(() => clearInterval(timer));
}
