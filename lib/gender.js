'use strict';

// Род человека для подписей в уведомлениях («отправил / отправила») — по имени и фамилии.
// 21.12 (владелец: «удали весь код, связанный с репутацией»): медаль «Один из первых» удалена целиком — вместе с
// колонками users.first_no, first_at, first_told_at, first_invited_at и medal_form (выбор подписи медали).

// Имена на -а/-я, которые носят мужчины, и такие, что бывают у обоих.
const MALE_A = new Set(('никита илья кузьма фома лука савва данила миша паша дима ваня петя коля вова гоша лёша леша алёша алеша серёжа сережа гриша костя толя '
  + 'юра федя стёпа степа тёма тема сеня лёва лева боря витя вася жора рома лёня леня мустафа муса иса хамза яхья зия nikita ilya luka misha').split(' '));
const BOTH = new Set('саша женя валя шура слава sasha zhenya'.split(' '));
const FEMALE_SOFT = new Set('любовь нинель адель ассоль юдифь эсфирь'.split(' '));

// 'f' | 'm' | '' — по имени и фамилии: отчество решает сразу, дальше — голоса окончаний.
function guessForm(name) {
  const words = String(name || '').toLowerCase().split(/[^a-zа-яё]+/).filter((w) => w.length > 1);
  for (const w of words) {
    if (/(овна|евна|ична)$/.test(w)) return 'f';
    if (w.length > 5 && /(ович|евич)$/.test(w)) return 'm';
  }
  let f = 0; let m = 0;
  for (const w of words) {
    if (BOTH.has(w)) continue;
    if (MALE_A.has(w)) { m += 3; continue; }
    if (FEMALE_SOFT.has(w)) { f += 3; continue; }
    if (/(ова|ева|ёва|ина|ына|ская|цкая|ая)$/.test(w)) f += 2;
    else if (/(ов|ев|ёв|ин|ын|ский|цкий|ой)$/.test(w)) m += 2;
    else if (/[ая]$/.test(w)) f += 2;
    else if (/[бвгджзйклмнпрстфхцчшщ]$/.test(w)) m += 1;
  }
  return f > m ? 'f' : m > f ? 'm' : '';
}

// 'f' | 'm' — для подписей; не угадали — мужской.
const formOf = (u) => guessForm(u && u.name) || 'm';

// Убрать следы медали из базы (один раз: колонки и уведомления).
function dropMedal(db) {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  for (const c of ['first_no', 'first_at', 'first_told_at', 'first_invited_at', 'medal_form']) if (cols.includes(c)) db.exec(`ALTER TABLE users DROP COLUMN ${c}`);
  try { db.exec("DELETE FROM notices WHERE kind IN ('medal', 'medal-invite') OR icon = 'medal'"); } catch { /* таблица уведомлений ещё не создана */ }
}

module.exports = { guessForm, formOf, dropMedal };
