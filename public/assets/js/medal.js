// Медаль и сетка, как на бланках: зелёная — проверенные документы (1.144.0), синяя — статус продавца (1.146.0).
import { raw } from './core.js';
const curve = (n, at) => { let d = ''; for (let t = 0; t <= n; t += 1) { const [x, y] = at(t / n); d += `${t ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; } return d; };
export const mesh = (w, h, n = 9) => raw(`<span class="dv-net" aria-hidden="true"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${Array.from({ length: n }, (_, k) => `<path d="${curve(60, (t) => [t * w, h / 2 + h * 0.42 * (0.55 + 0.45 * Math.sin(t * Math.PI * 3)) * Math.sin(t * Math.PI * 5 + (k * Math.PI * 2) / n)])}"/>`).join('')}</svg></span>`);
const ROSE = Array.from({ length: 4 }, (_, k) => `<path d="${curve(120, (t) => { const a = t * Math.PI * 2; const r = 26.5 + 4 * Math.sin(a * 12 + (k * Math.PI) / 2); return [32 + r * Math.cos(a), 32 + r * Math.sin(a)]; })}Z"/>`).join('');
const GLYPH = { doc: '<path class="dv-check" d="M23.5 32.8l6 6 11.5-12.6"/>', self: '<circle cx="32" cy="26.6" r="4.9"/><path d="M22.8 41c1.2-5.2 4.8-7.6 9.2-7.6s8 2.4 9.2 7.6"/>',
  ip: '<rect x="21.5" y="27" width="21" height="14" rx="2.8"/><path d="M28 27v-1.6c0-1.6 1-2.6 2.6-2.6h2.8c1.6 0 2.6 1 2.6 2.6V27M21.5 33.2h21"/>',
  org: '<path d="M23.5 42V24.6c0-1.2.8-2 2-2h8c1.2 0 2 .8 2 2V42M35.5 30h4c1.2 0 2 .8 2 2v10M21 42h22M28 28h3M28 33h3M28 38h3"/>' };
let medalN = 0; // у каждой медали свой градиент: общий ломается, если первая на странице скрыта
export function docMedal(size = 56, kind = 'doc') {
  if (kind === 'priv') return raw(`<svg class="dv-medal priv" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28"/><g><circle cx="32" cy="25" r="6.6"/><path d="M19.5 45c1.6-7.2 6.6-10.4 12.5-10.4S42.9 37.800 44.5 45"/></g></svg>`); // частное лицо: без узора, чтобы не спутать с проверкой
  const [c1, c2, c3] = kind === 'doc' ? ['#2FB98A', '#0F7A58', '#0A5440'] : ['#6F8CFF', '#2845C8', '#1A2E8C'];
  const g = `dv${++medalN}`;
  return raw(`<svg class="dv-medal${kind === 'doc' ? '' : ' st'}" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${c1}"/><stop offset=".55" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></linearGradient></defs>
    <circle class="dv-base" cx="32" cy="32" r="30.5"/><g class="dv-rose">${ROSE}</g><circle cx="32" cy="32" r="21.5" fill="url(#${g})"/><circle cx="32" cy="32" r="18.6" fill="none" stroke="#fff" stroke-opacity=".38"/>
    <g class="dv-glyph">${GLYPH[kind]}</g></svg>`);
}
