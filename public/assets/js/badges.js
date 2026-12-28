// Значки продавца: тариф, галочка бренда, медаль «Один из первых», знаки доверия.
import { dateShort, html, raw } from './core.js';
import { ic } from './icons.js';

// 1.50.1: плашка тарифа (или «Официальный аккаунт») в строке плашек — вместо меток на обложке. Не ссылка.
// mine — в своём профиле ещё и срок: «Магазин Про · до 10 декабря», у бесплатного — «бесплатно до …».
export function planBadge(sh, plan = null, mine = false) {
  if (!sh) return '';
  if (sh.official) return html`<span class="pf-badge pf-tariff">Официальный аккаунт</span>`;
  const name = sh.plan === 'pro' ? 'Магазин Про' : 'Магазин';
  const until = mine && plan ? ` · ${plan.trial ? 'бесплатно\u00a0' : ''}до\u00a0${new Date(plan.until).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }).replace(' ', '\u00a0')}` : ''; // срок не разрывается
  return html`<span class="pf-badge pf-tariff">${ic('store', 13, 2.2)} ${name}${until}</span>`;
}

// Значки доверия продавца: «Телефон подтверждён», «ИП проверен» / «Компания проверена».
// 1.45.0: объёмная цветная галочка проверенного бренда (товарный знак сверен с реестром Роспатента) — рядом с именем.
// У каждого значка свои id градиентов: общие id ломаются, если первый значок на странице скрыт.
let sealN = 0;
const SEAL_PATH = 'M12 1L14.48 2.73L17.5 2.47L18.79 5.21L21.53 6.5L21.27 9.52L23 12L21.27 14.48L21.53 17.5L18.79 18.79L17.5 21.53L14.48 21.27L12 23L9.52 21.27L6.5 21.53L5.21 18.79L2.47 17.5L2.73 14.48L1 12L2.73 9.52L2.47 6.5L5.21 5.21L6.5 2.47L9.52 2.73Z';
export function verifiedSeal(size = 20) {
  const k = `vs${++sealN}`;
  return raw(`<svg class="vseal" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><defs>
    <linearGradient id="${k}a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5FE0FF"/><stop offset=".45" stop-color="#2F8BFF"/><stop offset="1" stop-color="#5B3DF5"/></linearGradient>
    <linearGradient id="${k}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <path d="${SEAL_PATH}" transform="translate(0 .9)" fill="#2A1F8F" opacity=".45" stroke="#2A1F8F" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="${SEAL_PATH}" fill="url(#${k}a)" stroke="url(#${k}a)" stroke-width="1.6" stroke-linejoin="round"/>
    <ellipse cx="11" cy="7.4" rx="7" ry="4.2" fill="url(#${k}b)"/>
    <path d="M7.6 12.6l3 3 6-6.4" fill="none" stroke="#1B2A8A" stroke-opacity=".35" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 .7)"/>
    <path d="M7.6 12.6l3 3 6-6.4" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
}
// Имя с галочкой — только у проверенного бренда (товарный знак из реестра Роспатента).
// 1.49.0: последнее слово и галочка не разрываются — галочка не уходит одна на новую строку.
// 1.50.0: у официального аккаунта Торганы — та же галочка, что у «Поддержки Торганы».
export const nameSeal = (name, b) => {
  if (!(b && (b.official || b.tm))) return name;
  const n = String(name); const cut = n.lastIndexOf(' ') + 1;
  const title = b.official ? 'Официальный аккаунт Торганы' : `Проверенный бренд «${b.tm.name}» — товарный знак № ${b.tm.number} в реестре Роспатента`;
  return html`${n.slice(0, cut)}<span class="ns-tail">${n.slice(cut)}<span class="name-seal" title="${title}">${verifiedSeal(22)}</span></span>`;
};
export const trustBadges = (b) => (b ? html`${b.shop ? html`<span class="pf-badge dark">${ic('store', 13, 2)} Магазин</span>` : ''}${b.tm ? html`<span class="pf-badge seal" title="Товарный знак «${b.tm.name}», свидетельство Роспатента № ${b.tm.number}">${verifiedSeal(15)} Проверенный бренд</span>` : ''}${b.biz ? html`<span class="pf-badge ok" title="${b.biz.name}">${ic('shield', 13, 2)} ${{ 'ИП': 'ИП проверен', 'Самозанятый': 'Самозанятый' }[b.biz.kind] || 'Компания проверена'}</span>` : ''}${b.phone ? html`<span class="pf-badge ok">${ic('check', 13, 2.4)} Телефон подтверждён</span>` : ''}` : '');

/** Аккаунт удалён или скрыт (1.142.0): кто это сделал — рядом с именем в списке и в карточке. */
export const offBadge = (u) => (!u.off ? '' : u.off.by === 'moderator' ? html`<span class="pf-badge bad">${ic('trash', 13, 2)} ${u.deletedAt ? 'Стёрт' : 'Удалён'} модератором</span>`
  : u.deletedAt ? html`<span class="pf-badge">${ic('trash', 13, 2)} Удалил аккаунт</span>` : u.off.deleteAt ? html`<span class="pf-badge warn">${ic('trash', 13, 2)} Удалится ${dateShort(u.off.deleteAt)}</span>` : html`<span class="pf-badge">${ic('eyeOff', 13, 2)} Скрыл профиль</span>`);
