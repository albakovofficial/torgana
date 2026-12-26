// Движение карточек с фигурами (authcard.js, figdone.js): пружины, кривые и короткая запись анимаций.
export const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const pause = (ms) => new Promise((r) => { setTimeout(r, reduced() ? Math.min(ms, 60) : ms); });

// Пружины кривой linear(): soft — без перелёта, pop — с лёгким перелётом. Старый браузер — близкая кривая Безье.
const spring = (z, w) => { const p = []; for (let i = 0; i <= 40; i++) { const t = i / 40, d = w * Math.sqrt(Math.max(1 - z * z, 1e-6)); p.push(i === 40 ? 1 : +(1 - Math.exp(-z * w * t) * (Math.cos(d * t) + z * w / d * Math.sin(d * t))).toFixed(4)); } return `linear(${p})`; };
const lin = !!window.CSS && CSS.supports('transition-timing-function', 'linear(0, 1)');
export const SOFT = lin ? spring(0.999, 8.5) : 'cubic-bezier(.2,.85,.25,1)', POP = lin ? spring(0.6, 11) : 'cubic-bezier(.3,1.5,.5,1)', EASE = 'cubic-bezier(.4,0,.2,1)', DRAW = 'cubic-bezier(.3,.7,.3,1)';
export const an = (el, kf, ms, easing = SOFT, delay = 0) => el.animate(kf, { duration: reduced() ? 1 : ms, easing, delay: reduced() ? 0 : delay, fill: 'both' });
export const cur = (el, p) => getComputedStyle(el)[p];
export const fade = (el, to, ms = 200, d = 0) => an(el, { opacity: [cur(el, 'opacity'), to] }, ms, EASE, d);
