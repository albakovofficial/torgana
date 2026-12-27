// Приглашение в приложение (27.12, владелец: «скачивание приложения»): только iPhone в браузере, не в самом приложении.
// Полоска вверху главной и кнопка после публикации объявления. Закрыл — месяц не показываем.
// Любое нажатие на App Store, и в подвале тоже, уходит целью appstore_click в Метрику (если человек согласился на cookie).
import { $, NATIVE, html } from './core.js';
import { ic } from './icons.js';
import { metrikaGoal } from './layout.js';

export const APP_STORE = 'https://apps.apple.com/ru/app/torgana/id6833858954';
const KEY = 'tg_app_bar'; const MONTH = 30 * 86400000;
export const onIphone = !NATIVE && /iPhone|iPod/.test(navigator.userAgent);
const hiddenNow = () => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < MONTH; } catch { return true; } };
const hide = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* приватный режим */ } };

export const storeGoal = () => metrikaGoal('appstore_click');
export function openStore() { storeGoal(); location.href = APP_STORE; }

export function appBar(host) {
  if (!onIphone || !host || hiddenNow()) return;
  host.insertAdjacentHTML('afterbegin', String(html`<aside class="app-bar" aria-label="Приложение Торгана">
    <img src="/assets/icons/icon-192.png" alt="" width="44" height="44">
    <span><b>Торгана для iPhone</b><small>Бесплатно в App Store</small></span>
    <button type="button" class="ab-go" data-ab-go>Скачать</button>
    <button type="button" class="ab-x" data-ab-x aria-label="Закрыть">${ic('close', 16, 2.4)}</button></aside>`));
  const bar = $('.app-bar', host);
  $('[data-ab-go]', bar).onclick = openStore;
  $('[data-ab-x]', bar).onclick = () => { hide(); bar.remove(); };
}
