// Модерация: реклама, жалобы на сделки, журнал, проверка объявления «от и до», поддержка.
import { pageCover } from './cover.js';
import { $, $$, CONDITION_LABEL, NF, S, api, app, ava, catName, esc, html, plural, price, raw, subName, when } from './core.js';
import { ic } from './icons.js';
import { postThen, reasonModal } from './ui.js';
import { go, render, requireAuth, setTitle, viewNotFound } from './router.js';
import { bindModActions, modButtons, statusLabel } from './admin.js';
import { bindPhotoTools, photoTools } from './admin-photos.js';
import { listingVariantsText, priceFrom } from './variants.js';
import { changesPanel } from './admin-changes.js';
import { videoPlayer } from './video-player.js';
import { bindDocs, docPanel, waitAttr } from './admin-docs.js';

// Найденные подозрительные основы слов → целые слова в тексте (ё = е, позиции совпадают).
function stemHits(text, stems) {
  if (!stems.length || !text) return [];
  const re = new RegExp(`(?<![а-яa-z0-9])(?:${stems.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})[а-яa-z0-9]*`, 'gi');
  return [...text.toLowerCase().replace(/ё/g, 'е').matchAll(re)].map((m) => [m.index, m.index + m[0].length]);
}
// Видео на проверке — тем же плеером, что и в объявлении, но само не включается.
const mountModVideo = (root, l) => { const box = $('[data-mod-video]', root); if (box) videoPlayer(box, { src: l.video, info: l.videoInfo, poster: (l.videoInfo && l.videoInfo.poster) || '', autoplay: false, loop: false }); };

// ---------- сделки и отзывы (1.46.0; 21.12 — отзывы): жалобы по сделкам, подозрительные сделки, отзывы на проверке ----------
export async function renderRepAdmin(box) {
  const d = await api('GET', '/api/admin/trades');
  const who = (x) => (x ? html`<a href="/admin/u/${x.id}">${x.name}</a> <span class="muted">${x.email}</span>` : '—');
  const stars = (n) => `${'★'.repeat(n)}${'☆'.repeat(5 - n)}`;
  // 1.136.0: сначала то, что ждёт решения; пустые списки — одной строкой, а не пустыми блоками.
  const lists = [
    ['Жалобы по сделкам', d.issues, '', (x) => html`<div class="tr-adm-row">
        <b>${x.reason}</b><span class="muted">«${x.title}» · ${when(x.at)}</span>
        <span>От: ${who(x.author)} → на ${x.targetRole === 'seller' ? 'продавца' : 'покупателя'}: ${who(x.target)}</span>
        ${x.text ? html`<p>${x.text}</p>` : ''}
        ${x.reply ? html`<p class="tr-adm-reply"><b>Объяснение:</b> ${x.reply}</p>` : html`<span class="muted">Вторая сторона ещё не объяснилась</span>`}
        <div class="adm-person-act"><button class="btn btn-danger btn-sm" data-is-ok="${x.id}">Жалоба верна</button><button class="btn btn-soft btn-sm" data-is-no="${x.id}">Не подтвердилась</button></div>
      </div>`],
    ['Отзывы и ответы на проверке', d.reviews || [], '', (x) => html`<div class="tr-adm-row">
        <b>${x.part === 'reply' ? 'Ответ продавца' : stars(x.stars)}</b><span class="muted">${when(x.at)}</span>
        <span>Покупатель: ${who(x.author)} → продавец: ${who(x.seller)}</span>
        ${x.tags.length ? html`<span class="muted">${x.tags.join(' · ')}</span>` : ''}
        <p>${x.part === 'reply' ? x.reply : x.text}</p>
        <div class="adm-person-act"><button class="btn btn-accent btn-sm" data-rv-ok="${x.id}">Опубликовать</button><button class="btn btn-line btn-sm" data-rv-no="${x.id}">Отклонить</button></div>
      </div>`],
    ['Подозрительные сделки', d.deals, 'Обе стороны подтвердили сделку, но она пока не засчитана в оценку продавца.', (x) => html`<div class="tr-adm-row">
        <b>${x.flagText}</b><span class="muted">«${x.title}» · ${when(x.at)}</span>
        <span>Продавец: ${who(x.seller)} · покупатель: ${who(x.buyer)}</span>
        <div class="adm-person-act"><button class="btn btn-accent btn-sm" data-dl-ok="${x.id}">Засчитать</button><button class="btn btn-line btn-sm" data-dl-no="${x.id}">Не засчитывать</button></div>
      </div>`]];
  lists.push(['Подозрительные продажи', d.sales || [], 'Счётчик «Продано на Торгане» растёт, а покупатели не подтверждают.', (x) => html`<div class="tr-adm-row">
        <b>${x.whyText}</b><span class="muted">${when(x.at)}</span>
        <span>Продавец: ${who({ email: '', ...x.seller })} · в счёте ${x.total}, подтверждено ${x.confirmed}</span>
        <div class="adm-person-act"><button class="btn btn-accent btn-sm" data-sl="${x.id}:ok">Всё в порядке</button><button class="btn btn-line btn-sm" data-sl="${x.id}:drop">Не засчитывать</button></div>
      </div>`]);
  const none = lists.filter(([, l]) => !l.length).map(([t]) => t.toLowerCase());
  box.innerHTML = String(html`<div class="adm-head"><h1>Сделки и отзывы</h1></div>
    ${lists.filter(([, l]) => l.length).map(([t, l, sub, row]) => html`<section class="panel tr-adm"><h2 class="h2" style="margin:0">${t} · ${l.length}</h2>${sub ? html`<p class="muted" style="margin:0;font-size:14px">${sub}</p>` : ''}${l.map(row)}</section>`)}
    ${none.length === lists.length ? html`<div class="empty"><h3>Всё разобрано</h3><p>Жалобы по сделкам, отзывы и подозрительные сделки появятся здесь.</p></div>`
    : none.length ? html`<p class="adm-none">${ic('check', 16, 2.6)}<span>Разобрано: ${none.join(', ')}</span></p>` : ''}`);
  $$('[data-is-ok]', box).forEach((b) => { b.onclick = () => reasonModal({ title: 'Подтвердить жалобу', hint: 'Увидят обе стороны. Жалоба появится в профиле на год.', url: `/api/admin/issues/${b.dataset.isOk}`, okLabel: 'Подтвердить', extra: { decision: 'confirm' }, reasons: ['Подтверждено перепиской', 'Подтверждено фото', 'Повторные жалобы на одно и то же'], placeholder: 'Что подтвердилось' }); });
  $$('[data-is-no]', box).forEach((b) => { b.onclick = () => postThen(`/api/admin/issues/${b.dataset.isNo}`, { decision: 'dismiss' }, 'Жалоба закрыта'); });
  $$('[data-rv-ok]', box).forEach((b) => { b.onclick = () => postThen(`/api/admin/reviews/${b.dataset.rvOk}`, { decision: 'ok' }, 'Опубликовано'); });
  $$('[data-rv-no]', box).forEach((b) => { b.onclick = () => reasonModal({ title: 'Отклонить', hint: 'Причину увидит автор — он сможет исправить.', url: `/api/admin/reviews/${b.dataset.rvNo}`, okLabel: 'Отклонить', extra: { decision: 'reject' }, reasons: ['Телефон или ссылка в тексте', 'Оскорбления', 'Отзыв о товаре, а не о продавце', 'Не относится к сделке'], placeholder: 'Причина' }); });
  $$('[data-sl]', box).forEach((b) => { const [id, decision] = b.dataset.sl.split(':'); b.onclick = () => postThen(`/api/admin/sales/${id}`, { decision }, decision === 'ok' ? 'Продажи остаются' : 'Остались только подтверждённые'); });
  $$('[data-dl-ok]', box).forEach((b) => { b.onclick = () => postThen(`/api/admin/deals/${b.dataset.dlOk}`, { decision: 'count' }, 'Сделка засчитана'); });
  $$('[data-dl-no]', box).forEach((b) => { b.onclick = () => postThen(`/api/admin/deals/${b.dataset.dlNo}`, { decision: 'drop' }, 'Не засчитана'); });
}

// ---------- журнал действий ----------
const LOG_TEXT = {
  approved: 'Опубликовал объявление', restored: 'Восстановил объявление', 'appeal-approved': 'Одобрил апелляцию', 'appeal-denied': 'Отказал по апелляции', 'photos-edited': 'Поправил фото объявления',
  'reports-dismissed': 'Закрыл жалобы на объявление', 'plan-gift': 'Подарил тариф', 'push-text': 'Изменил текст уведомления', 'news-add': 'Опубликовал новость', 'news-edit': 'Изменил новость', 'news-delete': 'Удалил новость', 'promo-gift': 'Подарил рекламу над поиском', 'boost-gift': 'Подарил продвижение в ленте', 'avatar-removed': 'Убрал фото профиля', 'user-blocked': 'Заблокировал пользователя', 'user-unblocked': 'Разблокировал пользователя',
  'service-doc-ok': 'Проверил документ на услугу', 'service-doc-no': 'Отказал в документе на услугу', 'service-doc-viewed': 'Открыл документ на услугу', 'service-doc-waived': 'Снял требование документа',
  'biz-verified': 'Подтвердил бизнес', 'biz-rejected': 'Отказал в подтверждении бизнеса', 'support-reply': 'Ответил в поддержке', 'support-close': 'Закрыл обращение', 'support-reopen': 'Снова открыл обращение', 'support-msg-remove': 'Удалил сообщение в поддержке', 'support-msg-restore': 'Вернул сообщение в поддержке',
  'billing-settings': 'Изменил настройки оплаты', 'billing-prices': 'Изменил цены', 'payment-refund': 'Оформил возврат', 'promo-erid': 'Указал erid и запустил рекламу',
  'promo-stopped': 'Отключил рекламу над поиском', 'plan-stopped': 'Отключил тариф', 'boost-stopped': 'Отключил продвижение', 'user-deactivated': 'Удалил аккаунт', 'user-restored': 'Восстановил аккаунт', 'user-email': 'Запросил изменение почты', 'user-email-cancel': 'Отменил изменение почты', 'user-email-done': 'Почта изменена, новый адрес подтверждён', 'user-erased': 'Стёр аккаунт навсегда', 'seo-settings': 'Изменил настройки поиска и Метрики', 'ads-settings': 'Изменил настройки рекламы', 'shop-cleared': 'Очистил витрину магазина', 'starter-settings': 'Изменил бесплатный старт', 'issue-confirmed': 'Подтвердил жалобу по сделке', 'issue-dismissed': 'Закрыл жалобу по сделке', 'deal-counted': 'Засчитал подозрительную сделку', 'deal-dropped': 'Не засчитал подозрительную сделку', 'tm-verified': 'Выдал галочку бренда', 'shop-approved': 'Одобрил витрину', 'shop-rejected': 'Вернул витрину на исправление', 'tm-rejected': 'Вернул заявку на галочку на исправление', 'tm-doc-viewed': 'Открыл документ заявки на галочку',
  'sales-ok': 'Проверил продажи: всё в порядке', 'sales-dropped': 'Снял неподтверждённые продажи', 'fraud-hide': 'Скрыл оценку за накрутку', 'fraud-undo': 'Вернул оценку', 'review-approved': 'Опубликовал отзыв', 'review-rejected': 'Отклонил отзыв', 'reply-approved': 'Опубликовал ответ на отзыв', 'reply-rejected': 'Отклонил ответ на отзыв', 'chat-joined': 'Подключился к чату', 'chat-closed': 'Завершил разговор в чате', 'chat-spam-approved': 'Снял запрет на новые диалоги', 'chat-spam-dismissed': 'Закрыл дело о рассылке'
};
const LOG_TONE = { 'promo-erid': 'ok', 'promo-stopped': 'bad', 'plan-stopped': 'bad', 'boost-stopped': 'bad', 'user-deactivated': 'bad', 'user-erased': 'bad', 'user-restored': 'ok', 'shop-cleared': 'bad', 'service-doc-ok': 'ok', 'service-doc-no': 'bad', 'biz-verified': 'ok', 'biz-rejected': 'bad', 'tm-verified': 'ok', 'tm-rejected': 'bad', 'shop-approved': 'ok', 'shop-rejected': 'bad', rejected: 'bad', 'appeal-denied': 'bad', 'user-blocked': 'bad', approved: 'ok', restored: 'ok', 'appeal-approved': 'ok', 'user-unblocked': 'ok' };
export function logRow(e) {
  const act = e.action === 'rejected' ? (e.data.from === 'pending' ? 'Отправил на исправление' : e.data.from === 'declined' ? 'Вернул из отклонённых на исправление' : 'Снял с публикации на исправление') : LOG_TEXT[e.action] || e.action;
  const target = e.listing ? html`<a href="/admin/l/${e.listing.id}">«${e.listing.title}»</a>`
    : '';
  const who = e.user && !e.listing ? html`<a href="/admin/u/${e.user.id}">${e.user.name}</a>` : '';
  const reason = e.data.reason || e.data.comment || e.data.text || (e.action === 'user-email' ? `${e.data.from} → ${e.data.to}` : '');
  return html`<div class="adm-log-row">
    <span class="adm-log-dot ${LOG_TONE[e.action] || ''}"></span>
    <div class="adm-log-body">
      <div><b>${act}</b> ${target} ${who}</div>
      ${reason ? html`<div class="adm-log-reason">${reason}</div>` : ''}
      <div class="muted adm-log-meta">${e.admin ? html`${ava(e.admin, 'sm')}${e.admin.name}` : 'модератор удалён'} · ${when(e.at)}</div>
    </div>
  </div>`;
}

export async function renderLogAdmin(box, q) {
  const adminId = q.get('admin') || '';
  const type = q.get('type') || '';
  const url = (over) => `/admin?${new URLSearchParams(Object.entries({ status: 'log', admin: adminId, type, ...over }).filter(([, v]) => v))}`;
  let offset = 0;
  const load = () => api('GET', `/api/admin/log?${new URLSearchParams({ admin: adminId, type, offset })}`);
  const d = await load();
  const TYPES = [['', 'Все'], ['listings', 'Объявления'], ['users', 'Пользователи'], ['support', 'Поддержка']];
  box.innerHTML = String(html`<div class="adm-head"><h1>Журнал действий</h1>
      <label class="sr" for="la">Модератор</label><select id="la" class="select adm-select"><option value="">Все модераторы</option>${d.admins.map((a) => html`<option value="${a.id}" ${String(a.id) === adminId ? raw('selected') : ''}>${a.name}</option>`)}</select></div>
    <div class="tabs adm-chips">${TYPES.map(([k, t]) => html`<a class="chip ${k === type ? 'active' : ''}" href="${url({ type: k })}">${t}</a>`)}</div>
    ${d.items.length ? html`<div class="adm-log panel" id="ll">${d.items.map(logRow)}</div>` : html`<div class="empty"><h3>Пока пусто</h3><p>Здесь появятся решения модераторов: кто, когда и почему.</p></div>`}
    <div class="more ${d.more ? '' : 'hidden'}"><button class="btn btn-soft btn-lg" type="button" id="lm">Показать ещё</button></div>`);
  $('#la').onchange = (e) => go(url({ admin: e.target.value }));
  const more = $('#lm');
  more.onclick = async () => {
    offset += 50;
    const n = await load();
    $('#ll').insertAdjacentHTML('beforeend', n.items.map((e) => String(logRow(e))).join(''));
    more.parentElement.classList.toggle('hidden', !n.more);
  };
}

function highlight(text, stems) {
  let out = ''; let pos = 0;
  for (const [a, b] of stemHits(text, stems)) { out += `${esc(text.slice(pos, a))}<mark>${esc(text.slice(a, b))}</mark>`; pos = b; }
  return raw(out + esc(text.slice(pos)));
}

const FIELD = { title: 'название', description: 'описание', category: 'категория', price: 'цена', priceUnit: 'единица цены', city: 'город', condition: 'состояние', delivery: 'доставка', bargain: 'торг', exchange: 'обмен', photos: 'фото', variants: 'цвета и размеры' };
const fieldVal = (k, v) => (k === 'category' ? catName(v) : k === 'price' ? price(v, '') : ['delivery', 'bargain', 'exchange'].includes(k) ? (v ? 'есть' : 'нет') : k === 'condition' ? CONDITION_LABEL[v] : v === '' ? '—' : String(v));
function eventText(e) {
  const d = e.data;
  switch (e.kind) {
    case 'created': return html`Создано${d.flags ? html` · <span class="warn-t">похоже на: ${d.flags}</span>` : ''}`;
    case 'edited': return html`Изменено и отправлено на проверку${Object.keys(d.changes || {}).length ? html`<ul class="tl-changes">${Object.entries(d.changes).map(([k, [a, b]]) => html`<li><strong>${FIELD[k] || k}:</strong> ${k === 'description' ? 'текст изменён' : k === 'variants' ? 'изменены' : k === 'photos' ? `${a} → ${b}` : html`${fieldVal(k, a)} → ${fieldVal(k, b)}`}</li>`)}</ul>` : ''}`;
    case 'status': return html`Автор: ${{ active: 'снова опубликовал', sold: 'отметил «продано»', archived: 'снял с публикации', deleted: 'удалил объявление (переписки сохранены)' }[d.status] || d.status}`;
    case 'stock': return `Автор: ${[d.color, d.size].filter(Boolean).join(', ')} — ${d.out ? 'нет в наличии' : 'снова в наличии'}`;
    case 'approved': return 'Опубликовано после проверки';
    case 'published': return 'Опубликовано в выбранное автором время';
    case 'expired': return 'Снято: прошло 30 дней';
    case 'renewed': return 'Опубликовано снова: автопубликация';
    case 'rejected': return html`<span class="danger-t">На исправление:</span> ${d.reason}`;
    case 'declined': return html`<span class="danger-t">Отклонено:</span> ${d.reason}`;
    case 'photos-edited': return `Модератор поправил фото: ${d.what}`;
    case 'appeal': return html`Апелляция: «${d.text}»`;
    case 'appeal-denied': return html`Отказ по апелляции: ${d.reason}`;
    case 'appeal-approved': return 'Апелляция одобрена, объявление опубликовано';
    case 'restored': return 'Восстановлено модератором';
    case 'report': return html`<span class="warn-t">Жалоба:</span> ${d.reason}${d.text ? html` — «${d.text}»` : ''}`;
    case 'reports-dismissed': return html`Жалобы закрыты (${d.count}): ${d.comment}`;
    case 'author-blocked': return html`<span class="danger-t">Автор заблокирован</span>`;
    case 'author-unblocked': return 'Автор разблокирован';
    default: return e.kind;
  }
}

// Модерация → проверка объявления «от и до».
// Проверка объявления: страница /admin/l/:id и правая колонка очереди на компьютере (вариант C) — одни и те же блоки.
function modParts(d) {
  const { listing: l, seller: u, events, reports } = d;
  const words = l.matches.flatMap((m) => m.words);
  const open = reports.filter((r) => !r.resolvedAt);
  // Фото → цвет варианта: подпись на фото, чтобы модератор видел, что цвету показано именно его фото.
  const colorOf = new Map((l.variants ? l.variants.items : []).flatMap((it) => it.photos.map((p) => [p, it.color])));
  const specs = [['Категория', catName(l.category)], ['Раздел', subName(l.subcategory) || '—'], ...(l.specs || []).map((x) => [x.label, x.value]),
    // 1.70.0: у объявления с вариантами — «от …», общая цена и все цвета с размерами, своими ценами и наличием.
    ...(l.variants ? [['Цена', `${priceFrom(l.price, l.priceUnit, l.variants.priceFrom)} · общая ${price(l.variants.base, l.priceUnit)}`], ['Цвета и размеры', listingVariantsText(l.variants, l.priceUnit)]] : [['Цена', price(l.price, l.priceUnit)]]),
    ['Город', l.city], ...(l.metro ? [['Метро', l.metro]] : []), ...(l.district ? [['Район', l.district]] : []), ...((l.specs || []).some((x) => x.label === 'Состояние') ? [] : [['Состояние', CONDITION_LABEL[l.condition]]]),
    ['Доставка', l.delivery ? 'Отправит по России' : 'Только встреча'], ['Создано', when(l.createdAt)], ['Изменено', when(l.updatedAt)],
    ['Просмотры', NF.format(l.views)], ['В избранном', NF.format(l.favCount)], ['Диалогов', NF.format(l.chats)]];
  // 16.12, вариант B: «Автопроверка» списком — красное (похоже на запрещённое, со словами), жёлтое (замечания), зелёное (чисто).
  const txt = `${l.title} ${l.description}`;
  const row = (r, body) => html`<li class="ma-row r-${r}"><span class="ma-ic">${ic(r === 'ok' ? 'check' : 'warn', 13, 2.6)}</span><span>${body}</span></li>`;
  const bad = l.matches.length; const warn = l.checks.length;
  const auto = html`<section class="panel mod-auto">
        <div class="ma-head"><h2>Автопроверка</h2><span class="ma-chip r-${bad ? 'bad' : warn ? 'warn' : 'ok'}">${bad ? `${bad} ${plural(bad, 'нарушение', 'нарушения', 'нарушений')}` : warn ? `${warn} ${plural(warn, 'замечание', 'замечания', 'замечаний')}` : 'Чисто'}</span></div>
        <ul class="ma-list">${l.matches.map((m) => {
  const found = [...new Set(stemHits(txt, m.words).map(([a, b]) => txt.slice(a, b)))];
  return row('bad', html`${m.title}: ${(found.length ? found : m.words).map((w) => html`<mark>${w}</mark> `)}`);
})}${l.checks.map((c) => row('warn', html`${c.text}${c.ref ? html` · <a href="/admin/l/${c.ref}" target="_blank">открыть</a>` : ''}`))}${bad || warn ? '' : row('ok', 'Ничего не нашла: запрещённых слов, контактов и повторов нет')}</ul>
        ${bad ? html`<p class="ma-foot">Слова подсвечены в тексте. Проверьте по <a href="/page/rules" target="_blank">правилам</a>.</p>` : ''}</section>`;
  const mtop = html`${photoTools(l, colorOf)}${auto}${docPanel(l)}`;
  const main = html`
        <h1 class="mod-title">${highlight(l.title, words)}</h1>
        ${l.video ? html`<div class="mod-video"><div class="mod-video-pl" data-mod-video></div><span class="muted">${ic('video', 16)}Видео — проверьте так же, как фото: только этот товар, без контактов и ссылок</span></div>` : ''}
        ${!l.video && l.videoInfo ? html`<div class="mod-video"><span class="muted">${ic('video', 16)}${l.videoInfo.state === 'failed' ? 'Видео не удалось обработать — покупатели его не увидят' : 'Видео ещё обрабатывается — обновите страницу через минуту, чтобы его проверить'}</span></div>` : ''}
        <section><h2 class="h2">Описание</h2><p class="desc">${l.description ? highlight(l.description, words) : html`<span class="muted">Описания нет</span>`}</p></section>
        <section><h2 class="h2">Характеристики</h2><div class="specs">${specs.map(([k, v]) => html`<div class="spec"><div class="k">${k}</div><div class="v">${v}</div></div>`)}</div></section>
        ${l.rejectReason && l.status === 'rejected' ? html`<div class="banner danger"><strong>${l.rejectFinal ? 'Отклонено насовсем' : 'Что исправить'}:</strong> ${l.rejectReason}</div>` : ''}
        ${l.appealAt ? html`<div class="banner warn"><strong>Апелляция автора:</strong> ${l.appealText}</div>` : ''}`;
  const sellerP = html`<div class="panel"><h2 class="h2" style="margin:0 0 12px">Продавец</h2>
          <div style="display:flex;gap:12px;align-items:center;margin-bottom:12px">${ava(u)}
            <div style="min-width:0;flex:1"><a href="/admin/u/${u.id}" style="font-weight:700">${u.name}</a><div class="muted" style="font-size:13px;word-break:break-all">${u.email}${u.emailVerified ? '' : ' · почта не подтверждена'}</div></div>
            ${u.avatar ? html`<button class="btn btn-line btn-sm" data-ava-remove="${u.id}">Убрать фото</button>` : ''}</div>
          <div class="kv">
            <span>Телефон</span><b>${u.phone || '—'}</b>
            <span>На сайте сейчас</span><b>${u.counts.active}</b>
            <span>На проверке</span><b>${u.counts.pending}</b>
            <span>Всего объявлений</span><b>${u.counts.total}</b>
            <span>Ждут исправления</span><b class="${u.counts.rejected ? 'danger-t' : ''}">${u.counts.rejected}</b>
            ${u.counts.declined ? html`<span>Отклонены</span><b class="danger-t">${u.counts.declined}</b>` : ''}
            <span>Жалобы на продавца</span><b class="${u.reportsAgainst ? 'warn-t' : ''}">${u.reportsAgainst}</b>
            <span>Статус</span><b class="${u.blocked ? 'danger-t' : ''}">${u.blocked ? 'заблокирован' : 'активен'}</b>
          </div>
          ${u.isAdmin ? '' : html`<button class="btn btn-line btn-sm btn-block" style="margin-top:14px" data-block="${u.id}" data-blocked="${u.blocked ? '1' : ''}">${u.blocked ? 'Разблокировать' : 'Заблокировать автора'}</button>`}
        </div>`;
  const reportsP = html`${reports.length ? html`<div class="panel"><h2 class="h2" style="margin:0 0 12px">Жалобы · ${reports.length}</h2>${reports.map((r) => html`<div class="report ${r.resolvedAt ? 'done' : ''}">
            <b>${r.reason}</b>${r.text ? html`<p>${r.text}</p>` : ''}<span class="muted">${r.user ? r.user.name : 'пользователь'} · ${when(r.at)}${r.resolvedAt ? ` · закрыта: ${r.resolution}` : ''}</span></div>`)}</div>` : ''}`;
  const historyP = html`<div class="panel"><h2 class="h2" style="margin:0 0 12px">История</h2>
          <ol class="timeline">${[...events].reverse().map((e) => html`<li><span class="tl-dot"></span><div>${eventText(e)}<div class="muted" style="font-size:12px;margin-top:2px">${when(e.at)}${e.actor ? ` · ${e.actor.name}${e.actor.isAdmin ? ' (модератор)' : ''}` : ''}</div></div></li>`)}</ol></div>`;
  const side = html`${sellerP}${reportsP}${historyP}`;
  // На проверке — три решения словами и цветом, как в очереди (pendCard); остальное — прежние кнопки.
  const decBar = html`<div class="mod-dec ${bad ? 'risky' : ''}"><button type="button" class="md-ok" data-restore="${l.id}" ${waitAttr(l)}>${ic('check', 17, 2.6)}Опубликовать</button><button type="button" class="md-fix" data-reject="${l.id}">На исправление</button><button type="button" class="md-no" data-decline="${l.id}">Отклонить</button></div>`;
  const changesP = changesPanel(d.edit, u); // 1.104.0: «Изменения» — что продавец изменил с последнего решения
  return { l, mtop, main, side, sellerP, reportsP, historyP, changesP, edit: d.edit, pending: l.status === 'pending', buttons: l.status === 'pending' ? decBar : modButtons({ ...l, reports: open.length }), back: l.status === 'pending' ? 'pending' : open.length ? 'reports' : l.status };
}

export async function viewAdminListing(id) {
  if (!requireAuth()) return;
  if (!S.user.isAdmin) { viewNotFound(); return; }
  const d = await api('GET', `/api/admin/listings/${id}`);
  const { l, mtop, main, sellerP, reportsP, historyP, changesP, edit, pending, buttons, back } = modParts(d);
  setTitle(`Проверка: ${l.title}`);
  const nextUrl = d.next ? `/admin/l/${d.next}` : '/admin?status=pending';
  const tab = (k, t, on) => html`<button type="button" role="tab" data-mt="${k}" aria-selected="${on ? 'true' : 'false'}" class="${on ? 'on' : ''}">${t}</button>`;
  // 16.12, вариант B: на телефоне — вкладки «Объявление / Продавец / История» и решение панелью внизу; на компьютере всё видно сразу.
  app.innerHTML = String(html`<div class="wrap mod-page mod-b">
    ${pageCover({ title: 'Проверка объявления', back: `/admin?status=${back}`, icon: 'inbox', tone: 'blue' })}
    <div class="mod-top">
      <span class="tag ${l.status === 'active' ? 'accent' : l.status === 'rejected' ? 'danger' : ''}">${statusLabel(l)}</span>
      <span class="muted" style="font-size:14px">№ ${l.id}</span>
      <span style="flex:1"></span>
      ${l.status === 'active' ? html`<a class="btn btn-line btn-sm" href="/l/${l.id}" target="_blank">Открыть на сайте</a>` : ''}
      <a class="btn btn-soft btn-sm" href="${nextUrl}">${d.next ? 'Следующее в очереди' : 'В очередь'}${ic('right', 18)}</a>
    </div>
    <div class="mod-grid">
      <div class="mod-main">${mtop}
        <div class="mod-tabs${edit ? ' four' : ''}" role="tablist" aria-label="Что показать">${edit ? tab('chg', html`Изменения<i class="mt-n">${edit.count}</i>`, true) : ''}${tab('main', `Объявление${d.reports.length ? ` · ${d.reports.length}` : ''}`, !edit)}${tab('seller', 'Продавец')}${tab('hist', 'История')}</div>
        ${edit ? html`<div class="mod-pane on" data-mp="chg">${changesP}</div>` : ''}
        <div class="mod-pane ${edit ? '' : 'on'}" data-mp="main">${main}${reportsP}</div>
      </div>
      <aside class="mod-side">
        <div class="panel mod-actions ${pending ? 'has-bar' : ''}"><h2 class="h2" style="margin:0">Решение</h2>
          <div class="mod-btns">${buttons}</div>
          <p class="muted" style="margin:0;font-size:13px">После решения откроется следующее объявление из очереди.</p></div>
        <div class="mod-pane" data-mp="seller">${sellerP}</div>
        <div class="mod-pane" data-mp="hist">${historyP}</div>
      </aside>
    </div>
    ${pending ? html`<div class="mod-mbar">${buttons}</div>` : ''}
  </div>`);
  $$('[data-mt]', app).forEach((b) => {
    b.onclick = () => {
      $$('[data-mt]', app).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); });
      $$('[data-mp]', app).forEach((x) => x.classList.toggle('on', x.dataset.mp === b.dataset.mt));
    };
  });
  // После решения — сразу следующее объявление из очереди; после правки фото — это же объявление заново.
  mountModVideo(app, l);
  bindModActions(app, () => go(nextUrl, true));
  bindPhotoTools(app, () => render()); bindDocs(app, () => render(), () => go(nextUrl, true));
}

// Правая колонка очереди на компьютере: объявление целиком, решение — в панели снизу. after — что открыть после решения.
export async function renderModPane(el, id, after) {
  let d;
  try { d = await api('GET', `/api/admin/listings/${id}`); } catch (e) { el.innerHTML = String(html`<div class="empty"><p>${e.message}</p></div>`); return; }
  const { l, mtop, main, side, changesP, buttons } = modParts(d);
  el.innerHTML = String(html`<div class="adm-pane-body">
      <div class="adm-pane-top"><span class="tag ${l.status === 'active' ? 'accent' : l.status === 'rejected' ? 'danger' : ''}">${statusLabel(l)}</span><span class="muted">№ ${l.id}</span><span style="flex:1"></span><a class="btn btn-line btn-sm" href="/admin/l/${l.id}">Открыть целиком</a></div>
      ${changesP}${mtop}${main}${side}</div>
    <div class="adm-pane-bar">${buttons}</div>`);
  mountModVideo(el, l);
  bindModActions(el, after);
  bindPhotoTools(el, () => renderModPane(el, id, after)); bindDocs(el, () => renderModPane(el, id, after), after);
}

// Модерация → Поддержка: диалоги слева, чат и карточка пользователя справа.
// Модерация → Версия сайта: что работает сейчас и как прошло последнее автообновление из ветки release.
export function renderSiteAdmin(box, u) {
  const at = (iso) => (iso ? when(Date.parse(iso)) : '—');
  const stale = u && u.checkedAt && Date.now() - Date.parse(u.checkedAt) > 10 * 60 * 1000;
  const row = (k, v, bad) => html`<div style="display:flex;gap:16px;justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--line);font-size:15px">
    <span class="muted" style="flex:none">${k}</span><span style="text-align:right;min-width:0;overflow-wrap:anywhere;${bad ? 'color:var(--danger);font-weight:600' : ''}">${v}</span></div>`;
  box.innerHTML = String(html`<div class="panel" style="max-width:760px">
    ${u && u.enabled ? html`
      ${u.version ? html`<div style="font-size:30px;font-weight:800;letter-spacing:-0.03em;margin:4px 0 6px">V${u.version}</div>` : ''}
      ${row('Работает', u.commit ? `${u.version ? `V${u.version} · ` : ''}${u.commit}${u.subject ? ` — ${u.subject}` : ''}` : '—')}
      ${row('Установлена', at(u.updatedAt))}
      ${row('Автообновление', u.checkError || (stale ? `нет проверок с ${at(u.checkedAt)} — проверьте службу torgana-update` : `ветка ${u.branch}, проверка каждые 30 секунд · последняя ${at(u.checkedAt)}`), !!(u.checkError || stale))}
      ${u.lastError ? html`<div class="banner danger" style="margin-top:16px">${u.lastError} · ${at(u.failedAt)}. Эта версия больше не ставится — выпустите исправление в ${u.branch}.</div>` : ''}`
    : html`<p class="muted" style="margin:0 0 8px">Автообновление ещё ни разу не запускалось на этом сервере.</p>`}
    <p class="muted" style="margin:16px 0 0;font-size:14px">Как выпустить: в GitHub слейте pull request <strong>main → ${u && u.branch ? u.branch : 'release'}</strong> (кнопка Merge). Название — номер версии и что изменилось, например «1.1.0: …». Сервер проверит новую версию на временной базе, сделает копию базы и перезапустит сайт. Если что-то не так — останется прежняя версия.</p>
  </div>`);
}
