'use strict';

const { CAR_MODELS } = require('./car-models');
const shortText = require('./short-text');

// Подкатегории и характеристики. id подкатегорий и ключи характеристик попадают в базу и адреса — после запуска не менять.
// Поле: select — выбор из списка (фильтр «равно»), number — число (фильтр «от–до»), unit — подпись к числу,
// step — шаг дробного числа (объём двигателя 2,5), req — обязательное в форме объявления (1.22),
// popular — частые значения длинного списка: в форме и фильтрах они чипсами, остальные — в окне с поиском,
// color — список цветов: в форме и фильтрах кружками (цвета кружков — в клиенте).
// У подкатегории variants (1.70.0) — ключ поля-«оси» (size, shoeSize, kidsAge, memory): в объявлении можно указать
// несколько цветов со своими фото и значений оси в одной карточке (lib/variants.js).
const Y = new Date().getFullYear();
const req = (f) => ({ ...f, req: true });
// 1.71.0: короткий текст для названия (title — поле на первом шаге подачи) и новое обязательное поле (fresh):
// старый клиент со своим названием может его не прислать — тогда остаётся его название (lib/titles.js).
const text = (key, label, placeholder, max = 30) => ({ key, label, type: 'text', max, placeholder, title: true });
const fresh = (f) => ({ ...f, req: true, fresh: true });
// Необязательное поле, которое попадает в название, — тоже на первом шаге подачи.
const inTitle = (f) => ({ ...f, title: true });
const COLORS = ['Чёрный', 'Белый', 'Серый', 'Серебристый', 'Бежевый', 'Коричневый', 'Красный', 'Оранжевый', 'Жёлтый', 'Зелёный', 'Голубой', 'Синий', 'Фиолетовый', 'Розовый', 'Золотой', 'Разноцветный'];
const F = {
  carBrand: { key: 'brand', label: 'Марка', type: 'select', popular: ['Lada', 'Toyota', 'Kia', 'Hyundai', 'Haval', 'Chery', 'Volkswagen', 'Skoda'], options: ['Lada', 'Toyota', 'Kia', 'Hyundai', 'Volkswagen', 'Skoda', 'Renault', 'Nissan', 'Mercedes-Benz', 'BMW', 'Audi', 'Chery', 'Haval', 'Geely', 'Changan', 'Mitsubishi', 'Mazda', 'Ford', 'Chevrolet', 'Honda', 'Lexus', 'Subaru', 'Volvo', 'Land Rover', 'Porsche', 'Suzuki', 'Peugeot', 'Citroen', 'Opel', 'Daewoo', 'УАЗ', 'ГАЗ', 'Exeed', 'Omoda', 'Tank', 'Jetour', 'Li Auto', 'Zeekr', 'Tesla', 'Другая'] },
  // 1.60.1: модель — только из списка моделей выбранной марки (решение 26 ноября: «Skoda» + «Бугатти» не пройдёт);
  // свободный текст — только у марки «Другая». Первые восемь — частые, их сайт показывает плашками.
  carModel: { key: 'model', label: 'Модель', type: 'text', max: 40, placeholder: 'Например: Camry', fixed: true, suggest: CAR_MODELS },
  motoModel: { key: 'model', label: 'Марка и модель', type: 'text', max: 40, placeholder: 'Например: Honda CB400' },
  phoneModel: { key: 'model', label: 'Модель', type: 'text', max: 40, placeholder: 'Например: iPhone 15', suggest: {
    Apple: ['iPhone 17 Pro', 'iPhone 17', 'iPhone 16 Pro', 'iPhone 16', 'iPhone 15', 'iPhone 14', 'iPhone 13', 'iPhone 11'],
    Samsung: ['Galaxy S25', 'Galaxy S24', 'Galaxy S23', 'Galaxy A55', 'Galaxy A35', 'Galaxy A15'],
    Xiaomi: ['Redmi Note 14', 'Redmi Note 13', 'Xiaomi 14', 'Redmi 13']
  } },
  year: { key: 'year', label: 'Год выпуска', type: 'number', min: 1950, max: Y + 1 },
  mileage: { key: 'mileage', label: 'Пробег', type: 'number', unit: 'км', min: 0, max: 2000000 },
  gearbox: { key: 'gearbox', label: 'Коробка', type: 'select', options: ['Механика', 'Автомат', 'Робот', 'Вариатор'] },
  fuel: { key: 'fuel', label: 'Двигатель', type: 'select', options: ['Бензин', 'Дизель', 'Гибрид', 'Электро', 'Газ'] },
  engine: { key: 'engine', label: 'Объём двигателя', type: 'number', unit: 'л', min: 0.1, max: 10, step: 0.1 },
  power: { key: 'power', label: 'Мощность', type: 'number', unit: 'л. с.', min: 1, max: 2000 },
  body: { key: 'body', label: 'Кузов', type: 'select', options: ['Седан', 'Хэтчбек', 'Универсал', 'Внедорожник', 'Кроссовер', 'Лифтбек', 'Купе', 'Минивэн', 'Пикап', 'Фургон'] },
  drive: { key: 'drive', label: 'Привод', type: 'select', options: ['Передний', 'Задний', 'Полный'] },
  // 1.47.3: в объявлении — счётчик от 0 (новая машина, владельцев нет) до 30; в фильтре — «Без владельцев», «1», «2», «3», «4+» (от 4).
  // «4+» в старых объявлениях остаётся.
  owners: { key: 'owners', label: 'Владельцев по ПТС', type: 'select', options: ['1', '2', '3'], custom: { min: 0, max: 30 }, legacy: ['4+'] },
  steering: { key: 'steering', label: 'Руль', type: 'select', options: ['Левый', 'Правый'] },
  damage: { key: 'damage', label: 'Состояние', type: 'select', options: ['Не битый', 'Битый', 'На запчасти'] },
  color: { key: 'color', label: 'Цвет', type: 'select', color: true, options: COLORS },
  motoType: { key: 'motoType', label: 'Тип', type: 'select', options: ['Мотоцикл', 'Скутер', 'Мопед', 'Квадроцикл', 'Снегоход', 'Питбайк'] },
  motoVolume: { key: 'volume', label: 'Объём двигателя', type: 'number', unit: 'см³', min: 10, max: 3000 },
  truckType: { key: 'truckType', label: 'Тип', type: 'select', options: ['Грузовик', 'Тягач', 'Автобус', 'Спецтехника', 'Сельхозтехника', 'Прицеп'] },
  waterType: { key: 'waterType', label: 'Тип', type: 'select', options: ['Лодка', 'Катер', 'Яхта', 'Гидроцикл', 'Каяк, сапборд'] },
  partType: { key: 'partType', label: 'Что продаёте', type: 'select', options: ['Шины и диски', 'Запчасти', 'Аксессуары', 'Аудио и электроника', 'Инструменты', 'Масла и автохимия'] },
  rooms: { key: 'rooms', label: 'Комнат', type: 'select', options: ['Студия', '1', '2', '3', '4', '5+'] },
  area: { key: 'area', label: 'Площадь', type: 'number', unit: 'м²', min: 1, max: 100000, step: 0.1 },
  floor: { key: 'floor', label: 'Этаж', type: 'number', min: -5, max: 150 },
  floors: { key: 'floors', label: 'Этажей в доме', type: 'number', min: 1, max: 150 },
  built: { key: 'built', label: 'Год постройки', type: 'number', min: 1800, max: Y + 5 },
  house: { key: 'house', label: 'Дом', type: 'select', options: ['Панельный', 'Кирпичный', 'Монолитный', 'Блочный', 'Деревянный'] },
  market: { key: 'market', label: 'Тип жилья', type: 'select', options: ['Вторичка', 'Новостройка'] },
  renovation: { key: 'renovation', label: 'Ремонт', type: 'select', options: ['Без ремонта', 'Косметический', 'Евро', 'Дизайнерский'] },
  bathroom: { key: 'bathroom', label: 'Санузел', type: 'select', options: ['Совмещённый', 'Раздельный', 'Несколько'] },
  balcony: { key: 'balcony', label: 'Балкон', type: 'select', options: ['Нет', 'Балкон', 'Лоджия', 'Несколько'] },
  furnished: { key: 'furnished', label: 'Мебель', type: 'select', options: ['Есть', 'Частично', 'Нет'] },
  pets: { key: 'pets', label: 'Можно с животными', type: 'select', options: ['Да', 'Нет'] },
  guests: { key: 'guests', label: 'Гостей', type: 'number', min: 1, max: 50 },
  land: { key: 'land', label: 'Участок', type: 'number', unit: 'сот.', min: 0, max: 100000, step: 0.1 },
  houseType: { key: 'houseType', label: 'Тип', type: 'select', options: ['Дом', 'Дача', 'Коттедж', 'Таунхаус', 'Часть дома'] },
  wall: { key: 'wall', label: 'Материал стен', type: 'select', options: ['Кирпич', 'Брус, бревно', 'Газоблок', 'Каркас', 'Монолит', 'Другой'] },
  landUse: { key: 'landUse', label: 'Назначение', type: 'select', options: ['ИЖС', 'СНТ, ДНП', 'Сельхозназначение', 'Промназначение'] },
  garageType: { key: 'garageType', label: 'Тип', type: 'select', options: ['Гараж', 'Машиноместо', 'Бокс'] },
  // 21.12: «Недвижимость за рубежом» — страна и что за объект (как у Авито).
  abroadType: { key: 'abroadType', label: 'Что продаёте или сдаёте', type: 'select', options: ['Квартира', 'Дом, вилла', 'Земельный участок', 'Коммерческая недвижимость'] },
  country: text('country', 'Страна', 'Например: Турция', 30),
  commType: { key: 'commType', label: 'Назначение', type: 'select', options: ['Офис', 'Торговое', 'Склад', 'Производство', 'Общепит', 'Свободное назначение'] },
  schedule: { key: 'schedule', label: 'График', type: 'select', options: ['Полный день', 'Сменный', 'Гибкий', 'Удалённо', 'Вахта', 'Подработка'] },
  experience: { key: 'experience', label: 'Опыт', type: 'select', options: ['Без опыта', '1–3 года', '3–6 лет', 'Более 6 лет'] },
  employment: { key: 'employment', label: 'Занятость', type: 'select', options: ['Полная', 'Частичная', 'Проектная', 'Стажировка'] },
  serviceWhere: { key: 'where', label: 'Где', type: 'select', options: ['У меня', 'Выезд к клиенту', 'Онлайн'] },
  proExp: { key: 'proExp', label: 'Опыт', type: 'select', options: ['До года', '1–3 года', '3–10 лет', 'Более 10 лет'] },
  phoneBrand: { key: 'brand', label: 'Производитель', type: 'select', options: ['Apple', 'Samsung', 'Xiaomi', 'Huawei', 'Honor', 'Realme', 'Tecno', 'Infinix', 'Google', 'OnePlus', 'Nothing', 'Poco', 'Vivo', 'Oppo', 'Другой'], popular: ['Apple', 'Samsung', 'Xiaomi', 'Honor', 'Huawei', 'Realme', 'Tecno', 'Poco'] },
  memory: { key: 'memory', label: 'Память', type: 'select', options: ['32 ГБ', '64 ГБ', '128 ГБ', '256 ГБ', '512 ГБ', '1 ТБ'] },
  battery: { key: 'battery', label: 'Аккумулятор', type: 'select', options: ['Больше 90%', '80–90%', 'Меньше 80%'] },
  warranty: { key: 'warranty', label: 'Гарантия', type: 'select', options: ['Есть', 'Нет'] },
  laptopBrand: { key: 'brand', label: 'Производитель', type: 'select', options: ['Apple', 'Asus', 'Lenovo', 'HP', 'Acer', 'MSI', 'Huawei', 'Honor', 'Dell', 'Xiaomi', 'Samsung', 'Другой'] },
  screen: { key: 'screen', label: 'Экран', type: 'number', unit: '″', min: 5, max: 100, step: 0.1 },
  ram: { key: 'ram', label: 'Оперативная память', type: 'select', options: ['4 ГБ', '8 ГБ', '16 ГБ', '32 ГБ', '64 ГБ и больше'] },
  storage: { key: 'storage', label: 'Накопитель', type: 'select', options: ['128 ГБ', '256 ГБ', '512 ГБ', '1 ТБ', '2 ТБ и больше'] },
  cpu: { key: 'cpu', label: 'Процессор', type: 'select', options: ['Intel Core i3', 'Intel Core i5', 'Intel Core i7', 'Intel Core i9', 'AMD Ryzen 3', 'AMD Ryzen 5', 'AMD Ryzen 7', 'AMD Ryzen 9', 'Apple M1', 'Apple M2', 'Apple M3', 'Apple M4', 'Другой'], popular: ['Intel Core i5', 'Intel Core i7', 'AMD Ryzen 5', 'AMD Ryzen 7', 'Apple M1', 'Apple M2', 'Apple M3'] },
  tabletBrand: { key: 'brand', label: 'Производитель', type: 'select', options: ['Apple', 'Samsung', 'Xiaomi', 'Huawei', 'Lenovo', 'Honor', 'Amazon Kindle', 'PocketBook', 'Другой'] },
  compType: { key: 'compType', label: 'Что продаёте', type: 'select', options: ['Системный блок', 'Моноблок', 'Монитор', 'Видеокарта', 'Процессор', 'Другие комплектующие', 'Клавиатура, мышь'] },
  audioType: { key: 'audioType', label: 'Что продаёте', type: 'select', options: ['Наушники', 'Колонки', 'Телевизор', 'Проектор', 'Усилитель, ресивер', 'Микрофон', 'Другое'] },
  gameType: { key: 'gameType', label: 'Что продаёте', type: 'select', options: ['Приставка', 'Игры', 'Геймпады', 'VR', 'Аксессуары'] },
  platform: { key: 'platform', label: 'Платформа', type: 'select', options: ['PlayStation 5', 'PlayStation 4', 'Xbox Series', 'Xbox One', 'Nintendo Switch', 'ПК', 'Другая'] },
  photoType: { key: 'photoType', label: 'Что продаёте', type: 'select', options: ['Фотоаппарат', 'Объектив', 'Видеокамера', 'Экшн-камера', 'Квадрокоптер', 'Аксессуары'] },
  gadgetType: { key: 'gadgetType', label: 'Что продаёте', type: 'select', options: ['Смарт-часы', 'Фитнес-браслет', 'Электронная книга', 'Умный дом', 'Аксессуары'] },
  size: { key: 'size', label: 'Размер', type: 'select', options: ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL и больше'] },
  clothBrand: { key: 'brand', label: 'Бренд', type: 'select', popular: ['Zara', 'H&M', 'Mango', 'Uniqlo', 'Befree', 'Nike', 'Adidas', 'Levi’s'], options: ['Zara', 'H&M', 'Mango', 'Uniqlo', 'Massimo Dutti', 'Bershka', 'Pull&Bear', 'Stradivarius', 'Befree', 'Gloria Jeans', 'Love Republic', 'Lime', '12 Storeez', 'Ushatava', 'Nike', 'Adidas', 'Puma', 'New Balance', 'The North Face', 'Columbia', 'Levi’s', 'Tommy Hilfiger', 'Calvin Klein', 'Lacoste', 'Ralph Lauren', 'Gucci', 'Prada', 'Другой'] },
  womenType: { key: 'clothType', label: 'Что продаёте', type: 'select', options: ['Верхняя одежда', 'Платья и юбки', 'Брюки и джинсы', 'Футболки и блузки', 'Свитеры и кофты', 'Костюмы', 'Спортивная одежда', 'Бельё и купальники', 'Другое'] },
  menType: { key: 'clothType', label: 'Что продаёте', type: 'select', options: ['Верхняя одежда', 'Брюки и джинсы', 'Футболки и рубашки', 'Свитеры и кофты', 'Костюмы', 'Спортивная одежда', 'Другое'] },
  season: { key: 'season', label: 'Сезон', type: 'select', options: ['Лето', 'Демисезон', 'Зима', 'Всесезон'] },
  shoeSize: { key: 'shoeSize', label: 'Размер', type: 'number', min: 15, max: 50, step: 0.5 },
  shoeFor: { key: 'gender', label: 'Для кого', type: 'select', options: ['Женская', 'Мужская', 'Унисекс'] },
  kidsAge: { key: 'kidsAge', label: 'Возраст', type: 'select', options: ['0–1 год', '1–3 года', '3–7 лет', '7–12 лет', 'Подросткам'] },
  kidsFor: { key: 'gender', label: 'Для кого', type: 'select', options: ['Девочке', 'Мальчику', 'Унисекс'] },
  kidsGoods: { key: 'kidsGoods', label: 'Что продаёте', type: 'select', options: ['Коляска', 'Автокресло', 'Детская мебель', 'Игрушки', 'Для кормления', 'Для купания', 'Другое'] },
  furnType: { key: 'furnType', label: 'Что продаёте', type: 'select', options: ['Диван', 'Кровать', 'Шкаф', 'Стол', 'Стулья', 'Кресло', 'Кухня', 'Комод, тумба', 'Освещение', 'Декор', 'Другое'] },
  material: { key: 'material', label: 'Материал', type: 'select', options: ['Дерево', 'ДСП, МДФ', 'Металл', 'Ткань', 'Кожа', 'Стекло', 'Пластик'] },
  applType: { key: 'applType', label: 'Что продаёте', type: 'select', options: ['Холодильник', 'Стиральная машина', 'Посудомоечная машина', 'Плита, духовка', 'Микроволновка', 'Пылесос', 'Кондиционер', 'Мелкая техника', 'Другое'] },
  bikeType: { key: 'bikeType', label: 'Тип', type: 'select', options: ['Горный', 'Городской', 'Шоссейный', 'Гравийный', 'Детский', 'Электро', 'BMX', 'Складной'] },
  wheels: { key: 'wheels', label: 'Колёса', type: 'select', options: ['до 20″', '24″', '26″', '27,5″', '28–29″'] },
  bikeFrame: { key: 'frame', label: 'Размер рамы', type: 'select', options: ['XS', 'S', 'M', 'L', 'XL'] },
  sportType: { key: 'sportType', label: 'Что продаёте', type: 'select', options: ['Фитнес и тренажёры', 'Зимний спорт', 'Туризм', 'Самокаты', 'Ролики и скейты', 'Единоборства', 'Игры с мячом', 'Другое'] },
  ticketType: { key: 'ticketType', label: 'Что продаёте', type: 'select', options: ['Концерт', 'Театр', 'Спорт', 'Путешествие', 'Другое'] },
  bookType: { key: 'bookType', label: 'Что продаёте', type: 'select', options: ['Художественная', 'Детская', 'Учебная', 'Деловая', 'Журналы', 'Комиксы'] },
  instrument: { key: 'instrument', label: 'Инструмент', type: 'select', options: ['Гитара', 'Клавишные', 'Ударные', 'Духовые', 'Струнные', 'Оборудование'] },
  dogBreed: { key: 'breed', label: 'Порода', type: 'select', popular: ['Метис', 'Йоркширский терьер', 'Шпиц', 'Лабрадор', 'Немецкая овчарка', 'Чихуахуа', 'Хаски', 'Корги'], options: ['Метис', 'Йоркширский терьер', 'Шпиц', 'Лабрадор', 'Немецкая овчарка', 'Чихуахуа', 'Хаски', 'Корги', 'Той-терьер', 'Мопс', 'Французский бульдог', 'Английский бульдог', 'Джек-рассел-терьер', 'Бигль', 'Такса', 'Пудель', 'Мальтипу', 'Ши-тцу', 'Мальтезе', 'Золотистый ретривер', 'Самоед', 'Акита-ину', 'Сиба-ину', 'Доберман', 'Ротвейлер', 'Кане-корсо', 'Алабай', 'Кавказская овчарка', 'Бордер-колли', 'Шнауцер', 'Другая'] },
  catBreed: { key: 'breed', label: 'Порода', type: 'select', popular: ['Беспородная', 'Британская', 'Шотландская', 'Мейн-кун', 'Сфинкс', 'Бенгальская', 'Сиамская', 'Персидская'], options: ['Беспородная', 'Британская', 'Шотландская', 'Мейн-кун', 'Сфинкс', 'Бенгальская', 'Сиамская', 'Персидская', 'Невская маскарадная', 'Сибирская', 'Рэгдолл', 'Абиссинская', 'Русская голубая', 'Ориентальная', 'Экзотическая', 'Другая'] },
  petAge: { key: 'petAge', label: 'Возраст', type: 'select', options: ['До 3 месяцев', '3–12 месяцев', '1–3 года', 'Старше 3 лет'] },
  petSex: { key: 'petSex', label: 'Пол', type: 'select', options: ['Мальчик', 'Девочка'] },
  petDocs: { key: 'petDocs', label: 'Документы', type: 'select', options: ['С родословной', 'Ветпаспорт', 'Без документов'] },
  petGoodsFor: { key: 'petFor', label: 'Для кого', type: 'select', options: ['Собаки', 'Кошки', 'Птицы', 'Рыбки', 'Грызуны', 'Другие'] },
  bizType: { key: 'bizType', label: 'Сфера', type: 'select', options: ['Общепит', 'Торговля', 'Услуги', 'Производство', 'Интернет-бизнес', 'Другое'] },
  equipType: { key: 'equipType', label: 'Для чего', type: 'select', options: ['Для магазина', 'Для общепита', 'Для салона красоты', 'Производственное', 'Офисное', 'Другое'] },
  // 1.71.0: поля, из которых собирается название (lib/titles.js), — ниже. Короткий текст чистит lib/short-text.js.
  mmTruck: text('model', 'Марка и модель', 'Например: ГАЗель Next'),
  mmWater: text('model', 'Марка и модель', 'Например: Фрегат 350'),
  whatParts: text('what', 'Что именно', 'Например: шины Nokian R17'),
  forCar: text('forCar', 'Для какой машины', 'Например: Toyota Camry'),
  // 1.107.0 (холст 17.12): запчасти — номер детали (OEM) и машина из списка: марка, модель, годы «с — по». Всё по желанию:
  // аксессуары бывают для любой машины. main — показывать на первом шаге подачи, nofilter — не в фильтрах поиска.
  oem: { key: 'oem', label: 'Номер детали', type: 'text', max: 40, placeholder: 'Например: 90915-YZZD3', code: true, main: true },
  partYearFrom: { key: 'yearFrom', label: 'Год машины с', type: 'number', min: 1950, max: Y + 1, main: true, nofilter: true },
  partYearTo: { key: 'yearTo', label: 'по', type: 'number', min: 1950, max: Y + 1, main: true, nofilter: true },
  position: { ...text('position', 'Должность', 'Например: повар'), suggest: { '*': ['Продавец-консультант', 'Повар', 'Водитель', 'Курьер', 'Бухгалтер', 'Менеджер по продажам', 'Администратор', 'Официант', 'Кассир', 'Грузчик', 'Охранник', 'Бариста', 'Оператор', 'Кладовщик', 'Сварщик', 'Электрик', 'Разнорабочий', 'Парикмахер', 'Мастер маникюра', 'Уборщица'] } },
  serviceText: text('service', 'Что делаете', 'Например: изготовление ключей'),
  note: text('note', 'Уточнение', 'Например: под ключ'),
  laptopModel: { ...text('model', 'Модель', 'Например: MacBook Air M2'), suggest: {
    Apple: ['MacBook Air M1', 'MacBook Air M2', 'MacBook Air M3', 'MacBook Pro 13', 'MacBook Pro 14', 'MacBook Pro 16'], Asus: ['VivoBook 15', 'ZenBook 14', 'TUF Gaming F15', 'ROG Strix G16'],
    Lenovo: ['IdeaPad 3', 'IdeaPad 5', 'ThinkPad E14', 'Legion 5', 'Yoga Slim 7'], HP: ['Pavilion 15', 'Victus 16', 'EliteBook 840', 'Omen 16'], Acer: ['Aspire 5', 'Nitro 5', 'Swift 3'],
    MSI: ['GF63 Thin', 'Katana 15', 'Modern 14'], Huawei: ['MateBook D 15', 'MateBook 14'], Honor: ['MagicBook 14', 'MagicBook X 15'], Dell: ['Inspiron 15', 'Vostro 15', 'XPS 13'],
    Xiaomi: ['RedmiBook 15', 'Mi Notebook Pro'], Samsung: ['Galaxy Book3', 'Galaxy Book4'] } },
  tabletModel: { ...text('model', 'Модель', 'Например: iPad Air 5'), suggest: {
    Apple: ['iPad 10', 'iPad Air 5', 'iPad Air M2', 'iPad Pro 11', 'iPad mini 6'], Samsung: ['Galaxy Tab S9', 'Galaxy Tab S9 FE', 'Galaxy Tab A9'], Xiaomi: ['Pad 6', 'Redmi Pad SE'],
    Huawei: ['MatePad 11', 'MatePad Air'], Lenovo: ['Tab P11', 'Tab M10'], Honor: ['Pad 9', 'Pad X9'], 'Amazon Kindle': ['Kindle Paperwhite', 'Kindle Basic', 'Kindle Oasis'],
    PocketBook: ['629 Verse', '634 Verse Pro', '743 InkPad 4'] } },
  mmComp: text('model', 'Модель', 'Например: RTX 3060 Ti'),
  mmAudio: text('model', 'Марка и модель', 'Например: Sony WH-1000XM5'),
  whatGames: text('what', 'Что именно', 'Например: PlayStation 5 Slim'),
  mmPhoto: text('model', 'Марка и модель', 'Например: Canon EOS R6'),
  officeType: { key: 'officeType', label: 'Что продаёте', type: 'select', title: true, options: ['Принтер', 'МФУ', 'Сканер', 'Картриджи', 'Бумага и расходники', 'Другое'] },
  mmOffice: text('model', 'Марка и модель', 'Например: HP LaserJet M141a'),
  mmGadget: text('model', 'Марка и модель', 'Например: Apple Watch Series 9'),
  whatCloth: text('what', 'Что именно', 'Например: пуховик Nuptse 700'),
  whatShoes: text('what', 'Что именно', 'Например: кроссовки Air Max 90'),
  whatKidsWear: text('what', 'Что именно', 'Например: комбинезон зимний'),
  kidsBrand: { key: 'brand', label: 'Бренд', type: 'text', max: 30, placeholder: 'Например: Reima', title: true },
  whatKids: text('what', 'Что именно', 'Например: Cybex Priam 2 в 1'),
  whatBag: text('what', 'Что именно', 'Например: сумка-тоут кожаная'),
  jewelType: { key: 'jewelType', label: 'Что продаёте', type: 'select', title: true, options: ['Часы', 'Кольца', 'Серьги', 'Цепочки и подвески', 'Браслеты', 'Бижутерия'] },
  whatJewel: text('what', 'Что именно', 'Например: с бриллиантом'),
  metal: { key: 'metal', label: 'Металл', type: 'select', title: true, options: ['Золото', 'Серебро', 'Другой'] },
  beautyType: { key: 'beautyType', label: 'Что продаёте', type: 'select', title: true, options: ['Уход за лицом', 'Уход за телом', 'Волосы', 'Декоративная косметика', 'Парфюмерия', 'Техника для красоты'] },
  beautyName: text('what', 'Марка и название', 'Например: Dyson Airwrap Complete'),
  whatFurn: text('what', 'Что именно', 'Например: Икеа Экторп, трёхместный'),
  mmAppl: text('model', 'Марка и модель', 'Например: Bosch KGN39VW25R'),
  buildType: { key: 'buildType', label: 'Что продаёте', type: 'select', title: true, options: ['Стройматериалы', 'Инструменты', 'Сантехника', 'Электрика', 'Двери и окна', 'Отделка'] },
  whatBuild: text('what', 'Что именно', 'Например: перфоратор Makita HR2470'),
  whatKitchen: text('what', 'Что именно', 'Например: сковорода Tefal 28 см'),
  gardenType: { key: 'gardenType', label: 'Что продаёте', type: 'select', title: true, options: ['Растения и рассада', 'Садовая техника', 'Инструменты', 'Теплицы', 'Садовая мебель', 'Другое'] },
  whatGarden: text('what', 'Что именно', 'Например: рассада томатов'),
  whatFood: text('what', 'Что именно', 'Например: мёд липовый, 3 л'),
  mmBike: text('model', 'Марка и модель', 'Например: Merida Big Nine 300'),
  whatSport: text('what', 'Что именно', 'Например: сноуборд Burton Custom 158'),
  event: text('event', 'Событие', 'Например: Земфира', 40),
  date: text('date', 'Дата', 'Например: 14 марта', 20),
  bookTitle: text('bookTitle', 'Название книги', 'Например: Мастер и Маргарита', 40),
  author: text('author', 'Автор', 'Например: Михаил Булгаков', 40),
  mmMusic: text('model', 'Марка и модель', 'Например: Yamaha F310'),
  huntType: { key: 'huntType', label: 'Что продаёте', type: 'select', title: true, options: ['Удочки и спиннинги', 'Катушки', 'Приманки', 'Лодки и моторы', 'Одежда и обувь', 'Снаряжение'] },
  whatHunt: text('what', 'Что именно', 'Например: спиннинг Shimano Catana 2,4 м'),
  birdKind: { key: 'birdKind', label: 'Вид', type: 'select', title: true, options: ['Волнистый попугай', 'Корелла', 'Неразлучники', 'Канарейка', 'Жако', 'Куры', 'Другое'] },
  aquaType: { key: 'aquaType', label: 'Что продаёте', type: 'select', title: true, options: ['Аквариум', 'Рыбки', 'Растения', 'Оборудование'] },
  whatAqua: text('what', 'Что именно', 'Например: аквариум 100 л с тумбой'),
  animal: text('animal', 'Кто', 'Например: карликовый кролик'),
  whatPetGoods: text('what', 'Что именно', 'Например: переноска Trixie'),
  bizWhat: text('what', 'Что за бизнес', 'Например: кофейня у метро', 40),
  whatEquip: text('what', 'Что именно', 'Например: холодильная витрина 1,5 м')
};
// Что делаете — список под раздел услуг; в «Других услугах» — свой текст (serviceText).
const SERVICES = {
  repair: ['Ремонт квартир', 'Сантехника', 'Электрика', 'Плитка', 'Отделка', 'Окна и двери', 'Кровля', 'Строительство домов', 'Мелкий ремонт'],
  beauty_s: ['Маникюр и педикюр', 'Парикмахер', 'Брови и ресницы', 'Макияж', 'Массаж', 'Косметология', 'Эпиляция'],
  moving: ['Грузоперевозки', 'Грузчики', 'Переезд под ключ', 'Эвакуатор', 'Пассажирские перевозки', 'Вывоз мусора'],
  it: ['Сайты и приложения', 'Дизайн', 'Настройка компьютеров', 'Реклама и SMM', 'Тексты и переводы'],
  education: ['Репетитор', 'Иностранные языки', 'Музыка', 'Спорт и танцы', 'Автоинструктор', 'Курсы'],
  household: ['Уборка', 'Химчистка мебели', 'Ремонт техники', 'Швея', 'Няня', 'Сиделка', 'Муж на час'],
  events: ['Ведущий', 'Фото и видео', 'Аниматоры', 'Оформление', 'Кейтеринг', 'Музыканты'],
  auto_s: ['Автосервис', 'Шиномонтаж', 'Кузовной ремонт', 'Автоэлектрик', 'Детейлинг', 'Тонировка'],
  // 21.12 (владелец: «скопируй недостающие категории у конкурента»): разделы услуг, которые есть у Авито.
  tech_repair: ['Ремонт телефонов', 'Ремонт компьютеров', 'Ремонт бытовой техники', 'Установка техники', 'Кондиционеры', 'Ремонт часов'],
  photo_s: ['Фотограф', 'Видеосъёмка', 'Монтаж видео', 'Аренда фотостудии', 'Аэросъёмка'],
  nanny: ['Няня', 'Сиделка', 'Помощь пожилым', 'Гувернантка'],
  pets_s: ['Выгул собак', 'Передержка', 'Груминг', 'Дрессировка', 'Ветеринар'],
  garden_s: ['Ландшафтный дизайн', 'Покос травы', 'Спил деревьев', 'Уборка снега', 'Колодцы и скважины', 'Заборы'],
  business_s: ['Бухгалтерия', 'Юристы', 'Кадры', 'Риелторы', 'Страхование', 'Регистрация бизнеса'],
  security: ['Охрана', 'Видеонаблюдение', 'Сигнализация', 'Домофоны'],
  food_s: ['Повар на дом', 'Торты на заказ', 'Кейтеринг', 'Домашняя еда', 'Доставка еды'],
  print: ['Печать', 'Наружная реклама', 'Вывески', 'Сувенирная продукция', 'Листовки и визитки'],
  courier: ['Курьер', 'Доставка документов', 'Купить и привезти', 'Помощь с поручениями'],
  art: ['Художник', 'Портрет на заказ', 'Роспись стен', 'Скульптура', 'Каллиграфия'],
  production: ['Металлообработка', 'Сварка', 'Мебель на заказ', 'Ремонт оборудования', '3D-печать', 'Пошив на заказ'],
  rental: ['Аренда авто', 'Аренда спецтехники', 'Прокат инструмента', 'Прокат спортинвентаря', 'Аренда оборудования']
};
const service = (id) => (SERVICES[id] ? { key: 'service', label: 'Что делаете', type: 'select', title: true, options: [...SERVICES[id], 'Другое'] } : F.serviceText);


// Коллекционирование: «Что именно» с подсказкой под раздел.
const colWhat = (eg) => text('what', 'Что именно', `Например: ${eg}`, 40);

const SUBCATS = {
  transport: [
    { id: 'cars', name: 'Автомобили', fields: [req(F.carBrand), req(F.carModel), req(F.year), req(F.mileage), req(F.gearbox), F.fuel, F.engine, F.power, F.body, F.drive, F.owners, F.color, F.steering, F.damage], card: ['engine', 'mileage', 'body'], summary: ['year', 'mileage', 'gearbox'] },
    { id: 'moto', name: 'Мотоциклы и мототехника', fields: [req(F.motoType), req(F.motoModel), req(F.year), F.mileage, F.motoVolume, F.color], card: ['mileage', 'volume', 'color'], summary: ['motoType', 'year'] },
    { id: 'trucks', name: 'Грузовики и спецтехника', fields: [req(F.truckType), fresh(F.mmTruck), req(F.year), F.mileage], card: ['mileage'], summary: ['truckType', 'year', 'mileage'] },
    { id: 'water', name: 'Водный транспорт', fields: [req(F.waterType), fresh(F.mmWater), inTitle(F.year)], card: [], summary: ['waterType', 'year'] },
    { id: 'parts', name: 'Запчасти и аксессуары', fields: [req(F.partType), fresh(F.whatParts), F.oem, inTitle({ ...F.carBrand, label: 'Марка машины' }), inTitle({ ...F.carModel, label: 'Модель' }), F.partYearFrom, F.partYearTo], card: [], summary: ['partType'] }
  ],
  realty: [
    { id: 'flats', name: 'Квартиры — продажа', fields: [req(F.rooms), req(F.area), req(F.floor), F.floors, F.house, F.market, F.built, F.renovation, F.bathroom, F.balcony], card: ['floor', 'market', 'renovation'], summary: ['rooms', 'area', 'floor'] },
    { id: 'flats_rent', name: 'Квартиры — аренда', fields: [req(F.rooms), req(F.area), F.floor, F.floors, F.renovation, F.furnished, F.pets, F.balcony], card: ['floor', 'renovation', 'furnished'], summary: ['rooms', 'area', 'floor'] },
    { id: 'daily', name: 'Посуточно', fields: [req(F.rooms), req(F.guests), F.pets], card: ['pets'], summary: ['rooms', 'guests'] },
    { id: 'rooms', name: 'Комнаты', fields: [req(F.area), F.floor, F.floors, F.renovation], card: ['floor', 'renovation'], summary: ['area', 'floor'] },
    { id: 'houses', name: 'Дома, дачи, коттеджи', fields: [req(F.houseType), req(F.area), F.land, F.floors, F.wall, F.built], card: ['floors', 'wall', 'built'], summary: ['houseType', 'area', 'land'] },
    { id: 'land', name: 'Земельные участки', fields: [req(F.land), F.landUse], card: [], summary: ['land', 'landUse'] },
    { id: 'garages', name: 'Гаражи и машиноместа', fields: [req(F.garageType), F.area], card: [], summary: ['garageType', 'area'] },
    { id: 'commercial', name: 'Коммерческая недвижимость', fields: [req(F.commType), req(F.area)], card: [], summary: ['commType', 'area'] },
    { id: 'abroad', name: 'Недвижимость за рубежом', fields: [req(F.country), req(F.abroadType), F.area], card: [], summary: ['country', 'abroadType', 'area'] } // 21.12: как у Авито
  ],
  jobs: [
    { id: 'vacancies', name: 'Вакансии', fields: [fresh(F.position), req(F.schedule), F.employment, inTitle(F.experience)], card: ['employment'], summary: ['schedule', 'experience'] },
    { id: 'resumes', name: 'Резюме', fields: [fresh(F.position), req(F.schedule), F.employment, inTitle(F.experience)], card: ['employment'], summary: ['schedule', 'experience'] },
    { id: 'parttime', name: 'Подработка', fields: [fresh(F.position), req(F.schedule), F.employment], card: ['employment'], summary: ['schedule'] } // 21.12: как у Авито
  ],
  services: [
    ...[['repair', 'Ремонт и строительство'], ['beauty_s', 'Красота и здоровье'], ['moving', 'Перевозки и грузчики'], ['it', 'IT, интернет, дизайн'],
      ['education', 'Обучение и курсы'], ['household', 'Бытовые услуги и уборка'], ['events', 'Праздники и мероприятия'], ['auto_s', 'Авто-услуги'],
      // 21.12: недостающие разделы — как у Авито
      ['tech_repair', 'Ремонт и установка техники'], ['photo_s', 'Фото- и видеосъёмка'], ['nanny', 'Няни и сиделки'], ['pets_s', 'Уход за животными'],
      ['garden_s', 'Сад и благоустройство'], ['business_s', 'Деловые услуги'], ['security', 'Охрана и безопасность'], ['food_s', 'Питание и кейтеринг'],
      ['print', 'Реклама и полиграфия'], ['courier', 'Курьерские поручения'], ['art', 'Искусство'], ['production', 'Производство и обработка'],
      ['rental', 'Аренда и прокат'], ['other_s', 'Другие услуги']]
      .map(([id, name]) => ({ id, name, fields: [fresh(service(id)), F.note, inTitle(F.serviceWhere), inTitle(F.proExp)], card: [], summary: ['where'] }))
  ],
  electronics: [
    { id: 'phones', name: 'Телефоны', fields: [req(F.phoneBrand), req(F.phoneModel), req(F.memory), F.color, F.battery, F.warranty], card: ['color', 'battery'], summary: ['brand', 'memory'], variants: 'memory' },
    { id: 'laptops', name: 'Ноутбуки', fields: [req(F.laptopBrand), fresh(F.laptopModel), F.screen, F.cpu, inTitle(F.ram), inTitle(F.storage)], card: ['screen', 'cpu'], summary: ['brand', 'screen', 'ram'] },
    { id: 'tablets', name: 'Планшеты и электронные книги', fields: [req(F.tabletBrand), fresh(F.tabletModel), inTitle(F.memory), F.color], card: ['color'], summary: ['brand', 'memory'], variants: 'memory' },
    { id: 'computers', name: 'Компьютеры и комплектующие', fields: [req(F.compType), fresh(F.mmComp)], card: [], summary: ['compType'] },
    { id: 'audio', name: 'Аудио и видео', fields: [req(F.audioType), fresh(F.mmAudio)], card: [], summary: ['audioType'] },
    { id: 'games', name: 'Игры и приставки', fields: [req(F.gameType), fresh(F.whatGames), inTitle(F.platform)], card: [], summary: ['gameType', 'platform'] },
    { id: 'photo', name: 'Фототехника', fields: [req(F.photoType), fresh(F.mmPhoto)], card: [], summary: ['photoType'] },
    { id: 'office', name: 'Оргтехника и расходники', fields: [fresh(F.officeType), fresh(F.mmOffice)], card: [], summary: ['officeType'] },
    { id: 'gadgets', name: 'Часы, гаджеты, аксессуары', fields: [req(F.gadgetType), fresh(F.mmGadget)], card: [], summary: ['gadgetType'] }
  ],
  personal: [
    { id: 'women', name: 'Женская одежда', fields: [req(F.size), fresh(F.whatCloth), F.womenType, inTitle(F.clothBrand), F.color, F.season], card: ['season'], summary: ['size', 'brand'], variants: 'size' },
    { id: 'men', name: 'Мужская одежда', fields: [req(F.size), fresh(F.whatCloth), F.menType, inTitle(F.clothBrand), F.color, F.season], card: ['season'], summary: ['size', 'brand'], variants: 'size' },
    { id: 'shoes', name: 'Обувь', fields: [req(F.shoeSize), fresh(F.whatShoes), F.shoeFor, inTitle(F.clothBrand), F.color, F.season], card: ['season'], summary: ['shoeSize', 'brand'], variants: 'shoeSize' },
    { id: 'kids_wear', name: 'Детская одежда и обувь', fields: [req(F.kidsAge), fresh(F.whatKidsWear), F.kidsBrand, F.kidsFor, F.color, F.season], card: ['season'], summary: ['kidsAge'], variants: 'kidsAge' },
    { id: 'kids', name: 'Товары для детей и игрушки', fields: [req(F.kidsGoods), fresh(F.whatKids), inTitle(F.kidsAge)], card: [], summary: ['kidsGoods'] },
    { id: 'bags', name: 'Сумки и аксессуары', fields: [fresh(F.whatBag), inTitle(F.clothBrand), F.color], card: ['color'], summary: ['brand'] },
    { id: 'jewelry', name: 'Часы и украшения', fields: [fresh(F.jewelType), fresh(F.whatJewel), F.metal], card: [], summary: ['jewelType'] },
    { id: 'beauty', name: 'Красота и уход', fields: [fresh(F.beautyType), fresh(F.beautyName)], card: [], summary: ['beautyType'] }
  ],
  home: [
    { id: 'furniture', name: 'Мебель и интерьер', fields: [req(F.furnType), F.whatFurn, inTitle(F.material), F.color], card: ['color'], summary: ['furnType'] },
    { id: 'appliances', name: 'Бытовая техника', fields: [req(F.applType), fresh(F.mmAppl)], card: [], summary: ['applType'] },
    { id: 'build', name: 'Ремонт и строительство', fields: [fresh(F.buildType), fresh(F.whatBuild)], card: [], summary: ['buildType'] },
    { id: 'kitchen', name: 'Посуда и товары для кухни', fields: [fresh(F.whatKitchen)], card: [] },
    { id: 'garden', name: 'Сад, дача, растения', fields: [fresh(F.gardenType), fresh(F.whatGarden)], card: [], summary: ['gardenType'] },
    { id: 'food', name: 'Продукты питания', fields: [fresh(F.whatFood)], card: [] }
  ],
  hobby: [
    { id: 'bikes', name: 'Велосипеды', fields: [req(F.bikeType), F.mmBike, inTitle(F.wheels), inTitle(F.bikeFrame)], card: [], summary: ['bikeType', 'wheels'] },
    { id: 'sport', name: 'Спорт и отдых', fields: [req(F.sportType), fresh(F.whatSport)], card: [], summary: ['sportType'] },
    { id: 'tickets', name: 'Билеты и путешествия', fields: [req(F.ticketType), fresh(F.event), F.date], card: [], summary: ['ticketType'] },
    { id: 'books', name: 'Книги и журналы', fields: [fresh(F.bookTitle), F.author, F.bookType], card: ['bookType'], summary: ['bookType'] },
    { id: 'music', name: 'Музыкальные инструменты', fields: [req(F.instrument), fresh(F.mmMusic)], card: [], summary: ['instrument'] },
    { id: 'hunting', name: 'Охота и рыбалка', fields: [fresh(F.huntType), fresh(F.whatHunt)], card: [], summary: ['huntType'] }
  ],
  // 1.81.0 (решение владельца 13 декабря): отдельная категория, разделы — как виды у Авито, без военных вещей и макетов оружия (убраны 14 декабря по решению владельца). «Другое» сохранило id collect
  // (прежний раздел «Хобби и отдых → Коллекционирование»); перенос объявлений — lib/migrations.js, collect_v181.
  collectibles: [
    { id: 'coins', name: 'Монеты', fields: [fresh(colWhat('монета 10 рублей 2010, Чеченская Республика'))], card: [] },
    { id: 'banknotes', name: 'Банкноты', fields: [fresh(colWhat('100 рублей 1961 года'))], card: [] },
    { id: 'stamps', name: 'Марки', fields: [fresh(colWhat('марки СССР 1970-х, кляссер'))], card: [] },
    { id: 'postcards', name: 'Открытки', fields: [fresh(colWhat('новогодние открытки 1960-х'))], card: [] },
    { id: 'envelopes', name: 'Конверты и почтовые карточки', fields: [fresh(colWhat('конверт первого дня'))], card: [] },
    { id: 'badges', name: 'Жетоны, медали, значки', fields: [fresh(colWhat('значок ГТО'))], card: [] },
    { id: 'models', name: 'Модели и фигурки', fields: [fresh(colWhat('модель ГАЗ-21, 1:43'))], card: [] },
    { id: 'vinyl', name: 'Грампластинки', fields: [fresh(colWhat('пластинка «Мелодия» 1975'))], card: [] },
    { id: 'paintings', name: 'Картины', fields: [fresh(colWhat('пейзаж, холст, масло'))], card: [] },
    { id: 'antiques', name: 'Антиквариат', fields: [fresh(colWhat('самовар, начало XX века'))], card: [] },
    { id: 'old_docs', name: 'Документы', fields: [fresh(colWhat('паспорт 1930-х'))], card: [] },
    { id: 'letters', name: 'Фотографии, письма', fields: [fresh(colWhat('фотографии 1950-х, 12 штук'))], card: [] },
    { id: 'autographs', name: 'Вещи знаменитостей, автографы', fields: [fresh(colWhat('автограф на мяче'))], card: [] },
    { id: 'old_tickets', name: 'Билеты', fields: [fresh(colWhat('билеты на матч 1980'))], card: [] },
    { id: 'calendars', name: 'Календари', fields: [fresh(colWhat('карманные календари 1980-х'))], card: [] },
    { id: 'plastic_cards', name: 'Пластиковые карточки', fields: [fresh(colWhat('телефонные карты'))], card: [] },
    { id: 'sport_cards', name: 'Спортивные карточки', fields: [fresh(colWhat('карточки Panini'))], card: [] },
    { id: 'kinder', name: 'Киндер-сюрприз', fields: [fresh(colWhat('бегемоты 1990-х, серия'))], card: [] },
    { id: 'labels', name: 'Этикетки, бутылки, пробки', fields: [fresh(colWhat('этикетки спичечные'))], card: [] },
    { id: 'lighters', name: 'Пепельницы, зажигалки', fields: [fresh(colWhat('зажигалка Zippo 1970'))], card: [] },
    { id: 'old_games', name: 'Игры', fields: [fresh(colWhat('настольная игра 1980-х'))], card: [] },
    { id: 'collect', name: 'Другое', fields: [fresh(colWhat('что собираете'))], card: [] }
  ],
  animals: [
    { id: 'dogs', name: 'Собаки', fields: [req(F.dogBreed), req(F.petAge), inTitle(F.petSex), inTitle(F.petDocs)], card: [], summary: ['breed', 'petAge'] },
    { id: 'cats', name: 'Кошки', fields: [req(F.catBreed), req(F.petAge), inTitle(F.petSex), inTitle(F.petDocs)], card: [], summary: ['breed', 'petAge'] },
    { id: 'birds', name: 'Птицы', fields: [fresh(F.birdKind), inTitle(F.petAge)], card: [], summary: ['birdKind', 'petAge'] },
    { id: 'aquarium', name: 'Аквариум', fields: [fresh(F.aquaType), fresh(F.whatAqua)], card: [], summary: ['aquaType'] },
    { id: 'other_pets', name: 'Другие животные', fields: [fresh(F.animal), inTitle(F.petAge)], card: [], summary: ['petAge'] },
    { id: 'pet_goods', name: 'Товары для животных', fields: [req(F.petGoodsFor), fresh(F.whatPetGoods)], card: [], summary: ['petFor'] }
  ],
  business: [
    { id: 'ready', name: 'Готовый бизнес', fields: [req(F.bizType), fresh(F.bizWhat)], card: [], summary: ['bizType'] },
    { id: 'equipment', name: 'Оборудование для бизнеса', fields: [req(F.equipType), fresh(F.whatEquip)], card: [], summary: ['equipType'] }
  ]
};

const SUB = {}; // id → { ...sub, category }
for (const [cat, list] of Object.entries(SUBCATS)) for (const s of list) SUB[s.id] = { fields: [], summary: [], ...s, category: cat };
// 1.108.0: при включённых правилах подачи (LISTING_RULES) — ещё обязательные поля по разделам (аккумулятор у телефонов и т. п.).
{
  const { LISTING_RULES } = require('./constants');
  if (LISTING_RULES.on) for (const [id, keys] of Object.entries(LISTING_RULES.req)) {
    if (SUB[id]) SUB[id].fields = SUB[id].fields.map((f) => (keys.includes(f.key) && !f.req ? req(f) : f));
  }
}

// Проверить и почистить характеристики: только поля подкатегории, значения из списка, числа в пределах.
// Возвращает объект или бросает Error с понятным текстом.
// strict — форма объявления: обязательные (req) должны быть заполнены; без strict — фильтры поиска и тесты.
// skip — ключи, которые в этом объявлении задаются не здесь (цвет и размер объявления с вариантами, lib/variants.js):
// их нет в результате и они не обязательны. soft (1.71.0) — клиент прислал своё название (старая версия приложения):
// новые поля названия (fresh) у него могут быть не заполнены. removed — сюда кладём, что вычистили из коротких полей.
function cleanAttrs(subId, raw, { strict = false, skip = [], soft = false, removed = null } = {}) {
  const sub = SUB[subId];
  if (!sub) return {};
  if (!raw || typeof raw !== 'object') raw = {};
  const out = {};
  for (const f of sub.fields) {
    if (skip.includes(f.key)) continue;
    const v = raw[f.key];
    if (v === undefined || v === null || v === '') continue;
    if (f.type === 'text' && f.code) {
      // 1.107.0: номер детали — латиница, цифры, пробел, дефис, точка и косая черта; кириллицу, похожую на латиницу, меняем.
      const t = String(v).toUpperCase().replace(/[АВЕКМНОРСТХУ]/g, (c) => VIN_LAT[c]).replace(/[^A-Z0-9 .\-/]/g, '').replace(/\s+/g, ' ').trim().slice(0, f.max || 40);
      if (t.replace(/[^A-Z0-9]/g, '').length >= 3) out[f.key] = t;
      else if (strict) throw new Error(`«${f.label}»: латинские буквы и цифры, как на детали`);
      continue;
    }
    if (f.type === 'text') {
      // Свободный текст (модель, «Что именно»…): lib/short-text.js — без ссылок, капса, «срочно», эмодзи и телефонов.
      const c = shortText.clean(v, f.max || 40, f.label, { capFirst: f.key === 'model' });
      let t = c.text;
      if (removed) removed.push(...c.removed);
      if (!t) continue;
      // 1.60.1: модель машины — только из списка марки («octavia», «Октавия» не угадываем — только написание из списка);
      // у марки «Другая» или вне списка марок — свой текст. В фильтрах неверную просто пропускаем.
      const list = f.fixed && f.suggest ? f.suggest[out.brand] : null;
      if (list) {
        const key = (x) => String(x).toLowerCase().replace(/[\s-]+/g, '');
        const hit = list.find((m) => key(m) === key(t));
        if (!hit) { if (strict) throw new Error(`«${f.label}»: выберите из списка моделей ${out.brand}`); continue; }
        t = hit;
      }
      out[f.key] = t;
      continue;
    }
    if (f.type === 'select') {
      if (f.options.includes(String(v)) || (f.legacy && f.legacy.includes(String(v)))) { out[f.key] = String(v); continue; }
      const n = f.custom ? Number(String(v).trim()) : NaN;
      if (Number.isInteger(n) && n >= f.custom.min && n <= f.custom.max) { out[f.key] = String(n); continue; }
      throw new Error(f.custom ? `«${f.label}»: от ${f.custom.min} до ${f.custom.max}` : `Проверьте поле «${f.label}»`);
    } else {
      const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
      if (!Number.isFinite(n) || n < f.min || n > f.max) throw new Error(`«${f.label}»: от ${f.min} до ${f.max}${f.unit ? ` ${f.unit}` : ''}`);
      out[f.key] = Math.round(n * 10) / 10;
      if (!f.step) out[f.key] = Math.round(n);
    }
  }
  // Запчасти: годы перепутали местами — меняем.
  if (out.yearFrom && out.yearTo && out.yearTo < out.yearFrom) [out.yearFrom, out.yearTo] = [out.yearTo, out.yearFrom];
  // Сначала — неверные значения (выше), потом — незаполненные главные поля.
  const miss = strict ? sub.fields.find((f) => f.req && !(soft && f.fresh) && !skip.includes(f.key) && out[f.key] === undefined) : null;
  if (miss) throw new Error(`Укажите «${miss.label}» — это главная характеристика раздела`);
  return out;
}

const NF = new Intl.NumberFormat('ru-RU');
// Слова для строки в карточке: «Седан, бензин, передний привод» (то же — в public/assets/js/rules.js).
const CARD_WORDS = {
  fuel: { Бензин: 'бензин', Дизель: 'дизель', Гибрид: 'гибрид', Электро: 'электро', Газ: 'газ' },
  drive: { Передний: 'передний привод', Задний: 'задний привод', Полный: 'полный привод' },
  body: { Седан: 'седан', Хэтчбек: 'хэтчбек', Универсал: 'универсал', Внедорожник: 'внедорожник', Кроссовер: 'кроссовер', Лифтбек: 'лифтбек', Купе: 'купе', Минивэн: 'минивэн', Пикап: 'пикап', Фургон: 'фургон' },
  market: { Вторичка: 'вторичка', Новостройка: 'новостройка' },
  renovation: { 'Без ремонта': 'без ремонта', Косметический: 'косметический ремонт', Евро: 'евроремонт', Дизайнерский: 'дизайнерский ремонт' },
  house: { Панельный: 'панельный дом', Кирпичный: 'кирпичный дом', Монолитный: 'монолитный дом', Блочный: 'блочный дом', Деревянный: 'деревянный дом' },
  furnished: { Есть: 'с мебелью', Частично: 'частично с мебелью', Нет: 'без мебели' },
  pets: { Да: 'можно с животными', Нет: 'без животных' },
  wall: { Кирпич: 'кирпич', 'Брус, бревно': 'брус или бревно', Газоблок: 'газоблок', Каркас: 'каркас', Монолит: 'монолит', Другой: '' },
  battery: { 'Больше 90%': 'аккумулятор больше 90%', '80–90%': 'аккумулятор 80–90%', 'Меньше 80%': 'аккумулятор меньше 80%' },
  color: null
};
// «до 1 гостя», «до 21 гостя», «до 4 гостей».
const guestsText = (v) => `до ${v} ${Number(v) % 10 === 1 && Number(v) % 100 !== 11 ? 'гостя' : 'гостей'}`;
// «1 владелец», «2 владельца», «5 владельцев», «21 владелец»; старое «4+» — «4 и более владельцев».
function ownersText(v) {
  if (String(v) === '4+') return '4 и более владельцев';
  if (String(v) === '0') return 'нет владельцев, новая';
  const n = Number(v); const a = n % 10; const b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? 'владелец' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'владельца' : 'владельцев'}`;
}
// По правилам набора четырёхзначные числа без пробела: 2015, 5000; дальше — 85 000.
const num = (v) => (Math.abs(Number(v)) >= 10000 ? NF.format(v) : String(v).replace('.', ','));
// Значение для показа: «85 000 км», «2-комн.», «5 этаж».
function fmt(f, v) {
  if (v === undefined || v === null || v === '') return '';
  if (f.key === 'rooms') return v === 'Студия' ? 'студия' : `${v}-комн.`;
  if (f.key === 'floor') return `${v} этаж`;
  if (f.key === 'guests') return guestsText(v);
  if (f.key === 'shoeSize') return `${v} размер`;
  if (f.key === 'size') return `размер ${v}`;
  if (f.key === 'year') return `${v} г.`;
  if (f.key === 'built') return `${v} г.`;
  if (f.key === 'owners') return ownersText(v);
  if (CARD_WORDS[f.key] && v in CARD_WORDS[f.key]) return CARD_WORDS[f.key][v];
  if (f.key === 'floors') return `${v} ${Number(v) % 10 === 1 && Number(v) % 100 !== 11 ? 'этаж' : [2, 3, 4].includes(Number(v) % 10) && ![12, 13, 14].includes(Number(v) % 100) ? 'этажа' : 'этажей'}`;
  if (f.key === 'screen') return `${num(v)}″`;
  if (f.key === 'wheels') return `колёса ${v}`;
  if (f.key === 'frame') return `рама ${v}`;
  if (f.type === 'number') return `${num(v)}${f.unit ? ` ${f.unit}` : ''}`;
  return String(v);
}
// Короткая строка для карточки: «2018 г., 85 000 км, Автомат».
// 1.48.0: у разделов с названием из характеристик в карточке — то, чего нет в названии (card).
function summaryOf(subId, attrs) {
  const sub = SUB[subId];
  if (!sub || !attrs) return '';
  // «5 этаж из 9» — этаж вместе с этажностью дома.
  const line = (sub.card || sub.summary).map((k) => { const f = sub.fields.find((x) => x.key === k); if (!f) return ''; if (sub.card && k === 'floor' && attrs.floor !== undefined && attrs.floors !== undefined) return `${attrs.floor} этаж из ${attrs.floors}`; return fmt(f, attrs[k]); }).filter(Boolean).join(', ');
  return line ? line[0].toUpperCase() + line.slice(1) : '';
}
// Для страницы объявления: [{ label, value }] — значение без повтора названия («Размер: S», а не «размер S»).
const plain = (f, v) => (f.key === 'owners' && String(v) === '0' ? 'Нет, новая машина' : f.type === 'number' ? `${num(v)}${f.unit ? (f.unit === '″' ? '″' : ` ${f.unit}`) : ''}` : f.key === 'rooms' && v === 'Студия' ? 'Студия' : String(v));
// 1.136.0: «Что продаёте?» — вопрос продавцу; покупателю и модератору то же поле подписано «Тип» (в браузере — viewLabel в core.js).
const viewLabel = (t) => (/^Что (продаёте|делаете)/.test(t) ? 'Тип' : t);
const describeRaw = (subId, attrs) => (SUB[subId] ? SUB[subId].fields.filter((f) => attrs && attrs[f.key] !== undefined).map((f) => ({ key: f.key, label: viewLabel(f.label), value: plain(f, attrs[f.key]) })) : []);
// Запчасти (1.107.0): марка, модель и годы — одной строкой «Подходит: Toyota Camry · 2006–2011».
function fitsOf(a) {
  if (!a || !a.brand) return '';
  const y = a.yearFrom && a.yearTo ? (a.yearFrom === a.yearTo ? `${a.yearFrom}` : `${a.yearFrom}–${a.yearTo}`) : a.yearFrom ? `с ${a.yearFrom}` : a.yearTo ? `до ${a.yearTo}` : '';
  return [[a.brand, a.model].filter(Boolean).join(' '), y].filter(Boolean).join(' · ');
}
const describe = (subId, attrs) => {
  const rows = describeRaw(subId, attrs);
  if (subId !== 'parts') return rows;
  const fit = fitsOf(attrs);
  const out = rows.filter((r) => !['brand', 'model', 'yearFrom', 'yearTo'].includes(r.key));
  if (fit) out.push({ key: 'fits', label: 'Подходит', value: fit });
  return out;
};

// Для клиента: категории → подкатегории с полями. auto — название из характеристик (1.71.0 — во всех разделах, lib/titles.js);
// title — поле, из которого оно собирается: в подаче — на первом шаге.
// variants (1.70.0) — ключ поля-оси, если в разделе можно указать несколько цветов и размеров (lib/variants.js).
const publicTaxonomy = () => Object.fromEntries(Object.entries(SUBCATS).map(([cat, list]) => [cat, list.map((s) => ({ id: s.id, name: s.name, summary: s.summary || [], card: s.card || null, auto: true, variants: s.variants || null, fields: (s.fields || []).map(({ key, label, type, options, unit, min, max, step, req, popular, color, custom, placeholder, suggest, fixed, title, main, nofilter, code }) => ({ key, label, type, options, unit, min, max, step, req: !!req, popular, color: !!color, custom, placeholder, suggest, fixed: !!fixed, title: !!title, main: !!main, nofilter: !!nofilter, code: !!code })) }))]));

// VIN — 17 знаков без I, O, Q; номер кузова (праворульные из Японии) — 6–17 латинских букв, цифр и дефисов, есть цифры.
// Набрали в русской раскладке — меняем похожие буквы на латинские; в 17-значном VIN нет O, Q и I — это 0 и 1.
// То же правило — в public/assets/js/rules.js (тест сверяет).
const VIN_LAT = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', У: 'Y' };
const vinNorm = (v) => { let t = String(v || '').toUpperCase().replace(/\s/g, '').replace(/[АВЕКМНОРСТХУ]/g, (c) => VIN_LAT[c]); if (t.length === 17) t = t.replace(/O|Q/g, '0').replace(/I/g, '1'); return t; };
const vinOk = (v) => (v.length === 17 ? /^[A-HJ-NPR-Z0-9]{17}$/.test(v) : /^[A-Z0-9-]{6,17}$/.test(v) && /\d{4}/.test(v));

module.exports = { COLORS, SUBCATS, SUB, cleanAttrs, summaryOf, describe, fitsOf, publicTaxonomy, fmt, num, CARD_WORDS, vinNorm, vinOk };
