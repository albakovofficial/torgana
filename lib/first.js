'use strict';

// 1.52.0: медаль «Один из первых / Одна из первых» — первым 1000 продавцам Торганы, у кого одобрено объявление.
// Номер — по порядку первой публикации, медаль остаётся навсегда (даже если объявления потом сняты).
// Официальный аккаунт Торганы медаль не получает. Подпись (м./ж. род) угадываем по имени, человек может сменить её
// в настройках профиля (users.medal_form: '' — по имени, 'm' или 'f').
// Уведомления (колокольчик + push «решения модерации»):
// - «Медаль ваша» — сразу при первой публикации; тем, кто получил её при запуске (по старым объявлениям), — днём;
// - «Медаль ждёт вас» — один раз тем, кто зарегистрировался, но ещё ничего не разместил (пока медали остаются).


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

// Род для подписей и сообщений: выбранный в настройках, иначе — по имени (м. по умолчанию). Нужен и в чате (lib/deals.js).
const formOf = (u) => (u.medal_form === 'f' || u.medal_form === 'm' ? u.medal_form : guessForm(u.name) || 'm');

// 20.12 (владелец): медаль «Один из первых» убрана полностью — нигде не показывается, не выдаётся, приглашений нет.
// Колонки users.first_no / first_* / medal_form остаются (данные не теряем), formOf нужен чату (lib/deals.js).
module.exports = function first({ db }) {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  for (const [c, d] of [['first_no', 'INTEGER'], ['first_at', 'INTEGER'], ['first_told_at', 'INTEGER'], ['first_invited_at', 'INTEGER'], ['medal_form', "TEXT NOT NULL DEFAULT ''"]]) {
    if (!cols.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${d}`);
  }
  try { db.exec("DELETE FROM notices WHERE kind IN ('medal', 'medal-invite') OR icon = 'medal'"); } catch { /* таблица уведомлений ещё не создана */ }
  const none = () => null;
  const nothing = () => 0;
  return { LIMIT: 0, guessForm, formOf, name: () => '', canGet: () => false, of: none, left: nothing, award: nothing, onPublished: nothing, tick: nothing };
};
module.exports.guessForm = guessForm;
module.exports.formOf = formOf;
