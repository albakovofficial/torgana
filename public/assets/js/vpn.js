// Окно «Выключите VPN» с кнопкой «Повторить попытку». С 26.12 выключено (решение владельца: входить можно и с VPN);
// включает его сервер — /api/config, vpnWall (VPN_WALL=1).
// Браузер не говорит сайту, включён ли VPN. Признак: часы на устройстве российские, а адрес — нет. Поэтому гости из других
// стран (часы местные) и поисковики окна не видят. В приложении проверка точнее — на самом iPhone (Native/VpnCheck.swift).
import { $, NATIVE, S, api, html } from './core.js';
import { figure, morph } from './figdone.js';

const RU_ZONES = new Set(['Europe/Moscow', 'Europe/Kaliningrad', 'Europe/Samara', 'Europe/Saratov', 'Europe/Astrakhan', 'Europe/Ulyanovsk', 'Europe/Volgograd', 'Europe/Kirov', 'Europe/Simferopol',
  'Asia/Yekaterinburg', 'Asia/Omsk', 'Asia/Novosibirsk', 'Asia/Barnaul', 'Asia/Tomsk', 'Asia/Novokuznetsk', 'Asia/Krasnoyarsk', 'Asia/Irkutsk', 'Asia/Chita', 'Asia/Yakutsk', 'Asia/Khandyga',
  'Asia/Vladivostok', 'Asia/Ust-Nera', 'Asia/Magadan', 'Asia/Sakhalin', 'Asia/Srednekolymsk', 'Asia/Kamchatka', 'Asia/Anadyr', 'W-SU']);
const ruClock = () => { try { return RU_ZONES.has(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch { return false; } };

/** Включён ли VPN: спрашиваем сервер, только если часы российские. */
export async function vpnOn() {
  if (NATIVE || !ruClock()) return false;
  const r = await api('GET', '/api/net');
  return r.wall && !r.ru;
}

// Чат поддержки — внутри Торганы, с VPN до него не дойти: пишем на почту поддержки, без неё — ВКонтакте.
const support = () => (S.config.supportEmail ? `mailto:${S.config.supportEmail}?subject=${encodeURIComponent('Торгана не открывается')}` : 'https://vk.com/torganaofficial');

export function vpnWall() {
  if ($('.vpn-wall')) return;
  const el = document.createElement('div');
  el.className = 'vpn-wall'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'vpn-t');
  el.innerHTML = String(html`<div class="vpn-box" tabindex="-1"><div data-fig></div>
    <h1 id="vpn-t">Похоже, включён VPN</h1><p data-sub>С ним Торгана не открывается. Отключите его и вернитесь сюда.</p>
    <button type="button" class="btn btn-accent">Повторить попытку</button><a class="btn btn-soft" href="${support()}">Поддержка</a><p class="vpn-note" role="status"></p></div>`);
  document.body.append(el);
  document.documentElement.style.overflow = 'hidden';
  const box = $('.vpn-box', el); const b = $('button', el); const note = $('.vpn-note', el); const title = $('h1', el);
  const f = figure($('[data-fig]', el), 'net');
  box.focus({ preventScroll: true });
  b.onclick = async () => {
    note.textContent = '';
    try {
      await morph(b, async () => { if (await vpnOn()) throw new Error('VPN всё ещё работает'); });
      title.textContent = 'Всё в порядке'; $('[data-sub]', el).textContent = 'Открываем Торгану.'; f.check(false);
      location.reload();
    } catch (e) { // VPN включён или нет связи
      const on = e.message === 'VPN всё ещё работает';
      title.textContent = on ? 'VPN ещё включён' : 'Нет связи'; note.textContent = on ? e.message : 'Проверьте интернет'; f.cross();
    }
  };
}

/** Включили VPN, пока страница открыта: проверяем, когда к ней вернулись, — не чаще раза в минуту. */
export function watchVpn() {
  let last = Date.now();
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 60000) return;
    last = Date.now();
    try { if (await vpnOn()) vpnWall(); } catch { /* нет связи — проверим в следующий раз */ }
  });
}
