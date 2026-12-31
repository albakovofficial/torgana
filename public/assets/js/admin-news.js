// 1.112.0: Модерация → Настройки → «Новости Торганы»: написать, изменить, удалить новость. Люди видят её в колокольчике
// на капсуле «Торгана» (картинка на всю ширину — если есть, иначе просто текст). Без push. 1.158.0: можно и окном при входе (greet.js).
import { $, $$, NF, api, dateShort, html } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { resizeImage } from './photos.js';


export async function renderNewsAdmin(box) {
  const { items } = await api('GET', '/api/admin/news');
  let edit = null; let image = '';
  box.innerHTML = String(html`<div class="adm-head"><h1>Новости Торганы</h1></div>
    <section class="panel settings nwa-form" style="max-width:640px">
      <h2 class="nwa-h" data-h>Новая новость</h2>
      <label class="field"><span>Заголовок</span><input class="input" data-t maxlength="90" placeholder="Например: Разделы с объёмными картинками"></label>
      <label class="field"><span>Текст</span><textarea class="input" data-b rows="4" maxlength="1200" placeholder="Коротко и просто: что изменилось и чем это удобно"></textarea></label>
      <div class="nwa-pic" data-pic></div>
      <label class="field"><span>Окно при входе</span><select class="input" data-pop></select></label>
      <label class="field" data-btn-f hidden><span>Кнопка в окне</span><input class="input" data-btn maxlength="24" placeholder="Понятно"></label>
      <div class="set-btns"><label class="btn btn-soft">${ic('image', 18, 2)}<span data-pl>Картинка</span><input type="file" accept="image/jpeg,image/png,image/webp" data-f hidden></label>
        <button type="button" class="btn btn-accent" data-save>${ic('check', 18, 2.2)}<span>Опубликовать</span></button><button type="button" class="btn btn-soft" data-cancel hidden>Отмена</button></div>
      <p class="muted" style="margin:0;font-size:13px">Картинка — по желанию: без неё новость покажется красивым текстом. Лучше широкая, примерно 9 : 5. Окно открывается каждому один раз — на сайте и в приложении; в старых версиях приложения новость ждёт в колокольчике.</p>
    </section>
    <section class="nwa-list" style="max-width:640px">${items.map((n) => html`<article class="nwa-it" data-id="${n.id}">
      ${n.image ? html`<img src="${n.image}" alt="" loading="lazy">` : ''}<div><small>${n.at > Date.now() ? html`<b class="nwa-on">выйдет ${dateShort(n.at)} в ${new Date(n.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</b>` : dateShort(n.at)}${n.popupUntil > Date.now() ? html` · <b class="nwa-on">окно до ${dateShort(n.popupUntil - 1)}</b>` : ''}${n.shown ? ` · увидели ${NF.format(n.shown)}` : ''}</small><b>${n.title}</b><p>${n.body}</p></div>
      <span class="nwa-acts"><button type="button" class="btn btn-soft btn-sm" data-edit>Изменить</button><button type="button" class="btn btn-soft btn-sm" data-del aria-label="Удалить">${ic('trash', 16, 2)}</button></span></article>`)}</section>`);
  const f = $('.nwa-form', box);
  const paintPic = () => {
    $('[data-pic]', f).innerHTML = image ? String(html`<img src="${image.includes('/') ? image : `/uploads/${image}`}" alt=""><button type="button" class="btn btn-soft btn-sm" data-rm>Убрать картинку</button>`) : '';
    $('[data-pl]', f).textContent = image ? 'Другая картинка' : 'Картинка';
    const rm = $('[data-rm]', f); if (rm) rm.onclick = () => { image = ''; paintPic(); };
  };
  // keep — у новости уже есть действующее окно: срок не трогаем, пока не выбрали другой.
  const pop = $('[data-pop]', f); const btn = $('[data-btn]', f);
  const paintPop = (n = null) => {
    const keep = n && n.popupUntil > Date.now();
    pop.innerHTML = String(html`${keep ? html`<option value="keep">Как сейчас — до ${dateShort(n.popupUntil - 1)}</option>` : ''}<option value="0">Не показывать</option>${[[1, '1 день'], [3, '3 дня'], [7, 'Неделя'], [14, '2 недели']].map(([d, t]) => html`<option value="${d}">${t}</option>`)}`);
    btn.value = (n && n.button) || ''; pop.onchange();
  };
  pop.onchange = () => { $('[data-btn-f]', f).hidden = pop.value === '0' || pop.value === 'keep'; };
  const reset = () => { paintPop(); edit = null; image = ''; $('[data-t]', f).value = ''; $('[data-b]', f).value = ''; $('[data-h]', f).textContent = 'Новая новость'; $('[data-save] span', f).textContent = 'Опубликовать'; $('[data-cancel]', f).hidden = true; paintPic(); };
  $('[data-f]', f).onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { const up = await api('POST', '/api/uploads', await resizeImage(file, 1600)); image = up.file; paintPic(); } catch (ex) { toast(ex.message, true); }
    e.target.value = '';
  };
  $('[data-cancel]', f).onclick = reset;
  $('[data-save]', f).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    const body = { title: $('[data-t]', f).value, body: $('[data-b]', f).value, image, ...(pop.value === 'keep' ? {} : { popupDays: Number(pop.value), button: btn.value }) };
    try {
      await api(edit ? 'PUT' : 'POST', edit ? `/api/admin/news/${edit}` : '/api/admin/news', body);
      toast(edit ? 'Новость изменена' : 'Новость опубликована — она уже в колокольчике');
      renderNewsAdmin(box);
    } catch (ex) { toast(ex.message, true); b.disabled = false; }
  };
  paintPop();
  $$('.nwa-it', box).forEach((it) => {
    const n = items.find((x) => x.id === Number(it.dataset.id));
    $('[data-edit]', it).onclick = () => {
      edit = n.id; image = n.image.startsWith('/uploads/') ? n.image.slice(9) : n.image;
      $('[data-t]', f).value = n.title; $('[data-b]', f).value = n.body;
      $('[data-h]', f).textContent = 'Изменить новость'; $('[data-save] span', f).textContent = 'Сохранить'; $('[data-cancel]', f).hidden = false;
      paintPop(n); paintPic(); f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('[data-del]', it).onclick = async () => {
      if (!(await confirmModal('Удалить новость?', `«${n.title}» пропадёт из колокольчика у всех.`, 'Удалить', true))) return;
      try { await api('DELETE', `/api/admin/news/${n.id}`); toast('Новость удалена'); renderNewsAdmin(box); } catch (ex) { toast(ex.message, true); }
    };
  });
}
