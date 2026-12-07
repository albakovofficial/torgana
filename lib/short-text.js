'use strict';

// 1.71.0: чистка коротких полей, из которых собирается название (модель, «Что именно», должность…), и своего
// названия от старых клиентов. В названии — только товар: без «срочно», «продам», капса, восклицаний, эмодзи и телефонов.
// Что убрали — возвращаем списком: подача показывает продавцу, а не вырезает молча.

// Слова-крики: продажа, торг, состояние (для состояния — свой выбор «Новое / Б/у»), реклама.
const SHOUT = ['срочно', 'продам', 'продаю', 'продаётся', 'продается', 'продаются', 'отдам', 'торг', 'обмен', 'недорого', 'дёшево', 'дешево',
  'акция', 'скидка', 'распродажа', 'в наличии', 'новый', 'новая', 'новое', 'новые', 'б/у', 'бу', 'идеал', 'идеальное', 'отличное', 'супер'];
const L = '\\p{L}\\p{N}';
const SHOUT_RE = new RegExp(`(^|[^${L}])(${SHOUT.map((w) => w.replace('/', '\\/')).join('|')})(?=$|[^${L}])`, 'giu');
const PHONE_RE = /(?:\+7|8|7)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/g;
const EMOJI_RE = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;
const LINK_RE = /https?:|www\.|@|[\p{L}\p{N}-]+\.(ru|com|рф|рус|net|org|me|su|io|info|online|shop|store)(?![\p{L}\p{N}])/iu;

/**
 * Чистит короткий текст. Ссылки и адреса — ошибка (как раньше у модели), остальное убираем.
 * capFirst — первая буква заглавная, если первое слово всё строчное («camry» → «Camry», «iPhone» — как есть);
 * без него — для частей, что идут после типа («с бриллиантом» в «Кольцо с бриллиантом»).
 * @returns {{ text: string, removed: string[] }}
 */
function clean(raw, max = 30, label = 'Поле', { capFirst = false } = {}) {
  const removed = [];
  let t = String(raw ?? '').replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f<>"]/g, '').replace(/\s+/g, ' ').trim();
  if (LINK_RE.test(t)) throw new Error(`«${label}»: без ссылок и адресов`);
  t = t.replace(PHONE_RE, (m) => { removed.push(m.trim()); return ' '; });
  if (EMOJI_RE.test(t)) { removed.push('эмодзи'); t = t.replace(EMOJI_RE, ' '); }
  t = t.replace(SHOUT_RE, (m, pre, w) => { removed.push(w); return pre; });
  t = t.replace(/[!?¡¿]+/g, (m) => { removed.push(m); return ' '; });
  t = t.replace(/\.{2,}|…/g, ' ').replace(/([,;:])\1+/g, '$1');
  // Капс: весь текст заглавными (крик) — обычными; русское слово из 5+ заглавных — тоже (латиница может быть маркой).
  const letters = t.replace(/[^\p{L}]/gu, '');
  if (letters.length > 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) { removed.push('заглавные'); t = t.toLowerCase(); }
  else t = t.replace(/[А-ЯЁ]{5,}/g, (w) => { removed.push('заглавные'); return w.toLowerCase(); });
  t = t.replace(/\s+/g, ' ').replace(/^[\s,.;:\-–—·]+|[\s,;:\-–—·]+$/g, '').trim();
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, '').trim() || t.slice(0, max).trim();
  const first = t.split(' ')[0];
  if (capFirst && first && first === first.toLowerCase() && /^[a-zа-яё]/.test(first)) t = t[0].toUpperCase() + t.slice(1);
  return { text: t, removed: [...new Set(removed)] };
}

module.exports = { clean };
