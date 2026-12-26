// 1.130.0 (вариант «Б» владельца, 25.12): карточка пользователя в модерации — всё на одном экране: кто это и цифры,
// «Написать», контакты с копированием, реклама и тариф, действия плитками, удаление — одной кнопкой с выбором.
// Окна и запросы блокировки, накрутки и удаления — bindUserCard и bindModActions (admin.js).
import { $, $$, NF, api, ava, dateLong, dateShort, html, plural, raw, when } from './core.js';
import { ic } from './icons.js';
import { confirmModal, openModal, reasonModal, toast } from './ui.js';
import { go, render } from './router.js';
import { nameSeal, trustBadges } from './badges.js';
import { eraseModal } from './settings.js';
import { MY_STATUS } from './profile.js';
import { userBadges } from './admin.js';
import { tileIc } from './cover.js';

export const fmtPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 11 ? `+7 ${d.slice(1, 4)} ${d.slice(4, 7)}-${d.slice(7, 9)}-${d.slice(9)}` : p; };

const stat = (n, label, cls = '') => html`<div class="${cls}"><b>${n}</b><small>${label}</small></div>`;
function stats(u, d) {
  const n = d.counts.total || 0; const r = (u.rep && u.rep.rating) || { avg: null, n: 0 };
  const s = d.support;
  return html`<div class="uc-stats">
    ${stat(NF.format(n), plural(n, 'объявление', 'объявления', 'объявлений'))}
    ${r.avg ? stat(html`<i>★</i> ${String(r.avg.toFixed(1)).replace('.', ',')}`, `${r.n} ${plural(r.n, 'отзыв', 'отзыва', 'отзывов')}`) : stat(r.n, plural(r.n, 'отзыв', 'отзыва', 'отзывов'))}
    ${stat(s ? s.messages : 0, s && s.waiting ? 'ждёт ответа' : 'в поддержку', s && s.waiting ? 'wait' : '')}
  </div>`;
}

export function userHead(u, d) {
  const by = ['active', 'pending', 'rejected', 'sold', 'archived'].filter((k) => d.counts[k]).map((k) => `${MY_STATUS[k].toLowerCase()} ${d.counts[k]}`).join(' · ');
  const gone = d.counts.deleted; // удалённые автором в число объявлений не входят
  return html`<section class="uc-card uc-head">
    <div class="uc-top">${ava(u, 'xl')}<div class="uc-who">
      <h1>${nameSeal(u.name, { tm: u.trademark && u.trademark.live ? u.trademark : null })}</h1><div class="muted">№ ${u.id}</div>
      <div class="pf-badges">${userBadges({ ...u, reports: d.reports.against.filter((r) => !r.resolvedAt).length })}${u.emailVerified ? html`<span class="pf-badge ok">${ic('check', 13, 2.6)} Почта подтверждена</span>` : ''}${trustBadges({ phone: u.phoneVerified, biz: u.business && u.business.status === 'verified' ? { kind: u.business.kind === 'ip' ? 'ИП' : 'Компания', name: u.business.name } : null })}</div>
    </div></div>
    ${stats(u, d)}${by || gone ? html`<p class="uc-by">${[by, gone ? `удалил сам ${gone}` : ''].filter(Boolean).join(' · ')}</p>` : ''}
    <div class="uc-go"><button type="button" class="btn btn-accent" data-support="${u.id}">${ic('chat', 19, 2)}Написать</button>
      ${u.phone ? html`<a class="uc-round" href="tel:${u.phone}" aria-label="Позвонить" title="Позвонить">${ic('phone', 20, 2)}</a>` : ''}
      <a class="uc-round wide" href="/u/${u.id}" target="_blank" aria-label="Публичный профиль" title="Публичный профиль">${ic('eye', 19, 2)}<span>Профиль</span></a></div>
  </section>`;
}

/** Важное сразу под именем: заблокирован, оценка скрыта, профиль удалён. */
export function userAlerts(u, d) {
  const by = d.log.find((e) => e.action === 'user-blocked');
  return html`${u.deletedAt ? html`<div class="banner danger"><strong>Профиль удалён навсегда ${when(u.deletedAt)}.</strong> Личные данные стёрты, объявления удалены; платежи сохранены обезличенно.</div>`
    : u.deactivatedAt ? html`<div class="banner danger"><strong>Профиль временно удалён ${when(u.deactivatedAt)}.</strong> Его можно восстановить — кнопка в «Действиях».</div>` : ''}
    ${u.blocked ? html`<div class="banner danger"><strong>Заблокирован${u.blockedAt ? ` ${when(u.blockedAt)}` : ''}${by && by.admin ? ` · ${by.admin.name}` : ''}.</strong> ${u.blockReason || 'Причина не указана.'}</div>` : ''}
    ${u.fraud ? html`<div class="banner danger"><strong>Оценка скрыта за накрутку до ${dateLong(u.fraud.until)}.</strong> ${u.fraud.note}</div>` : ''}`;
}

const contact = (icon, text, copy) => html`<div class="uc-row">${ic(icon, 21, 2)}<b>${text}</b>${copy ? html`<button type="button" class="uc-copy" data-copy="${copy}" aria-label="Скопировать ${text}" title="Скопировать">${ic('copy', 18, 2)}</button>` : ''}</div>`;
export function userInfo(u, sv) {
  sv = sv || { promos: [], boosts: [] };
  const parts = [u.plan ? `${u.plan.trial ? 'бесплатный тариф' : 'тариф'} «${u.plan.name}» до ${dateShort(u.plan.until)}` : '',
    sv.promos.length ? `реклама над поиском: ${sv.promos.length}` : '', sv.boosts.length ? `продвижение: ${sv.boosts.length}` : ''].filter(Boolean);
  return html`<div class="uc-two">
    <section class="uc-card uc-list">${contact('mail', u.email || 'Почта не указана', u.email)}${contact('phone', u.phone ? fmtPhone(u.phone) : 'Телефон не указан', u.phone)}</section>
    <section class="uc-card uc-ads">${tileIc('megaphone', 'purple', 19)}<span><b>Реклама и тариф</b><small>${parts.length ? parts.join(' · ') : 'Ничего не подключено'}</small></span>
      ${u.deletedAt ? '' : html`<a class="uc-pill" href="/admin?status=ads&u=${u.id}">${parts.length || u.blocked ? 'Изменить' : 'Подарить'}</a>`}</section></div>`;
}

const tile = (attrs, icon, tone, title, cls = '') => html`<button type="button" class="uc-act ${cls}" ${raw(attrs)}>${tileIc(icon, tone, 18)}<b>${title}</b></button>`;
export function userActions(u) {
  const can = !u.isAdmin && !u.deletedAt;
  const list = [
    u.avatar && tile(`data-ava-remove="${u.id}"`, 'image', 'teal', 'Убрать фото'),
    can && tile('data-fraud', 'warn', 'yellow', u.fraud ? 'Вернуть оценку' : 'Накрутка'),
    can && (u.blocked ? tile(`data-block="${u.id}" data-blocked="1"`, 'check', 'green', 'Разблокировать') : tile(`data-block="${u.id}" data-blocked=""`, 'lock', 'red', 'Заблокировать', 'red')),
    can && u.deactivatedAt && tile('data-u-restore', 'refresh', 'green', 'Восстановить'),
    can && tile('data-u-del', 'trash', 'gray', 'Удалить')
  ].filter(Boolean);
  return list.length ? html`<h2 class="uc-cap">Действия</h2><div class="uc-acts">${list}</div>` : '';
}

const delRow = (attr, icon, tone, title, sub, cls = '') => html`<button type="button" class="uc-del ${cls}" ${raw(attr)}>${tileIc(icon, tone, 19)}<span><b>${title}</b><small>${sub}</small></span>${ic('right', 16, 2.4)}</button>`;
const deactivate = (u) => reasonModal({ title: `Удалить профиль ${u.name} временно?`, hint: 'Профиль и объявления скроются, пользователь выйдет на всех устройствах. Вернуть можно здесь же или сам пользователь — войдя и нажав «Восстановить».', url: `/api/admin/users/${u.id}/deactivate`, okLabel: 'Удалить временно', minText: 0, reasons: ['Просьба пользователя', 'Нарушение правил площадки', 'Подозрение на мошенничество'], placeholder: 'Причина — для журнала (необязательно)' });
const erase = (u) => eraseModal(`Удалить профиль ${u.name} навсегда?`, 'Личные данные сотрутся, объявления с фото, избранное и подписки удалятся. Платежи останутся обезличенными для учёта и возвратов. Отменить нельзя.', async (word) => { await api('POST', `/api/admin/users/${u.id}/erase`, { confirm: word }); toast('Профиль удалён навсегда'); render(); });

export function bindUserCard(u) {
  const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
  const run = async (url, body, ok) => { try { await api('POST', url, body); toast(ok); render(); } catch (e) { toast(e.message, true); } };
  $$('[data-copy]').forEach((b) => { b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Скопировано'); } catch { toast('Не получилось скопировать', true); } }; });
  on('[data-support]', async () => { try { const r = await api('POST', `/api/admin/users/${u.id}/support`); go(`/admin?status=support&t=${r.thread}`); } catch (e) { toast(e.message, true); } });
  // Удаление: временно (можно восстановить) или навсегда — со словом УДАЛИТЬ.
  on('[data-u-del]', () => openModal(String(html`<h2>Удалить профиль ${u.name}?</h2><div class="uc-dels">
      ${u.deactivatedAt ? '' : delRow('data-u-off', 'clock', 'gray', 'Временно', 'Профиль скроется, его можно восстановить')}
      ${delRow('data-u-erase', 'trash', 'red', 'Навсегда', 'Личные данные и объявления сотрутся', 'red')}</div>
      <div class="modal-actions"><button class="btn btn-soft" data-x>Отмена</button></div>`), (m, close) => {
    $('[data-x]', m).onclick = close;
    const off = $('[data-u-off]', m); if (off) off.onclick = () => { close(); deactivate(u); };
    $('[data-u-erase]', m).onclick = () => { close(); erase(u); };
  }));
  on('[data-u-restore]', async () => { if (await confirmModal('Восстановить профиль?', 'Профиль снова будет виден. Объявления останутся в архиве — пользователь опубликует их сам.', 'Восстановить')) run(`/api/admin/users/${u.id}/restore`, {}, 'Профиль восстановлен'); });
  // 1.77.0: накрутка — оценка по отзывам скрыта на 6 месяцев; пояснение увидит продавец у себя (покупатели — «Пока без отзывов»).
  on('[data-fraud]', u.fraud
    ? async () => { if (await confirmModal('Вернуть оценку?', 'Оценка по отзывам снова будет видна покупателям.', 'Вернуть')) run(`/api/admin/users/${u.id}/fraud`, { undo: true }, 'Оценка возвращена'); }
    : () => reasonModal({ title: 'Скрыть оценку за накрутку?', hint: 'На 6 месяцев оценка по отзывам скрыта — покупатели увидят «Пока без отзывов». Сначала не засчитайте накрученные сделки в разделе «Сделки и отзывы» — отзывы по ним выпадут из оценки. Пояснение увидит продавец', url: `/api/admin/users/${u.id}/fraud`, okLabel: 'Скрыть', reasons: ['Сделки со своих аккаунтов', 'Сделки с аккаунтами из одной сети', 'Встречные сделки ради отзывов'], placeholder: 'Что нашли — для продавца' }));
}
