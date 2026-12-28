// Профиль → «Мои работы» (1.147.0): список с состоянием, порядок, закрепление и цифры тарифа; новая работа и правка.
import { $, $$, NATIVE, NF, PAY, S, api, html, raw } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { resizeImage } from './photos.js';
import { mmss, sendVideo } from './editor-media.js';
import { monthWord } from './works.js';
import { refreshMe } from './main.js';
import { sheet } from './service-docs.js';
import { go } from './router.js';

const TAG = { pending: 'wait', active: 'ok', rejected: 'bad' };
const MORE = { '': '30 работ, разделы по видам и просмотры — в «Магазине»', shop: '100 работ, видео и закрепление — в «Магазин Про»' };
const path3 = (s) => { const w = (n) => Math.max(1.5, s.views ? (n / s.views) * 100 : 0); return html`<div class="lb-card wk-stat"><h2 class="h2">Путь покупателя за 30 дней</h2><div class="wk-way">${[['Просмотры работ', s.views, 100], ['«Хочу так же»', s.asks, w(s.asks)], ['Сделки', s.deals, w(s.deals)]].map(([t, n, p]) => html`<div style="--w:${p}%"><span>${t}</span><b>${NF.format(n)}</b></div>`)}</div></div>`; };
const stat2 = (s) => html`<div class="lb-card wk-stat"><h2 class="h2">За 30 дней</h2><dl class="wk-facts n2"><div><dt>Просмотры работ</dt><dd>${NF.format(s.views)}</dd></div><div><dt>«Хочу так же»</dt><dd>${NF.format(s.asks)}</dd></div></dl></div>`;
let order = false; // «Порядок»: стрелки и закрепление
const row = (w, i, n, pins) => html`<div class="wk-my"><a class="wk-my-a" href="${w.status === 'active' && !w.hidden ? `/w/${w.id}` : `/profile/works/${w.id}`}"><span class="wk-my-im">${w.photo ? html`<img src="${w.photo}" alt="" loading="lazy">` : ''}${pins && w.pinned ? html`<span class="wk-tag">${ic('pushpin', 13, 2)}</span>` : ''}</span>
    <span class="wk-my-t"><b>${w.title}</b><small>${w.photos} фото${w.ba ? ', до и после' : ''}${w.video ? ', видео' : ''}</small><span class="ml-tag ${w.hidden ? 'off' : TAG[w.status]}"><i></i>${w.statusText}</span>${w.note ? html`<em>${w.note}</em>` : ''}</span></a>
  <div class="wk-my-b">${order ? html`${pins && w.status === 'active' ? html`<button type="button" class="icon-btn ${w.pinned ? 'on' : ''}" data-wk-pin="${w.id}" data-on="${w.pinned ? 1 : 0}" aria-label="${w.pinned ? 'Открепить' : 'Закрепить'}" aria-pressed="${w.pinned ? 'true' : 'false'}">${ic('pushpin', 18, 2)}</button>` : ''}
    <button type="button" class="icon-btn" data-wk-mv="${i}" data-d="-1" ${raw(i ? '' : 'disabled')} aria-label="Выше">${ic('up', 18, 2.2)}</button><button type="button" class="icon-btn" data-wk-mv="${i}" data-d="1" ${raw(i < n - 1 ? '' : 'disabled')} aria-label="Ниже">${ic('down', 18, 2.2)}</button>` : html`<a class="icon-btn" href="/profile/works/${w.id}" aria-label="Изменить">${ic('edit', 18, 2)}</a>`}</div></div>`;

/** Раздел профиля. sub — '' (список), 'new' или номер работы. */
export async function renderMyWorks(sub) {
  const box = $('#box'); box.innerHTML = '<div class="loader"></div>';
  if (sub) return renderForm(box, sub);
  const d = await api('GET', '/api/me/works'); paintList(box, d); return null;
}
function paintList(box, d) {
  const { items, limits } = d; const full = items.length >= limits.works;
  if (!d.can) { box.innerHTML = String(html`<div class="pf-empty"><h3>Портфолио — для услуг</h3><p>Разместите объявление об услуге, и здесь можно будет показать свои работы.</p><a class="btn btn-accent" href="/new">Разместить услугу</a></div>`); return; }
  box.innerHTML = String(html`<div class="wk-mine">${d.stats ? (d.stats.deals === null ? stat2(d.stats) : path3(d.stats)) : ''}
    ${items.length ? html`<div class="wk-mhead"><h2>${items.length} из ${limits.works}</h2>${items.length > 1 ? html`<button type="button" class="btn btn-soft" data-wk-order>${order ? 'Готово' : 'Порядок'}</button>` : ''}${full || order ? '' : html`<a class="btn btn-accent" href="/profile/works/new">${ic('plus', 18, 2.4)}Добавить</a>`}</div>
      ${full ? html`<p class="muted">${items.length} из ${limits.works}. Чтобы добавить новую, уберите одну.</p>` : ''}${items.length > 2 ? html`<p class="muted wk-hint">Первые две работы каждого вида видны прямо на главной и в поиске, под фото вашего объявления.</p>` : ''}<div class="wk-list">${items.map((w, i) => row(w, i, items.length, limits.pins))}</div>`
    : html`<div class="lb-card wk-first"><span>${ic('image', 34, 1.7)}</span><h2>Покажите, как вы работаете</h2><p>Клиенты выбирают по примерам. Добавьте фото, срок и стоимость — работа появится в профиле и в объявлениях об этой услуге.</p><a class="btn btn-accent btn-lg" href="/profile/works/new">Добавить работу</a></div>`}
    ${PAY && !NATIVE && MORE[d.plan] ? html`<a class="wk-more" href="/business">${ic('store', 18, 2)}<span>${MORE[d.plan]}</span>${ic('right', 16, 2.2)}</a>` : ''}</div>`);
  const redo = (r) => { const y = window.scrollY; paintList(box, { ...d, ...r }); window.scrollTo(0, y); };
  const ob = $('[data-wk-order]', box); if (ob) ob.onclick = () => { order = !order; redo({}); };
  $$('[data-wk-mv]', box).forEach((b) => { b.onclick = async () => { const i = Number(b.dataset.wkMv); const ids = items.map((w) => w.id); const [x] = ids.splice(i, 1); ids.splice(i + Number(b.dataset.d), 0, x); b.disabled = true; try { redo(await api('POST', '/api/me/works/order', { ids })); } catch (e) { toast(e.message, true); b.disabled = false; } }; });
  $$('[data-wk-pin]', box).forEach((b) => { b.onclick = async () => { try { redo(await api('POST', `/api/me/works/${b.dataset.wkPin}/pin`, { on: b.dataset.on !== '1' })); } catch (e) { toast(e.message, true); } }; });
}

// ---------- новая работа и правка ----------
const months = () => { const out = []; const t = new Date(); for (let i = 0; i < 36; i++) { const d = new Date(t.getFullYear(), t.getMonth() - i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); } return out; };
async function renderForm(box, sub) {
  const isNew = sub === 'new'; const [d, one] = await Promise.all([api('GET', '/api/me/works'), isNew ? null : api('GET', `/api/me/works/${sub}`)]);
  const w = one ? one.work : null; const deals = one ? [...(w.dealId ? [{ id: w.dealId, title: 'Выбранный заказ', name: '' }] : []), ...one.deals.filter((x) => x.id !== w.dealId)] : d.deals;
  if (isNew && (!d.can || d.items.length >= d.limits.works)) { paintList(box, d); return null; }
  const kinds = w && !d.kinds.some((k) => k.sub === w.sub && k.service === w.service) ? [{ sub: w.sub, service: w.service, label: w.kind }, ...d.kinds] : d.kinds;
  const st = { photos: w ? w.files.map((f) => ({ ...f })) : [], ba: !!(w && w.ba), kind: w ? kinds.findIndex((k) => k.sub === w.sub && k.service === w.service) : kinds.length === 1 ? 0 : -1, video: w && w.videoFile ? { file: w.videoFile, url: w.video } : null, busy: 0 };
  const maxP = d.limits.photos;
  const from = isNew && Number(new URLSearchParams(location.search).get('from')); // «Показать эти фото в работах» после подачи услуги
  if (from) try { const l = (await api('GET', `/api/listings/${from}`)).listing; st.photos = (await api('POST', '/api/me/works/copy', { files: l.photos.slice(0, maxP).map((u) => u.split('/').pop()) })).files; const k = kinds.findIndex((x) => x.sub === l.subcategory && x.service === String((l.attrs || {}).service || '')); if (k >= 0) st.kind = k; } catch { /* начнём с пустой формы */ }
  box.innerHTML = String(html`<form class="wk-form" novalidate>${w && w.status === 'rejected' ? html`<div class="banner danger"><strong>Нужно исправить.</strong> ${w.note}</div>` : ''}
    <section class="lb-card"><h2 class="h2">Фото</h2><div class="wk-add" data-wf-photos></div><input type="file" class="sr" accept="image/jpeg,image/png,image/webp,image/heic" multiple data-wf-file aria-label="Выбрать фото">
      <label class="switch wk-sw"><span><b>Показать «До и после»</b><small>Первые два фото станут ползунком</small></span><input type="checkbox" role="switch" data-wf-ba ${raw(st.ba ? 'checked' : '')}><span class="track"></span></label>
      ${d.limits.video || st.video ? html`<div data-wf-video></div><input type="file" class="sr" accept="video/mp4,video/quicktime,.mov,.mp4" data-wf-vfile aria-label="Выбрать видео">` : ''}</section>
    <section class="lb-card"><div class="field"><label for="wf-title">Название</label><input id="wf-title" class="input" maxlength="60" placeholder="Ванная 4 м² под ключ" value="${w ? w.title : ''}"></div>
      ${kinds.length > 1 ? html`<div class="field"><span class="wk-lab" id="wf-k">Вид услуги</span><div class="wk-chips" role="radiogroup" aria-labelledby="wf-k">${kinds.map((k, i) => html`<button type="button" class="chip" role="radio" data-wf-kind="${i}">${k.label}</button>`)}</div></div>` : ''}
      <div class="field"><label for="wf-text">Что сделали</label><textarea id="wf-text" class="textarea" maxlength="500" rows="4" placeholder="Коротко: что было, что сделали, какие материалы">${w ? w.text : ''}</textarea></div>
      <div class="wk-two"><div class="field"><label for="wf-days">Срок</label><input id="wf-days" class="input" maxlength="20" placeholder="12 дней" value="${w ? w.days : ''}"></div>
        <div class="field"><label for="wf-price">Стоимость, ₽</label><input id="wf-price" class="input" inputmode="numeric" maxlength="12" placeholder="85 000" value="${w && w.price ? NF.format(w.price) : ''}"></div></div>
      <div class="field"><label for="wf-done">Когда закончили</label><select id="wf-done" class="select"><option value="">Не указывать</option>${[...new Set([...months(), ...(w && w.done ? [w.done] : [])])].map((m) => html`<option value="${m}" ${raw(w && w.done === m ? 'selected' : '')}>${monthWord(m)}</option>`)}</select></div>
      ${deals.length ? html`<div class="field"><label for="wf-deal">Заказ на Торгане</label><select id="wf-deal" class="select"><option value="">Нет, заказ был не здесь</option>${deals.map((x) => html`<option value="${x.id}" ${raw(w && w.dealId === x.id ? 'selected' : '')}>${x.title}${x.name ? `, ${x.name}` : ''}</option>`)}</select><p class="wk-hint">Спросим клиента. Если он согласится, у работы будет отметка «Заказ на Торгане» и его отзыв.</p></div>` : ''}</section>
    <p class="wk-warn">${ic('shield', 20, 2)}<span>Только свои работы и фото. Люди на снимке должны быть согласны. Телефоны и ссылки модератор не пропустит.</span></p>
    <div class="wk-acts"><button class="btn btn-accent btn-lg" type="submit">${w ? 'Сохранить' : 'Отправить на проверку'}</button>${w ? html`<button type="button" class="btn btn-line btn-lg danger-t" data-wf-del>${ic('trash', 18, 2)}Удалить</button>` : ''}</div></form>`);
  const form = $('.wk-form', box); const file = $('[data-wf-file]', box); const ba = $('[data-wf-ba]', box);
  const paint = () => {
    const n = st.photos.length; const pb = $('[data-wf-photos]', box);
    pb.innerHTML = String(html`${st.photos.map((p, i) => html`<div class="wk-ph ${p.file ? '' : 'loading'}">${p.url ? html`<img src="${p.url}" alt="Фото ${i + 1}">` : ''}${st.ba && i < 2 ? html`<span class="wk-tag">${i ? 'После' : 'До'}</span>` : !st.ba && !i ? html`<span class="wk-tag">Обложка</span>` : ''}
        ${p.file ? html`<button type="button" class="ed-ph-btn rm" data-wf-rm="${i}" aria-label="Убрать фото ${i + 1}">${ic('close', 15, 2.2)}</button>${i ? html`<button type="button" class="ed-ph-btn mv" data-wf-mv="${i}" aria-label="Переместить левее">${ic('left', 15, 2.2)}</button>` : ''}` : ''}</div>`)}
      ${n < maxP ? html`<button type="button" class="wk-ph add" data-wf-pick>${ic('camera', 26, 1.8)}<small>${n ? `${n} из ${maxP}` : 'Добавить фото'}</small></button>` : ''}`);
    const pk = $('[data-wf-pick]', pb); if (pk) pk.onclick = () => file.click();
    $$('[data-wf-rm]', pb).forEach((b) => { b.onclick = () => { st.photos.splice(Number(b.dataset.wfRm), 1); paint(); }; });
    $$('[data-wf-mv]', pb).forEach((b) => { b.onclick = () => { const i = Number(b.dataset.wfMv); [st.photos[i - 1], st.photos[i]] = [st.photos[i], st.photos[i - 1]]; paint(); }; });
    $$('[data-wf-kind]', box).forEach((b) => { const on = Number(b.dataset.wfKind) === st.kind; b.classList.toggle('active', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
  };
  const paintVideo = () => {
    const vb = $('[data-wf-video]', box); if (!vb) return; const v = st.video;
    vb.innerHTML = String(v ? html`<div class="wk-vid"><video src="${v.local || v.url}#t=0.1" ${raw(v.file ? 'controls' : 'muted')} playsinline preload="metadata"></video><div><b>${v.file ? 'Видео добавлено' : html`Загружаем · <span data-wf-pct>0%</span>`}</b>${v.duration ? html`<small>${mmss(v.duration)}</small>` : ''}<button type="button" class="btn btn-soft btn-sm" data-wf-vrm>Убрать</button></div></div>`
      : html`<button type="button" class="ed-vadd" data-wf-vpick><span class="ed-vadd-ic">${ic('video', 22, 1.8)}</span><span class="ed-vadd-t"><b>Добавить видео</b><small>До минуты, MP4 или MOV</small></span><span class="ed-vadd-plus">${ic('plus', 18, 2.2)}</span></button>`);
    const p = $('[data-wf-vpick]', vb); if (p) p.onclick = () => $('[data-wf-vfile]', box).click();
    const r = $('[data-wf-vrm]', vb); if (r) r.onclick = () => { st.video = null; paintVideo(); };
  };
  paint(); paintVideo();
  $$('[data-wf-kind]', box).forEach((b) => { b.onclick = () => { st.kind = Number(b.dataset.wfKind); paint(); }; });
  ba.onchange = () => { st.ba = ba.checked; paint(); };
  file.onchange = async () => {
    const list = [...file.files].slice(0, maxP - st.photos.length); file.value = ''; if (!list.length) return;
    const slots = list.map(() => { const s = { url: '', file: '' }; st.photos.push(s); return s; }); st.busy += list.length; paint();
    await Promise.all(list.map(async (f, i) => { try { const img = await resizeImage(f, 1600, false, 640); slots[i].url = img.data; paint(); const r = await api('POST', '/api/uploads', img); Object.assign(slots[i], r); } catch (e) { st.photos.splice(st.photos.indexOf(slots[i]), 1); toast(e.message, true); } finally { st.busy -= 1; paint(); } }));
  };
  const vf = $('[data-wf-vfile]', box);
  if (vf) vf.onchange = async () => {
    const f = vf.files[0]; vf.value = ''; if (!f) return; let v = null;
    try { const r = await sendVideo(f, { alive: () => st.video === v && document.contains(box), on: (x) => { if (x.local) { v = { ...x }; st.video = v; paintVideo(); } else { const p = $('[data-wf-pct]', box); if (p) p.textContent = `${Math.round(x.progress * 100)}%`; } } }); if (r && st.video === v) { Object.assign(v, r); paintVideo(); } } catch (e) { if (v && st.video === v) { st.video = null; paintVideo(); } toast(e.message, true); }
  };
  const pr = $('#wf-price'); pr.oninput = () => { const n = pr.value.replace(/\D/g, '').slice(0, 9); pr.value = n ? NF.format(n) : ''; };
  form.onsubmit = async (e) => {
    e.preventDefault(); const k = kinds[st.kind];
    if (st.busy || (st.video && !st.video.file)) { toast('Файлы ещё загружаются', true); return; }
    if (!st.photos.length) { toast('Добавьте хотя бы одно фото', true); return; }
    if (!k) { toast('Выберите вид услуги', true); return; }
    const deal = $('#wf-deal'); const btn = $('[type=submit]', form); btn.disabled = true;
    try {
      await api(w ? 'PATCH' : 'POST', `/api/me/works${w ? `/${w.id}` : ''}`, { title: $('#wf-title').value.trim(), text: $('#wf-text').value.trim(), sub: k.sub, service: k.service, days: $('#wf-days').value.trim(), price: pr.value, done: $('#wf-done').value, ba: st.ba, photos: st.photos.map((p) => p.file), video: st.video ? st.video.file : '', dealId: deal ? deal.value : null });
      toast('Работа у модератора. Обычно проверяем в тот же день'); refreshMe().catch(() => {}); go('/profile/works', true);
    } catch (ex) { toast(ex.message, true); btn.disabled = false; }
  };
  const del = $('[data-wf-del]', box);
  if (del) del.onclick = async () => { if (!(await confirmModal('Удалить работу?', 'Фото и описание сотрутся, вернуть их нельзя.', 'Удалить', true))) return; try { await api('DELETE', `/api/me/works/${w.id}`); refreshMe().catch(() => {}); toast('Работа удалена'); go('/profile/works', true); } catch (e) { toast(e.message, true); } };
  return null;
}
/** Подача услуги: взять фото из своих работ. max — сколько ещё помещается; add получает [{ file, url }]. */
export async function pickFromWorks(max, add) {
  let d; try { d = await api('GET', '/api/me/works'); } catch (e) { toast(e.message, true); return; }
  const list = d.items.filter((w) => w.status !== 'rejected'); const on = new Set();
  sheet(html`<h2>Фото из моих работ</h2><div class="wk-pick">${list.map((w) => html`<section><b>${w.title}</b><div>${w.files.map((f) => html`<button type="button" data-pk="${f.file}" aria-pressed="false"><img src="${f.url}" alt="" loading="lazy"><i>${ic('check', 14, 3)}</i></button>`)}</div></section>`)}</div>
    <button type="button" class="btn btn-accent btn-lg btn-block" data-pk-ok disabled>Выберите фото</button>`, (m, close) => {
    const ok = $('[data-pk-ok]', m);
    $$('[data-pk]', m).forEach((b) => { b.onclick = () => {
      const f = b.dataset.pk; if (on.has(f)) on.delete(f); else if (on.size >= max) { toast(`Можно добавить ещё ${max}`, true); return; } else on.add(f);
      b.classList.toggle('on', on.has(f)); b.setAttribute('aria-pressed', on.has(f) ? 'true' : 'false'); ok.disabled = !on.size; ok.textContent = on.size ? `Добавить ${on.size} фото` : 'Выберите фото';
    }; });
    ok.onclick = async () => { ok.disabled = true; try { add((await api('POST', '/api/me/works/copy', { files: [...on] })).files); close(); } catch (e) { toast(e.message, true); ok.disabled = false; } };
  });
}
/** Свой профиль: вход в портфолио — тем, у кого есть услуги. */
export const worksInvite = () => { const w = S.user && S.user.works; return w && w.can ? html`<a class="wk-invite" href="/profile/works${w.n ? '' : '/new'}"><span>${ic('image', 24, 1.9)}</span><span><b>${w.n ? 'Мои работы' : 'Покажите свои работы'}</b><small>${w.n ? `${w.n} в портфолио` : 'Клиенты выбирают по примерам'}</small></span>${ic('right', 18, 2.2)}</a>` : ''; };
