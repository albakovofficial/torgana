'use strict';
// 1.144.0: документы на услуги, где по закону нужна лицензия (lib/service-docs.js, lib/doc-rules.js), и причина до 2000 знаков.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, registerUser, client, PNG_1PX } = require('./helpers');
const { docRuleOf, noticeOf } = require('../lib/doc-rules');
const { FIX, docText } = require('../lib/reason-texts');
const { RULES, OTHER } = require('../lib/doc-rules');
const { REASON_MAX } = require('../lib/constants');

let srv; let admin; let ann; let guest;
const reg = (name, email) => registerUser(srv.base, { name, email });
const svc = (x = {}) => ({ title: 'Лечебный массаж спины', description: 'Делаю лечебный массаж спины и шеи в своём кабинете.', category: 'services', price: '2500', city: 'Москва', condition: '', delivery: false, photos: [], ...x });
before(async () => { srv = await startServer({ DOC_RULES: '1' }); guest = client(srv.base); admin = await reg('Модератор', 'admin@test.local'); ann = await reg('Анна', 'ann@test.local'); });
after(() => srv.stop());

test('слова: лицензия нужна лечению и такси, но не обычным услугам', () => {
  const kind = (title, description = '') => { const r = docRuleOf({ category: 'services', title, description }); return r && r.rule.id; };
  for (const [t, d, k] of [['Сиделка', 'Делаю уколы', 'med'], ['Лечебный массаж', '', 'med'], ['Ремонт газовых колонок', '', 'gas'], ['Трансфер в аэропорт', '', 'pass'], ['Уничтожение тараканов', '', 'pest'],
    ['Массаж для отдыха', 'Расслабляющий', null], ['Грузовое такси', '', null], ['Уборка', 'С дезинфекцией поверхностей', null], ['Лечение деревьев', '', null], ['Ботокс для волос', '', null], ['Репетитор', 'Готовлю к ЕГЭ', null], ['Ремонт холодильников', 'Замена газа', null],
    ['Установка пластиковых окон', 'Замер и монтаж', null], ['Противопожарные двери и окна', 'Монтаж', 'fire'], ['Поверка счётчиков воды', 'На дому', 'verify'], ['Замена счётчиков воды', '', null], ['Экскурсии по Казани', '', 'guide'], ['Подбор туров', '', 'tour'], ['Организация турниров', '', null],
    ['Адвокат', '', 'lawyer'], ['Юрист', 'Консультации', null], ['Межевание участка', '', 'cadastre'], ['Установка ГБО', 'Газовое оборудование на авто', null], ['Лазерная эпиляция', '', 'med'], ['Шугаринг', '', null], ['ОСАГО', '', 'insure'], ['Обработка участка от клещей', '', 'pest'], ['Мойка окон', 'В отеле и офисе', null]]) assert.equal(kind(t, d), k, t);
  assert.equal(docRuleOf({ category: 'home', title: 'Книга «Лечебный массаж»', description: '' }), null, 'другие разделы — только скупка');
  assert.equal(docRuleOf({ category: 'personal', title: 'Скупка золота', description: '' }).rule.id, 'gold');
  assert.equal(docRuleOf({ category: 'personal', title: 'Продам золотое кольцо', description: '' }), null);
  assert.equal(docRuleOf({ category: 'jobs', title: 'Охранник', description: 'Работа в ЧОП' }), null);
  const stay = (subcategory, title, description = '') => { const r = docRuleOf({ category: 'realty', subcategory, title, description }); return r && r.rule.id; };
  assert.equal(stay('daily', 'Гостевой дом у моря'), 'stay'); assert.equal(stay('daily', 'Квартира', 'Рядом с гостиницей «Космос»'), null); assert.equal(stay('commercial', 'Гостиница, 20 номеров'), null);
  const soft = (t) => docRuleOf({ category: 'services', title: t, description: '' }).soft;
  assert.equal(soft('Вывоз мусора'), true); assert.equal(soft('Ветеринар на дом'), true); assert.equal(soft('Такси'), false);
  assert.match(noticeOf({ category: 'services', title: 'Банкротство физлиц', description: '' }), /повторное банкротство в течение пяти лет/);
});

test('без документа объявление не отправить; указал — уходит на проверку', async () => {
  const no = await ann.post('/api/listings', svc());
  assert.equal(no.status, 400); assert.equal(no.data.needDoc, 'med'); assert.match(no.data.error, /лицензия на медицинскую деятельность/);
  const hint = (await ann.post('/api/me/service-docs/check', svc())).data.need;
  assert.equal(hint.rule.id, 'med'); assert.deepEqual(hint.words, ['лечебный массаж']); assert.equal(hint.doc.status, '');
  assert.equal((await ann.post('/api/me/service-docs/check', svc({ title: 'Массаж для отдыха', description: 'Расслабляющий' }))).data.need, null);
  assert.equal((await ann.req('PUT', '/api/me/service-docs/med', { number: 'нет', holder: 'ИП Анна' })).status, 400);
  assert.equal((await ann.req('PUT', '/api/me/service-docs/med', { number: 'Л041-1', holder: 'ИП Анна' })).status, 200);
  assert.equal((await ann.post('/api/listings', svc({ title: 'Массаж для отдыха', description: 'Расслабляющий массаж спины в кабинете.' }))).status, 200, 'обычной услуге документ не нужен');
  const ok = await ann.post('/api/listings', svc()); assert.equal(ok.status, 200);
  const id = ok.data.id;

  // Пока не проверен: модератор не опубликует, покупатель плашки не увидит.
  const pub = await admin.post(`/api/admin/listings/${id}/restore`); assert.equal(pub.status, 400); assert.match(pub.data.error, /проверьте документ/);
  const d = (await admin.get(`/api/admin/listings/${id}`)).data.listing.needDoc;
  assert.equal(d.doc.number, 'Л041-1'); assert.equal(d.doc.status, 'pending');
  assert.equal((await guest.get(`/api/users/${(await ann.get('/api/me')).data.user.id}`)).data.user.docs, null);

  assert.equal((await admin.post(`/api/admin/service-docs/${d.doc.id}/decide`, { ok: true })).status, 200);
  assert.equal((await admin.post(`/api/admin/listings/${id}/restore`)).status, 200);
  const l = (await guest.get(`/api/listings/${id}`)).data;
  assert.equal(l.listing.doc.kind, 'med'); assert.match(l.listing.doc.warning, /противопоказания/); assert.equal(l.listing.needDoc, null);
  assert.equal(l.seller.docs.list[0].number, 'Л041-1'); assert.equal(l.seller.docs.list[0].holder, 'ИП Анна'); assert.equal(l.seller.docs.list.length, 1);
  assert.ok(!JSON.stringify(l).includes('service-files'), 'скан покупателям не отдаём');
  const cards = (await guest.get('/api/listings?category=services')).data.items;
  assert.equal(cards.find((x) => x.id === id).docOk, true);
});

test('лицензия относится только к своей услуге', async () => {
  const taxi = await ann.post('/api/listings', svc({ title: 'Трансфер в аэропорт', description: 'Встречу и довезу на минивэне, семь мест.' }));
  assert.equal(taxi.status, 400); assert.equal(taxi.data.needDoc, 'pass', 'медицинская лицензия на такси не действует');
  await ann.req('PUT', '/api/me/service-docs/pass', { number: '77-000001', holder: 'ИП Анна' });
  const id = (await ann.post('/api/listings', svc({ title: 'Трансфер в аэропорт', description: 'Встречу и довезу на минивэне, семь мест.' }))).data.id;
  const d = (await admin.get(`/api/admin/listings/${id}`)).data.listing.needDoc;
  // Не подходит — объявление возвращается с причиной.
  assert.equal((await admin.post(`/api/admin/service-docs/${d.doc.id}/decide`, { ok: false })).status, 400, 'без причины нельзя');
  const no = await admin.post(`/api/admin/service-docs/${d.doc.id}/decide`, { ok: false, reason: 'Номера нет в реестре' });
  assert.equal(no.data.returned, 1);
  const mine = (await ann.get(`/api/listings/${id}`)).data.listing;
  assert.equal(mine.status, 'rejected'); assert.match(mine.rejectReason, /Номера нет в реестре/); assert.equal(mine.needDoc.doc.status, 'rejected');
  assert.equal((await guest.get(`/api/listings/${id}`)).status, 404);
});

test('решает модератор: автора не держим, но без решения объявление не выйдет', async () => {
  const zed = await reg('Захар', 'zed@test.local'); const l = svc({ title: 'Вывоз мусора', description: 'Вывезу строительный мусор на Газели, помогу погрузить.' });
  const need = (await zed.post('/api/me/service-docs/check', l)).data.need; assert.equal(need.rule.id, 'waste'); assert.equal(need.soft, true);
  const r = await zed.post('/api/listings', l); assert.equal(r.status, 200);
  assert.equal((await admin.get(`/api/admin/listings/${r.data.id}`)).data.listing.needDoc.soft, true);
  assert.equal((await admin.post(`/api/admin/listings/${r.data.id}/restore`)).status, 400);
  assert.equal((await admin.post(`/api/admin/listings/${r.data.id}/waive-doc`)).status, 200);
  assert.equal((await admin.post(`/api/admin/listings/${r.data.id}/restore`)).status, 200);
  assert.equal((await guest.get(`/api/listings/${r.data.id}`)).data.listing.doc, null);
});

test('гид: нужна ссылка на запись в реестре, она видна в объявлении', async () => {
  const eva = await reg('Ева', 'eva@test.local'); const l = svc({ title: 'Экскурсии по Казани', description: 'Обзорные и пешие экскурсии по центру города.' });
  assert.equal((await eva.post('/api/listings', l)).data.needDoc, 'guide');
  const put = (link) => eva.req('PUT', '/api/me/service-docs/guide', { number: '16-0001', holder: 'Иванова Ева Петровна', link });
  assert.equal((await put('')).status, 400); assert.equal((await put('javascript:alert(1)')).status, 400);
  assert.equal((await put('https://example.ru/guide/1')).status, 200);
  const id = (await eva.post('/api/listings', l)).data.id;
  const d = (await admin.get(`/api/admin/listings/${id}`)).data.listing.needDoc.doc; assert.equal(d.link, 'https://example.ru/guide/1');
  await admin.post(`/api/admin/service-docs/${d.id}/decide`, { ok: true }); await admin.post(`/api/admin/listings/${id}/restore`);
  const r = (await guest.get(`/api/listings/${id}`)).data;
  assert.equal(r.listing.doc.entry.url, 'https://example.ru/guide/1'); assert.match(r.listing.doc.entry.text, /№ 16-0001, Иванова Ева Петровна/);
  assert.equal(r.seller.docs.list[0].lic, false);
});

test('банкротство: предупреждение по закону видно всем', async () => {
  const kir = await reg('Кирилл', 'kir@test.local');
  const id = (await kir.post('/api/listings', svc({ title: 'Банкротство физлиц', description: 'Сопровождение процедуры в суде и через МФЦ.' }))).data.id;
  await admin.post(`/api/admin/listings/${id}/restore`);
  assert.match((await guest.get(`/api/listings/${id}`)).data.listing.doc.warning, /Банкротство влечёт негативные последствия/);
});

test('файл видят только автор и модератор', async () => {
  const bob = await reg('Борис', 'bob@test.local');
  const up = await ann.post('/api/me/service-docs/med/file', { name: 'скан.png', data: `data:image/png;base64,${PNG_1PX}` });
  assert.equal(up.status, 200); const f = up.data.files[0];
  assert.equal((await ann.post('/api/me/service-docs/med/file', { name: 'x.html', data: 'data:text/html;base64,PGI+' })).status, 400);
  assert.equal((await ann.get(`/api/me/service-files/${f.id}`)).status, 200);
  assert.equal((await admin.get(`/api/admin/service-files/${f.id}`)).status, 200);
  assert.equal((await bob.get(`/api/me/service-files/${f.id}`)).status, 404);
  assert.ok([401, 403].includes((await bob.get(`/api/admin/service-files/${f.id}`)).status));
  assert.equal((await guest.get(`/api/me/service-files/${f.id}`)).status, 401);
  assert.equal((await bob.req('DELETE', `/api/me/service-files/${f.id}`)).status, 404);
});

test('модератор: запросить документ, снять требование; слова обманули', async () => {
  const id = (await ann.post('/api/listings', svc({ title: 'Массаж для отдыха', description: 'Спокойный расслабляющий массаж всего тела.' }))).data.id;
  assert.equal((await admin.post(`/api/admin/listings/${id}/restore`)).status, 200);
  assert.equal((await admin.post(`/api/admin/listings/${id}/request-doc`, { kind: 'edu', reason: 'Пришлите документ' })).status, 200);
  let l = (await ann.get(`/api/listings/${id}`)).data.listing;
  assert.equal(l.status, 'rejected'); assert.equal(l.needDoc.rule.id, 'edu'); assert.equal(l.needDoc.by, 'moderator');
  assert.equal((await ann.req('PATCH', `/api/listings/${id}`, svc({ title: 'Массаж для отдыха', description: 'Другой текст, но документ просил модератор.' }))).data.needDoc, 'edu');
  assert.equal((await admin.post(`/api/admin/listings/${id}/waive-doc`)).status, 200);
  l = await admin.post(`/api/admin/listings/${id}/restore`); assert.equal(l.status, 200);
});

test('официальные тексты помещаются, причина до 2000 знаков не обрезается', async () => {
  for (const t of [...FIX.map((x) => x.text), ...[...RULES, OTHER].map(docText)]) assert.ok(t.length <= REASON_MAX, `${t.length}`);
  const r = (await admin.get('/api/admin/reason-texts')).data; assert.equal(r.fix.length, 3); assert.equal(r.docs.length, RULES.length + 1);
  assert.ok([401, 403].includes((await ann.get('/api/admin/reason-texts')).status));
  const id = (await ann.post('/api/listings', svc({ title: 'Уборка квартир', description: 'Поддерживающая уборка раз в неделю.' }))).data.id;
  const reason = 'Длинная причина. '.repeat(110).trim(); assert.ok(reason.length > 1800);
  assert.equal((await admin.post(`/api/admin/listings/${id}/reject`, { reason })).status, 200);
  assert.equal((await ann.get(`/api/listings/${id}`)).data.listing.rejectReason, reason);
});
