// Модерация: «Статус продавца» в карточке человека (1.146.0) — самозанятый, ИП, компания: что сверить, подтвердить или отказать.
import { $, $$, api, html, when } from './core.js';
import { ic } from './icons.js';
import { docMedal } from './medal.js';
import { openModal, reasonModal, toast } from './ui.js';

const EGRUL = 'https://egrul.nalog.ru/index.html'; const NPD = 'https://npd.nalog.ru/check-status/';
const fact = (k, v) => html`<div><span>${k}</span><b>${v}</b></div>`;
const link = (href, t) => html`<a class="btn btn-soft btn-sm" href="${href}" target="_blank" rel="noopener noreferrer">${ic('search', 16)}${t}</a>`;
const npdLine = (n) => (n.state === 'yes' ? html`<div class="banner ok"><strong>Налоговая: самозанятый.</strong> Проверено автоматически ${when(n.at)}.</div>`
  : n.state === 'down' ? html`<div class="banner warn"><strong>Налоговая не ответила</strong>${n.error ? ` (${n.error})` : ''}. Спросим ещё раз через час или проверьте статус сами.</div>`
    : html`<div class="banner warn">Ждём ответ налоговой. Обновите страницу через минуту.</div>`);
const STATE = { pending: ['warn', 'ждёт проверки'], verified: ['ok', 'подтверждён'], rejected: ['bad', 'отклонён'] };
export function bizPanel(u) {
  const b = u.business; if (!b) return '';
  const self = b.kind === 'self'; const f = (b.files || [])[0]; const todo = b.status === 'pending' || b.recheck;
  return html`<div class="adm-biz is-${b.recheck ? 'pending' : b.status}">
    <div class="adm-biz-head"><b class="adm-biz-t">${docMedal(34, b.kind)}${self ? 'Самозанятый' : b.name}</b><span class="pf-badge ${b.recheck ? 'warn' : STATE[b.status][0]}">${b.recheck ? 'прошёл год: сверьте ещё раз' : STATE[b.status][1]}</span></div>
    ${self && b.status === 'pending' ? npdLine(b.npd) : ''}
    <div class="adm-facts">${self ? html`${fact('Имя в профиле', u.name)}${fact('ФИО из справки', b.fullName)}${fact('ИНН', b.inn)}` : html`${fact('ИНН', b.inn)}${fact(b.kind === 'ip' ? 'ОГРНИП' : 'ОГРН', b.ogrn)}${fact(b.status === 'pending' ? 'Отправлено' : 'Решение', when(b.at))}`}</div>
    ${f ? html`<div class="tm-doc"><span class="tm-doc-ic">${ic(f.mime === 'application/pdf' ? 'list' : 'image', 18, 2)}</span><span><b>Справка о постановке на учёт</b><small>${f.name || 'файл'}</small></span><a class="btn btn-soft btn-sm" href="/api/admin/service-files/${f.id}" target="_blank" rel="noopener">Открыть</a></div>` : self && b.status === 'pending' ? html`<p class="muted" style="margin:0;font-size:14px">Справку уже стёрли: сверьте имя с ФИО выше.</p>` : ''}
    ${b.note ? html`<div class="muted" style="font-size:14px">Причина отказа: ${b.note}</div>` : ''}
    <div class="adm-person-act">
      ${self ? (b.npd.state === 'yes' ? '' : link(NPD, 'Проверить на npd.nalog.ru')) : link(EGRUL, 'Проверить в ЕГРЮЛ/ЕГРИП')}
      ${todo ? html`<button class="btn btn-accent btn-sm" data-biz-ok>Проверить и подтвердить</button>` : ''}
      ${b.status !== 'rejected' ? html`<button class="btn btn-line btn-sm" data-biz-no>${b.status === 'verified' ? 'Снять подтверждение' : 'Отказать'}</button>` : ''}
    </div></div>`;
}
/** 1.108.0: подтверждение — только после всех пунктов проверки (сервер проверяет их тоже). */
export function bindBiz(u, checks, again) {
  const b = u.business; const ok = $('[data-biz-ok]'); const no = $('[data-biz-no]'); const url = `/api/admin/users/${u.id}/business`;
  if (!b) return;
  const self = b.kind === 'self';
  if (ok) ok.onclick = () => openModal(String(html`<h2>Подтвердить: ${self ? 'самозанятый' : b.name}</h2>
      <p class="muted" style="margin:0">${self ? `${b.fullName}, ИНН ${b.inn}. Откройте справку` : `ИНН ${b.inn}, ${b.kind === 'ip' ? 'ОГРНИП' : 'ОГРН'} ${b.ogrn}. Откройте выписку ФНС`} и отметьте каждый пункт — только после того, как сами проверили.</p>
      ${self ? '' : html`<a class="btn btn-soft btn-sm" style="align-self:flex-start" href="${EGRUL}" target="_blank" rel="noopener">${ic('search', 16)}Открыть ЕГРЮЛ/ЕГРИП</a>`}
      <fieldset class="g-kinds biz-checks">${Object.entries(checks).map(([k, t]) => html`<label class="g-opt"><input type="checkbox" name="${k}"> ${t}</label>`)}</fieldset>
      <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button><button class="btn btn-accent" data-ok disabled>Подтвердить</button></div>`), (m, close) => {
    const boxes = $$('.biz-checks input', m); const go = $('[data-ok]', m);
    boxes.forEach((x) => { x.onchange = () => { go.disabled = !boxes.every((y) => y.checked); }; });
    $('[data-x]', m).onclick = close;
    go.onclick = async () => {
      go.disabled = true;
      try { await api('POST', url, { decision: 'approve', checks: Object.fromEntries(boxes.map((x) => [x.name, x.checked])) }); close(); toast(b.recheck ? 'Готово, следующая сверка через год' : 'Статус подтверждён — продавец получил уведомление'); again(); } catch (ex) { toast(ex.message, true); go.disabled = false; }
    };
  });
  if (no) no.onclick = () => reasonModal({ title: 'Отказать в подтверждении', hint: 'Причину увидит пользователь — он сможет исправить данные и отправить заявку снова.', url, okLabel: 'Отказать', extra: { decision: 'reject' },
    reasons: self ? ['Имя в профиле не совпадает со справкой', 'Справка не читается, приложите её ещё раз', 'Это другая справка: нужна справка о постановке на учёт', 'ИНН в справке не совпадает с заявкой'] : ['ИНН не найден в ЕГРЮЛ/ЕГРИП', 'Название не совпадает с выпиской', 'ИП или организация прекратили деятельность', 'ОГРН не соответствует ИНН'], done: again });
}
