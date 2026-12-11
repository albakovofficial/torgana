// 1.75.0: защита переписки — предупреждение под сообщением собеседника (его считает сервер, lib/risk.js),
// скрытая до проверки ссылка, сообщения и строки «Поддержки Торганы», «Позвать поддержку» и «Пожаловаться на сообщение».
import { $, $$, api, hm, html } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';
import { verifiedSeal } from './badges.js';

const RISK_IC = { messenger: 'chat', link: 'link', card: 'card', held: 'lock' };
const SUPPORT = 'Поддержка Торганы';

/** Предупреждение под сообщением; withActions — кнопки «Позвать поддержку» и «Пожаловаться» (переписка по объявлению). */
export const riskCard = (r, mid, withActions) => html`<div class="msg-risk r-${r.k}" role="note">${ic(RISK_IC[r.k] || 'shield', 16, 2.2)}<span>${r.text}</span></div>
  ${withActions ? html`<div class="msg-risk-acts"><button type="button" class="chip rk-help" data-help>${ic('shield', 15, 2.3)}Позвать поддержку</button><button type="button" class="chip" data-report="${mid}">${ic('flag', 15, 2.3)}Пожаловаться</button></div>` : ''}`;

/** Строка посередине переписки: «Вы позвали поддержку», «Поддержка Торганы подключилась», блокировка. */
export const sysLine = (m) => html`<div class="chat-sys ${m.support ? 'by-sup' : ''}" data-sys="${m.id}">${m.support ? verifiedSeal(14) : ''}<span><b>${m.body}</b> · ${hm(m.createdAt)}${m.note ? html`<br>${m.note}` : ''}</span></div>`;

/** Сообщение поддержки: подпись с галочкой и «Видят оба участника». */
// Без переносов внутри .msg: у пузыря white-space: pre-wrap.
export const supportMsg = (m, ava, time) => html`<div class="msg-sup-row" data-mid="${m.id}">${ava}<div class="msg in msg-sup"><span class="ms-by">${SUPPORT}${verifiedSeal(14)}</span><span data-mb>${m.body}</span>${time}<span class="ms-both">${ic('eye', 12, 2.2)}Видят оба участника</span></div></div>`;

/** Внутри своего или чужого сообщения со ссылкой, скрытой до проверки. */
export const heldMark = (mine) => (mine
  ? html`<span class="msg-held">${ic('clock', 13, 2.3)}Ссылку увидят после проверки модератором</span>`
  : html`<span class="msg-held">${ic('lock', 13, 2.3)}Ссылка скрыта до проверки</span>`);

/** Состояние чата: метка в шапке, полоса «Поддержка скоро подключится». Закрытый чат рисует paintComposer. */
export function paintHelp(chatEl, st) {
  const pill = $('[data-help-pill]', chatEl);
  chatEl.classList.toggle('has-help', !!st.help); // метка — на месте строки репутации
  if (pill) {
    pill.className = `help-pill ${st.help || 'hidden'}`;
    pill.innerHTML = st.help === 'in' ? String(html`${ic('shield', 12, 2.6)}В чате поддержка`) : st.help === 'wait' ? String(html`${ic('clock', 12, 2.6)}Ждём поддержку`) : '';
  }
  const old = $('.help-wait', chatEl);
  if (st.help !== 'wait' || st.closed) { if (old) old.remove(); return; }
  if (old) return;
  const form = $('[data-send]', chatEl);
  form.insertAdjacentHTML('beforebegin', String(html`<div class="help-wait">${ic('shield', 20, 2.2)}<div><b>Поддержка скоро подключится</b><span>Обычно — за 15 минут. Пока не платите и не переходите по ссылкам.</span></div></div>`));
}

// Выбор причины: чипы, одна выбрана.
const reasonChips = (list, on) => html`<div class="sf-reasons" role="radiogroup">${list.map((r) => html`<button type="button" class="chip ${r === on ? 'on' : ''}" role="radio" aria-checked="${r === on ? 'true' : 'false'}" data-reason="${r}">${r}</button>`)}</div>`;
function bindReasons(m, set) {
  $$('[data-reason]', m).forEach((b) => {
    b.onclick = () => {
      $$('[data-reason]', m).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
      set(b.dataset.reason);
    };
  });
}
async function submit(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message, true); btn.disabled = false; }
}

/** «Позвать поддержку»: что будет дальше, причина, кнопка. done — после успешного вызова. */
export function helpSheet(convId, otherName, reasons, done) {
  let reason = reasons[0];
  const steps = [['eye', 'Сотрудник поддержки увидит эту переписку'], ['chat', 'Подключится к чату — его сообщения увидите вы оба'], ['shield', 'Если это обман — заблокирует аккаунт и предупредит других']];
  openModal(String(html`<div class="sf-head"><span class="sf-ic">${ic('headset', 22, 2)}</span><div><h2>Позвать поддержку</h2><span class="muted">Отвечаем обычно за 15 минут, круглосуточно</span></div></div>
    <div class="sf-steps">${steps.map(([i, t]) => html`<div><span>${ic(i, 15, 2.3)}</span>${t}</div>`)}</div>
    <b class="sf-label">Что случилось?</b>${reasonChips(reasons, reason)}
    <p class="sf-note">${otherName} увидит, что вы позвали поддержку. Платить и переходить по ссылкам пока не нужно.</p>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-accent" data-ok>Позвать поддержку</button></div>`), (m, close) => {
    bindReasons(m, (r) => { reason = r; });
    $('[data-x]', m).onclick = close;
    const ok = $('[data-ok]', m);
    ok.onclick = () => submit(ok, async () => {
      await api('POST', `/api/conversations/${convId}/help`, { reason });
      close(); toast('Поддержка позвана — скоро подключится к чату'); done();
    });
  });
}

/** «Пожаловаться на сообщение»: цитата, причина, кнопка. */
export function reportSheet(convId, msg, reasons) {
  let reason = reasons[0];
  openModal(String(html`<h2>Пожаловаться на сообщение</h2>
    <blockquote class="sf-quote">${msg.body || 'Сообщение без текста'}</blockquote>
    <b class="sf-label">Что не так?</b>${reasonChips(reasons, reason)}
    <p class="sf-note">Модератор посмотрит переписку и примет меры. Если нужна помощь прямо сейчас — позовите поддержку в чат.</p>
    <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-danger" data-ok>Пожаловаться</button></div>`), (m, close) => {
    bindReasons(m, (r) => { reason = r; });
    $('[data-x]', m).onclick = close;
    const ok = $('[data-ok]', m);
    ok.onclick = () => submit(ok, async () => {
      await api('POST', `/api/conversations/${convId}/messages/${msg.id}/report`, { reason });
      close(); toast('Жалоба отправлена — модератор проверит');
    });
  });
}
