// Модерация → «Объявления» → «Работы» (1.147.0): портфолио мастеров до показа и работы, на которые пожаловались.
import { $, $$, api, html, when } from './core.js';
import { ic } from './icons.js';
import { reasonModal, toast } from './ui.js';
import { render } from './router.js';
import { bindMedia, workFacts, workMedia } from './works.js';

const FIX = ['Телефон, ссылка или QR-код на фото', 'Контакты в тексте', 'Похоже на чужие фото — покажите свою работу', 'Фото не по этой услуге', 'Нечёткие фото', 'Люди на фото: уберите или подтвердите согласие', 'Обещание результата лечения'];
const ICON = { contacts: 'chat', photo: 'image', words: 'warn' };
const RULES = 'Своя работа и свои фото, без телефонов и ссылок; фото подходят к виду услуги; у медицинских услуг нет «До и после» и обещаний вылечить.';
const card = (w) => html`<article class="lb-card wk-mod" id="w${w.id}">${workMedia(w)}<div class="wk-mod-i">
    <p class="wk-kind">${w.kind} · ${when(w.at)}</p><h2>${w.title}</h2><p class="muted"><a href="/admin/u/${w.user.id}">${w.user.name}</a>${w.dealAsked ? ' · заказ на Торгане, спросим клиента' : ''}</p>
    ${w.reported ? html`<p class="inb-flag warn">${ic('flag', 15, 2.3)}<span>Жалоб: ${w.reported}${w.reports.length ? `. ${w.reports.join('; ')}` : ''}</span></p>` : ''}
    ${w.checks.length ? html`<div class="chk-list">${w.checks.map((c) => html`<span class="chk ${c.kind === 'words' ? 'danger' : ''}">${ic(ICON[c.kind] || 'warn', 15, 2)}${c.text}</span>`)}</div>` : html`<div class="chk-list"><span class="chk">${ic('check', 15, 2.4)}Автопроверка: контактов и чужих фото не нашли</span></div>`}
    ${w.text ? html`<p class="desc">${w.text}</p>` : ''}${workFacts(w)}
    <div class="wk-acts"><button type="button" class="btn btn-accent" data-w-ok="${w.id}">${w.status === 'active' ? 'Нарушений нет' : 'Одобрить'}</button><button type="button" class="btn btn-soft" data-w-no="${w.id}">На исправление</button></div></div></article>`;

export async function renderWorksAdmin(box) {
  const { items } = await api('GET', '/api/admin/works');
  box.innerHTML = String(html`<div class="adm-head"><h1>Работы <span>${items.length || ''}</span></h1></div><p class="muted">${RULES}</p>${items.length ? html`<div class="wk-mods">${items.map(card)}</div>` : html`<div class="empty"><h3>Очередь пуста</h3><p>Все работы проверены.</p></div>`}`);
  items.forEach((w) => bindMedia($(`#w${w.id}`, box), w));
  $$('[data-w-ok]', box).forEach((b) => { b.onclick = async () => { b.disabled = true; try { await api('POST', `/api/admin/works/${b.dataset.wOk}`, { decision: 'approve' }); toast('Готово'); render(); } catch (e) { toast(e.message, true); b.disabled = false; } }; });
  $$('[data-w-no]', box).forEach((b) => { b.onclick = () => reasonModal({ title: 'На исправление', hint: 'Работа скроется. Мастер увидит причину и сможет исправить.', url: `/api/admin/works/${b.dataset.wNo}`, okLabel: 'Отправить', reasons: FIX, placeholder: 'Что исправить', extra: { decision: 'reject' } }); });
  const at = location.hash && $(location.hash, box); if (at) at.scrollIntoView({ block: 'start' });
}
