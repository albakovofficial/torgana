// Подсказка раздела по словам — как в приложении (EditorCategoryStep.swift, CatGuess): «айфон» → Телефоны, «няня» → Няни и сиделки.
// Начала слов короткие, чтобы ловить падежи: «дивана», «диваны». Словарь общий с приложением — менять в обоих местах.
import { S, subsOf } from './core.js';

const WORDS = {
  'айфон': 'phones', 'iphone': 'phones', 'телефон': 'phones', 'смартфон': 'phones', 'самсунг': 'phones', 'samsung': 'phones', 'xiaomi': 'phones', 'сяоми': 'phones',
  'redmi': 'phones', 'ноутбук': 'laptops', 'макбук': 'laptops', 'macbook': 'laptops', 'ipad': 'tablets', 'айпад': 'tablets', 'планшет': 'tablets', 'читалк': 'tablets',
  'kindle': 'tablets', 'компьютер': 'computers', 'видеокарт': 'computers', 'процессор': 'computers', 'монитор': 'computers', 'клавиатур': 'computers', 'мыш': 'computers',
  'наушник': 'audio', 'колонк': 'audio', 'телевизор': 'audio', 'airpods': 'audio', 'проигрыват': 'audio', 'playstation': 'games', 'плейстейшн': 'games', 'ps5': 'games',
  'ps4': 'games', 'xbox': 'games', 'приставк': 'games', 'nintendo': 'games', 'джойстик': 'games', 'фотоаппарат': 'photo', 'камер': 'photo', 'объектив': 'photo',
  'принтер': 'office', 'часы': 'gadgets', 'apple watch': 'gadgets', 'чехол': 'gadgets', 'зарядк': 'gadgets', 'диван': 'furniture', 'кресл': 'furniture', 'шкаф': 'furniture',
  'стол': 'furniture', 'стул': 'furniture', 'кроват': 'furniture', 'комод': 'furniture', 'матрас': 'furniture', 'холодильник': 'appliances', 'стиральн': 'appliances',
  'пылесос': 'appliances', 'микроволнов': 'appliances', 'плит': 'appliances', 'посудомо': 'appliances', 'кофемашин': 'appliances', 'посуд': 'kitchen', 'кастрюл': 'kitchen',
  'сковород': 'kitchen', 'рассад': 'garden', 'цвет': 'garden', 'семен': 'garden', 'мед': 'food', 'плитк': 'build', 'ламинат': 'build', 'дрел': 'build', 'перфоратор': 'build',
  'инструмент': 'build', 'краск': 'build', 'двер': 'build', 'окн': 'build', 'куртк': 'women', 'плать': 'women', 'юбк': 'women', 'пальто': 'women', 'костюм': 'men',
  'рубашк': 'men', 'кроссовк': 'shoes', 'ботинк': 'shoes', 'туфл': 'shoes', 'сапог': 'shoes', 'коляск': 'kids', 'игрушк': 'kids', 'автокресл': 'kids', 'лего': 'kids',
  'lego': 'kids', 'сумк': 'bags', 'рюкзак': 'bags', 'кольц': 'jewelry', 'серьг': 'jewelry', 'цепочк': 'jewelry', 'духи': 'beauty', 'косметик': 'beauty', 'машин': 'cars',
  'автомобил': 'cars', 'лада': 'cars', 'тойот': 'cars', 'мотоцикл': 'moto', 'скутер': 'moto', 'квадроцикл': 'moto', 'грузовик': 'trucks', 'трактор': 'trucks',
  'экскаватор': 'trucks', 'лодк': 'water', 'катер': 'water', 'шин': 'parts', 'колес': 'parts', 'диск': 'parts', 'запчаст': 'parts', 'аккумулятор': 'parts',
  'квартир': 'flats', 'однушк': 'flats', 'двушк': 'flats', 'студи': 'flats', 'снять': 'flats_rent', 'аренд': 'flats_rent', 'посуточн': 'daily', 'комнат': 'rooms',
  'дом': 'houses', 'дач': 'houses', 'коттедж': 'houses', 'участок': 'land', 'земл': 'land', 'гараж': 'garages', 'офис': 'commercial', 'помещени': 'commercial',
  'склад': 'commercial', 'ваканси': 'vacancies', 'требуется': 'vacancies', 'работ': 'vacancies', 'резюме': 'resumes', 'ищу работу': 'resumes', 'подработк': 'parttime',
  'ремонт квартир': 'repair', 'строител': 'repair', 'сантехник': 'repair', 'электрик': 'repair', 'маникюр': 'beauty_s', 'массаж': 'beauty_s', 'парикмахер': 'beauty_s',
  'грузчик': 'moving', 'переезд': 'moving', 'газел': 'moving', 'сайт': 'it', 'дизайн': 'it', 'репетитор': 'education', 'курс': 'education', 'уборк': 'household',
  'клининг': 'household', 'ведущ': 'events', 'аниматор': 'events', 'фотограф': 'photo_s', 'видеосъ': 'photo_s', 'няня': 'nanny', 'нян': 'nanny', 'сиделк': 'nanny',
  'выгул': 'pets_s', 'передерж': 'pets_s', 'груминг': 'pets_s', 'ремонт телефон': 'tech_repair', 'ремонт ноутбук': 'tech_repair', 'ремонт техник': 'tech_repair',
  'бухгалтер': 'business_s', 'юрист': 'business_s', 'охран': 'security', 'кейтеринг': 'food_s', 'торт': 'food_s', 'курьер': 'courier', 'доставк': 'courier',
  'печать': 'print', 'визитк': 'print', 'прокат': 'rental', 'велосипед': 'bikes', 'самокат': 'sport', 'лыж': 'sport', 'тренажер': 'sport', 'палатк': 'sport',
  'билет': 'tickets', 'книг': 'books', 'гитар': 'music', 'пианино': 'music', 'синтезатор': 'music', 'удочк': 'hunting', 'спиннинг': 'hunting', 'монет': 'coins',
  'марк': 'stamps', 'пластинк': 'vinyl', 'винил': 'vinyl', 'картин': 'paintings', 'антиквар': 'antiques', 'собак': 'dogs', 'щен': 'dogs', 'кошк': 'cats', 'кот': 'cats',
  'котен': 'cats', 'попуга': 'birds', 'аквариум': 'aquarium', 'рыбк': 'aquarium', 'корм': 'pet_goods', 'лежанк': 'pet_goods', 'бизнес': 'ready', 'оборудовани': 'equipment',
};
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();

// → [{ cat, sub }] — лучшее первым, не больше limit.
export function catGuess(text, limit = 3) {
  const q = norm(text);
  if (q.length < 2) return [];
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  const score = {};
  const add = (id, n) => { score[id] = (score[id] || 0) + n; };
  for (const [w, sub] of Object.entries(WORDS)) {
    const hit = w.includes(' ') ? q.includes(w) : tokens.some((t) => t.startsWith(w) || (w.startsWith(t) && t.length >= 3));
    if (hit) add(sub, 2 + Math.floor(Math.min(w.length, 10) / 2)); // длиннее слово — точнее
  }
  const all = {};
  for (const c of S.config.categories) {
    for (const s of subsOf(c.id)) {
      all[s.id] = { cat: c, sub: s };
      const name = norm(s.name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      for (const t of tokens) if (t.length >= 3 && name.some((x) => x.startsWith(t) || (t.startsWith(x) && x.length >= 4))) add(s.id, 3);
      if (tokens.some((t) => t.length >= 3 && norm(c.name).startsWith(t))) add(s.id, 1);
    }
  }
  return Object.entries(score).filter(([id, n]) => all[id] && n > 1)
    .sort((a, b) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([id]) => all[id]);
}
