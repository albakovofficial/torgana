'use strict';
// 1.71.0: название из характеристик во всех 62 разделах (lib/titles.js) — формулы из документа «Названия из характеристик»,
// чистка коротких полей (lib/short-text.js), старые клиенты со своим названием, превью для сайта и приложения.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { SUB, publicTaxonomy, cleanAttrs } = require('../lib/taxonomy');
const { autoTitle, TITLE_SUBS } = require('../lib/titles');
const { clean } = require('../lib/short-text');
const { startServer, registerUser, publish } = require('./helpers');

const sp = (s) => String(s).replace(/\s/g, ' ');

// Примеры из документа — по разделу на строку (уже работавшие 11 разделов — tests/autotitle.test.js).
const CASES = [
  ['trucks', { truckType: 'Спецтехника', model: 'JCB 3CX', year: 2015 }, 'Спецтехника JCB 3CX · 2015'],
  ['water', { waterType: 'Лодка', model: 'Фрегат 350', year: 2020 }, 'Лодка Фрегат 350 · 2020'],
  ['parts', { partType: 'Шины и диски', what: 'Шины Nokian Hakkapeliitta R17', forCar: 'Toyota Camry' }, 'Шины Nokian Hakkapeliitta R17 · для Toyota Camry'],
  ['vacancies', { position: 'Повар', schedule: 'Полный день', experience: '1–3 года' }, 'Повар · полный день · опыт 1–3 года'],
  ['resumes', { position: 'Бухгалтер', schedule: 'Удалённо', experience: '3–6 лет' }, 'Бухгалтер · удалённо · опыт 3–6 лет'],
  ['vacancies', { position: 'Курьер', schedule: 'Подработка', experience: 'Без опыта' }, 'Курьер · подработка · без опыта'],
  ['repair', { service: 'Ремонт квартир', note: 'под ключ', where: 'Выезд к клиенту', proExp: '3–10 лет' }, 'Ремонт квартир под ключ · с выездом · опыт 3–10 лет'],
  ['beauty_s', { service: 'Маникюр и педикюр', where: 'У меня', proExp: '1–3 года' }, 'Маникюр и педикюр · у себя · опыт 1–3 года'],
  ['moving', { service: 'Грузоперевозки', note: 'Газель до 1,5 т', where: 'Выезд к клиенту', proExp: 'Более 10 лет' }, 'Грузоперевозки Газель до 1,5 т · опыт более 10 лет'],
  ['it', { service: 'Сайты и приложения', note: 'на Тильде', where: 'Онлайн', proExp: '3–10 лет' }, 'Сайты и приложения на Тильде · онлайн · опыт 3–10 лет'],
  ['education', { service: 'Репетитор', note: 'по математике, ЕГЭ', where: 'Онлайн' }, 'Репетитор по математике, ЕГЭ · онлайн'],
  ['household', { service: 'Уборка', note: 'квартир', where: 'Выезд к клиенту' }, 'Уборка квартир · с выездом'],
  ['events', { service: 'Другое', note: 'Фото на свадьбы', where: 'Выезд к клиенту' }, 'Фото на свадьбы · с выездом'],
  ['auto_s', { service: 'Шиномонтаж', where: 'У меня', proExp: 'Более 10 лет' }, 'Шиномонтаж · у себя · опыт более 10 лет'],
  ['other_s', { service: 'Изготовление ключей', where: 'У меня' }, 'Изготовление ключей · у себя'],
  ['laptops', { brand: 'Lenovo', model: 'IdeaPad 5', ram: '64 ГБ и больше' }, 'Lenovo IdeaPad 5 · 64+ ГБ'],
  ['tablets', { brand: 'Samsung', model: 'Galaxy Tab S9', memory: '128 ГБ' }, 'Samsung Galaxy Tab S9 · 128 ГБ'],
  ['tablets', { brand: 'Amazon Kindle', model: 'Kindle Paperwhite' }, 'Kindle Paperwhite'],
  ['computers', { compType: 'Видеокарта', model: 'RTX 3060 Ti' }, 'Видеокарта RTX 3060 Ti'],
  ['computers', { compType: 'Другие комплектующие', model: 'Кулер Noctua NH-D15' }, 'Кулер Noctua NH-D15'],
  ['audio', { audioType: 'Наушники', model: 'Sony WH-1000XM5' }, 'Наушники Sony WH-1000XM5'],
  ['audio', { audioType: 'Колонки', model: 'JBL Charge 5' }, 'Колонка JBL Charge 5'],
  ['games', { gameType: 'Игры', what: 'EA Sports FC 25', platform: 'PlayStation 5' }, 'EA Sports FC 25 · PlayStation 5'],
  ['games', { gameType: 'Приставка', what: 'PlayStation 5 Slim', platform: 'PlayStation 5' }, 'PlayStation 5 Slim'],
  ['photo', { photoType: 'Фотоаппарат', model: 'Canon EOS R6' }, 'Фотоаппарат Canon EOS R6'],
  ['office', { officeType: 'МФУ', model: 'HP LaserJet M141a' }, 'МФУ HP LaserJet M141a'],
  ['gadgets', { gadgetType: 'Смарт-часы', model: 'Apple Watch Series 9' }, 'Смарт-часы Apple Watch Series 9'],
  ['women', { size: 'M', what: 'Пуховик Nuptse 700', brand: 'The North Face' }, 'Пуховик Nuptse 700 · The North Face · M'],
  ['men', { size: 'L', what: 'Куртка-бомбер', brand: 'Zara' }, 'Куртка-бомбер · Zara · L'],
  ['shoes', { shoeSize: 42, what: 'Кроссовки Air Max 90', brand: 'Nike' }, 'Кроссовки Air Max 90 · Nike · размер 42'],
  ['kids_wear', { kidsAge: '1–3 года', what: 'Комбинезон зимний', brand: 'Reima' }, 'Комбинезон зимний · Reima · 1–3 года'],
  ['kids', { kidsGoods: 'Коляска', what: 'Cybex Priam 2 в 1' }, 'Коляска Cybex Priam 2 в 1'],
  ['bags', { what: 'Сумка-тоут кожаная', brand: 'Другой' }, 'Сумка-тоут кожаная'],
  ['jewelry', { jewelType: 'Кольца', what: 'с бриллиантом', metal: 'Золото' }, 'Кольцо с бриллиантом · золото'],
  ['beauty', { beautyType: 'Техника для красоты', what: 'Dyson Airwrap Complete' }, 'Dyson Airwrap Complete · техника для красоты'],
  ['furniture', { furnType: 'Диван', what: 'Икеа Экторп, трёхместный', material: 'Ткань' }, 'Диван Икеа Экторп, трёхместный · ткань'],
  ['furniture', { furnType: 'Стулья', material: 'Дерево' }, 'Стулья · дерево'],
  ['furniture', { furnType: 'Диван', what: 'диван угловой' }, 'Диван угловой'],
  ['appliances', { applType: 'Холодильник', model: 'Bosch KGN39VW25R' }, 'Холодильник Bosch KGN39VW25R'],
  ['build', { buildType: 'Инструменты', what: 'Перфоратор Makita HR2470' }, 'Перфоратор Makita HR2470'],
  ['kitchen', { what: 'Сковорода Tefal 28 см' }, 'Сковорода Tefal 28 см'],
  ['garden', { gardenType: 'Садовая техника', what: 'Газонокосилка Bosch ARM 37' }, 'Газонокосилка Bosch ARM 37'],
  ['food', { what: 'Мёд липовый, 3 л' }, 'Мёд липовый, 3 л'],
  ['bikes', { bikeType: 'Горный', model: 'Merida Big Nine 300', wheels: '28–29″', frame: 'L' }, 'Горный велосипед Merida Big Nine 300 · 28–29″ · рама L'],
  ['bikes', { bikeType: 'Электро' }, 'Электровелосипед'],
  ['sport', { sportType: 'Зимний спорт', what: 'Сноуборд Burton Custom 158' }, 'Сноуборд Burton Custom 158'],
  ['tickets', { ticketType: 'Концерт', event: 'Земфира', date: '14 марта' }, 'Концерт «Земфира» · 14 марта'],
  ['tickets', { ticketType: 'Путешествие', event: 'Тур в Турцию', date: '1–8 июня' }, 'Тур в Турцию · 1–8 июня'],
  ['books', { bookTitle: 'Мастер и Маргарита', author: 'Михаил Булгаков' }, '«Мастер и Маргарита» · Михаил Булгаков'],
  ['coins', { what: 'Монета 10 рублей 2010, Чеченская Республика' }, 'Монета 10 рублей 2010, Чеченская Республика'],
  ['music', { instrument: 'Гитара', model: 'Yamaha F310' }, 'Гитара Yamaha F310'],
  ['hunting', { huntType: 'Удочки и спиннинги', what: 'Спиннинг Shimano Catana 2,4 м' }, 'Спиннинг Shimano Catana 2,4 м'],
  ['dogs', { breed: 'Шпиц', petAge: '3–12 месяцев', petSex: 'Девочка', petDocs: 'С родословной' }, 'Щенок шпица · девочка · с родословной'],
  ['dogs', { breed: 'Немецкая овчарка', petAge: '1–3 года', petSex: 'Мальчик' }, 'Немецкая овчарка · 1–3 года · мальчик'],
  ['dogs', { breed: 'Метис', petAge: 'До 3 месяцев' }, 'Щенок-метис'],
  ['cats', { breed: 'Британская', petAge: 'До 3 месяцев', petSex: 'Мальчик' }, 'Котёнок британской породы · мальчик'],
  ['cats', { breed: 'Мейн-кун', petAge: 'Старше 3 лет', petSex: 'Мальчик' }, 'Кот породы мейн-кун · старше 3 лет'],
  ['cats', { breed: 'Беспородная', petAge: '3–12 месяцев' }, 'Беспородный котёнок'],
  ['birds', { birdKind: 'Волнистый попугай', petAge: '3–12 месяцев' }, 'Волнистый попугай · 3–12 месяцев'],
  ['aquarium', { aquaType: 'Аквариум', what: 'Аквариум 100 л с тумбой' }, 'Аквариум 100 л с тумбой'],
  ['other_pets', { animal: 'Карликовый кролик', petAge: '3–12 месяцев' }, 'Карликовый кролик · 3–12 месяцев'],
  ['pet_goods', { petFor: 'Кошки', what: 'Переноска Trixie' }, 'Переноска Trixie · для кошек'],
  ['ready', { bizType: 'Общепит', what: 'Кофейня у метро' }, 'Кофейня у метро · общепит'],
  ['equipment', { equipType: 'Для магазина', what: 'Холодильная витрина 1,5 м' }, 'Холодильная витрина 1,5 м · для магазина']
];

test('формулы всех разделов: примеры из документа', () => {
  for (const [sub, a, want] of CASES) assert.equal(sp(autoTitle(sub, a)), want, `${sub} ${JSON.stringify(a)}`);
});

test('формула есть у каждого из 98 разделов, без главного — пусто, длинное — без последних частей', () => {
  assert.equal(Object.keys(SUB).length, 98) // 21.12: +15 разделов, как у Авито;
  for (const id of Object.keys(SUB)) assert.ok(TITLE_SUBS.has(id), id);
  assert.equal(autoTitle('women', { size: 'M', brand: 'Zara' }), '', 'без «Что именно» не собрать');
  assert.equal(autoTitle('furniture', { furnType: 'Другое' }), '');
  const long = autoTitle('books', { bookTitle: 'Ш'.repeat(40), author: 'М'.repeat(40) });
  assert.equal(long, `«${'Ш'.repeat(40)}»`, 'автор не влез — без него');
  // Каждый пример вмещается в 80 знаков и не начинается со строчной.
  for (const [sub, a] of CASES) { const t = autoTitle(sub, a); assert.ok(t.length <= 80, t); assert.ok(!/^[а-яё]/.test(t), t); }
});

test('таксономия для клиентов: везде название из характеристик, поля названия помечены, подсказки — по ключам (старое приложение их читает)', () => {
  const tax = publicTaxonomy();
  for (const list of Object.values(tax)) {
    for (const s of list) {
      assert.equal(s.auto, true, s.id);
      for (const f of s.fields) {
        if (f.suggest) for (const [k, v] of Object.entries(f.suggest)) assert.ok(typeof k === 'string' && Array.isArray(v), `${s.id}.${f.key}`);
        assert.equal(typeof f.title, 'boolean');
      }
    }
  }
  const women = tax.personal.find((s) => s.id === 'women');
  assert.ok(women.fields.find((f) => f.key === 'what').title && women.fields.find((f) => f.key === 'what').req);
  assert.deepEqual(Object.keys(tax.jobs[0].fields.find((f) => f.key === 'position').suggest), ['*']);
});

test('чистка коротких полей: крики, капс, восклицания, эмодзи и телефоны — убираем и говорим, что убрали', () => {
  assert.deepEqual(clean('СРОЧНО!!! Пуховик nuptse 700'), { text: 'Пуховик nuptse 700', removed: ['СРОЧНО', '!!!'] });
  assert.equal(clean('ПРОДАМ ДИВАН СРОЧНО').text, 'диван', 'заглавную в начале названия ставит формула');
  assert.equal(clean('камри', 30, 'Модель', { capFirst: true }).text, 'Камри');
  assert.equal(clean('с бриллиантом').text, 'с бриллиантом', 'после типа — как написали');
  assert.equal(clean('Диван 🔥🔥 торг').text, 'Диван');
  assert.throws(() => clean('мёд магазин.рф', 30, 'Что именно'), /без ссылок/);
  assert.equal(clean('Коляска +7 999 123-45-67').text, 'Коляска');
  assert.equal(clean('Наушники JBL Tune 510').text, 'Наушники JBL Tune 510', 'марки латиницей заглавными — как есть');
  assert.equal(clean('ПУХОВИК The North Face').text, 'пуховик The North Face', 'русское слово капсом — обычными');
  assert.equal(clean('Торговый стеллаж').text, 'Торговый стеллаж', '«торг» — только отдельным словом');
  assert.equal(clean('iPhone 15').text, 'iPhone 15');
  assert.equal(clean('Очень длинное название пуховика с капюшоном', 30).text, 'Очень длинное название');
  assert.throws(() => clean('Пишите t.me/shop', 30, 'Что именно'), /Что именно.*без ссылок/);
  // В характеристиках — та же чистка; что убрали — копится в removed.
  const removed = [];
  assert.deepEqual(cleanAttrs('women', { size: 'M', what: 'СРОЧНО продам пуховик!!!' }, { removed }), { size: 'M', what: 'пуховик' });
  assert.equal(sp(autoTitle('women', { size: 'M', what: 'пуховик' })), 'Пуховик · M');
  assert.deepEqual(removed.sort(), ['!!!', 'СРОЧНО', 'продам'].sort());
});

let srv; let admin; let seller;
before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Ольга', email: 'olga@test.ru' });
});
after(() => srv.stop());

const coat = (extra = {}) => ({ title: '', category: 'personal', subcategory: 'women', city: 'Москва', price: 8500, attrs: { size: 'M', what: 'Пуховик Nuptse 700', brand: 'The North Face' }, ...extra });

test('сохранение: название — из характеристик, своё от нового клиента не нужно; без «Что именно» — понятная ошибка', async () => {
  const id = await publish(seller, admin, coat());
  const l = (await seller.get(`/api/listings/${id}`)).data.listing;
  assert.equal(sp(l.title), 'Пуховик Nuptse 700 · The North Face · M');
  const r = await seller.post('/api/listings', coat({ attrs: { size: 'M', brand: 'Zara' } }));
  assert.equal(r.status, 400);
  assert.match(r.data.error, /Укажите «Что именно»/);
  // Своё название новому клиенту не поможет: из характеристик всё равно соберётся своё.
  const own = await publish(seller, admin, coat({ title: 'СУПЕР ПУХОВИК!!!' }));
  assert.equal(sp((await seller.get(`/api/listings/${own}`)).data.listing.title), 'Пуховик Nuptse 700 · The North Face · M');
});

test('старое приложение: своё название без новых полей — принимаем, но чистим', async () => {
  const id = await publish(seller, admin, coat({ title: 'СРОЧНО продам пальто Zara!!!', attrs: { size: 'S', brand: 'Zara' } }));
  assert.equal((await seller.get(`/api/listings/${id}`)).data.listing.title, 'Пальто Zara');
});

test('превью названия: то же, что при сохранении, и что вычистили', async () => {
  const r = await seller.post('/api/listings/title', { subcategory: 'furniture', attrs: { furnType: 'Диван', what: 'ДИВАН угловой 🔥', material: 'Ткань' } });
  assert.equal(r.status, 200);
  assert.equal(sp(r.data.title), 'Диван угловой · ткань');
  assert.deepEqual(r.data.removed.sort(), ['заглавные', 'эмодзи'].sort());
  const bad = await seller.post('/api/listings/title', { subcategory: 'food', attrs: { what: 'мёд, пишите @honey' } });
  assert.equal(bad.data.title, '');
  assert.match(bad.data.error, /без ссылок/);
});
