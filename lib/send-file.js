'use strict';
// Отдача файла с диска (фото, видео, документы, файлы сайта). Файл открываем один раз: размер в заголовке и данные — всегда от одного
// и того же файла, даже если его в эту секунду заменяют (видео переписки → MP4) или удаляют. Ответ оборвался — человек закрыл страницу,
// пролистал видео — файл закрываем: до 1.150.0 каждая прерванная загрузка оставляла на сервере открытый файл.
const fs = require('node:fs');
const { pipeline } = require('node:stream');

const missing = (res) => { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Не найдено'); };

/** head(st) → { status, headers, start, end, body: false — без содержимого (HEAD, 304, 416) }; файла нет — 404. */
function sendFile(res, file, head) {
  fs.open(file, 'r', (err, fd) => {
    if (err) { missing(res); return; }
    fs.fstat(fd, (e, st) => {
      if (e || !st.isFile()) { fs.close(fd, () => {}); missing(res); return; }
      const h = head(st);
      res.writeHead(h.status || 200, h.headers);
      if (h.body === false || !st.size) { fs.close(fd, () => {}); res.end(); return; }
      pipeline(fs.createReadStream(file, { fd, start: h.start || 0, end: h.end === undefined ? st.size - 1 : h.end }), res, () => {});
    });
  });
}

module.exports = { sendFile, missing };
