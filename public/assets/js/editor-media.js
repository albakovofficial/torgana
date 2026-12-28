// Редактор объявления: фото (порядок, обложка), «Заполнить по фото» и видео с загрузкой частями.
import { $, $$, S, api, html, raw, subOf } from './core.js';
import { ic } from './icons.js';
import { toast } from './ui.js';
import { resizeImage } from './photos.js';
import { isHlsUrl } from './video-player.js';
import { pickFromWorks } from './my-works.js';

// ---------- видео: одно, до минуты, загрузка частями с продолжением после обрыва ----------
const MB = 1024 * 1024;
export const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const videoDuration = (url) => new Promise((done) => {
  const v = document.createElement('video');
  const t = setTimeout(() => done(null), 6000);
  v.preload = 'metadata'; v.muted = true;
  v.onloadedmetadata = () => { clearTimeout(t); done(Number.isFinite(v.duration) ? v.duration : null); };
  v.onerror = () => { clearTimeout(t); done(null); };
  v.src = url;
});
async function putChunk(file, offset, blob) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(`/api/videos/${file}?offset=${offset}`, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { const e = new Error(data.error || 'Не удалось загрузить видео'); e.final = r.status < 500; throw e; }
      return data;
    } catch (e) {
      if (e.final || attempt >= 4) throw e;
      await new Promise((ok) => setTimeout(ok, 1500 * (attempt + 1))); // плохая связь — пробуем ещё раз с того же места
    }
  }
}
/** Видео до минуты: проверка, загрузка частями, продолжение после обрыва. on(state) — { local, duration } и { progress }; alive() — ещё нужно? */
export async function sendVideo(f, { on = () => {}, alive = () => true } = {}) {
  if (!/^video\/(mp4|quicktime)$/.test(f.type) && !/\.(mp4|mov|m4v)$/i.test(f.name)) throw new Error('Видео — в формате MP4 или MOV');
  if (f.size > 100 * MB) throw new Error(`Видео ${Math.round(f.size / MB)} МБ — нужно до 100 МБ. Сократите или сожмите его`);
  const local = URL.createObjectURL(f);
  const duration = await videoDuration(local);
  if (duration && duration > 61) { URL.revokeObjectURL(local); throw new Error(`Видео длится ${mmss(duration)} — обрежьте его до минуты`); }
  on({ local, duration });
  const s = await api('POST', '/api/videos', { name: f.name, type: f.type, size: f.size, ...(duration ? { duration } : {}) });
  let off = 0;
  while (off < f.size) {
    if (!alive()) return null; // убрали или заменили
    const r = await putChunk(s.file, off, f.slice(off, off + s.chunk));
    off = r.received; on({ progress: off / f.size });
    if (r.ready) return { file: s.file, url: r.url, duration: r.duration || duration };
  }
  return null;
}

export function mediaPart(ed) {
  const { st, form, l } = ed;
  const fileInput = $('#file');
  // ---------- фото ----------
  const renderPhotos = () => {
    const box = $('#photos');
    const n = st.photos.length;
    box.innerHTML = String(n ? html`<div class="ed-photos">${st.photos.map((p, i) => html`<div class="ed-photo ${i === 0 ? 'cover' : ''} ${p.loading ? 'loading' : ''}">
        ${p.url ? html`<img src="${p.url}" alt="Фото ${i + 1}">` : ''}
        ${p.loading ? '' : html`${i === 0 ? html`<span class="ed-cover-tag">Обложка</span>` : ''}
          <button type="button" class="ed-ph-btn rm" data-rm="${i}" aria-label="Удалить фото ${i + 1}">${ic('close', 15, 2.2)}</button>
          ${n > 1 ? html`<div class="ed-ph-move">${i > 0 ? html`<button type="button" class="ed-ph-btn" data-mv="${i}" data-d="-1" aria-label="Переместить левее">${ic('left', 15, 2.2)}</button>` : ''}${i > 0 ? html`<button type="button" class="ed-ph-btn txt" data-cover="${i}">Обложка</button>` : ''}${i < n - 1 ? html`<button type="button" class="ed-ph-btn" data-mv="${i}" data-d="1" aria-label="Переместить правее">${ic('right', 15, 2.2)}</button>` : ''}</div>` : ''}`}
      </div>`)}
      ${n < ed.photoMax() ? html`<button type="button" class="ed-add" data-pick>${ic('plus', 24, 2)}<span>Ещё фото</span><small>${n} из ${ed.photoMax()}</small></button>` : ''}</div>`
      : html`<button type="button" class="ed-drop" data-pick>
        <span class="ed-drop-ic">${ic('camera', 28, 1.7)}</span><b>Добавьте фото</b><span>Нажмите или перетащите сюда · JPG, PNG, WebP</span></button>
      <ul class="ed-photo-tips"><li>${ic('sparkle', 16)}Светлое фото при дневном свете</li><li>${ic('image', 16)}Несколько ракурсов и детали</li><li>${ic('check', 16, 2)}Только ваш товар, без надписей</li></ul>`);
    // 1.147.0: услуга и свои работы — фото берём оттуда, второй раз загружать не нужно
    const mine = st.category === 'services' && S.user && S.user.works && S.user.works.n > 0 && n < ed.photoMax();
    if (mine) box.insertAdjacentHTML('beforeend', String(html`<button type="button" class="btn btn-soft wk-from" data-from-works>${ic('image', 18, 2)}Взять из моих работ</button>`));
    const fw = $('[data-from-works]', box); if (fw) fw.onclick = () => pickFromWorks(ed.photoMax() - st.photos.length, (files) => { st.photos.push(...files); ed.changed(); renderPhotos(); });
    $$('[data-pick]', box).forEach((b) => { b.onclick = () => fileInput.click(); });
    $$('[data-rm]', box).forEach((b) => { b.onclick = () => { st.photos.splice(Number(b.dataset.rm), 1); ed.changed(); renderPhotos(); }; });
    $$('[data-mv]', box).forEach((b) => { b.onclick = () => { const i = Number(b.dataset.mv); const j = i + Number(b.dataset.d); [st.photos[i], st.photos[j]] = [st.photos[j], st.photos[i]]; ed.changed(); renderPhotos(); }; });
    $$('[data-cover]', box).forEach((b) => { b.onclick = () => { const [p] = st.photos.splice(Number(b.dataset.cover), 1); st.photos.unshift(p); ed.changed(); renderPhotos(); }; });
    ed.renderVariants(); // 1.70.0: у каждого цвета — свои фото из этих
  };
  const zone = $('#s-photos');
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('over'); };
  zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove('over'); addFiles([...e.dataTransfer.files]); };

  const addFiles = async (files) => {
    const imgs = files.filter((f) => /^image\//.test(f.type)).slice(0, ed.photoMax() - st.photos.length);
    if (!imgs.length) { if (files.length) toast('Загрузите фото в формате JPG, PNG или WebP', true); return; }
    const slots = imgs.map(() => { const s = { loading: true, url: '' }; st.photos.push(s); return s; });
    renderPhotos();
    st.busy += imgs.length;
    await Promise.all(imgs.map(async (f, i) => {
      const slot = slots[i];
      try {
        const img = await resizeImage(f, 1600, false, 640);
        slot.url = img.data;
        renderPhotos();
        const r = await api('POST', '/api/uploads', img);
        slot.file = r.file; slot.url = r.url; slot.loading = false;
      } catch (e) {
        st.photos.splice(st.photos.indexOf(slot), 1);
        toast(e.message, true);
      } finally {
        st.busy -= 1;
        renderPhotos(); ed.changed();
      }
    }));
  };
  fileInput.onchange = () => { addFiles([...fileInput.files]); fileInput.value = ''; };

  // ---------- видео ----------
  const paintVideoProgress = () => {
    const v = st.video; if (!v || !v.uploading) return;
    const pct = Math.round((v.progress || 0) * 100);
    const b = $('#v-pct'); if (b) b.textContent = `${pct}%`;
    const bar = $('#v-bar'); if (bar) bar.style.width = `${pct}%`;
  };
  const renderVideo = () => {
    const box = $('#video-slot');
    const v = st.video;
    if (!v) {
      box.innerHTML = String(html`<button type="button" class="ed-vadd" data-vpick><span class="ed-vadd-ic">${ic('video', 22, 1.8)}</span>
        <span class="ed-vadd-t"><b>Добавить видео</b><small>До 60 секунд · MP4 или MOV · до 100 МБ</small></span><span class="ed-vadd-plus">${ic('plus', 18, 2.2)}</span></button>`);
    } else {
      const pct = Math.round((v.progress || 0) * 100);
      // Только что выбранное видео показываем из памяти браузера; сохранённое раньше — обложкой: после перекодирования
      // сервер отдаёт его кусками (смотреть — на странице объявления), а пока не перекодировал — файлом как есть.
      const vs = (v.info && v.info.state) || '';
      const file = v.local || (v.url && !isHlsUrl(v.url) ? `${v.url}#t=0.1` : '');
      const pic = file ? html`<video src="${file}" ${v.uploading ? raw('muted') : raw('controls')} playsinline preload="metadata" controlslist="nodownload"></video>`
        : v.info && v.info.poster ? html`<img src="${v.info.poster}" alt="Кадр из видео">` : html`<span class="ed-video-ph">${ic('video', 26, 1.6)}</span>`;
      const done = vs === 'processing' ? html`<b>Видео обрабатывается</b><small>Появится в объявлении через минуту</small>`
        : vs === 'failed' ? html`<b>${ic('warn', 16, 2)}Видео не удалось обработать</b><small>Покупатели его не видят — замените видео</small>`
          : html`<b>${ic('check', 16, 2.4)}Видео добавлено</b><small>${v.duration ? `${mmss(v.duration)} · ` : ''}покупатели увидят его после фото</small>`;
      box.innerHTML = String(html`<div class="ed-video ${v.uploading ? 'loading' : ''}">
        <div class="ed-video-pic">${pic}</div>
        <div class="ed-vinfo">${v.uploading
  ? html`<b>Загружаем видео · <span id="v-pct">${pct}%</span></b><div class="ed-bar-track"><i id="v-bar" style="width:${pct}%"></i></div><small>Можно заполнять дальше — только не закрывайте страницу</small>`
  : html`${done}
    <button type="button" class="btn btn-soft btn-sm" data-vpick>Заменить</button>`}</div>
        <button type="button" class="ed-ph-btn rm" data-vrm aria-label="Убрать видео">${ic('close', 15, 2.2)}</button>
      </div>`);
    }
    // Файл не показывается (черновик пережил перекодирование, или браузер не знает формат) — значок вместо чёрного окна.
    const pv = $('.ed-video-pic video', box);
    if (pv) pv.addEventListener('error', () => { pv.outerHTML = String(html`<span class="ed-video-ph">${ic('video', 26, 1.6)}</span>`); }, { once: true });
    $$('[data-vpick]', box).forEach((b) => { b.onclick = () => $('#vfile').click(); });
    const rm = $('[data-vrm]', box);
    if (rm) rm.onclick = () => { if (st.video && st.video.local) URL.revokeObjectURL(st.video.local); st.video = null; renderVideo(); ed.changed(); };
  };
  async function addVideo(f) {
    let v = null; // появляется, когда файл прошёл проверку
    try {
      const r = await sendVideo(f, { alive: () => st.video === v, on: (x) => {
        if (x.local) { if (st.video && st.video.local) URL.revokeObjectURL(st.video.local); v = { ...x, uploading: true, progress: 0 }; st.video = v; renderVideo(); ed.changed(); } else { v.progress = x.progress; paintVideoProgress(); }
      } });
      if (!r || st.video !== v) return;
      Object.assign(v, { file: r.file, url: r.url, uploading: false }, r.duration ? { duration: r.duration } : {}); // local оставляем: показываем выбранный файл, пока сервер готовит видео к показу
      renderVideo(); ed.changed();
    } catch (e) {
      if (v && st.video === v) { st.video = null; renderVideo(); ed.changed(); }
      toast(e.message, true);
    }
  }
  $('#vfile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) addVideo(f); };
  return { renderPhotos, renderVideo };
}
