// «Где товар?» (26.12): улица или район объявления — поиск и карта с меткой посередине. Карта Яндекса — в той же
// рамке-песочнице (/map-frame), что и на странице поиска: она присылает только точку и название улицы.
// Карта не подключена или не загрузилась — место можно написать словами, метка останется у метро или в центре города.
import { $, S, api, html } from './core.js';
import { ic } from './icons.js';
import { openModal, toast } from './ui.js';

export async function placePick({ city, text = '', point = null }, done) {
  let at = point; let wait = null; let typed = false; // typed — человек пишет сам: название с карты его текст не перебивает
  const map = !!S.config.maps;
  const town = map && !at ? (await api('GET', `/api/cities/center?city=${encodeURIComponent(city)}`).catch(() => ({}))).at : null;
  openModal(String(html`<h2>Где товар?</h2><p class="muted pp-note">Улица или район. Номер дома не нужен: покупатели увидят место примерно.</p>
    <form class="pp-find"><div class="ed-icon-input">${ic('pin', 18)}<input class="input" id="pp-text" maxlength="80" autocomplete="off" aria-label="Улица или район" placeholder="Например: Невский проспект" value="${text}"></div>
      ${map ? html`<button class="btn btn-soft">Найти</button>` : ''}</form>
    ${map ? html`<div class="map-box pp-map"><iframe class="map-frame" src="/map-frame" title="Место на карте" sandbox="allow-scripts" referrerpolicy="strict-origin-when-cross-origin"></iframe>
      <div class="map-state">${ic('pin', 22, 2)}<span>Загружаем карту…</span></div></div>` : ''}
    <div class="pp-end">${text || point ? html`<button type="button" class="btn btn-soft" data-clear>Убрать место</button>` : ''}<button type="button" class="btn btn-accent" data-ok>Готово</button></div>`), (m, close) => {
    const input = $('#pp-text', m); const fr = $('.map-frame', m); const state = $('.map-state', m);
    const send = (x) => { if (fr && fr.contentWindow) fr.contentWindow.postMessage(x, '*'); };
    const start = point || town;
    const onMsg = (e) => {
      if (!fr || !fr.isConnected) { window.removeEventListener('message', onMsg); return; }
      const d = e.data;
      if (e.source !== fr.contentWindow || !d || typeof d !== 'object') return;
      if (d.type === 'ready') { state.classList.add('hidden'); send({ type: 'pick', center: start ? [start.lat, start.lng] : null, zoom: point ? 15 : 12, q: point ? '' : text && `${city}, ${text}` }); }
      else if (d.type === 'place' && Number.isFinite(d.lat) && Number.isFinite(d.lng)) { at = { lat: d.lat, lng: d.lng }; if (d.moved) typed = false; if (wait) wait(); }
      else if (d.type === 'name' && !typed && typeof d.text === 'string' && d.text) input.value = d.text.slice(0, 80);
      else if (d.type === 'nofind') wait ? wait() : toast('На карте не нашлось — подвиньте карту сами', true);
      else if (d.type === 'error') state.querySelector('span').textContent = 'Карта не загрузилась — напишите место словами';
    };
    if (fr) window.addEventListener('message', onMsg);
    input.oninput = () => { typed = true; };
    $('.pp-find', m).onsubmit = (e) => { e.preventDefault(); const q = input.value.trim(); if (map && q) { typed = false; send({ type: 'find', q: `${city}, ${q}` }); } };
    // Написали улицу и сразу «Готово» — сначала находим её на карте, не вышло за три секунды — сохраняем как есть.
    $('[data-ok]', m).onclick = (e) => {
      const q = input.value.trim(); let over = false;
      const end = () => { if (over) return; over = true; close(); done({ text: input.value.trim(), point: at }); };
      if (!typed || !q || !state || !state.classList.contains('hidden')) { end(); return; }
      e.currentTarget.disabled = true; wait = end; setTimeout(end, 3000); send({ type: 'find', q: `${city}, ${q}` });
    };
    const cl = $('[data-clear]', m); if (cl) cl.onclick = () => { close(); done({ text: '', point: null }); };
  });
}
