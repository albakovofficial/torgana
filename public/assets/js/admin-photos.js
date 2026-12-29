// 1.79.0: фото объявления у модератора (макет «Торгана — фото и исправление в модерации»):
// нажал на фото → «Сделать главным», «Обрезать», «Удалить». На проверке и в опубликованных.
// Сохраняет POST /api/admin/listings/:id/photos (lib/moderation.js), автор получает уведомление.
import { $, $$, api, html } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { encodeCanvas, photoViewer } from './photos.js';

const fileOf = (url) => String(url).split('/').pop();

// Блок фото. colorOf — фото → цвет варианта (подпись на фото).
export function photoTools(l, colorOf) {
  if (!l.photos.length) return html`<div class="empty" style="padding:28px"><p style="margin:0 auto">Без фото</p></div>`;
  return html`<section class="mph" data-mph="${l.id}">
    <div class="mph-head"><h2 class="h2" style="margin:0">Фото · ${l.photos.length}</h2><span class="muted">Нажмите на фото — действия</span></div>
    <div class="mod-photos">${l.photos.map((p, i) => html`<button type="button" class="mod-photo" data-ph="${p}" aria-pressed="false" aria-label="Фото ${i + 1}">
      <img src="${p}" alt="" loading="lazy"><span>${i ? i + 1 : 'Главное'}${colorOf.get(p) ? ` · ${colorOf.get(p)}` : ''}</span></button>`)}</div>
    <div class="mph-bar" hidden>
      <button type="button" class="btn btn-soft" data-ph-main>${ic('star', 20)}Сделать главным</button>
      <button type="button" class="btn btn-soft" data-ph-crop>${ic('crop', 20)}Обрезать</button>
      <button type="button" class="btn btn-danger" data-ph-del>${ic('trash', 20)}Удалить</button>
    </div>
    <p class="muted mph-note">Двойное нажатие — открыть крупно. Работает и в опубликованных объявлениях, автор получит уведомление.</p>
  </section>`;
}

// refresh — перерисовать объявление после сохранения.
export function bindPhotoTools(root, refresh) {
  const box = $('[data-mph]', root);
  if (!box) return;
  const id = box.dataset.mph;
  const all = () => $$('[data-ph]', box).map((b) => b.dataset.ph);
  const bar = $('.mph-bar', box);
  let sel = '';
  const pick = (src) => {
    sel = sel === src ? '' : src;
    $$('[data-ph]', box).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ph === sel)));
    bar.hidden = !sel;
    $('[data-ph-main]', bar).disabled = all()[0] === sel;
  };
  $$('[data-ph]', box).forEach((b) => {
    b.onclick = () => pick(b.dataset.ph);
    b.ondblclick = () => photoViewer(all(), all().indexOf(b.dataset.ph));
  });
  const save = async (photos, cropped, done) => {
    try {
      await api('POST', `/api/admin/listings/${id}/photos`, { photos: photos.map(fileOf), cropped });
      toast(done);
      refresh();
    } catch (e) { toast(e.message, true); }
  };
  $('[data-ph-main]', bar).onclick = () => save([sel, ...all().filter((p) => p !== sel)], {}, 'Главное фото изменено');
  $('[data-ph-del]', bar).onclick = async () => {
    if (!(await confirmModal('Удалить фото?', 'Фото пропадёт из объявления. Автор получит уведомление.', 'Удалить', true))) return;
    save(all().filter((p) => p !== sel), {}, 'Фото удалено');
  };
  $('[data-ph-crop]', bar).onclick = async () => {
    const out = await cropPhoto(sel);
    if (!out) return;
    try {
      const up = await api('POST', '/api/uploads', out);
      save(all().map((p) => (p === sel ? up.url : p)), { [fileOf(sel)]: up.file }, 'Фото обрезано');
    } catch (e) { toast(e.message, true); }
  };
}

// ---------- обрезка: рамка, пропорции, поворот ----------
const RATIOS = [['Свободно', 0], ['4:3', 4 / 3], ['1:1', 1], ['3:4', 3 / 4]];
const MIN = 60; // наименьшая сторона рамки в пикселях фото

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось открыть фото'));
    img.src = src;
  });
}

// Повёрнутое фото на холсте (r — четверти оборота по часовой).
function rotated(img, r) {
  const c = document.createElement('canvas');
  const side = r % 2;
  c.width = side ? img.naturalHeight : img.naturalWidth;
  c.height = side ? img.naturalWidth : img.naturalHeight;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((r * Math.PI) / 2);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return c;
}

// Наибольшая рамка нужных пропорций по центру (ratio 0 — всё фото).
function fit(w, h, ratio) {
  if (!ratio) return { x: 0, y: 0, w, h };
  const cw = Math.min(w, h * ratio); const ch = cw / ratio;
  return { x: (w - cw) / 2, y: (h - ch) / 2, w: cw, h: ch };
}

// Окно обрезки → { data, hash, thumb } для /api/uploads или null (отмена).
export async function cropPhoto(src) {
  let img;
  try { img = await loadImage(src); } catch (e) { toast(e.message, true); return null; }
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back crop-back';
    back.innerHTML = String(html`<div class="crop" role="dialog" aria-modal="true" aria-label="Обрезать фото">
      <div class="crop-top"><button type="button" class="crop-link" data-x>Отмена</button><b>Обрезать фото</b>
        <button type="button" class="crop-round" data-rot aria-label="Повернуть">${ic('rotate', 20, 2)}</button></div>
      <div class="crop-stage"><canvas class="crop-img"></canvas><div class="crop-box"><i class="g1"></i><i class="g2"></i><i class="g3"></i><i class="g4"></i>
        <b data-h="nw"></b><b data-h="ne"></b><b data-h="sw"></b><b data-h="se"></b></div></div>
      <div class="crop-ratios">${RATIOS.map(([t, r], i) => html`<button type="button" class="crop-chip${i ? '' : ' on'}" data-r="${r}">${t}</button>`)}</div>
      <p class="crop-note">Уберите номер, QR-код или лишнее с края фото.</p>
      <button type="button" class="btn btn-accent btn-lg crop-save" data-ok>Сохранить</button>
    </div>`);
    document.body.appendChild(back);
    document.documentElement.classList.add('modal-open');
    const stage = $('.crop-stage', back); const view = $('.crop-img', back); const boxEl = $('.crop-box', back);
    let turn = 0; let pic = rotated(img, 0); let ratio = 0; let rect = fit(pic.width, pic.height, 0);
    let k = 1; let ox = 0; let oy = 0;
    const layout = () => {
      const W = stage.clientWidth; const H = stage.clientHeight;
      k = Math.min(W / pic.width, H / pic.height);
      const w = Math.round(pic.width * k); const h = Math.round(pic.height * k);
      ox = (W - w) / 2; oy = (H - h) / 2;
      view.width = w; view.height = h;
      Object.assign(view.style, { left: `${ox}px`, top: `${oy}px` });
      view.getContext('2d').drawImage(pic, 0, 0, w, h);
      draw();
    };
    const draw = () => Object.assign(boxEl.style, { left: `${ox + rect.x * k}px`, top: `${oy + rect.y * k}px`, width: `${rect.w * k}px`, height: `${rect.h * k}px` });
    const clamp = (r) => {
      const w = Math.min(Math.max(r.w, MIN), pic.width); const h = Math.min(Math.max(r.h, MIN), pic.height);
      return { w, h, x: Math.min(Math.max(r.x, 0), pic.width - w), y: Math.min(Math.max(r.y, 0), pic.height - h) };
    };
    // Перетаскивание: за рамку — двигать, за угол — менять размер (с пропорцией, если выбрана).
    let drag = null;
    boxEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      drag = { h: e.target.dataset.h || '', sx: e.clientX, sy: e.clientY, r: { ...rect } };
      boxEl.setPointerCapture(e.pointerId);
    });
    boxEl.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = (e.clientX - drag.sx) / k; const dy = (e.clientY - drag.sy) / k; const r0 = drag.r;
      if (!drag.h) { rect = clamp({ ...r0, x: r0.x + dx, y: r0.y + dy }); draw(); return; }
      const west = drag.h.includes('w'); const north = drag.h.includes('n');
      const right = r0.x + r0.w; const bottom = r0.y + r0.h;
      let w = Math.max(MIN, r0.w + (west ? -dx : dx)); let h = Math.max(MIN, r0.h + (north ? -dy : dy));
      if (ratio) { if (w / h > ratio) w = h * ratio; else h = w / ratio; }
      w = Math.min(w, west ? right : pic.width - r0.x); h = Math.min(h, north ? bottom : pic.height - r0.y);
      if (ratio) { if (w / h > ratio) w = h * ratio; else h = w / ratio; }
      rect = { w, h, x: west ? right - w : r0.x, y: north ? bottom - h : r0.y };
      draw();
    });
    const stop = () => { drag = null; };
    boxEl.addEventListener('pointerup', stop); boxEl.addEventListener('pointercancel', stop);
    $$('[data-r]', back).forEach((b) => {
      b.onclick = () => {
        ratio = Number(b.dataset.r); rect = fit(pic.width, pic.height, ratio); draw();
        $$('[data-r]', back).forEach((x) => x.classList.toggle('on', x === b));
      };
    });
    $('[data-rot]', back).onclick = () => { turn = (turn + 1) % 4; pic = rotated(img, turn); rect = fit(pic.width, pic.height, ratio); layout(); };
    const onResize = () => layout();
    window.addEventListener('resize', onResize);
    const close = (out) => {
      window.removeEventListener('resize', onResize);
      back.remove();
      if (!document.querySelector('.modal-back')) document.documentElement.classList.remove('modal-open');
      resolve(out);
    };
    $('[data-x]', back).onclick = () => close(null);
    $('[data-ok]', back).onclick = () => {
      const s = Math.min(1, 1600 / Math.max(rect.w, rect.h));
      const c = document.createElement('canvas');
      c.width = Math.round(rect.w * s); c.height = Math.round(rect.h * s);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(pic, rect.x, rect.y, rect.w, rect.h, 0, 0, c.width, c.height);
      close(encodeCanvas(c, 640));
    };
    requestAnimationFrame(layout);
  });
}
