// В Торгане ли человек сейчас и когда был (28.12, владелец) — видит только модератор. Считает сервер: lib/presence.js.
import { ava, html, when } from './core.js';

const last = (s) => { const m = Math.floor((Date.now() - s.at) / 60000); return m < 60 ? `${Math.max(2, m)} мин назад` : when(s.at); };
/** «в сети» · «был(а) 5 мин назад» · «был(а) вчера в 14:20» · «ещё не заходил(а)». */
export const seenText = (s) => (!s ? 'ещё не заходил(а)' : s.online ? 'в сети' : `был(а) ${last(s)}`);
/** Строка «В Торгане» в карточке: «сейчас, в приложении» · «вчера в 14:20, на сайте». */
export const seenFull = (s) => (s ? `${s.online ? 'сейчас' : last(s)}, ${s.app ? 'в приложении' : 'на сайте'}` : 'ещё не заходил(а)');
/** Аватарка с зелёной точкой, если человек сейчас здесь. */
export const avaSeen = (u, s, cls = '') => html`<span class="seen-ava ${cls} ${s && s.online ? 'on' : ''}"${s && s.online ? html` title="В сети"` : ''}>${ava(u, cls)}</span>`;
export const seenLine = (s) => html`<span class="seen ${s && s.online ? 'on' : ''}">${seenText(s)}</span>`;
