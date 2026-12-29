// Согласие показывать имя, фото и объявления всем: спрашиваем один раз — перед первым объявлением или отзывом (30.12, владелец: «Давай Б»).
// На сервере — lib/agree.js, в приложении — AgreePublic.swift, документ — /page/public.
import { $, S, html } from './core.js';
import { ic } from './icons.js';
import { EASE, an } from './motion.js';

const need = () => !!S.user && S.user.publicOk === false;
const box = (root) => $('[data-agree] .ac-box', root);
const NOTE = 'Спрашиваем один раз. Почту и телефон не показываем.';

/** what — «объявления» или «отзывы». Уже согласился — ничего не показываем. */
export const agreeRow = (what) => (need() ? html`<div class="agree" data-agree><button type="button" class="ac-box" aria-pressed="false" aria-label="Разрешаю показывать всем моё имя, фото профиля и ${what}">${ic('check', 14, 3.4)}</button>
  <span>Разрешаю <a href="/page/public" target="_blank">показывать всем</a> моё имя, фото профиля и ${what}<small role="status">${NOTE}</small></span></div>` : '');
const mark = (b, bad) => { const a = b.closest('.agree'); a.classList.toggle('bad', bad); $('small', a).textContent = bad ? 'Отметьте — без этого показывать нельзя.' : NOTE; };
export function bindAgree(root, changed = () => {}) { const b = box(root); if (b) b.onclick = () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); mark(b, false); changed(); }; }
export const agreed = (root) => { const b = box(root); return !b || b.getAttribute('aria-pressed') === 'true'; };
/** Поле запроса: { public: true } — только когда спрашивали. */
export const agreeBody = () => (need() ? { public: true } : {});
export const agreeSent = () => { if (S.user) S.user.publicOk = true; };
/** Нажали «Отправить» без галочки: показываем её и вздрагиваем. */
export function agreeNudge(root) {
  const b = box(root); if (!b) return;
  mark(b, true); b.scrollIntoView({ block: 'center', behavior: 'smooth' }); b.focus({ preventScroll: true });
  an(b.closest('.agree'), { transform: [0, -6, 5, -3, 2, 0].map((x) => `translateX(${x}px)`) }, 380, EASE, 240);
}
