'use strict';

// 23.12 (вариант А, выбор владельца): страница раздела — шапка, «Быстрый подбор», лента.
// Здесь — что спрашивает «Быстрый подбор» в каждом разделе. Общее для сайта и приложения
// (уходит в /api/config как sectionPicks), чтобы страницы были одинаковыми.
// Поля: sub — выбор подраздела; attr — характеристика-список подраздела (key; when — только в этом подразделе);
// attrMin — число «от» (a_<key>_min); max / min — цена до / от. tabs — вкладки над полями, каждая — свой подраздел.
// Полки подразделов на странице раздела нет (23.12, владелец): все подразделы — в «Что ищете» или во вкладках.
// Подборок нет (23.12, владелец): повторяли сортировку и фильтры.
const DEFAULT = { fields: [{ type: 'sub', label: 'Что ищете' }, { type: 'max', label: 'Цена до' }] };

const SECTION_PICKS = {
  transport: {
    fields: [{ type: 'sub', label: 'Что ищете', def: 'cars' }, { type: 'attr', key: 'brand', label: 'Марка', when: 'cars' },
      { type: 'max', label: 'Цена до' }, { type: 'attrMin', key: 'year', label: 'Год от', when: 'cars' }]
  },
  realty: {
    tabs: [['Купить', 'flats'], ['Снять', 'flats_rent'], ['Посуточно', 'daily']],
    // 23.12 (владелец): вкладки — главное, остальные подразделы (комнаты, дома, участки…) — в «Что ищете»; полки на странице нет.
    fields: [{ type: 'sub', label: 'Что ищете' }, { type: 'attr', key: 'rooms', label: 'Комнат' }, { type: 'max', label: 'Цена до' }]
  },
  jobs: {
    tabs: [['Ищу работу', 'vacancies'], ['Ищу сотрудников', 'resumes'], ['Подработка', 'parttime']],
    fields: [{ type: 'attr', key: 'schedule', label: 'График' }, { type: 'min', label: 'Зарплата от' }]
  },
  services: { fields: [{ type: 'sub', label: 'Что нужно' }, { type: 'max', label: 'Цена до' }] },
  animals: DEFAULT,
  business: { ...DEFAULT }
};

// Для всех разделов из списка: свои настройки или общие. picks: [] — для приложения 2.1 (190): там поле обязательное,
// без него не прочитается весь /api/config; пустой список там же прячет подборки.
function sectionPicks(categories) {
  return Object.fromEntries(categories.map((c) => [c.id, { ...(SECTION_PICKS[c.id] || DEFAULT), picks: [] }]));
}

module.exports = { sectionPicks };
