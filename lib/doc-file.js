'use strict';
// Документ, который загрузил человек: PDF, JPG, PNG или WebP до 8 МБ. Проверяем по содержимому, а не по названию.
// Общее для галочки бренда (lib/trust.js) и документов на услуги (lib/service-docs.js).
const MIME = [['application/pdf', 'pdf', (b) => b.slice(0, 5).toString() === '%PDF-'], ['image/jpeg', 'jpg', (b) => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF],
  ['image/png', 'png', (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))], ['image/webp', 'webp', (b) => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP']];

/** data:…;base64 → { buf, mime, ext }; не подходит — понятная ошибка. */
module.exports = function docFile(data, HttpError) {
  const m = /^data:[\w.+/-]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(data || ''));
  if (!m) throw new HttpError(400, 'Загрузите PDF, JPG, PNG или WebP');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > 8 * 1024 * 1024) throw new HttpError(400, 'Файл больше 8 МБ');
  const type = MIME.find(([, , test]) => buf.length > 12 && test(buf));
  if (!type) throw new HttpError(400, 'Загрузите PDF, JPG, PNG или WebP');
  return { buf, mime: type[0], ext: type[1] };
};
