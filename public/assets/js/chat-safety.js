// 1.75.0: защита переписки — предупреждение под сообщением собеседника (его считает сервер, lib/risk.js),
// сообщения и строки «Поддержки Торганы», «Позвать поддержку», если не могут решить спор.
// 1.76.0: ссылки видны и кликаются (m.links нашёл сервер), перед переходом — ещё одно предупреждение.
import { $, $$, api, esc, hm, html, raw } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';
import { verifiedSeal } from './badges.js';

const RISK_IC = { messenger: 'chat', link: 'link', card: 'card' };
const SUPPORT = 'Поддержка Торганы';

/** Предупреждение под сообщением; withHelp — кнопка «Позвать поддержку» (под последним предупреждением). */
export const riskCard = (r, withHelp) => html`<div class="msg-risk r-${r.k}" role="note">${ic(RISK_IC[r.k] || 'shield', 16, 2.2)}<span>${r.text}</span></div>
  ${withHelp ? html`<div class="msg-risk-acts"><button type="button" class="chip rk-help" data-help>${ic('shield', 15, 2.3)}Позвать поддержку</button></div>` : ''}`;

const hrefOf = (link) => (/^https?:\/\//i.test(link) ? link : `https://${link}`);
const hostOf = (url) => url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#:]/)[0].toLowerCase();
/** Текст сообщения со ссылками: каждая ссылка из links (их нашёл сервер) — кликается, перед переходом — confirmLeave. */
export function linked(body, links) {
  if (!links || !links.length) return body;
  let rest = String(body || ''); let out = '';
  for (const link of links) {
    const i = rest.indexOf(link);
    if (i < 0) continue;
    out += `${esc(rest.slice(0, i))}<a class="msg-link" href="${esc(hrefOf(link))}" data-ext rel="noopener nofollow ugc" target="_blank">${esc(link)}</a>`;
    rest = rest.slice(i + link.length);
  }
  return raw(out + esc(rest));
}

/** Перед переходом по ссылке из переписки: чей сайт и чего там не делать. */
export function confirmLeave(url) {
  const tips = ['Не вводите данные карты и коды из СМС', 'Не платите заранее — платите при встрече, когда увидите товар', 'Оплата «по ссылке» от продавца — частая уловка мошенников'];
  openModal(String(html`<div class="sf-head"><span class="sf-ic is-warn">${ic('link', 22, 2)}</span><div><h2>Переход на другой сайт</h2><span class="muted sf-host">${hostOf(url)}</span></div></div>
    <p class="sf-lead">Этот сайт не относится к Торгане, и мы его не проверяли.</p>
    <p class="sf-lead"><b>Торгана настоятельно не рекомендует переходить по чужим ссылкам.</b></p>
    <div class="sf-steps">${tips.map((t) => html`<div><span class="is-warn">${ic('warn', 15, 2.3)}</span>${t}</div>`)}</div>
    <div class="modal-actions"><button class="btn btn-soft" data-go>Перейти</button><button class="btn btn-accent" data-x>Остаться</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = close;
    $('[data-go]', m).onclick = () => { close(); window.open(url, '_blank', 'noopener'); };
  });
}

/** Строка посередине переписки: «Вы позвали поддержку», «Поддержка Торганы подключилась», блокировка. */
export const sysLine = (m) => html`<div class="chat-sys ${m.support ? 'by-sup' : ''}" data-sys="${m.id}">${m.support ? verifiedSeal(14) : ''}<span><b>${m.body}</b> · ${hm(m.createdAt)}${m.note ? html`<br>${m.note}` : ''}</span></div>`;

/** Сообщение поддержки: подпись с галочкой и «Видят оба участника». */
// Без переносов внутри .msg: у пузыря white-space: pre-wrap.
export const supportMsg = (m, ava, time) => html`<div class="msg-sup-row" data-mid="${m.id}">${ava}<div class="msg in msg-sup"><span class="ms-by">${SUPPORT}${verifiedSeal(14)}</span><span data-mb>${linked(m.body, m.links)}</span>${time}<span class="ms-both">${ic('eye', 12, 2.2)}Видят оба участника</span></div></div>`;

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
