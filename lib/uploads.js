'use strict';
// Фото: проверка по содержимому (JPG, PNG, WebP), сохранение с лёгкой копией для ленты, фото профиля,
// удаление файлов и ежечасная уборка брошенных загрузок.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

module.exports = function uploads({ route, db, h, dir: UPLOAD_DIR }) {
  const { HttpError, requireUser, readJson, rateLimit, now } = h;

  const photoUrl = (file) => (file ? `/uploads/${file}` : null);

  // Фото профиля: файл из uploads, не привязанный к объявлению. Прежнее фото удаляется с диска.
  function setAvatar(userId, file) {
    const cur = db.prepare('SELECT avatar FROM users WHERE id = ?').get(userId);
    if (!cur || cur.avatar === file) return;
    db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(file, userId);
    if (cur.avatar) {
      db.prepare('DELETE FROM uploads WHERE file = ?').run(cur.avatar);
      fs.rm(path.join(UPLOAD_DIR, cur.avatar), { force: true }, () => {});
    }
  }

  // Поворот снимка из EXIF (тег 0x0112 в IFD0): без него фото с телефона легли бы набок.
  function orientationOf(app1) {
    try {
      if (app1.toString('latin1', 0, 6) !== 'Exif\0\0') return 0;
      const t = app1.subarray(6); const le = t.toString('latin1', 0, 2) === 'II';
      const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)); const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
      const ifd = u32(4); const n = u16(ifd);
      for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (u16(e) === 0x0112) return u16(e + 8); }
    } catch { /* битый EXIF — без поворота */ }
    return 0;
  }
  // Минимальный EXIF: только поворот (ни координат, ни модели телефона, ни даты).
  function exifWithOrientation(o) {
    const tiff = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, o, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const data = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
    const head = Buffer.from([0xff, 0xe1, 0, 0]); head.writeUInt16BE(data.length + 2, 2);
    return Buffer.concat([head, data]);
  }

  // 1.111.0 (аудит): JPEG без метаданных — убираем APP1 (EXIF с координатами съёмки, XMP; поворот оставляем), APP13 (IPTC) и комментарии.
  // Сайт и приложение и так пересохраняют фото, но запрос к API можно отправить и в обход — чистим на сервере.
  function stripJpeg(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) return b;
    const out = [b.subarray(0, 2)]; let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return b; // не похоже на маркер — оставляем как есть
      const m = b[i + 1];
      if (m === 0xda || m === 0xd9) { out.push(b.subarray(i)); return Buffer.concat(out); } // дальше — само изображение
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if (len < 2 || i + 2 + len > b.length) return b;
      if (m === 0xe1) { const o = orientationOf(b.subarray(i + 4, i + 2 + len)); if (o > 1 && o <= 8) out.push(exifWithOrientation(o)); } // поворот снимка — оставляем
      else if (!(m === 0xed || m === 0xfe)) out.push(b.subarray(i, i + 2 + len));
      i += 2 + len;
    }
    return b;
  }

  const IMAGE_TYPES = [
    { ext: 'jpg', mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
    { ext: 'png', mime: 'image/png', test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
    { ext: 'webp', mime: 'image/webp', test: (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' }
  ];

  // Сохранить фото на диск и в uploads (своё, ещё не привязанное). Возвращает имя файла или бросает 400.
  // hash — отпечаток dHash от браузера (только подсказка модератору о повторах).
  // thumb — лёгкая копия для ленты (1.43.0): тот же формат имени, лежит рядом, удаляется вместе с фото (removeUploadFiles).
  // meta — { cam, white } от браузера или приложения (1.106.0): только подсказка модератору о фото из интернета.
  function saveImage(userId, buf, hash = '', thumb = null, meta = {}) {
    if (buf.length > 6 * 1024 * 1024) throw new HttpError(413, 'Фото больше 6 МБ');
    const write = (raw) => {
      const type = IMAGE_TYPES.find((t) => t.test(raw));
      if (!type) throw new HttpError(400, 'Файл не похож на изображение');
      const b = type.ext === 'jpg' ? stripJpeg(raw) : raw;
      const name = `${crypto.randomBytes(16).toString('hex')}.${type.ext}`;
      fs.writeFileSync(path.join(UPLOAD_DIR, name), b);
      return name;
    };
    const file = write(buf);
    const small = thumb && thumb.length <= 400 * 1024 ? write(thumb) : '';
    const cam = meta.cam === undefined || meta.cam === null || meta.cam === '' ? null : ['1', 'true'].includes(String(meta.cam)) ? 1 : 0;
    const white = Number.isFinite(Number(meta.white)) && meta.white !== '' && meta.white !== null && meta.white !== undefined ? Math.min(1, Math.max(0, Number(meta.white))) : null;
    db.prepare('INSERT INTO uploads (file, user_id, hash, thumb, cam, white, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(file, userId, /^[0-9a-f]{16}$/.test(String(hash)) ? hash : '', small, cam, white, now());
    return file;
  }
  // Копия своего фото (1.147.0): работа из портфолио и объявление хранят каждый свой файл — удалили одно, второе живо.
  function copyImage(userId, file) {
    const r = db.prepare('SELECT * FROM uploads WHERE file = ? AND user_id = ?').get(String(file), userId); if (!r) return null;
    const dup = (f) => { if (!f || !fs.existsSync(path.join(UPLOAD_DIR, f))) return ''; const name = `${crypto.randomBytes(16).toString('hex')}${path.extname(f)}`; fs.copyFileSync(path.join(UPLOAD_DIR, f), path.join(UPLOAD_DIR, name)); return name; };
    const main = dup(r.file); if (!main) return null;
    db.prepare('INSERT INTO uploads (file, user_id, hash, thumb, cam, white, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(main, userId, r.hash, dup(r.thumb), r.cam, r.white, now());
    return main;
  }
  // Файлы фото (и их лёгкие копии) с диска; строки uploads удаляет вызывающий.
  function removeUploadFiles(rows) {
    for (const r of rows) for (const f of [r.file, r.thumb]) if (f) fs.rm(path.join(UPLOAD_DIR, f), { force: true }, () => {});
  }

  route('POST', '/api/uploads', async (ctx) => {
    const u = requireUser(ctx);
    rateLimit(`upload:${u.id}`, 120, 60 * 60 * 1000);
    const body = await readJson(ctx.req, 9 * 1024 * 1024);
    const dataUrl = (v) => /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(v || ''));
    const m = dataUrl(body.data);
    if (!m) throw new HttpError(400, 'Загрузите фото в формате JPG, PNG или WebP');
    const t = dataUrl(body.thumb);
    const file = saveImage(u.id, Buffer.from(m[2], 'base64'), body.hash, t ? Buffer.from(t[2], 'base64') : null, { cam: body.cam, white: body.white });
    return { file, url: photoUrl(file) };
  });

  // Брошенные загрузки (не в объявлении, не в портфолио, не фото профиля, не в чате, не обложка витрины, не картинка новости) старше суток — с диска и из базы.
  function cleanup() {
    const old = db.prepare(`SELECT file, thumb FROM uploads WHERE listing_id IS NULL AND created_at < ? AND file NOT IN (SELECT avatar FROM users WHERE avatar != '')
      AND file NOT IN (SELECT photo FROM messages WHERE photo != '') AND file NOT IN (SELECT photo FROM support_messages WHERE photo != '')
      AND file NOT IN (SELECT shop_cover FROM users WHERE shop_cover != '') AND file NOT IN (SELECT file FROM work_photos)
      AND NOT EXISTS (SELECT 1 FROM users WHERE shop_draft IS NOT NULL AND instr(shop_draft, uploads.file) > 0)
      AND file NOT IN (SELECT image FROM news WHERE image != '')`).all(now() - 24 * 3600 * 1000)
      .filter(({ file }) => !(h.drafts && h.drafts.uses(file))); // 1.139.0: фото черновика живут столько же, сколько черновик
    removeUploadFiles(old);
    for (const { file } of old) db.prepare('DELETE FROM uploads WHERE file = ?').run(file);
  }

  return { photoUrl, setAvatar, saveImage, copyImage, removeUploadFiles, IMAGE_TYPES, cleanup, stripJpeg };
};
