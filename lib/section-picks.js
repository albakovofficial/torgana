'use strict';

// 23.12 (вариант А, выбор владельца): страница раздела — шапка, «Быстрый подбор», подразделы, подборки, лента.
// Здесь — что спрашивает «Быстрый подбор» в каждом разделе и какие подборки показать. Общее для сайта и приложения
// (уходит в /api/config как sectionPicks), чтобы страницы были одинаковыми.
// Поля: sub — выбор подраздела; attr — характеристика-список подраздела (key; when — только в этом подразделе);
// attrMin — число «от» (a_<key>_min); max / min — цена до / от. tabs — вкладки над полями, каждая — свой подраздел.
// Подборки: near (Рядом, нужен город), new (Новые), delivery (С доставкой), trusted (Рейтинг 4,5+), bargain (Торг уместен).
const DEFAULT = { fields: [{ type: 'sub', label: 'Что ищете' }, { type: 'max', label: 'Цена до' }], picks: ['near', 'new', 'delivery', 'trusted'] };
const LOCAL = ['near', 'new', 'trusted', 'bargain'];

const SECTION_PICKS = {
  transport: {
    fields: [{ type: 'sub', label: 'Что ищете', def: 'cars' }, { type: 'attr', key: 'brand', label: 'Марка', when: 'cars' },
      { type: 'max', label: 'Цена до' }, { type: 'attrMin', key: 'year', label: 'Год от', when: 'cars' }],
    picks: ['near', 'new', 'trusted', 'bargain']
  },
  realty: {
    tabs: [['Купить', 'flats'], ['Снять', 'flats_rent'], ['Посуточно', 'daily']],
    fields: [{ type: 'attr', key: 'rooms', label: 'Комнат' }, { type: 'max', label: 'Цена до' }],
    picks: LOCAL
  },
  jobs: {
    tabs: [['Ищу работу', 'vacancies'], ['Ищу сотрудников', 'resumes'], ['Подработка', 'parttime']],
    fields: [{ type: 'attr', key: 'schedule', label: 'График' }, { type: 'min', label: 'Зарплата от' }],
    picks: ['near', 'new', 'trusted']
  },
  services: { fields: [{ type: 'sub', label: 'Что нужно' }, { type: 'max', label: 'Цена до' }], picks: LOCAL },
  animals: { ...DEFAULT, picks: ['near', 'new', 'trusted', 'bargain'] },
  business: { ...DEFAULT, picks: LOCAL }
};

// Для всех разделов из списка: свои настройки или общие.
function sectionPicks(categories) {
  return Object.fromEntries(categories.map((c) => [c.id, SECTION_PICKS[c.id] || DEFAULT]));
}

module.exports = { sectionPicks };
