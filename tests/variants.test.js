'use strict';

// 1.70.0: варианты одного объявления — цвета со своими фото и размеры (lib/variants.js).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, publish, PNG_1PX } = require('./helpers');

let srv; let admin; let seller; let buyer;
const upload = async (c, hash) => (await c.post('/api/uploads', { data: `data:image/png;base64,${PNG_1PX}`, hash })).data.file;
const coat = (extra = {}) => ({ title: 'Пальто шерстяное', category: 'personal', subcategory: 'women', city: 'Москва', price: 9900, attrs: { brand: 'Zara' }, ...extra });

before(async () => {
  srv = await startServer();
  admin = await registerUser(srv.base, { name: 'Модератор', email: 'admin@test.local' });
  seller = await registerUser(srv.base, { name: 'Магазин', email: 'shop@test.local' });
  buyer = await registerUser(srv.base, { name: 'Покупатель', email: 'buyer@test.local' });
});
after(async () => { await srv.stop(); });

const listing = async (id, c = buyer) => (await c.get(`/api/listings/${id}`)).data.listing;
const card = async (id) => (await buyer.get('/api/listings?sub=women')).data.items.find((x) => x.id === id);

test('объявление с цветами и размерами: фото цвета, порядок размеров, цена — самая низкая в наличии', async () => {
  const [b1, b2, w1] = [await upload(seller, 'a1a1a1a1a1a1a1a1'), await upload(seller, 'b2b2b2b2b2b2b2b2'), await upload(seller, 'c3c3c3c3c3c3c3c3')];
  const id = await publish(seller, admin, coat({
    photos: [b1, b2, w1],
    attrs: { brand: 'Zara', size: 'XS', color: 'Красный' }, // размер и цвет — в вариантах, из attrs уходят
    variants: { items: [
      { color: 'Чёрный', photos: [b1, b2], sizes: [{ v: 'L', price: 10900 }, { v: 'S' }, { v: 'M', out: true }] },
      { color: 'Белый', photos: [w1, b1], sizes: [{ v: 'M', price: 8900, out: true }, { v: 'XL', price: '9 900' }] }
    ] }
  }));
  const l = await listing(id);
  assert.deepEqual(l.attrs, { brand: 'Zara' });
  assert.equal(l.price, 9900, 'белый M за 8 900 — не в наличии, не считается');
  const v = l.variants;
  assert.deepEqual(v.axis, { key: 'size', label: 'Размер', unit: '' });
  assert.equal(v.base, 9900);
  assert.equal(v.priceFrom, true);
  assert.deepEqual(v.items.map((x) => x.color), ['Чёрный', 'Белый']);
  assert.deepEqual(v.items[0].sizes.map((s) => [s.v, s.price, s.out]), [['S', 9900, false], ['M', 9900, true], ['L', 10900, false]]);
  assert.equal(v.items[0].photos.length, 2);
  assert.deepEqual(v.items[1].photos, [`/uploads/${w1}`], 'фото принадлежит одному цвету');
  assert.equal(v.items[1].sizes[1].price, 9900, 'цена «9 900» = общей — своя не хранится');

  const c = await card(id);
  assert.deepEqual(c.variants, { colors: ['Чёрный', 'Белый'], sizes: 'S–XL', priceFrom: true });
});

test('ошибки формы понятны, а раздел без вариантов их не принимает', async () => {
  const bad = async (variants, extra = {}) => (await seller.post('/api/listings', coat({ variants, ...extra }))).data.error;
  assert.match(await bad([{ color: 'Чёрный', sizes: ['M'] }, { color: 'Чёрный', sizes: ['L'] }]), /указан дважды/);
  assert.match(await bad([{ color: 'Хамелеон', sizes: ['M'] }]), /цвет из списка/);
  assert.match(await bad([{ color: 'Чёрный', sizes: ['M'] }, { sizes: ['L'] }]), /цвет у каждого/);
  assert.match(await bad([{ color: 'Чёрный', sizes: [] }]), /размер для цвета «Чёрный»/);
  assert.match(await bad([{ color: 'Чёрный', sizes: ['M', 'M'] }]), /указан дважды/);
  assert.match(await bad([{ color: 'Чёрный', sizes: ['ZZ'] }]), /выберите из списка/);
  assert.match(await bad([{ color: 'Чёрный', sizes: [{ v: 'M', out: true }] }]), /хотя бы один вариант в наличии/);
  assert.match(await bad([{ color: 'Чёрный', sizes: [{ v: 'M', price: -5 }] }]), /цену варианта/);
  assert.match(await bad(Array.from({ length: 9 }, (_, i) => ({ color: ['Чёрный', 'Белый', 'Серый', 'Бежевый', 'Красный', 'Синий', 'Зелёный', 'Розовый', 'Жёлтый'][i], sizes: ['M'] }))), /Не больше 8 цветов/);
  assert.match(await bad([{ color: 'Чёрный', sizes: ['M'] }], { category: 'home', subcategory: '' }), /нельзя указать несколько вариантов/);
  // Без вариантов размер по-прежнему обязателен.
  assert.match((await seller.post('/api/listings', coat())).data.error, /Размер/);
});

test('фото цвета — только свои и прикреплённые к объявлению; мусор в вариантах — понятная ошибка', async () => {
  const mine = await upload(seller, 'd4d4d4d4d4d4d4d4');
  const other = await upload(buyer, 'e5e5e5e5e5e5e5e5'); // чужая загрузка: имя файла можно подсмотреть, взять — нельзя
  const id = await publish(seller, admin, coat({ photos: [mine, other], variants: [{ color: 'Чёрный', photos: [other, mine], sizes: ['M'] }] }));
  const l = await listing(id);
  assert.deepEqual(l.photos, [`/uploads/${mine}`]);
  assert.deepEqual(l.variants.items[0].photos, [`/uploads/${mine}`], 'чужое фото в цвет не попадает');
  const r = await seller.post('/api/listings', coat({ variants: [null] }));
  assert.equal(r.status, 400); assert.match(r.data.error, /Проверьте цвета и размеры/);
});

test('обувь — размер числом, телефоны — память: название без памяти, «от …» по самой дешёвой', async () => {
  const shoes = await publish(seller, admin, { title: 'Кеды', category: 'personal', subcategory: 'shoes', city: 'Москва', price: 4500,
    variants: [{ color: 'Белый', sizes: ['41', '38,5', 40] }] });
  const s = await listing(shoes);
  assert.deepEqual(s.variants.items[0].sizes.map((x) => x.label), ['38,5', '40', '41']);
  assert.equal(s.variants.priceFrom, false);
  assert.match((await seller.post('/api/listings', { title: 'Кеды', category: 'personal', subcategory: 'shoes', city: 'Москва', variants: [{ sizes: ['38,3'] }] })).data.error, /от 15 до 50/);

  const kids = await publish(seller, admin, { title: 'Комбинезон', category: 'personal', subcategory: 'kids_wear', city: 'Москва', price: 3500, variants: [{ sizes: ['3–7 лет', '1–3 года'] }] });
  const kc = (await buyer.get('/api/listings?sub=kids_wear')).data.items.find((x) => x.id === kids);
  assert.equal(kc.variants.sizes, '1–3 года, 3–7 лет', 'возраст с тире — не склеиваем в диапазон');

  const phone = await publish(seller, admin, { title: 'x', category: 'electronics', subcategory: 'phones', city: 'Москва', price: 79990,
    attrs: { brand: 'Apple', model: 'iPhone 15' },
    variants: [{ color: 'Чёрный', sizes: [{ v: '256 ГБ', price: 89990 }, '128 ГБ'] }, { color: 'Синий', sizes: [{ v: '512 ГБ', price: 109990 }] }] });
  const p = await listing(phone);
  assert.equal(p.title, 'iPhone 15', 'память — в вариантах, не в названии');
  assert.equal(p.price, 79990);
  assert.equal(p.goodPrice ?? null, null);
  const pc = (await buyer.get('/api/listings?sub=phones')).data.items.find((x) => x.id === phone);
  assert.deepEqual(pc.variants, { colors: ['Чёрный', 'Синий'], sizes: '128–512 ГБ', priceFrom: true });
});

test('поиск: цвет и размер должны совпасть в одном варианте в наличии; словом тоже находится', async () => {
  const id = await publish(seller, admin, coat({ title: 'Куртка джинсовая', price: 5000,
    variants: [{ color: 'Синий', sizes: ['S', { v: 'L', out: true }] }, { color: 'Чёрный', sizes: ['L'] }] }));
  const plain = await publish(seller, admin, coat({ title: 'Куртка простая', price: 3000, attrs: { size: 'L', color: 'Синий' } }));
  const found = async (q) => (await buyer.get(`/api/listings?sub=women&${q}`)).data.items.map((x) => x.id);
  const has = async (q, want, why) => assert.equal((await found(q)).includes(id), want, why || q);
  await has(`a_color=${encodeURIComponent('Синий')}&a_size=S`, true);
  await has(`a_color=${encodeURIComponent('Синий')}&a_size=L`, false, 'синий L — нет в наличии');
  await has(`a_color=${encodeURIComponent('Чёрный')}&a_size=L`, true);
  await has(`a_color=${encodeURIComponent('Белый')}`, false);
  assert.ok((await found(`a_color=${encodeURIComponent('Синий')}&a_size=L`)).includes(plain), 'обычное объявление — по характеристикам, как раньше');
  assert.ok((await found(`q=${encodeURIComponent('куртка чёрный')}`)).includes(id));

  const shoes = await publish(seller, admin, { title: 'Ботинки', category: 'personal', subcategory: 'shoes', city: 'Москва', price: 7000, variants: [{ sizes: ['39', '44'] }] });
  const shoe = async (q) => (await buyer.get(`/api/listings?sub=shoes&${q}`)).data.items.some((x) => x.id === shoes);
  assert.equal(await shoe('a_shoeSize_min=40&a_shoeSize_max=42'), false);
  assert.equal(await shoe('a_shoeSize_min=43'), true);
});

test('наличие меняет только владелец, сразу и без проверки; последний вариант не снять', async () => {
  const id = await publish(seller, admin, coat({ variants: [{ color: 'Чёрный', sizes: [{ v: 'S', price: 7900 }, 'M'] }] }));
  assert.equal((await buyer.post(`/api/listings/${id}/stock`, { color: 'Чёрный', size: 'S', out: true })).status, 404);
  let r = await seller.post(`/api/listings/${id}/stock`, { color: 'Чёрный', size: 'S', out: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.price, 9900, 'дешёвый S закончился — цена теперь у M');
  const l = await listing(id);
  assert.equal(l.status, 'active', 'без повторной проверки');
  assert.equal(l.variants.items[0].sizes[0].out, true);
  r = await seller.post(`/api/listings/${id}/stock`, { color: 'Чёрный', size: 'M', out: true });
  assert.equal(r.status, 400); assert.match(r.data.error, /Хотя бы один вариант/);
  assert.match((await seller.post(`/api/listings/${id}/stock`, { color: 'Белый', size: 'M', out: true })).data.error, /Такого варианта нет/);
  r = await seller.post(`/api/listings/${id}/stock`, { color: 'Чёрный', size: 'S', out: false });
  assert.equal(r.data.price, 7900);
  const events = (await admin.get(`/api/admin/listings/${id}`)).data.events;
  assert.deepEqual(events.filter((e) => e.kind === 'stock').map((e) => e.data.out), [true, false], 'в истории для модератора');
  assert.ok(!events.some((e) => e.kind === 'edited'));
});

test('правка: старый клиент без вариантов их не теряет и цены не сбивает; новый — меняет', async () => {
  const id = await publish(seller, admin, coat({ variants: [{ color: 'Чёрный', sizes: [{ v: 'S', price: 7900 }, 'M'] }] }));
  const before = await listing(id, seller);
  // Старое приложение присылает то, что видело: цену из карточки (самую низкую) и без вариантов.
  let r = await seller.patch(`/api/listings/${id}`, { ...coat({ title: 'Пальто шерстяное, длинное' }), price: before.price });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  let l = await listing(id, seller);
  assert.equal(l.title, 'Пальто шерстяное, длинное');
  assert.deepEqual(l.variants.items[0].sizes.map((s) => [s.v, s.price]), [['S', 7900], ['M', 9900]], 'M не подешевел до 7 900');
  assert.equal(l.price, 7900);
  // Новый клиент присылает варианты целиком — в том числе пустые: вариантов больше нет, размер — в характеристиках.
  r = await seller.patch(`/api/listings/${id}`, { ...coat({ attrs: { brand: 'Zara', size: 'M' } }), variants: null });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  l = await listing(id, seller);
  assert.equal(l.variants, null);
  assert.equal(l.attrs.size, 'M');
  assert.equal(l.price, 9900);
});

test('таксономия сообщает клиентам ось вариантов', async () => {
  const t = (await buyer.get('/api/config')).data;
  const sub = (cat, id) => t.subcategories[cat].find((s) => s.id === id);
  assert.equal(sub('personal', 'women').variants, 'size');
  assert.equal(sub('personal', 'shoes').variants, 'shoeSize');
  assert.equal(sub('personal', 'kids_wear').variants, 'kidsAge');
  assert.equal(sub('electronics', 'tablets').variants, 'memory');
  assert.equal(sub('personal', 'bags').variants, null);
});

// 9.12: остаток на складе у каждого размера — по желанию; 0 — нет в наличии; меняется и быстрой кнопкой.
test('остаток на складе: сохраняется, 0 — нет в наличии, правка через /stock', async () => {
  const f = await upload(seller, 'd4d4d4d4d4d4d4d4');
  const id = await publish(seller, admin, coat({ photos: [f], variants: { items: [{ color: 'Красный', photos: [f], sizes: [{ v: 'S', qty: 3 }, { v: 'M', qty: '0' }, { v: 'L' }] }] } }));
  const s = (await listing(id)).variants.items[0].sizes;
  assert.deepEqual(s.map((x) => [x.v, x.qty, x.out]), [['S', 3, false], ['M', undefined, true], ['L', undefined, false]]);
  assert.equal((await seller.post('/api/listings', coat({ variants: { items: [{ color: 'Красный', sizes: [{ v: 'S', qty: -1 }] }] } }))).status, 400);
  let r = await seller.post(`/api/listings/${id}/stock`, { color: 'Красный', size: 'S', qty: 7 });
  assert.equal(r.status, 200);
  assert.equal(r.data.variants.items[0].sizes[0].qty, 7);
  r = await seller.post(`/api/listings/${id}/stock`, { color: 'Красный', size: 'S', qty: 0 });
  assert.equal(r.data.variants.items[0].sizes[0].out, true);
  assert.equal(r.data.variants.items[0].sizes[0].qty, undefined);
});
