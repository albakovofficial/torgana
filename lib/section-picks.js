'use strict';

const { SUBCATS } = require('./taxonomy');

// 23.12 (вариант А, выбор владельца): страница раздела — шапка, «Быстрый подбор», лента.
// Здесь — что спрашивает «Быстрый подбор» в каждом разделе. Общее для сайта и приложения
// (уходит в /api/config как sectionPicks), чтобы страницы были одинаковыми.
// Поля: sub — выбор подраздела; attr — характеристика-список подраздела (key; when — только в этом подразделе);
// attrMin — число «от» (a_<key>_min); max / min — цена до / от. tabs — вкладки над полями, каждая — свой подраздел.
// 24.12 (владелец): по умолчанию — «Все подразделы»; выбрали подраздел — лента и число только по нему,
// и появляются его поля (марка, год, комнаты…) — для каждого подраздела свои, из справочника характеристик.
// Полки подразделов и подборок на странице нет (23.12, владелец).
const MAX_ATTRS = 3;
// Числа, у которых в подборе есть смысл «от»: год, площадь, участок, гости. Остальные числа — только в «Фильтрах».
const FROM = { year: 'Год от', built: 'Год постройки от', area: 'Площадь от, м²', land: 'Участок от, сот.', guests: 'Гостей от' };

// В справочнике подписи — для продавца («Что продаёте»); в подборе спрашиваем покупателя.
const buyerLabel = (f) => (/^Что (продаёте|делаете)/.test(f.label) ? (f.key === 'service' ? 'Услуга' : 'Тип') : f.label);

const SECTIONS = {
  realty: { tabs: [['Купить', 'flats'], ['Снять', 'flats_rent'], ['Посуточно', 'daily']] },
  jobs: { price: { type: 'min', label: 'Зарплата от' } },
  services: { subLabel: 'Что нужно' }
};

// Поля подраздела для подбора: первые списки и числа «от» из его характеристик (цвет — только в «Фильтрах»).
function subFields(sub) {
  return (sub.fields || [])
    .filter((f) => !f.nofilter && f.key !== 'color' && ((f.type === 'select' && f.options && f.options.length) || (f.type === 'number' && FROM[f.key])))
    .slice(0, MAX_ATTRS)
    .map((f) => (f.type === 'select'
      ? { type: 'attr', key: f.key, label: buyerLabel(f), when: sub.id }
      : { type: 'attrMin', key: f.key, label: FROM[f.key], when: sub.id }));
}

function sectionOf(cat) {
  const s = SECTIONS[cat] || {};
  const subs = SUBCATS[cat] || [];
  const price = s.price || { type: 'max', label: 'Цена до' };
  return {
    ...(s.tabs ? { tabs: s.tabs } : {}),
    fields: [{ type: 'sub', label: s.subLabel || 'Что ищете' }, ...subs.flatMap(subFields), price],
    // picks: [] — для приложения 2.1 (190–191): там поле обязательное, без него не прочитается весь /api/config.
    picks: []
  };
}

function sectionPicks(categories) {
  return Object.fromEntries(categories.map((c) => [c.id, sectionOf(c.id)]));
}

module.exports = { sectionPicks };
