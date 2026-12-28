// Вложения в чате. Обычные диалоги — одна кнопка «фото»; поддержка (у пользователя и у модератора, 28.12) — «+»: фото до 10 сразу
// или документ до 10 МБ, как в приложении. Проверяет формат сервер: lib/attach.js.
import { $, api, html } from './core.js';
import { ic } from './icons.js';
import { pickList, toast } from './ui.js';
import { resizeImage } from './photos.js';

const PHOTO = 'image/jpeg,image/png,image/webp';
const DOCS = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.txt,.csv,.zip';
const MAX_DOC = 10 * 1024 * 1024; const MAX_PHOTOS = 10;

/** files: true — только фото, 'docs' — фото и документы, false — ничего. */
export const attachButton = (files) => (files === 'docs'
  ? html`<button type="button" class="icon-btn chat-attach" data-add aria-haspopup="listbox" aria-label="Прикрепить фото или файл" title="Фото или файл">${ic('plus', 22, 2)}</button>
    <input type="file" accept="${PHOTO}" multiple data-photo hidden><input type="file" accept="${DOCS}" data-doc hidden>`
  : files ? html`<label class="icon-btn chat-attach" title="Отправить фото"><input type="file" accept="${PHOTO}" data-photo hidden>${ic('camera', 20)}<span class="sr">Отправить фото</span></label>` : '');

async function uploadDoc(file) {
  if (file.size > MAX_DOC) throw new Error('Файл больше 10 МБ. Отправьте его в архиве или частями');
  const r = await fetch(`/api/files?name=${encodeURIComponent(file.name)}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/octet-stream' }, body: file });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Файл не отправился. Проверьте интернет');
  return d.file;
}

/** Набранный в поле ta текст уходит вместе с первым вложением; не отправилось — возвращается в поле. */
export function bindAttach(box, { ta, deliver }) {
  const btn = $('.chat-attach', box); const photo = $('[data-photo]', box); const doc = $('[data-doc]', box);
  if (!btn) return;
  const run = async (input, upload, key) => {
    const list = [...input.files].slice(0, MAX_PHOTOS); const extra = input.files.length - list.length;
    input.value = '';
    if (!list.length) return;
    btn.classList.add('busy');
    try {
      for (const f of list) {
        const name = await upload(f); const body = ta.value.trim();
        ta.value = ''; ta.style.height = 'auto';
        try { await deliver({ body, [key]: name }); } catch (e) { ta.value = ta.value || body; throw e; }
      }
      if (extra > 0) toast(`Отправили первые ${MAX_PHOTOS} фото. Остальные выберите ещё раз`);
    } catch (e) { toast(e.message, true); } finally { btn.classList.remove('busy'); }
  };
  photo.onchange = () => run(photo, async (f) => (await api('POST', '/api/uploads', await resizeImage(f, 1600))).file, 'photo');
  if (!doc) return;
  doc.onchange = () => run(doc, uploadDoc, 'file');
  btn.onclick = () => pickList({ anchor: btn, title: 'Прикрепить', onPick: (v) => (v === 'photo' ? photo : doc).click(),
    items: [{ value: 'photo', icon: 'image', label: 'Фото', sub: 'до 10 сразу' }, { value: 'doc', icon: 'doc', label: 'Файл', sub: 'PDF, Word, Excel до 10 МБ' }] });
}
