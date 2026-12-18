// 1.112.0: Модерация → Настройки → «Новости Торганы»: написать, изменить, удалить новость. Люди видят её в колокольчике
// на капсуле «Торгана» (картинка на всю ширину — если есть, иначе просто текст). Без push и без числа на иконке.
import { $, $$, api, html } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { resizeImage } from './photos.js';

const dayOf = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

export async function renderNewsAdmin(box) {
  const { items } = await api('GET', '/api/admin/news');
  let edit = null; let image = '';
  box.innerHTML = String(html`<div class="adm-head"><h1>Новости Торганы</h1></div>
    <section class="panel settings nwa-form" style="max-width:640px">
      <h2 class="nwa-h" data-h>Новая новость</h2>
      <label class="field"><span>Заголовок</span><input class="input" data-t maxlength="90" placeholder="Например: Разделы с объёмными картинками"></label>
      <label class="field"><span>Текст</span><textarea class="input" data-b rows="4" maxlength="1200" placeholder="Коротко и просто: что изменилось и чем это удобно"></textarea></label>
      <div class="nwa-pic" data-pic></div>
      <div class="set-btns"><label class="btn btn-soft">${ic('image', 18, 2)}<span data-pl>Картинка</span><input type="file" accept="image/jpeg,image/png,image/webp" data-f hidden></label>
        <button type="button" class="btn btn-accent" data-save>${ic('check', 18, 2.2)}<span>Опубликовать</span></button><button type="button" class="btn btn-soft" data-cancel hidden>Отмена</button></div>
      <p class="muted" style="margin:0;font-size:13px">Картинка — по желанию: без неё новость покажется красивым текстом. Лучше широкая, примерно 9 : 5.</p>
    </section>
    <section class="nwa-list" style="max-width:640px">${items.map((n) => html`<article class="nwa-it" data-id="${n.id}">
      ${n.image ? html`<img src="${n.image}" alt="" loading="lazy">` : ''}<div><small>${dayOf(n.at)}</small><b>${n.title}</b><p>${n.body}</p></div>
      <span class="nwa-acts"><button type="button" class="btn btn-soft btn-sm" data-edit>Изменить</button><button type="button" class="btn btn-soft btn-sm" data-del aria-label="Удалить">${ic('trash', 16, 2)}</button></span></article>`)}</section>`);
  const f = $('.nwa-form', box);
  const paintPic = () => {
    $('[data-pic]', f).innerHTML = image ? String(html`<img src="${image.includes('/') ? image : `/uploads/${image}`}" alt=""><button type="button" class="btn btn-soft btn-sm" data-rm>Убрать картинку</button>`) : '';
    $('[data-pl]', f).textContent = image ? 'Другая картинка' : 'Картинка';
    const rm = $('[data-rm]', f); if (rm) rm.onclick = () => { image = ''; paintPic(); };
  };
  const reset = () => { edit = null; image = ''; $('[data-t]', f).value = ''; $('[data-b]', f).value = ''; $('[data-h]', f).textContent = 'Новая новость'; $('[data-save] span', f).textContent = 'Опубликовать'; $('[data-cancel]', f).hidden = true; paintPic(); };
  $('[data-f]', f).onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { const up = await api('POST', '/api/uploads', await resizeImage(file, 1600)); image = up.file; paintPic(); } catch (ex) { toast(ex.message, true); }
    e.target.value = '';
  };
  $('[data-cancel]', f).onclick = reset;
  $('[data-save]', f).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    const body = { title: $('[data-t]', f).value, body: $('[data-b]', f).value, image };
    try {
      await api(edit ? 'PUT' : 'POST', edit ? `/api/admin/news/${edit}` : '/api/admin/news', body);
      toast(edit ? 'Новость изменена' : 'Новость опубликована — она уже в колокольчике');
      renderNewsAdmin(box);
    } catch (ex) { toast(ex.message, true); b.disabled = false; }
  };
  $$('.nwa-it', box).forEach((it) => {
    const n = items.find((x) => x.id === Number(it.dataset.id));
    $('[data-edit]', it).onclick = () => {
      edit = n.id; image = n.image.startsWith('/uploads/') ? n.image.slice(9) : n.image;
      $('[data-t]', f).value = n.title; $('[data-b]', f).value = n.body;
      $('[data-h]', f).textContent = 'Изменить новость'; $('[data-save] span', f).textContent = 'Сохранить'; $('[data-cancel]', f).hidden = false;
      paintPic(); f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('[data-del]', it).onclick = async () => {
      if (!(await confirmModal('Удалить новость?', `«${n.title}» пропадёт из колокольчика у всех.`, 'Удалить', true))) return;
      try { await api('DELETE', `/api/admin/news/${n.id}`); toast('Новость удалена'); renderNewsAdmin(box); } catch (ex) { toast(ex.message, true); }
    };
  });
}
