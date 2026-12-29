// Размещение и правка объявления: три шага, фото и видео, характеристики, черновик.
// Части: editor-media (фото, видео), editor-attrs (раздел, характеристики, VIN), editor-variants (цвета и размеры, 1.70.0),
// editor-deal (категория, цена, метро), editor-ready (готовность, советы, черновик).
import { doneScreen, morph } from './figdone.js';
import { $, $$, CONDITION_CATS, NF, S, api, app, dateShort, html, raw, rub, subOf, when } from './core.js';
import { catIc, ic } from './icons.js';
// 20.12, вариант Б владельца: разделы при подаче — «На полке», как на главной: объёмная картинка стоит на плитке и
// выглядывает за верх, название снизу; длинные названия — короче, чтобы не рвались посреди слова.
const CAT_3D = new Set(['transport', 'realty', 'jobs', 'services', 'electronics', 'personal', 'home', 'hobby', 'collectibles', 'animals', 'business']);
const ED_SHORT = { home: 'Дом и дача', collectibles: 'Коллекции' };
import { confirmModal, toast } from './ui.js';
import { go, requireAuth, setCleanup, setTitle, viewNotFound } from './router.js';
import { BOOST, bindBoostPicker, boostBusy, boostOn, boostPay, boostPicker, boostPrices, boostQuote } from './boost.js';
import { metrikaGoal } from './layout.js';
import { onIphone, openStore } from './appinvite.js';
import { mediaPart } from './editor-media.js';
import { attrsPart } from './editor-attrs.js';
import { dealPart } from './editor-deal.js';
import { variantsPart, varsFrom } from './editor-variants.js';
import { agreeBody, agreeRow, agreeSent, bindAgree } from './agree.js';
import { ED_STEPS, draftClose, draftDrop, draftLoad, draftWrote, readyPart } from './editor-ready.js';
import { loadDrafts, pickDraft } from './myarchive.js';
import { catPart } from './editor-cat.js';
import { docsPart } from './editor-docs.js';

// Отпечаток фото (dHash, 64 бита): одинаковые снимки дают почти одинаковый отпечаток даже после пересжатия.
// Нужен модератору — подсказать, что фото уже есть у другого продавца.
export function photoHash(src) {
  const c = document.createElement('canvas');
  c.width = 9; c.height = 8;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, 9, 8);
  const px = ctx.getImageData(0, 0, 9, 8).data;
  const g = (x, y) => { const i = (y * 9 + x) * 4; return px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114; };
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += g(x, y) > g(x + 1, y) ? '1' : '0';
  return bits.match(/.{4}/g).map((b) => parseInt(b, 2).toString(16)).join('');
}

// Удаление объявления — одно для страницы объявления и «Моих объявлений». С сайта пропадает, переписки остаются (1.42.0).
export async function deleteListing(id) {
  if (!(await confirmModal('Удалить объявление?', 'Объявление пропадёт с сайта, вернуть его нельзя. Переписки с покупателями сохранятся — в них будет пометка «Объявление удалено».', 'Удалить', true))) return false;
  try { await api('DELETE', `/api/listings/${id}`); toast('Объявление удалено'); return true; } catch (e) { toast(e.message, true); return false; }
}

// ================= новое объявление и правка =================
// Три шага по одному на экране: фото и видео, «что и сколько» (раздел, цена, город, описание), отправка (сразу или в выбранное время).
// Сверху полоска шагов — можно перейти к любому; «Далее» проверяет обязательное на текущем шаге.
// На компьютере справа — превью карточки, что осталось заполнить и кнопка; на телефоне внизу «‹» и «Далее» вместо нижнего меню.
const UNIT_SHORT = { мес: 'за мес', шт: 'за шт' }; // на телефоне — все в одну строку, как в приложении
const UNIT_LABEL = { '': 'за всё', мес: 'в месяц', сутки: 'за сутки', час: 'за час', 'м²': 'за м²', шт: 'за штуку' };
// Публикация в выбранное время: дни на 30 вперёд и время с шагом 30 минут — по Москве (UTC+3 круглый год).
const MSK = 3 * 3600 * 1000;
const mskDay = (ts) => new Date(ts + MSK).toISOString().slice(0, 10);
const mskTs = (day, time) => Date.parse(`${day}T${time}:00Z`) - MSK;
const dayLabelLong = (day) => { const t = new Date(`${day}T12:00:00Z`).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' }); return t[0].toUpperCase() + t.slice(1); };

const autoNote = (on) => (on ? 'Через 30 дней выложим с новой датой' : 'Через 30 дней уйдёт в Архив'); // 1.139.0

// Разметка страницы: шапка, полоска шагов, три шага формы, панель справа (компьютер) и нижняя панель (телефон).
function editorPage({ l, src, st, draft, sendLabel, canSchedule, canBoost }) {
  const rules = S.config.listingRules || { on: false, loose: [] }; // 1.106.0: цена, описание, сколько фото
  const units = S.config.priceUnits || [''];
  const at0 = src.publishAt && src.publishAt > Date.now() ? src.publishAt : null;
  const tomorrow10 = mskTs(mskDay(Date.now() + 24 * 3600 * 1000), '10:00');
  const days = Array.from({ length: 31 }, (_, i) => mskDay(Date.now() + i * 24 * 3600 * 1000));
  const times = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  const atDay = mskDay(at0 || tomorrow10);
  const atClock = new Date((at0 || tomorrow10) + MSK).toISOString().slice(11, 16);
  const busyBoost = boostBusy(l && l.boost);
  const step = (n, sid, title, sub, body) => html`<section class="ed-step" id="${sid}"><div class="ed-step-h"><span class="ed-kick">Шаг ${n} из ${ED_STEPS.length} · ${ED_STEPS[n - 1][1]}</span><h2>${title}</h2>${sub ? html`<p>${sub}</p>` : ''}</div><div class="ed-err" role="alert" hidden></div>${body}
    <div class="ed-nav">${n > 1 ? html`<button type="button" class="btn btn-soft" data-prev>${ic('left', 18, 2)}Назад</button>` : html`<span></span>`}${n < ED_STEPS.length
  ? html`<button type="button" class="btn btn-dark" data-next>Далее${ic('right', 18, 2)}</button>`
  : html`<button type="button" class="btn btn-accent" data-submit>${sendLabel}</button>`}</div></section>`;
  const opt = (name, icon, title, sub, on, id = '') => html`<label class="ed-opt" id="${id || name}-opt"><span class="ed-opt-top"><span class="ed-opt-ic">${ic(icon, 20)}</span><input type="checkbox" ${id ? raw(`id="${id}"`) : raw(`name="${name}"`)} ${on ? raw('checked') : ''}></span><b>${title}</b><small>${sub}</small></label>`;
  return String(html`<div class="wrap ed">
    <div class="ed-head">
      <a class="pf-back" href="${l ? `/l/${l.id}` : '/'}" ${l ? '' : raw('data-ed-back')}>${ic('left', 18, 2)}${l ? 'К объявлению' : 'Назад'}</a>
      <h1><span class="ed-h-pc">${l ? 'Редактирование' : 'Новое объявление'}</span><span class="ed-h-m" id="ed-mh"></span></h1>
      <p>${l ? 'После сохранения объявление снова проверит модератор — обычно несколько часов. Пока идёт проверка, его не видно в поиске.' : 'Бесплатно и без лимитов. Каждое объявление проверяет модератор — обычно это несколько часов.'}</p>
      ${draft ? html`<div class="ed-draft">${ic('refresh', 15, 2.2)}<span>${draft.source === 'ios' ? 'Черновик с iPhone' : 'Черновик'} от ${when(draft.at)}</span><button type="button" id="draft-drop">Удалить</button></div>` : ''}
    </div>
    <nav class="ed-steps" aria-label="Шаги">${ED_STEPS.map(([sid, t], i) => html`<button type="button" data-step="${i}" aria-controls="${sid}" aria-label="Шаг ${i + 1}: ${t}"><i></i><span>${ic('check', 14, 2.6)}${t}</span></button>`)}</nav>
    <div class="ed-line"><b id="ed-ml"></b><span id="ed-kept" hidden>${ic('check', 13, 2.6)}Черновик сохранён</span></div>
    <div class="ed-grid">
      <form id="ed" class="ed-form" novalidate>
        ${step(1, 's-cat', 'Что продаёте?', 'Напишите пару слов — подскажем раздел. Или выберите сами.', html`
          <div class="ed-q"><label class="sr" for="cat-q">Что продаёте</label>${ic('search', 19, 2.2)}<input id="cat-q" class="input" autocomplete="off" enterkeyhint="search" placeholder="Например: айфон, диван, няня"><button type="button" class="ed-q-x hidden" id="cat-q-x" aria-label="Стереть">${ic('close', 15, 2.4)}</button></div>
          <div class="ed-found hidden" id="cat-found" aria-live="polite"></div>
          <div class="ed-lbl" id="cat-lbl">Или выберите раздел</div>
          <div class="ed-cats-w"><div class="ed-cats" role="radiogroup" aria-label="Категория">
            ${S.config.categories.map((c) => html`<button type="button" role="radio" aria-checked="false" data-cat="${c.id}" title="${c.name}"><span class="ed-cat-pic" aria-hidden="true">${CAT_3D.has(c.id) ? html`<img src="/assets/pics/cat-${c.id}.webp" alt="" decoding="async">` : html`<span class="ed-cat-ic ic3d c-${c.id}">${catIc(c.id, 22)}</span>`}</span><span class="ed-cat-n">${ED_SHORT[c.id] || c.name}</span></button>`)}</div></div>
          <div class="hidden" id="sub-field"><div id="subs"></div></div>`)}
        ${step(2, 's-photos', 'Фото и видео', rules.on ? `От ${rules.minPhotos} до 10 фото (с несколькими цветами — до 20) и одно видео до минуты. Первое фото — обложка в поиске.` : 'До 10 фото (с несколькими цветами — до 20) и одно видео до минуты. Первое фото — обложка в поиске.', html`${rules.on ? html`<p class="ed-good">${ic('camera', 16, 2)}<span><b>Качественные фото</b> — чёткие и светлые, лучше при дневном свете: товар целиком, детали, недостатки. Тёмные, размытые и чужие фото модератор не пропустит.</span></p>` : ''}<div id="photos"></div><div id="video-slot"></div>
          <input type="file" id="file" accept="image/jpeg,image/png,image/webp" multiple class="sr" tabindex="-1">
          <input type="file" id="vfile" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" class="sr" tabindex="-1">`)}
        ${step(3, 's-specs', 'Характеристики', 'Главное о товаре — по этим полям покупатели ищут в фильтрах.', html`
          <div class="ed-attrs hidden" id="attrs"></div>
          <div class="vr hidden" id="variants"></div>
          <div class="ed-autot hidden" id="auto-title" aria-live="polite"></div>
          <div class="field hidden" id="cond-field"><span class="label">Состояние</span><div class="ed-seg" role="radiogroup" aria-label="Состояние">
            ${[['new', 'Новое'], ['used', 'Б/у'], ['', 'Не указывать']].map(([v, t]) => html`<button type="button" role="radio" data-cond="${v}">${t}</button>`)}</div></div>
          <details class="ed-more" id="ed-more"><summary><span class="em-ic">${ic('sparkle', 20, 1.9)}</span><span class="eb-t"><b>Дополнительно</b><small id="more-sub">характеристики и VIN — по желанию</small></span><span class="em-open">${ic('down', 18, 2)}</span></summary>
            <div class="ed-more-in">
              <div class="ed-attrs hidden" id="attrs-more"></div>
              <div id="vin-slot"></div>
            </div>
          </details>`)}
        ${step(4, 's-price', 'Цена и описание', 'Подскажем цену по похожим объявлениям.', html`
          <div class="field ed-price"><label class="label" for="price">Цена</label>
          <div class="ed-money"><label class="sr" for="price">Цена в рублях</label><input id="price" name="price" class="input" inputmode="numeric" autocomplete="off" placeholder="0" value="${src.price !== null && src.price !== undefined && src.price !== '' ? NF.format(Number(String(src.price).replace(/\D/g, ''))) : ''}"><span>₽</span></div>
          ${units.length > 1 ? html`<div class="ed-seg ed-units" role="radiogroup" aria-label="За что цена">${units.map((u) => html`<button type="button" role="radio" data-unit="${u}"><i class="u-l">${UNIT_LABEL[u] || `за ${u}`}</i><i class="u-s">${UNIT_SHORT[u] || `за ${u || 'всё'}`}</i></button>`)}</div>` : ''}
          <div class="ed-hint hidden" id="price-hint"></div>
          </div>
          <div class="ed-opts ed-deal" role="group" aria-label="Условия сделки">
            ${opt('bargain', 'tag', 'Торг уместен', 'Покупатели смогут предложить свою цену', src.bargain !== false)}
            ${opt('exchange', 'refresh', 'Возможен обмен', 'Покажем «Обмен» в объявлении и фильтрах', !!src.exchange)}
            ${opt('delivery', 'truck', 'Доставка по России', 'Отправлю покупателю', !!src.delivery)}
            ${opt('', 'info', 'Цена договорная', 'Цену не показываем — договоритесь в чате', st.negotiable, 'neg')}
          </div>
          <div class="field"><label for="city">Город</label>
            <div class="ed-icon-input">${ic('pin', 18)}<input id="city" name="city" class="input" data-cities autocomplete="off" value="${src.city || S.city || ''}" placeholder="Начните вводить город"></div></div>
          <div class="ed-where2">
          <div class="field hidden" id="metro-field"><label for="metro">Метро</label>
            <select id="metro" name="metro" class="select"><option value="">Не указывать</option></select></div>
          <div class="field"><span class="label">Место на карте <small class="muted">— улица или район</small></span>
            <button type="button" class="input ed-place" data-place>${ic('pin', 18)}<span></span><i>${ic('right', 16, 2.2)}</i></button></div>
          </div>
          <div class="field"><label for="desc">Описание ${rules.on ? html`<small class="muted">— от ${rules.minDesc} символов</small>` : html`<small class="muted">— по желанию</small>`}</label>
          <div class="ed-tips" id="desc-tips" aria-label="Что написать"></div>
          <div class="ed-input"><label for="desc" class="sr">Описание</label><textarea id="desc" name="description" class="textarea" maxlength="4000" placeholder="Состояние, комплектация, причина продажи, особенности">${src.description || ''}</textarea><span class="ed-count" id="desc-count"></span></div></div>
          <div class="ed-doc hidden" id="ed-doc"></div>`)}
        ${step(5, 's-publish', 'Проверка', l && l.status === 'active' && l.expiresAt ? `Так увидят покупатели · опубликовано до ${dateShort(l.expiresAt)}` : 'Так увидят покупатели · 30 дней бесплатно', html`
          <ul class="rvc" id="rv-check"></ul>
          <div class="ed-advice hidden" id="advice"></div>
          <div class="rv" id="review"></div>
          ${canSchedule ? html`<fieldset class="ed-when"><legend class="sr">Когда опубликовать</legend>
            <div class="ed-seg">
              <label><input type="radio" name="pub-when" value="now" ${at0 ? '' : raw('checked')}><span>${ic('bolt', 16, 2)}Сразу</span></label>
              <label><input type="radio" name="pub-when" value="later" ${at0 ? raw('checked') : ''}><span>${ic('clock', 16, 2)}Позже</span></label>
            </div>
            <div class="ed-when-at ${at0 ? '' : 'hidden'}" id="when-at">
              <div class="field"><label for="w-day">День</label><select id="w-day" class="select">${days.map((d) => html`<option value="${d}" ${d === atDay ? raw('selected') : ''}>${dayLabelLong(d)}</option>`)}</select></div>
              <div class="field"><label for="w-time">Время, МСК</label><select id="w-time" class="select">${times.map((t) => html`<option value="${t}" ${t === atClock ? raw('selected') : ''}>${t}</option>`)}</select></div>
            </div>
          </fieldset>` : ''}
          <label class="switch my-auto"><span><b>Публиковать снова автоматически</b><small id="auto-t">${autoNote(src.autoRenew)}</small></span><input type="checkbox" role="switch" name="autoRenew" ${src.autoRenew ? 'checked' : ''}><span class="track"></span></label>
          ${canBoost ? html`<details class="ed-boost" id="ed-boost"><summary><span class="eb-ic">${ic('bolt', 18, 2.2)}</span><span class="eb-t"><b>Продвинуть</b><small>по желанию · 7 дней</small></span>${(() => { const from = `от ${rub(Math.min(...BOOST.filter(([k]) => !busyBoost[k]).map(([k]) => boostPrices()[k])))}`; return html`<em id="eb-sum" data-from="${from}">${from}</em>`; })()}${ic('down', 18, 2)}</summary>
            ${boostPicker(busyBoost)}
            <p class="ed-boost-note">${ic('lock', 13, 2)}Не опубликуем за 7 дней — вернём деньги</p></details>` : ''}
          ${agreeRow('объявления')}
          <p class="ed-rules muted">Отправляя, вы принимаете <a href="/page/rules">правила</a><span id="paid-terms" class="hidden"> и <a href="/page/terms#paid">условия платных услуг</a></span></p>`)}
      </form>
      <aside class="ed-side">
        <div class="ed-panel">
          <div class="ed-preview-h">Так увидят в поиске</div>
          <div class="ed-preview" id="preview" aria-hidden="true"></div>
          <div class="ed-ready"><div class="ed-ready-h"><b id="ready-n"></b><span id="ready-t"></span></div><div class="ed-bar-track"><i id="ready-bar"></i></div>
            <ul class="ed-check" id="check"></ul><small class="ed-req">* обязательно, остальное — по желанию</small></div>
          <div class="ed-advice side hidden" id="advice-side"></div>
          <button type="button" class="btn btn-dark btn-lg btn-block" data-submit>${sendLabel}</button>
          <a class="btn btn-soft btn-block" href="${l ? `/l/${l.id}` : '/profile'}">Отмена</a>
        </div>
      </aside>
    </div>
    <div class="ed-dock"><button type="button" class="icon-btn" data-prev aria-label="Назад">${ic('left', 20, 2)}</button><button type="button" class="btn btn-dark" data-next id="dock-next">Далее</button><button type="button" class="btn btn-accent" data-submit id="dock-send">${l ? 'Сохранить' : 'На проверку'}</button></div>
  </div>`);
}

export async function viewEditor(id, q) {
  if (!requireAuth()) return;
  let l = null;
  if (id) {
    const data = await api('GET', `/api/listings/${id}`);
    if (!data.listing.isOwner) { viewNotFound(); return; }
    if (data.listing.rejectFinal) { go(`/l/${id}`, true); return; } // 1.82.0: отклонено насовсем — править нельзя
    l = data.listing;
  }
  setTitle(l ? 'Редактирование' : 'Новое объявление');
  // 1.139.0: /new?draft=N — продолжить этот черновик; просто /new, а черновики есть — сначала спросим (pickDraft ниже).
  const want = l ? 0 : Number(q && q.get('draft')) || 0;
  const [draft, others] = l ? [null, []] : await Promise.all([draftLoad(want), want || (q && q.get('fresh')) ? [] : loadDrafts()]);
  // 1.70.0: у объявления с вариантами в поле «Цена» — общая цена (variants.base), а не самая низкая из вариантов.
  const basePrice = l && l.variants ? l.variants.base : l ? l.price : null;
  const src = l ? { ...l, price: basePrice, photos: l.photos.map((u) => ({ file: u.split('/').pop(), url: u })), negotiable: basePrice === null } : draft || {};
  // Видео: сохраняем по имени файла (videoFile); video — адрес для показа, после перекодирования это уже не сам файл.
  const srcVideo = l ? (l.videoFile ? { file: l.videoFile, url: l.video, info: l.videoInfo, duration: (l.videoInfo && l.videoInfo.duration) || 0 } : null) : (src.video && src.video.file ? src.video : null);
  const st = {
    photos: (src.photos || []).filter((p) => p.file),
    category: src.category || '', condition: src.condition || '', priceUnit: src.priceUnit || '',
    sub: src.subcategory || '', attrs: { ...(src.attrs || {}) }, vars: varsFrom(src), video: srcVideo,
    place: { text: src.district || '', point: src.point || null }, negotiable: !!src.negotiable, busy: 0, tried: false, vin: src.vin || '',
    // Правка своего объявления открывается на «Проверке» — как в приложении: видно всё сразу.
    step: l ? ED_STEPS.length - 1 : Math.min(Math.max(Number(src.step) || 0, 0), ED_STEPS.length - 1)
  };
  const sendLabel = l ? 'Сохранить' : 'Отправить на проверку';
  // Время публикации выбирают, пока объявление ещё не опубликовано.
  const canSchedule = !l || ['pending', 'scheduled', 'rejected'].includes(l.status);
  // Продвижение: когда оплата подключена и объявление ещё можно показать (не продано и не снято).
  const canBoost = boostOn() && (!l || ['active', 'pending', 'scheduled', 'rejected'].includes(l.status));
  st.boost = { xl: false, frame: false, tagsOn: false, tags: [] };
  app.innerHTML = editorPage({ l, src, st, draft, sendLabel, canSchedule, canBoost });
  document.body.classList.add('editing');
  const form = $('#ed');
  // Части редактора общаются через ed: каждая добавляет в него свои функции, вызовы — ed.имя() в момент вызова.
  const ed = { st, l, src, form, sendLabel };
  Object.assign(ed, mediaPart(ed), attrsPart(ed), variantsPart(ed), dealPart(ed), readyPart(ed), catPart(ed), docsPart(ed));

  // Не form.when: у элементов в браузерах появился свой метод when() (Observable API).
  const laterOn = () => canSchedule && !!$('input[name="pub-when"][value="later"]:checked');
  const body = () => ({
    title: ed.titleOf(), category: st.category, condition: CONDITION_CATS.has(st.category) ? st.condition : '',
    price: st.negotiable ? '' : ed.priceDigits(), priceUnit: st.priceUnit, city: form.city.value.trim(),
    delivery: form.delivery.checked, description: form.description.value.trim(),
    photos: st.photos.filter((p) => p.file).map((p) => p.file),
    subcategory: st.sub, attrs: st.attrs, variants: ed.variantsBody(), metro: $('#metro-field').classList.contains('hidden') ? '' : form.metro.value,
    district: st.place.text, point: st.place.point, video: st.video && st.video.file ? st.video.file : '',
    bargain: form.bargain.checked, exchange: form.exchange.checked, vin: st.sub === 'cars' ? st.vin : '',
    publishAt: laterOn() ? mskTs($('#w-day').value, $('#w-time').value) : null, autoRenew: form.autoRenew.checked
  });
  ed.body = body;
  form.description.oninput = ed.changed;
  form.delivery.onchange = ed.changed;
  form.bargain.onchange = ed.changed;
  form.exchange.onchange = ed.changed;
  form.autoRenew.onchange = () => { $('#auto-t').textContent = autoNote(form.autoRenew.checked); ed.changed(); };
  if (canSchedule) {
    $$('input[name="pub-when"]').forEach((r) => { r.onchange = () => { $('#when-at').classList.toggle('hidden', !laterOn()); ed.changed(); }; });
    $('#w-day').onchange = ed.changed; $('#w-time').onchange = ed.changed;
  }

  // ---------- шаги ----------
  // check — «Далее» не пускает дальше, пока на текущем шаге не заполнено обязательное.
  function goStep(i, check = false) {
    const sid = ED_STEPS[st.step][0];
    if (check && i > st.step && ed.ERR[sid] && ed.ERR[sid](body())) { st.tried = true; ed.changed(); ed.focusErr(sid); return; }
    st.step = i;
    ED_STEPS.forEach(([x], k) => $(`#${x}`).classList.toggle('cur', k === i));
    $$('[data-step]').forEach((x) => { const on = Number(x.dataset.step) === i; x.classList.toggle('cur', on); if (on) x.setAttribute('aria-current', 'step'); else x.removeAttribute('aria-current'); });
    const last = i === ED_STEPS.length - 1;
    $('#ed-mh').textContent = last ? (l ? 'Изменения' : 'Всё верно?') : i ? ED_STEPS[i][1] : 'Что продаёте?';
    $('#ed-ml').textContent = `Шаг ${i + 1} из ${ED_STEPS.length} · ${ED_STEPS[i][1]}`;
    $('#dock-next').innerHTML = last || l ? 'Далее' : String(html`Далее<i> · ${ED_STEPS[i + 1][1]}</i>`);
    $('.ed-dock [data-prev]').classList.toggle('hidden', !i); // 1.55.0: на первом шаге «Назад» нет — «Далее» на всю ширину, без пустого места слева
    $('#dock-next').classList.toggle('hidden', last);
    $('#dock-send').classList.toggle('hidden', !l && !last);
    ed.changed();
    const top = $('.ed-steps').getBoundingClientRect().top + window.scrollY - 84;
    if (window.scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
  }
  $$('[data-next]').forEach((b) => { b.onclick = () => goStep(Math.min(st.step + 1, ED_STEPS.length - 1), true); });
  $$('[data-prev]').forEach((b) => { b.onclick = () => goStep(Math.max(st.step - 1, 0)); });
  // 17.12 (видео владельца): «Назад» в новом объявлении — туда, откуда открыли «+», а не в «Мои объявления».
  // На телефоне «‹» — к предыдущему шагу, с первого — со страницы (как в приложении).
  { const eb = $('[data-ed-back]'); if (eb) eb.onclick = (e) => { if (st.step && matchMedia('(max-width: 760px)').matches) { e.preventDefault(); goStep(st.step - 1); } else if (S.from) { e.preventDefault(); history.back(); } }; }
  $$('[data-step]').forEach((b) => { b.onclick = () => goStep(Number(b.dataset.step), true); });
  const dd = $('#draft-drop');
  if (dd) dd.onclick = async () => { await draftDrop(); go('/new?fresh=1', true); };
  ed.goStep = goStep;

  // ---------- отправка ----------
  let sending = false;
  const submit = async () => {
    if (sending) return;
    if (st.busy) { toast('Подождите, фото ещё загружаются', true); return; }
    if (st.video && st.video.uploading) { toast(`Видео ещё загружается — ${Math.round((st.video.progress || 0) * 100)}%. Подождите немного`, true); return; }
    st.tried = true;
    sending = true; // пока ждём название с сервера, второе нажатие не отправит дважды
    await ed.autoNow(); // название — свежее, с сервера (1.71.0)
    const b = body(); await ed.docNow(b);
    const bad = Object.keys(ed.ERR).find((sid) => ed.ERR[sid](b));
    ed.changed();
    if (bad) { sending = false; goStep(ED_STEPS.findIndex(([sid]) => sid === bad)); ed.focusErr(bad); return; }
    $$('[data-submit]').forEach((x) => { x.disabled = true; });
    try {
      await ed.docSave(); // 1.144.0: лицензия — до объявления, иначе сервер его не примет
      // Своё название не шлём: сервер соберёт его из характеристик (непустое — признак старого клиента, lib/listings.js).
      const send = { ...b, ...agreeBody(), title: '', ...(l ? {} : { draftId: await draftClose() }) };
      const go5 = $('#dock-send'); const press = go5 && go5.offsetWidth ? go5 : null;
      const post = () => (l ? api('PATCH', `/api/listings/${l.id}`, send) : api('POST', '/api/listings', send));
      const r = press ? await morph(press, post, { aside: [$('.ed-dock [data-prev]')] }) : await post();
      st.sent = true; agreeSent();
      if (!l) { draftDrop(); metrikaGoal('listing_published'); }
      const lid = l ? l.id : r.id;
      if (canBoost && boostQuote(st.boost).any) {
        // Объявление сохранено — дальше страница оплаты ЮKassa. Не открылась — продвинуть можно позже из «Моих объявлений».
        try { await boostPay(lid, st.boost); return; } catch (ex) { toast(`Объявление отправлено, но оплата не открылась: ${ex.message}`, true); go(`/l/${lid}`, true); return; }
      }
      if (l) { toast(b.publishAt ? 'Отправлено на проверку — опубликуем в выбранное время' : 'Отправлено на проверку модератору'); go(`/l/${lid}`, true); return; }
      const photo = (st.photos.find((p) => p.url) || {}).url || '';
      doneScreen({ fig: 'card', photo, title: 'Отправили на проверку', sub: b.publishAt ? 'Модератор проверит объявление, и мы опубликуем его в выбранное время.' : 'Модератор проверит объявление и опубликует его. Мы пришлём уведомление.',
        buttons: [['Мои объявления', () => go('/profile?status=pending', true)], b.category === 'services' && !S.user.business ? ['Указать статус: самозанятый, ИП', () => go('/profile/settings#s-biz', true)] : ['Подать ещё', () => go('/new?fresh=1', true)], ...(onIphone ? [['Скачать приложение', openStore]] : [])] });
    } catch (ex) {
      toast(ex.message, true);
      sending = false;
      $$('[data-submit]').forEach((x) => { x.disabled = false; });
    }
  };
  form.onsubmit = (e) => { e.preventDefault(); submit(); };
  bindAgree($('#s-publish'), ed.changed);
  $$('[data-submit]').forEach((x) => { x.onclick = submit; });

  setCleanup(() => { document.body.classList.remove('editing'); const kept = !l && !st.sent && draftWrote(); ed.stopDraft(); if (kept) toast('Сохранено в Черновиках'); if (st.video && st.video.local) URL.revokeObjectURL(st.video.local); st.video = null; });
  ed.setCat(st.category); ed.setCond(st.condition); ed.setUnit(st.priceUnit); ed.setNeg(st.negotiable);
  if (canBoost) bindBoostPicker($('#s-publish'), st.boost, ed.changed);
  ed.bindVariants();
  ed.renderPhotos(); ed.renderVideo(); ed.loadMetro();
  if (st.video || st.vin || (subOf(st.sub) || { fields: [] }).fields.some((f) => !f.req && st.attrs[f.key] !== undefined)) $('#ed-more').open = true;
  goStep(st.step);
  if (l) ed.fetchHint();
  if (others.length) pickDraft(others);
}
