'use strict';
// Согласие показывать имя, фото и объявления всем (ст. 10.1 закона № 152-ФЗ; документ /page/public).
// Спрашиваем один раз — перед первым объявлением или отзывом (30.12, владелец: «Давай Б»), галочкой на сайте и в приложении.
// Прежние версии приложения о нём не знают и public не присылают — их объявления принимаем, как раньше.
const { EDITION } = require('./legal');

module.exports = function agree({ db, now }) {
  /** Пришло вместе с объявлением или отзывом: { public: true }. */
  function given(u, body) {
    if (body.public === true && !u.public_at) db.prepare('UPDATE users SET public_at = ?, public_ed = ? WHERE id = ?').run(now(), EDITION, u.id);
  }
  /** Новый человек согласия ещё не давал и ничего не публиковал: его страницу видят только он сам, модератор и те, с кем он переписывается. */
  function closed(u, viewer) {
    if (u.public_at || !u.consent_ed) return false; // consent_ed пуст — аккаунт до 30.12
    if (u.is_admin || u.biz_status || u.tm_status || u.plan) return false; // сам отправил на проверку статус, бренд или открыл витрину — чтобы их видели
    if (viewer && (viewer.id === u.id || viewer.is_admin)) return false;
    if (db.prepare('SELECT 1 FROM listings WHERE user_id = ?').get(u.id) || db.prepare('SELECT 1 FROM reviews WHERE author_id = ?').get(u.id)) return false;
    return !viewer || !db.prepare('SELECT 1 FROM conversations WHERE (buyer_id = ? AND seller_id = ?) OR (buyer_id = ? AND seller_id = ?)').get(u.id, viewer.id, viewer.id, u.id);
  }
  return { given, closed };
};
