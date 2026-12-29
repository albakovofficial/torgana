// Редактор объявления: что заполнено и чего не хватает, советы, ошибки шагов, превью карточки, шаг «Отправка» и черновик.
import { $, $$, CONDITION_CATS, NF, S, api, attrSummary, hasMetro, html, price, rub, subOf, subsOf } from './core.js';
import { ic } from './icons.js';
import { vinOk } from './rules.js';
import { card } from './cards.js';
import { boostErr, boostQuote } from './boost.js';
import { descTips } from './editor-attrs.js';
import { agreeNudge, agreed } from './agree.js';
import { axisOf, previewOf, priceFrom, variantsText } from './variants.js';

// 23.12 (пункт 11): пять шагов, как в приложении 2.0 (EditorModel.stepNames): раздел, фото, характеристики,
// цена и описание, проверка. Номера шагов (0–4) общие с приложением — черновик переходит между ними.
export const ED_STEPS = [['s-cat', 'Раздел'], ['s-photos', 'Фото'], ['s-specs', 'Характеристики'], ['s-price', 'Цена и описание'], ['s-publish', 'Проверка']];
// 23.12 (пункт 5): черновик нового объявления — на сервере, у аккаунта (/api/my/draft, lib/drafts.js): начали на iPhone —
// продолжили на сайте, и наоборот. Пишем не чаще раза в секунду и только если что-то поменялось.
// 1.139.0: черновиков несколько — у открытого есть номер. Новый получает его после первой записи, поэтому записи идут
// строго по очереди (chain): две подряд не создадут два черновика.
let saveTimer = null; let pending = null; let lastSent = ''; let draftId = 0; let chain = Promise.resolve(); let wrote = false;
const sendDraft = () => {
  clearTimeout(saveTimer); saveTimer = null;
  const d = pending; pending = null;
  if (!d) return chain;
  const j = JSON.stringify(d);
  if (j === lastSent) return chain;
  const first = !lastSent; lastSent = j;
  // Открыли черновик и ничего не поменяли — дату «изменён» не трогаем.
  if (first && draftId) return chain;
  wrote = true;
  chain = chain.then(async () => {
    const put = (x) => api('PUT', '/api/my/draft', { draft: d, source: 'web', ...x });
    const was = draftId;
    try { draftId = (await put(draftId ? { id: draftId } : { new: true })).id; } catch (e) {
      if (e.status !== 404) { lastSent = ''; return; }
      try { draftId = (await put({ new: true })).id; } catch { lastSent = ''; } // удалили на другом устройстве — сохраняем заново
    }
    // Номер — в адресе: обновили страницу — откроется этот же черновик, без вопроса «Продолжить черновик?».
    if (draftId !== was && location.pathname === '/new') { history.replaceState(history.state, '', `/new?draft=${draftId}`); S.here = location.pathname + location.search; }
  });
  return chain;
};
const draftSave = (d) => { pending = d; clearTimeout(saveTimer); saveTimer = setTimeout(sendDraft, 1000); };
export const draftFlush = sendDraft;
document.addEventListener('visibilitychange', () => { if (document.hidden) sendDraft(); }); // свернули браузер или закрыли вкладку — дописываем сразу
// Открыли подачу: id — продолжаем этот черновик, без него — новое объявление.
export const draftLoad = async (id) => {
  await sendDraft();
  draftId = 0; lastSent = ''; wrote = false;
  if (!id) return null;
  try { const { draft } = await api('GET', `/api/my/draft?id=${id}`); if (!draft) return null; draftId = draft.id; return { ...draft, at: draft.updatedAt }; } catch { return null; }
};
export const draftDrop = async () => {
  clearTimeout(saveTimer); pending = null; await chain;
  const id = draftId; draftId = 0; lastSent = ''; wrote = false;
  if (id) await api('DELETE', `/api/my/draft?id=${id}`).catch(() => {});
};
// Публикуем: дописывать черновик больше не нужно, сервер удалит его вместе с публикацией (draftId).
export const draftClose = async () => { clearTimeout(saveTimer); pending = null; await chain; return draftId; };
export const draftWrote = () => wrote || !!pending;
// 1.48.0: советы, что добавить, — под раздел; только то, что правда помогает (без обещаний «в N раз больше просмотров»).
const PHOTO_TIP = { cars: 'салон, приборную панель с пробегом, багажник, колёса', moto: 'с обеих сторон, приборы с пробегом, двигатель', phones: 'включённый экран и корпус со всех сторон',
  laptops: 'включённый экран, клавиатуру, корпус', flats: 'каждую комнату, кухню, санузел, вид из окна', flats_rent: 'каждую комнату, кухню, санузел, вид из окна', daily: 'каждую комнату, кухню, санузел, вид из окна',
  houses: 'дом снаружи, комнаты, участок', women: 'вещь целиком, бирку с размером, детали', men: 'вещь целиком, бирку с размером, детали', shoes: 'пару целиком, подошву, бирку с размером', furniture: 'целиком, детали, размеры рядом с рулеткой' };

export function readyPart(ed) {
  const { st, form, l, sendLabel } = ed;
  // 1.48.0: советы — что ещё добавить. Только правда: про фильтры, VIN, фото; без обещаний просмотров.
  const adviceOf = (b) => {
    const out = [];
    const x = subOf(b.subcategory);
    const n = b.photos.length;
    if (n > 0 && n < 3) out.push(['camera', `Добавьте ещё фото — ${PHOTO_TIP[b.subcategory] || 'с разных сторон и детали крупно'}`, 's-photos', 'photos']);
    if (b.subcategory === 'cars' && !b.vin) out.push(['shield', 'Укажите VIN — покупатель сможет сам проверить историю машины', 's-specs', 'vin']);
    if (!b.price && !st.negotiable) out.push(['tag', 'Укажите цену — без неё объявление не покажется тем, кто ищет с фильтром по цене', 's-price', 'price']);
    const lc = (t) => (/^[А-ЯЁA-Z]{2}/.test(t) ? t : t[0].toLowerCase() + t.slice(1)); // «ДТП» — как есть
    if (b.description.length < 20) out.push(['edit', `Расскажите в описании: ${descTips(b.category, b.subcategory).slice(0, 3).map(lc).join(', ')}`, 's-price', 'desc']);
    const opt = x ? x.fields.filter((f) => !f.req && b.attrs[f.key] === undefined) : [];
    if (opt.length >= 2) out.push(['filter', `Заполните ${opt.slice(0, 3).map((f) => `«${f.label}»`).join(', ')} — по характеристикам ищут в фильтрах`, 's-specs', 'more']);
    if (hasMetro(b.city) && !b.metro) out.push(['pin', 'Укажите метро — по нему ищут в фильтрах и на карте', 's-price', 'metro']);
    if (!b.point && !b.metro) out.push(['pin', 'Отметьте место на карте — объявление увидят те, кто рядом', 's-price', 'place']);
    return out.slice(0, 3);
  };
  const renderAdvice = (b) => {
    const list = adviceOf(b);
    for (const id of ['advice', 'advice-side']) {
      const box = $(`#${id}`); if (!box) continue;
      box.classList.toggle('hidden', !list.length);
      box.innerHTML = list.length ? String(html`<div class="adv-h">${ic('sparkle', 16, 2)}<b>Советы</b><span>что ещё добавить</span></div>
        <ul>${list.map(([icon, t, sid, what]) => html`<li><span class="adv-ic">${ic(icon, 16, 2)}</span><span class="adv-t">${t}</span><button type="button" class="adv-go" data-adv="${sid}|${what}" aria-label="Перейти">${ic('right', 16, 2.2)}</button></li>`)}</ul>`) : '';
    }
  };
  $('.ed').addEventListener('click', (e) => {
    const b = e.target.closest('[data-adv]'); if (!b) return;
    const [sid, what] = b.dataset.adv.split('|');
    ed.goStep(ED_STEPS.findIndex(([x]) => x === sid));
    const more = $('#ed-more');
    if (['vin', 'more'].includes(what) && more) more.open = true;
    const el = what === 'vin' ? $('#vin') : what === 'price' ? form.price : what === 'desc' ? form.description : what === 'metro' ? form.metro : what === 'place' ? $('[data-place]') : what === 'more' ? $('#attrs-more') : what === 'photos' ? $('[data-pick]') : null;
    if (el) setTimeout(() => { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (el.focus) el.focus({ preventScroll: true }); }, 80);
  });
  // Заполнены ли главные характеристики (те, что видны в карточке). Цвет и размер при вариантах — в вариантах (1.70.0).
  const attrsDone = (b) => { const x = subOf(b.subcategory); const skip = ed.varKeys(); return !x || !x.summary.length || x.summary.every((k) => skip.includes(k) || b.attrs[k] !== undefined); };
  // Главные характеристики раздела (req) — обязательны, как на сервере.
  const attrsMissing = (b) => { const skip = ed.varKeys(); return (subOf(b.subcategory) || { fields: [] }).fields.filter((f) => f.req && !skip.includes(f.key) && b.attrs[f.key] === undefined); };
  const attrsReq = () => !!(subOf(st.sub) || { fields: [] }).fields.some((f) => f.req);
  // 1.106.0: требования к объявлению — с сервера (/api/config): цена, кроме «Работы» и «Услуг», описание, сколько фото.
  const rules = S.config.listingRules || { on: false, loose: [], minDesc: 0, minPhotos: 1 };
  const loose = (b) => rules.loose.includes(b.category);
  const needPhotos = (b) => (rules.on && !loose(b) ? rules.minPhotos : 1);
  const descLen = (b) => b.description.replace(/\s+/g, ' ').trim().length;
  const condNeed = (b) => rules.on && (rules.condCats || []).includes(b.category); // 1.108.0: состояние у товаров
  const CHECKS = [
    ['s-cat', 'Категория', (b) => !!b.category, true],
    ['s-cat', 'Раздел', (b) => !!b.subcategory || (!!b.category && !subsOf(b.category).length), true],
    ['s-photos', 'Фото', (b) => b.photos.length >= needPhotos(b), () => rules.on && !loose(ed.body())],
    ['s-specs', 'Название', (b) => b.title.length >= 3, true],
    ['s-specs', 'Характеристики', (b) => !!b.subcategory && !attrsMissing(b).length && attrsDone(b), attrsReq],
    ['s-specs', 'Состояние', (b) => !condNeed(b) || !!b.condition, () => condNeed(ed.body())],
    ['s-price', 'Цена', (b) => !!b.price || (st.negotiable && (!rules.on || loose(b))), () => rules.on && !loose(ed.body())],
    ['s-price', 'Город', (b) => b.city.length >= 2, true],
    ['s-price', 'Описание', (b) => descLen(b) >= (rules.on ? rules.minDesc : 20), () => rules.on],
    ['s-price', 'Документ', () => !ed.docMsg(), true] // 1.144.0: услуга по лицензии; в списке — только когда нужен
  ];
  const checks = () => CHECKS.filter((c) => c[1] !== 'Документ' || ed.docNeed());
  // 1.71.0: название собирается на сервере — пока оно в пути, не ругаемся; не собралось — подсказываем, что заполнить.
  const titleField = (sub) => (subOf(sub) || { fields: [] }).fields.find((f) => f.type === 'text' && f.title);
  const titleErr = (b) => {
    if (b.title || !b.subcategory || st.autoBusy) return '';
    if (st.autoErr) return st.autoErr;
    const f = titleField(b.subcategory);
    return f ? `Заполните «${f.label}» — из него собирается название.` : 'Заполните главные характеристики — из них собирается название.';
  };
  const ERR = {
    's-cat': (b) => (!b.category ? 'Выберите раздел — напишите, что продаёте, или нажмите на плитку.' : !b.subcategory && subsOf(b.category).length ? 'Выберите подраздел — так объявление попадёт в нужные фильтры.' : ''),
    's-specs': (b) => (b.vin && !vinOk(b.vin) ? 'Проверьте VIN: 17 латинских букв и цифр без I, O, Q или номер кузова — либо оставьте поле пустым.'
      : (subOf(b.subcategory) || { fields: [] }).fields.some((f) => f.fixed && !ed.modelOk(f)) ? `Выберите модель ${st.attrs.brand} из списка.`
      : attrsMissing(b).length ? `Укажите: ${attrsMissing(b).map((f) => f.label.toLowerCase()).join(', ')}.` : ed.variantsErr() || titleErr(b)
      || (condNeed(b) && !b.condition ? 'Укажите состояние: новое или б/у.' : '')),
    's-price': (b) => ((rules.on && !loose(b) && !b.price ? 'Укажите цену. Отдаёте бесплатно — поставьте 0 ₽.' : '')
      || (b.city.length < 2 ? 'Укажите город.' : '')
      || (rules.on && descLen(b) < rules.minDesc ? `Опишите подробнее — хотя бы ${rules.minDesc} символов: состояние, комплектация, почему продаёте.` : '') || ed.docMsg()),
    // Раздел выбирают первым шагом; без него («Работа» и «Услуги» бывают и без фото) фото не проверяем.
    's-photos': (b) => (st.busy || !b.category ? '' : b.photos.length < needPhotos(b) && rules.on && !loose(b) ? `Добавьте хотя бы ${rules.minPhotos} фото — свои и качественные: чёткие, светлые, товар целиком и детали.` : ''),
    's-publish': (b) => (b.publishAt !== null && b.publishAt < Date.now() + 5 * 60 * 1000 ? 'Выберите время позже — хотя бы через несколько минут.' : boostErr(st.boost) || (agreed($('#s-publish')) ? '' : 'Отметьте согласие — без него объявление нельзя показать покупателям.'))
  };
  // 1.70.0: объявление с вариантами — цена «от …» по самой дешёвой в наличии, кружки цветов и «S–XL».
  const pvOf = (b) => (b.variants ? previewOf(b.subcategory, st.vars.items, b.price ? Number(b.price) : null) : null);
  function changed() {
    if (!form.isConnected) return; // название пришло с сервера, когда со страницы уже ушли
    const b = ed.body();
    ed.renderAuto(); renderAdvice(b); ed.docSoon(b);
    if (b.title !== st.autoT) { st.autoT = b.title; setTimeout(() => ed.fetchHintSoon(), 0); } // цена похожих — по новому названию
    $('#desc-count').textContent = `${form.description.value.length}/4000`;
    const CHECK = checks();
    const done = CHECK.filter((c) => c[2](b)).length;
    const pct = Math.round((done / CHECK.length) * 100);
    const reqOf = (c) => (typeof c[3] === 'function' ? c[3]() : c[3]);
    const missing = CHECK.filter((c) => reqOf(c) && !c[2](b)).map((c) => c[1].toLowerCase());
    const soft = CHECK.filter((c) => !reqOf(c) && !c[2](b)).map((c) => c[1].toLowerCase());
    $('#ready-n').textContent = `Заполнено на ${pct}%`;
    $('#ready-t').textContent = missing.length ? `осталось: ${missing.join(', ')}` : soft.length ? 'можно отправлять' : 'всё готово';
    $('#ready-bar').style.width = `${pct}%`;
    $('#check').innerHTML = String(html`${CHECK.map((c) => { const [sid, t, ok] = c; return html`<li class="${ok(b) ? 'ok' : ''}"><a href="#${sid}" data-goto="${sid}">${ic(ok(b) ? 'check' : 'plus', 15, 2.4)}${t}${reqOf(c) ? '*' : ''}</a></li>`; })}`);
    $$('[data-goto]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); ed.goStep(ED_STEPS.findIndex(([sid]) => sid === a.dataset.goto)); }; });
    // Шаг готов, когда на нём заполнено обязательное (и хоть что-то); последний — когда готово всё обязательное.
    $$('[data-step]').forEach((x) => {
      const sid = ED_STEPS[Number(x.dataset.step)][0];
      const own = CHECK.filter((c) => c[0] === sid);
      x.classList.toggle('done', sid === 's-publish' ? !missing.length : own.length ? own.every((c) => c[2](b) || !reqOf(c)) && own.some((c) => c[2](b)) : false); // готово обязательное — шаг с галочкой, как в приложении
    });
    $('#bargain-opt').classList.toggle('hidden', st.negotiable); // без цены торговаться не о чем
    // «Договорная» — только в «Работе» и «Услугах» (1.106.0); в остальных разделах цена обязательна.
    const negOk = !rules.on || loose(b);
    $('#neg-opt').classList.toggle('hidden', !negOk);
    if (!negOk && st.negotiable) ed.setNeg(false);
    const first = st.photos.find((p) => p.url && !p.loading);
    const pb = st.boost;
    const ready = st.photos.filter((p) => p.url && !p.loading);
    const prevBoost = pb.xl || pb.frame || pb.tags.length ? { xl: pb.xl, frame: pb.frame, tags: pb.tags, photos: ready.slice(1, 3).map((p) => p.url), more: Math.max(0, ready.length - 3), desc: b.description.replace(/\s+/g, ' ').slice(0, 180) } : null;
    const pv = pvOf(b); // 1.70.0: «от …», цвета и размеры
    $('#preview').innerHTML = String(card({ id: 0, title: b.title || 'Название объявления', price: pv ? pv.min : b.price ? Number(b.price) : null, variants: pv && pv.card, priceUnit: b.priceUnit, city: b.city || 'Город', createdAt: Date.now(), photo: first ? first.url : null, delivery: b.delivery, exchange: b.exchange,
      summary: attrSummary(b.subcategory, b.attrs), metro: b.metro, hasVideo: !!st.video, boost: prevBoost }));
    const q = boostQuote(pb);
    $$('[data-submit]').forEach((x) => { const t = x.id === 'dock-send' ? (l ? 'Сохранить' : 'На проверку') : sendLabel; x.textContent = q.any ? `${t} · ${rub(q.amount)}` : t; });
    const pt = $('#paid-terms'); if (pt) pt.classList.toggle('hidden', !q.any);
    const moreN = [b.vin, b.video].filter(Boolean).length + (subOf(b.subcategory) || { fields: [] }).fields.filter((f) => !f.req && b.attrs[f.key] !== undefined).length;
    $('#more-sub').textContent = moreN ? `заполнено: ${moreN} · можно добавить ещё` : 'характеристики и VIN — по желанию';
    renderReview(b); renderReviewCheck(b, reqOf);
    const eb = $('#ed-boost');
    if (eb) { if (q.any) eb.open = true; eb.classList.toggle('on', q.any); const es = $('#eb-sum'); es.textContent = q.any ? rub(q.amount) : es.dataset.from; }
    if (st.tried) for (const sid of Object.keys(ERR)) showErr(sid, ERR[sid](b));
    const has = b.title || b.photos.length || b.description || b.price || b.subcategory;
    { const k = $('#ed-kept'); if (k) k.hidden = !!l || !has; }
    if (!l && !st.sent && !has && draftWrote()) draftDrop();
    if (!l && !st.sent && has) { draftSave({ ...b, price: b.price, negotiable: st.negotiable, step: st.step, photos: st.photos.filter((p) => p.file).map((p) => ({ file: p.file, url: p.url })), video: st.video && st.video.file ? { file: st.video.file, url: st.video.url, duration: st.video.duration } : null }); }
  }
  // Шаг «Проверка»: коротко, что заполнено и чему равно, — строки те же, что в приложении (EditorReviewStep).
  // Не хватает обязательного — красным и «Заполнить», того, что по желанию, — жёлтым и «Добавить».
  const renderReviewCheck = (b, reqOf) => {
    const box = $('#rv-check'); if (!box) return;
    const all = checks();
    const lost = (names) => all.filter((c) => names.includes(c[1]) && !c[2](b));
    const req = (c) => reqOf(c) && !(c[1] === 'Характеристики' && b.subcategory && !attrsMissing(b).length);
    const sum = b.price ? price(Number(b.price), b.priceUnit) : 'договорная';
    const place = [b.city, b.metro && `м. ${b.metro}`].filter(Boolean).join(', ');
    const sec = (subOf(b.subcategory) || S.config.categories.find((c) => c.id === b.category) || {}).name;
    const rows = [
      ['s-cat', ['Категория', 'Раздел'], `Раздел: ${sec || 'не выбран'}`],
      ['s-photos', ['Фото'], b.photos.length ? `Фото: ${b.photos.length}` : 'Фото не добавлены'],
      ['s-specs', ['Название', 'Характеристики', 'Состояние'], 'Характеристики', 'Характеристики заполнены'],
      ['s-price', ['Цена'], 'Цена не указана', `Цена: ${sum}`],
      ['s-price', ['Описание'], 'Описание не добавлено', 'Описание добавлено'],
      ['s-price', ['Город'], 'Город не указан', `Город: ${place}`],
      ...(ed.docNeed() ? [['s-price', ['Документ'], 'Документ не указан', 'Документ указан']] : [])
    ];
    box.innerHTML = String(html`${rows.map(([sid, names, t, ready]) => {
      const no = lost(names); const bad = no.some(req); const soft = !bad && no.length > 0 && names[0] !== 'Название';
      return html`<li class="${bad ? 'bad' : soft ? 'soft' : 'ok'}"><button type="button" data-goto="${sid}"><span class="rvc-ic">${ic(bad || soft ? 'warn' : 'check', 14, 2.6)}</span><b>${bad || soft ? t : ready || t}</b><span class="rvc-go">${bad ? 'Заполнить' : soft ? 'Добавить' : 'Изменить'}</span></button></li>`;
    })}`);
    $$('[data-goto]', box).forEach((a) => { a.onclick = () => ed.goStep(ED_STEPS.findIndex(([x]) => x === a.dataset.goto)); });
  };
  // Шаг «Отправка»: объявление целиком — как увидят покупатели, с переходом к правке.
  const renderReview = (b) => {
    const box = $('#review'); if (!box) return;
    const ph = st.photos.filter((p) => p.url && !p.loading);
    const x = subOf(b.subcategory);
    const pv = pvOf(b);
    const vt = pv ? [st.vars.items.some((it) => it.color) ? `Цвета и ${axisOf(b.subcategory).label.toLowerCase()}` : axisOf(b.subcategory).label, variantsText(b.subcategory, st.vars.items)] : null;
    const kv = [...(vt ? [vt] : []), ...(x ? x.fields.filter((f) => b.attrs[f.key] !== undefined).map((f) => [f.label, `${typeof b.attrs[f.key] === 'number' && f.key !== 'year' ? NF.format(b.attrs[f.key]) : b.attrs[f.key]}${f.unit ? ` ${f.unit}` : ''}`]) : []), ...(b.vin ? [['VIN', b.vin]] : [])];
    const deal = [b.bargain && !st.negotiable && 'Торг', b.exchange && 'Обмен', b.delivery && 'Доставка'].filter(Boolean);
    const cat = S.config.categories.find((c) => c.id === b.category);
    box.innerHTML = String(html`<div class="rv-media">${ph.length ? html`<div class="rv-main"><img src="${ph[0].url}" alt=""></div>${ph.length > 1 ? html`<div class="rv-strip">${ph.slice(1, 5).map((p, k) => html`<span><img src="${p.url}" alt="">${k === 3 && ph.length > 5 ? html`<em>+${ph.length - 5}</em>` : ''}</span>`)}</div>` : ''}` : html`<button type="button" class="rv-nophoto" data-rv="0">${ic('camera', 26, 1.7)}<b>Без фото</b><span>Объявления с фото смотрят в разы чаще — добавить</span></button>`}${st.video ? html`<span class="rv-vid">${ic('play', 12, 0)}Видео</span>` : ''}</div>
      <div class="rv-body">
        <div class="rv-top"><b class="rv-price">${pv ? priceFrom(pv.min, b.priceUnit, pv.card.priceFrom) : b.price ? price(Number(b.price), b.priceUnit) : 'Цена договорная'}</b><button type="button" class="rv-edit" data-rv="3">${ic('edit', 15, 2)}Изменить</button></div>
        <h3>${b.title || 'Без названия'}</h3>
        <span class="rv-where">${ic('pin', 15, 2)}${b.city || 'Город не указан'}${b.metro ? ` · м. ${b.metro}` : ''}${b.district ? ` · ${b.district}` : ''}</span>
        ${cat ? html`<span class="rv-cat">${cat.name}${x ? ` › ${x.name}` : ''}${CONDITION_CATS.has(b.category) && b.condition ? ` · ${b.condition === 'new' ? 'новое' : 'б/у'}` : ''}</span>` : ''}
        ${deal.length ? html`<div class="rv-tags">${deal.map((t) => html`<span>${t}</span>`)}</div>` : ''}
        ${kv.length ? html`<dl class="rv-kv">${kv.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : ''}
        <p class="rv-desc ${b.description ? '' : 'empty'}">${b.description || 'Описание не добавлено — по желанию, но с ним продают быстрее.'}</p>
      </div>`);
    $$('[data-rv]', box).forEach((x2) => { x2.onclick = () => ed.goStep(Number(x2.dataset.rv)); });
  };
  const showErr = (sid, msg) => { const s = $(`#${sid}`); s.classList.toggle('bad', !!msg); const e = $('.ed-err', s); e.hidden = !msg; e.innerHTML = msg ? String(html`${ic('warn', 16, 2)}${msg}`) : ''; };
  const focusErr = (sid) => {
    const b = ed.body();
    if (sid === 's-publish' && !agreed($('#s-publish'))) { setTimeout(() => agreeNudge($('#s-publish')), 60); return; }
    const miss = sid === 's-specs' && b.subcategory ? attrsMissing(b)[0] : null;
    const f = sid === 's-cat' ? (b.category ? $('#subs [data-sub]') : $('#cat-q'))
      : sid === 's-specs' && titleErr(b) && titleField(b.subcategory) ? $(`#at-${titleField(b.subcategory).key}`) : sid === 's-specs' && b.vin && !vinOk(b.vin) ? $('#vin')
        : miss ? $(`#at-${miss.key}`) || $(`[data-field="${miss.key}"] button`)
          : sid === 's-price' ? (rules.on && !loose(b) && !b.price ? form.price : b.city.length < 2 ? form.city : ed.docFocus() || form.description) : sid === 's-publish' ? $('#w-time + .pick-btn') : null;
    if (f) setTimeout(() => { f.focus({ preventScroll: true }); if (miss) f.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 60);
  };
  const stopDraft = () => draftFlush(); // ушли со страницы — дописываем последнее
  return { changed, ERR, focusErr, stopDraft };
}
