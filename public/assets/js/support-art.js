// Рисунок поддержки (29.12, «измени дизайн с нуля»): собеседник — облачко с улыбкой на пустом чате. Глянец — как у фигур входа
// (figures.js). Лицо опускается к полю, пока человек пишет (.sq-writing). То же — в приложении.
import { raw } from './core.js';

export const buddy = () => raw(`<svg class="sq-buddy" viewBox="0 0 132 122" aria-hidden="true"><defs>
    <linearGradient id="sqb" x1=".2" y1="0" x2=".8" y2="1"><stop stop-color="#6b86f5"/><stop offset=".55" stop-color="#2f4fd8"/><stop offset="1" stop-color="#2440b4"/></linearGradient>
    <linearGradient id="sqc" x1=".2" y1="0" x2=".8" y2="1"><stop stop-color="#ff8f84"/><stop offset="1" stop-color="#f4493c"/></linearGradient></defs>
  <path d="M104 4c14 0 25 9.500 25 22 0 7-3.500 13-9 17l1.500 10c.300 2-1.800 3.400-3.500 2.300L108 48.500c-14.500 1-29-7.500-29-22.500 0-12.500 11-22 25-22z" fill="url(#sqc)"/>
  <path d="M60 14c33 0 56 20 56 47s-23 47-56 47c-6 0-11.500-.700-16.700-2L21 118.500c-3 1.700-6.500-1-5.600-4.300l4.300-16.500C9.500 89 4 76 4 61c0-27 23-47 56-47z" fill="url(#sqb)"/>
  <path d="M24 38c8-10.500 21-15.500 35-15.500" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="6" stroke-linecap="round"/>
  <g class="sq-look"><g fill="#fff"><ellipse cx="43" cy="56" rx="6" ry="8"/><ellipse cx="77" cy="56" rx="6" ry="8"/></g><path d="M40 74c4.500 9 12 13 20 13s15.500-4 20-13" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/></g></svg>`);
