'use strict';
// 1.75.0: имена, которыми нельзя назваться, — чтобы никто не выдавал себя за Торгану и её сотрудников
// («Поддержка Торганы», «Модератор», «Служба безопасности»). Сравниваем «скелет» имени: нижний регистр,
// латиница → похожая кириллица, 0 → о, без пробелов и знаков — так ловится и «Пoддержка» с латинской o, и «T0rgana».
const LAT = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у', 0: 'о', 3: 'з' };
const skeleton = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[abcehkmoptxy03]/g, (c) => LAT[c]).replace(/[^а-яa-z]/g, '');
const RESERVED = ['торгана', 'torgana', 'поддержк', 'support', 'модератор', 'moderator', 'администрац', 'administrat', 'безопасност', 'security', 'официальн']
  .map(skeleton);

const isReservedName = (name) => { const k = skeleton(name); return RESERVED.some((w) => k.includes(w)); };
const RESERVED_TEXT = 'Так назваться нельзя: «Торгана», «Поддержка», «Модератор» и «Служба безопасности» — только у официального аккаунта.';

module.exports = { isReservedName, RESERVED_TEXT };
