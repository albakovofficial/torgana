'use strict';

// О чём вопрос в поддержку (29.12, владелец: «упростить»): человек пишет сразу, тему по словам определяет сервер, готовый ответ
// подсказывает, пока он печатает. Ещё — к чему вопрос приложен: объявление (l12), платёж (p…), продавец (u5).
const { SUPPORT_FAQ } = require('./constants');
const { fold, rub, dateRu, photoUrl } = require('./util');

// Чем раньше тема, тем она важнее при равном счёте. Слово с «!» весит втрое.
const TOPICS = [
  { k: 'fraud', t: 'Подозрение на обман', re: ['мошен!', 'обман!', 'развод!', 'кинул!', 'подозр!', 'фишинг!', 'скам!', 'угрож!', 'шантаж!', 'ссылк', 'предоплат', 'код из смс!', 'код с смс!'] },
  { k: 'pay', t: 'Тарифы и продвижение', re: ['оплат', 'оплач', 'тариф!', 'чек', 'продвиж!', 'списал', 'возврат ден!', 'вернуть ден!', 'подписк', 'реклам', 'счет', 'карт'] },
  { k: 'acc', t: 'Вход и аккаунт', re: ['войти!', 'вход!', 'парол!', 'почт', 'письм', 'код ', 'кода', 'кодом', 'аккаунт', 'регистр!', 'профил', 'заблокир', 'сменить имя'] },
  { k: 'ads', t: 'Объявления', re: ['объявлен', 'отклон!', 'модерац', 'провер', 'опублик', 'категори', 'раздел', 'фото', 'видео', 'черновик', 'в поиске', 'снял'] },
  { k: 'deal', t: 'Покупка или сделка', re: ['продав', 'покупател', 'сделк!', 'встреч', 'отзыв!', 'оценк', 'доставк', 'товар', 'торг'] }
];
const OWN = { other: 'Другое', idea: 'Идея', mod: 'Сообщение от Торганы', desk: 'Доступ к аккаунту' }; // без слов: не узнали или ставит сервер
const topicName = (k) => (TOPICS.find((x) => x.k === k) || {}).t || OWN[k] || 'Прежняя переписка';

const plain = (s) => ` ${fold(s).replace(/[^a-zа-я0-9]+/g, ' ').trim()} `;
/** Тема по словам; не узнали — other. */
function guess(text) {
  const s = plain(text); let best = 'other'; let top = 0;
  for (const x of TOPICS) {
    const n = x.re.reduce((sum, w) => { const strong = w.endsWith('!'); const word = strong ? w.slice(0, -1) : w; return sum + (s.includes(` ${word}`) ? (strong ? 3 : 1) : 0); }, 0);
    if (n > top) { top = n; best = x.k; }
  }
  return best;
}

// Готовые ответы (SUPPORT_FAQ, по порядку): подсказываем, когда в тексте есть слово из каждой группы.
const NEED = [
  [['провер', 'модерац', 'не появ', 'не видно', 'где мо', 'висит', 'когда опублик', 'не опублик']],
  [['отклон', 'отказ', 'не пропус', 'не прош', 'на исправлен']],
  [['сколько стоит', 'платн', 'бесплатн', 'цена размещ', 'стоимост']],
  [['сколько висит', 'срок', 'исчезл', 'пропал', 'снял', 'снято', 'истек'], ['объявлен']],
  [['письм', 'код'], ['не приход', 'не приш', 'нет ', 'не получ', 'где ', 'жду']],
  [['удал', 'закрыть', 'стереть'], ['аккаунт', 'профил', 'страниц']]
];
const hints = (text) => { const s = plain(text); return SUPPORT_FAQ.filter((_, i) => NEED[i] && NEED[i].every((g) => g.some((w) => s.includes(` ${w}`)))).slice(0, 2); };

/** К чему приложен вопрос. u — кто спрашивает (чужой платёж и чужое снятое объявление не приложить); без него — для модератора. */
function aboutOf(db, ref, u = null) {
  const m = /^(?:l(\d{1,12})|u(\d{1,12})|p([0-9a-f-]{36}))$/.exec(String(ref || ''));
  if (!m) return null;
  if (m[1]) {
    const l = db.prepare("SELECT id, user_id, title, price, status, (SELECT file FROM uploads p WHERE p.listing_id = l.id ORDER BY p.position LIMIT 1) AS photo FROM listings l WHERE id = ? AND status != 'deleted'").get(Number(m[1]));
    if (!l || (u && l.user_id !== u.id && l.status !== 'active')) return null;
    return { ref, kind: 'listing', title: l.title, sub: l.price ? rub(l.price) : 'Объявление', photo: photoUrl(l.photo), url: `/l/${l.id}`, adminUrl: `/admin/l/${l.id}`, topic: !u || l.user_id === u.id ? 'ads' : 'deal' };
  }
  if (m[2]) {
    const x = db.prepare('SELECT id, name, avatar FROM users WHERE id = ? AND deleted_at IS NULL').get(Number(m[2]));
    if (!x || (u && x.id === u.id)) return null;
    return { ref, kind: 'user', title: x.name, sub: 'Продавец', photo: photoUrl(x.avatar), url: `/u/${x.id}`, adminUrl: `/admin/u/${x.id}`, topic: 'fraud' };
  }
  const p = db.prepare('SELECT id, user_id, title, amount, created_at FROM payments WHERE id = ?').get(m[3]);
  if (!p || (u && p.user_id !== u.id)) return null;
  return { ref, kind: 'pay', title: p.title, sub: `${rub(p.amount)} · ${dateRu(p.created_at)}`, photo: null, url: '', adminUrl: '/admin?status=payments', topic: 'pay' };
}

module.exports = { TOPICS, topicName, guess, hints, aboutOf };
