'use strict';

const { SUB, SUBCATS, num } = require('./taxonomy');

// Название объявления из характеристик — свой стиль Торганы: короткие части через «·», полными словами.
// 1.48.0: машины, телефоны, недвижимость. 1.71.0 (решение владельца 7 декабря): все 62 раздела — своего названия нет
// нигде; формулы — документ «Названия из характеристик — формулы по разделам». Порядок: что это (тип, марка, модель,
// «что именно»), потом 1–2 главных параметра. Цвета нет (род не согласовать). Длиннее 80 знаков — убираем последние части.
// Превью для сайта и приложения — POST /api/listings/title (тот же код, lib/listings.js).

const MAX = 80;
const has = (a, k) => a[k] !== undefined && a[k] !== null && a[k] !== '';
// «Полный день» → «полный день», но «ИЖС», «IT» — как есть.
const low = (v) => { const s = String(v || ''); return s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s; };
const pl = (v, one, few, many) => { const x = Number(v); if (!Number.isInteger(x)) return few; const d = x % 10; const h = x % 100; return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many; };
const startsWith = (text, word) => String(text).toLowerCase().startsWith(String(word).toLowerCase());
// Марка + модель; марку не повторяем, если модель с неё начинается или она в модели не нужна (iPhone, MacBook).
const named = (brand, model, skip) => {
  if (!model) return '';
  const m = String(model);
  if (!brand || skip || startsWith(m, brand)) return m;
  return `${brand} ${m}`;
};
// Тип из списка (в форме для названия) + «что именно»; тип не повторяем, если текст с него начинается.
const typed = (word, what) => {
  if (!what) return word || '';
  if (!word || startsWith(what, word)) return String(what);
  return `${word} ${what}`;
};
const pick = (map, v) => (v in map ? map[v] : v);

// Формы слов из списков для названия: «Колонки» → «Колонка», «Другое» → без слова.
const W = {
  truck: {},
  water: { 'Каяк, сапборд': '' },
  comp: { 'Другие комплектующие': '', 'Клавиатура, мышь': '' },
  audio: { Колонки: 'Колонка', 'Усилитель, ресивер': '', Другое: '' },
  game: { Приставка: '', Игры: '', Геймпады: 'Геймпад', VR: 'VR-шлем', Аксессуары: '' },
  photo: { Аксессуары: '' },
  office: { Картриджи: 'Картридж', 'Бумага и расходники': '', Другое: '' },
  gadget: { 'Умный дом': '', Аксессуары: '' },
  kids: { 'Детская мебель': '', Игрушки: '', 'Для кормления': '', 'Для купания': '', Другое: '' },
  jewel: { Кольца: 'Кольцо', 'Цепочки и подвески': '', Браслеты: 'Браслет', Бижутерия: '' },
  furn: { 'Комод, тумба': 'Комод или тумба', Другое: '' },
  appl: { 'Плита, духовка': '', 'Мелкая техника': '', Другое: '' },
  instrument: { Клавишные: '', Ударные: '', Духовые: '', Струнные: '', Оборудование: '' },
  bike: { Горный: 'Горный велосипед', Городской: 'Городской велосипед', Шоссейный: 'Шоссейный велосипед', Гравийный: 'Гравийный велосипед',
    Детский: 'Детский велосипед', Электро: 'Электровелосипед', BMX: 'BMX', Складной: 'Складной велосипед' },
  ticket: { Театр: 'Спектакль', Спорт: '', Путешествие: '', Другое: '' },
  where: { 'У меня': 'у себя', 'Выезд к клиенту': 'с выездом', Онлайн: 'онлайн' },
  proExp: { 'До года': 'опыт до года', '1–3 года': 'опыт 1–3 года', '3–10 лет': 'опыт 3–10 лет', 'Более 10 лет': 'опыт более 10 лет' },
  schedule: { Сменный: 'сменный график', Гибкий: 'гибкий график' },
  experience: { 'Без опыта': 'без опыта', '1–3 года': 'опыт 1–3 года', '3–6 лет': 'опыт 3–6 лет', 'Более 6 лет': 'опыт более 6 лет' },
  ram: { '64 ГБ и больше': '64+ ГБ' },
  storage: { '2 ТБ и больше': '2+ ТБ' },
  size: { '3XL и больше': '3XL+' },
  petFor: { Собаки: 'для собак', Кошки: 'для кошек', Птицы: 'для птиц', Рыбки: 'для рыбок', Грызуны: 'для грызунов', Другие: '' },
  // Породы — в родительном падеже: «Щенок шпица», «Котёнок британской породы».
  dog: { 'Йоркширский терьер': 'йоркширского терьера', Шпиц: 'шпица', Лабрадор: 'лабрадора', 'Немецкая овчарка': 'немецкой овчарки', Чихуахуа: 'чихуахуа',
    Хаски: 'хаски', Корги: 'корги', 'Той-терьер': 'той-терьера', Мопс: 'мопса', 'Французский бульдог': 'французского бульдога', 'Английский бульдог': 'английского бульдога',
    'Джек-рассел-терьер': 'джек-рассел-терьера', Бигль: 'бигля', Такса: 'таксы', Пудель: 'пуделя', Мальтипу: 'мальтипу', 'Ши-тцу': 'ши-тцу', Мальтезе: 'мальтезе',
    'Золотистый ретривер': 'золотистого ретривера', Самоед: 'самоеда', 'Акита-ину': 'акита-ину', 'Сиба-ину': 'сиба-ину', Доберман: 'добермана', Ротвейлер: 'ротвейлера',
    'Кане-корсо': 'кане-корсо', Алабай: 'алабая', 'Кавказская овчарка': 'кавказской овчарки', 'Бордер-колли': 'бордер-колли', Шнауцер: 'шнауцера' },
  cat: { Британская: 'британской породы', Шотландская: 'шотландской породы', 'Мейн-кун': 'породы мейн-кун', Сфинкс: 'породы сфинкс', Бенгальская: 'бенгальской породы',
    Сиамская: 'сиамской породы', Персидская: 'персидской породы', 'Невская маскарадная': 'невской маскарадной породы', Сибирская: 'сибирской породы',
    Рэгдолл: 'породы рэгдолл', Абиссинская: 'абиссинской породы', 'Русская голубая': 'породы русская голубая', Ориентальная: 'ориентальной породы', Экзотическая: 'породы экзот' }
};
const young = (age) => age === 'До 3 месяцев' || age === '3–12 месяцев';
const docs = (a) => (a.petDocs === 'С родословной' ? 'с родословной' : '');
const area = (v) => `${num(v)}\u00a0м²`;
const sotki = (v) => `${num(v)}\u00a0${pl(v, 'сотка', 'сотки', 'соток')}`;
const rooms = (a) => (a.rooms === 'Студия' ? '' : a.rooms === '5+' ? '5\u00a0и больше комнат' : `${a.rooms}\u00a0${pl(a.rooms, 'комната', 'комнаты', 'комнат')}`);
const flat = (a) => (a.rooms === 'Студия' ? 'Квартира-студия' : 'Квартира');
// «Что делаете» + уточнение: «Ремонт квартир под ключ»; «Другое» — только уточнение.
const service = (a) => [a.service === 'Другое' ? '' : a.service, a.note].filter(Boolean).join(' ');

// Раздел → части названия; null — главного нет, название не собрать.
const F = {
  cars: (a) => (has(a, 'brand') && has(a, 'model') && has(a, 'year') ? [named(a.brand, a.model, a.brand === 'Другая'), String(a.year), has(a, 'gearbox') ? low(a.gearbox) : ''] : null),
  moto: (a) => (has(a, 'motoType') && has(a, 'model') && has(a, 'year') ? [[a.motoType === 'Мотоцикл' ? '' : a.motoType, a.model].filter(Boolean).join(' '), String(a.year)] : null),
  trucks: (a) => (has(a, 'model') && has(a, 'year') ? [typed(a.truckType, a.model), String(a.year)] : null),
  water: (a) => (has(a, 'model') ? [typed(pick(W.water, a.waterType), a.model), has(a, 'year') ? String(a.year) : ''] : null),
  // 1.107.0: «Фильтр масляный · для Toyota Camry» — марка и модель из списка; старые объявления — из «Для какой машины».
  parts: (a) => (has(a, 'what') ? [a.what, has(a, 'brand') ? `для ${[a.brand, a.model].filter(Boolean).join(' ')}` : has(a, 'forCar') ? `для ${a.forCar}` : ''] : null),
  flats: (a) => (has(a, 'rooms') && has(a, 'area') ? [flat(a), rooms(a), area(a.area)] : null),
  daily: (a) => (has(a, 'rooms') && has(a, 'guests') ? [flat(a), rooms(a), `до ${a.guests}\u00a0${pl(a.guests, 'гостя', 'гостей', 'гостей')}`] : null),
  rooms: (a) => (has(a, 'area') ? ['Комната', area(a.area)] : null),
  houses: (a) => (has(a, 'houseType') && has(a, 'area') ? [a.houseType, area(a.area), Number(a.land) > 0 ? sotki(a.land) : ''] : null),
  land: (a) => {
    if (!has(a, 'land')) return null;
    const use = { ИЖС: 'ИЖС', 'СНТ, ДНП': 'СНТ, ДНП', Сельхозназначение: 'сельхозназначение', Промназначение: 'промназначение' }[a.landUse];
    return ['Участок', sotki(a.land), use || ''];
  },
  garages: (a) => (has(a, 'garageType') ? [a.garageType, has(a, 'area') ? area(a.area) : ''] : null),
  abroad: (a) => (has(a, 'abroadType') && has(a, 'country') ? [a.abroadType, a.country, Number(a.area) > 0 ? area(a.area) : ''] : null), // 21.12
  commercial: (a) => {
    if (!has(a, 'commType') || !has(a, 'area')) return null;
    const t = { Торговое: 'Торговое помещение', Производство: 'Производственное помещение', Общепит: 'Помещение под общепит', 'Свободное назначение': 'Помещение свободного назначения' }[a.commType] || a.commType;
    return [t, area(a.area)];
  },
  vacancies: (a) => (has(a, 'position') ? [a.position, has(a, 'schedule') ? low(pick(W.schedule, a.schedule)) : '', pick(W.experience, a.experience || '')] : null),
  service: (a) => (service(a) ? [service(a), a.where ? W.where[a.where] : '', a.proExp ? W.proExp[a.proExp] : ''] : null),
  phones: (a) => (has(a, 'brand') && has(a, 'model')
    // Память обязательна, кроме объявления с вариантами по памяти (1.70.0) — тогда она в вариантах, не в названии.
    ? [named(a.brand, a.model, a.brand === 'Другой' || (a.brand === 'Apple' && /^iphone/i.test(a.model))), a.memory || ''] : null),
  laptops: (a) => (has(a, 'model') ? [named(a.brand, a.model, a.brand === 'Другой' || (a.brand === 'Apple' && /^macbook/i.test(a.model))), pick(W.ram, a.ram || ''), pick(W.storage, a.storage || '')] : null),
  tablets: (a) => (has(a, 'model') ? [named(a.brand, a.model, a.brand === 'Другой' || (a.brand === 'Apple' && /^ipad/i.test(a.model)) || (a.brand === 'Amazon Kindle' && /^kindle/i.test(a.model))), a.memory || ''] : null),
  computers: (a) => (has(a, 'model') ? [typed(pick(W.comp, a.compType), a.model)] : null),
  audio: (a) => (has(a, 'model') ? [typed(pick(W.audio, a.audioType), a.model)] : null),
  games: (a) => (has(a, 'what') ? [typed(pick(W.game, a.gameType), a.what), a.platform && a.platform !== 'Другая' && !String(a.what).toLowerCase().includes(a.platform.toLowerCase()) ? a.platform : ''] : null),
  photo: (a) => (has(a, 'model') ? [typed(pick(W.photo, a.photoType), a.model)] : null),
  office: (a) => (has(a, 'model') ? [typed(pick(W.office, a.officeType), a.model)] : null),
  gadgets: (a) => (has(a, 'model') ? [typed(pick(W.gadget, a.gadgetType), a.model)] : null),
  clothes: (a) => (has(a, 'what') ? [a.what, a.brand && a.brand !== 'Другой' && !String(a.what).toLowerCase().includes(a.brand.toLowerCase()) ? a.brand : '', pick(W.size, a.size || '')] : null),
  shoes: (a) => (has(a, 'what') ? [a.what, a.brand && a.brand !== 'Другой' && !String(a.what).toLowerCase().includes(a.brand.toLowerCase()) ? a.brand : '', has(a, 'shoeSize') ? `размер ${num(a.shoeSize)}` : ''] : null),
  kids_wear: (a) => (has(a, 'what') ? [a.what, a.brand || '', a.kidsAge || ''] : null),
  kids: (a) => (has(a, 'what') ? [typed(pick(W.kids, a.kidsGoods), a.what), a.kidsAge || ''] : null),
  bags: (a) => (has(a, 'what') ? [a.what, a.brand && a.brand !== 'Другой' ? a.brand : ''] : null),
  jewelry: (a) => (has(a, 'what') ? [typed(pick(W.jewel, a.jewelType), a.what), a.metal && a.metal !== 'Другой' ? low(a.metal) : ''] : null),
  beauty: (a) => (has(a, 'what') ? [a.what, a.beautyType ? low(a.beautyType) : ''] : null),
  furniture: (a) => { const t = typed(pick(W.furn, a.furnType || ''), a.what); return t ? [t, a.material ? low(a.material) : ''] : null; },
  appliances: (a) => (has(a, 'model') ? [typed(pick(W.appl, a.applType), a.model)] : null),
  what: (a) => (has(a, 'what') ? [a.what] : null),
  bikes: (a) => (has(a, 'bikeType') ? [[pick(W.bike, a.bikeType), a.model].filter(Boolean).join(' '), a.wheels || '', a.frame ? `рама ${a.frame}` : ''] : null),
  tickets: (a) => {
    if (!has(a, 'event')) return null;
    const word = pick(W.ticket, a.ticketType || '');
    const ev = String(a.event).replace(/[«»"“”]/g, '');
    return [word ? `${word} «${ev}»` : ev, a.date || ''];
  },
  books: (a) => (has(a, 'bookTitle') ? [`«${String(a.bookTitle).replace(/[«»"“”]/g, '')}»`, a.author || ''] : null),
  music: (a) => (has(a, 'model') ? [typed(pick(W.instrument, a.instrument), a.model)] : null),
  dogs: (a) => {
    if (!has(a, 'breed') || !has(a, 'petAge')) return null;
    const kid = young(a.petAge);
    const who = a.breed === 'Метис' ? (kid ? 'Щенок-метис' : 'Собака-метис') : a.breed === 'Другая' ? (kid ? 'Щенок' : 'Собака') : kid ? `Щенок ${W.dog[a.breed] || low(a.breed)}` : a.breed;
    return [who, kid ? '' : low(a.petAge), a.petSex ? low(a.petSex) : '', docs(a)];
  },
  cats: (a) => {
    if (!has(a, 'breed') || !has(a, 'petAge')) return null;
    const kid = young(a.petAge);
    const noun = kid ? 'котёнок' : a.petSex === 'Мальчик' ? 'кот' : 'кошка';
    const who = a.breed === 'Беспородная' ? `${kid || a.petSex === 'Мальчик' ? 'Беспородный' : 'Беспородная'} ${noun}`
      : [noun[0].toUpperCase() + noun.slice(1), W.cat[a.breed] || ''].filter(Boolean).join(' ');
    return [who, kid ? '' : low(a.petAge), kid && a.petSex ? low(a.petSex) : '', docs(a)];
  },
  birds: (a) => (has(a, 'birdKind') && a.birdKind !== 'Другое' ? [a.birdKind, a.petAge ? low(a.petAge) : ''] : null),
  other_pets: (a) => (has(a, 'animal') ? [a.animal, a.petAge ? low(a.petAge) : ''] : null),
  pet_goods: (a) => (has(a, 'what') ? [a.what, pick(W.petFor, a.petFor || '')] : null),
  ready: (a) => (has(a, 'what') ? [a.what, a.bizType && a.bizType !== 'Другое' ? low(a.bizType) : ''] : null),
  equipment: (a) => (has(a, 'what') ? [a.what, a.equipType && a.equipType !== 'Другое' ? low(a.equipType) : ''] : null)
};
// Разделы с одинаковой формулой.
const SAME = {
  flats_rent: 'flats', resumes: 'vacancies', women: 'clothes', men: 'clothes', build: 'what', kitchen: 'what', garden: 'what', food: 'what',
  sport: 'what', hunting: 'what', aquarium: 'what',
  ...Object.fromEntries(SUBCATS.collectibles.map((x) => [x.id, 'what'])), // 1.81.0: Коллекционирование
  parttime: 'vacancies', // 21.12
  ...Object.fromEntries(SUBCATS.services.map((x) => [x.id, 'service']))
};
// Перевозки всегда едут — «с выездом» у них лишнее.
const formula = (sub) => F[sub] || F[SAME[sub]] || null;

/** Название из характеристик; '' — главного нет. */
function autoTitle(sub, attrs) {
  const fn = formula(sub);
  if (!fn || !attrs) return '';
  const a = sub === 'moving' ? { ...attrs, where: '' } : attrs;
  const parts = (fn(a) || []).map((x) => String(x || '').trim()).filter(Boolean);
  if (!parts.length) return '';
  // Части через неразрывный пробел и «·» — точка не переносится в начало строки; длиннее 80 — без последних частей.
  let t = parts.join('\u00a0· ');
  while (t.length > MAX && parts.length > 1) { parts.pop(); t = parts.join('\u00a0· '); }
  t = t.slice(0, MAX).trim();
  // Первая буква — заглавная, если первое слово всё строчное («кольцо» → «Кольцо»); «iPhone», «eBay» — как есть.
  const first = t.split(/\s/)[0];
  return first === first.toLowerCase() ? t[0].toUpperCase() + t.slice(1) : t;
}

const TITLE_SUBS = new Set(Object.keys(SUB).filter((id) => formula(id)));

// 1.48.0: модель из старого названия — для объявлений, размещённых до поля «Модель», и для фида.
// Сначала — частые модели марки, которые есть в названии словом («Kia Rio, 2015» → Rio), потом — слова сразу
// после марки до года, объёма, коробки или числа («Samsung Galaxy S23 Ultra 256 ГБ» → Galaxy S23 Ultra).
// Не нашли уверенно — '' (название остаётся прежним до правки).
const MODEL_STOP = /^((19|20)\d\d|\d+[.,]\d|\d+(гб|gb|тб|tb|л|км|л\.с\.?)?|года?|г|в|на|с|и|без|под|для|продам|продаю|продаётся|продается|срочно|торг|обмен|автомат|механика|робот|вариатор|акпп|мкпп|at|mt|amt|cvt|гб|gb|тб|tb|новый|новая|новое|б\/у|бу|отличн\S*|идеальн\S*|хорош\S*|состояни\S*|цвет\S*|черн\S*|чёрн\S*|бел\S*|сер\S*|красн\S*|син\S*|голуб\S*|зелён\S*|зелен\S*)$/i;
function guessModel(sub, a, title) {
  if (!['cars', 'moto', 'phones'].includes(sub) || !title || !a || a.model) return '';
  const f = (SUB[sub] || { fields: [] }).fields.find((x) => x.key === 'model');
  const words = String(title).replace(/[«»"“”(),.;:!?/|+]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lowText = ` ${words.join(' ').toLowerCase()} `;
  const list = (f && f.suggest && a.brand && f.suggest[a.brand]) || [];
  const hit = list.filter((m) => lowText.includes(` ${m.toLowerCase()} `)).sort((x, y) => y.length - x.length)[0] || '';
  // Слова подряд до стоп-слова; short — пропускать короткие числа («iPhone 12 Pro»).
  const take = (from, max, short = false, ws = words) => { const out = []; for (const w of ws.slice(from)) { if (out.length >= max || (MODEL_STOP.test(w) && !(short && /^\d{1,2}$/.test(w)))) break; if (!/[A-Za-zА-Яа-яЁё0-9]/.test(w) || w.length > 20) break; out.push(w); } return out.join(' '); };
  if (sub === 'moto') {
    const i = words.findIndex((w) => /[A-Za-z]/.test(w));
    if (i < 0) return '';
    const m = take(i, 3);
    return /[A-Za-z]/.test(m) && m.split(' ').length >= 2 ? m : ''; // «Honda CB400» — марка и модель
  }
  // iPhone — по слову «iPhone» («iPhone 12 Pro Max 256» → iPhone 12 Pro Max).
  if (sub === 'phones' && a.brand === 'Apple') {
    const k = words.findIndex((w) => /^iphone$/i.test(w));
    const m = k >= 0 ? take(k, 4, true).replace(/^iphone/i, 'iPhone') : '';
    return m.length > hit.length ? m : hit;
  }
  if (!a.brand || /^Друг/.test(a.brand)) return hit;
  // Марка в названии (в том числе «Mercedes Benz», «Land Rover») — берём слова после неё.
  const esc = String(a.brand).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]?');
  const mt = words.join(' ').match(new RegExp(`(?:^|\\s)${esc}(?=\\s|$)`, 'i'));
  if (!mt) return hit;
  const rest = words.join(' ').slice(mt.index + mt[0].length).trim().split(' ').filter(Boolean);
  const m = take(0, sub === 'phones' ? 3 : 2, sub === 'phones', rest);
  if (!m || !/[A-Za-z0-9]/.test(m)) return hit;
  // Частая модель и слова после марки: берём длиннее, если они согласны («Galaxy S23» → «Galaxy S23 Ultra»).
  return !hit || m.toLowerCase().startsWith(hit.toLowerCase()) ? m : hit;
}

// Новое название для объявления, размещённого раньше: модель — из старого названия, если её нет (машины, мото, телефоны).
// null — название собрать не из чего (нет главных характеристик или модель не угадать) — оставляем прежнее.
function retitle(sub, attrs, title) {
  if (!TITLE_SUBS.has(sub)) return null;
  const a = { ...(attrs || {}) };
  if (['cars', 'moto', 'phones'].includes(sub) && !a.model) { const g = guessModel(sub, a, title); if (!g) return null; a.model = g.slice(0, 40); }
  const t = autoTitle(sub, a);
  return t ? { title: t, attrs: a } : null;
}

module.exports = { autoTitle, TITLE_SUBS, guessModel, retitle };
