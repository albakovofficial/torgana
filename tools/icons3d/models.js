const P = Math.PI;
import { A } from './m1.js'; import { B } from './m2.js'; import { D } from './m3.js';
export const M = { ...A, ...B, ...D,
  all: (k) => { for (const [x, y, c] of [[-.75, 2.25, 'blue'], [.75, 2.25, 'orange'], [-.75, .75, 'teal'], [.75, .75, 'red']]) k.box(1.3, 1.3, .8, c, [x, y, 0], [0, 0, 0], .36); },
  cars: (k) => { // седан
    k.ext((s) => { s.moveTo(-2, .1); s.lineTo(-2.02, .55); s.quadraticCurveTo(-1.95, .8, -1.55, .84); s.lineTo(1.7, .86); s.quadraticCurveTo(2, .84, 2, .5); s.lineTo(1.98, .1); s.closePath(); }, 1.7, 'red', [0, .25, 0], [0, 0, 0], .13);
    k.ext((s) => { s.moveTo(-1.05, 0); s.lineTo(-.5, .62); s.quadraticCurveTo(-.4, .7, -.2, .7); s.lineTo(.75, .7); s.quadraticCurveTo(.95, .7, 1.05, .6); s.lineTo(1.5, 0); s.closePath(); }, 1.5, 'navy', [0, 1.1, 0], [0, 0, 0], .1);
    k.box(1.35, .16, 1.42, 'red', [.27, 1.86, 0], [0, 0, 0], .08); k.box(.14, .74, 1.56, 'red', [.3, 1.44, 0], [0, 0, 0], .05);
    for (const x of [-1.2, 1.2]) for (const z of [-.82, .82]) k.wheel(x, .4, z, .42, .34);
    for (const z of [-.55, .55]) { k.ball(.17, 'white', [-2.08, .86, z], [.6, 1, 1.2]); k.ball(.13, 'orange', [2.1, .85, z], [.6, 1, 1.2]); }
    for (const z of [-.87, .87]) { k.box(.26, .07, .06, 'steel', [.62, .92, z], [0, 0, 0], .03); k.box(.26, .07, .06, 'steel', [-.38, .92, z], [0, 0, 0], .03); k.box(2, .1, .1, 'navy', [0, .32, z], [0, 0, 0], .04); k.box(.16, .16, .26, 'red', [-.72, 1.24, z * 1.08], [0, 0, 0], .06); }
    k.box(.1, .2, .7, 'navy', [-2.05, .72, 0], [0, 0, 0], .05); k.box(.05, .16, .42, 'white', [-2.21, .48, 0], [0, 0, 0], .02);
    k.box(.14, .18, 1.5, 'steel', [-2.12, .48, 0], [0, 0, 0], .06);
  },
  moto: (k) => { // скутер
    for (const x of [-1.35, 1.25]) k.wheel(x, .5, 0, .5, .3);
    k.tube([[-1.35, .5, .0], [-1.15, 1.1, 0], [-.85, 2.05, 0]], .1, 'steel');
    k.ext((s) => { s.moveTo(-1.02, .55); s.quadraticCurveTo(-1.15, 1.2, -.85, 1.95); s.lineTo(-.62, 1.95); s.quadraticCurveTo(-.75, 1.1, -.55, .72); s.lineTo(.2, .66); s.lineTo(.2, .42); s.lineTo(-.7, .42); s.closePath(); }, .75, 'teal', [0, 0, 0], [0, 0, 0], .08);
    k.ext((s) => { s.moveTo(.15, .5); s.quadraticCurveTo(.1, 1.25, .35, 1.3); s.lineTo(1.5, 1.35); s.quadraticCurveTo(1.95, 1.3, 1.85, .95); s.quadraticCurveTo(1.3, 1.1, .85, .55); s.closePath(); }, .78, 'teal', [0, 0, 0], [0, 0, 0], .1);
    k.box(1.35, .24, .66, 'navy', [.98, 1.5, 0], [0, 0, .03], .12); k.ball(.42, 'teal', [-1.35, .85, 0], [1.15, .5, .62]);
    k.tube([[-.72, 2.12, -.75], [-.85, 2.15, -.3], [-.85, 2.15, .3], [-.72, 2.12, .75]], .075, 'navy'); k.ball(.22, 'white', [-1.02, 1.95, 0], [.7, 1, 1]); k.box(.5, .42, .6, 'orange', [1.75, 1.72, 0], [0, 0, 0], .1);
    return { turn: .12 };
  },
  trucks: (k) => { // грузовик
    k.box(3.1, 1.85, 1.75, 'white', [.75, 1.62, 0], [0, 0, 0], .12); k.box(3.12, .3, 1.79, 'orange', [.75, 1.25, 0], [0, 0, 0], .06);
    k.box(4.4, .22, 1.3, 'navy', [.05, .58, 0], [0, 0, 0], .06);
    k.ext((s) => { s.moveTo(-.62, 0); s.lineTo(-.62, .75); s.lineTo(-.38, 1.45); s.lineTo(.55, 1.45); s.lineTo(.55, 0); s.closePath(); }, 1.65, 'orange', [-1.5, .68, 0], [0, 0, 0], .1);
    k.box(.09, .6, 1.35, 'navy', [-2.06, 1.75, 0], [0, 0, -.33], .04); for (const z of [-.86, .86]) { k.box(.6, .5, .08, 'navy', [-1.55, 1.75, z], [0, 0, 0], .04); k.box(.24, .07, .06, 'white', [-1.4, 1.3, z], [0, 0, 0], .03); k.box(.1, .42, .2, 'navy', [-2.02, 1.8, z * 1.2], [0, 0, 0], .05); }
    for (let i = 0; i < 3; i++) k.box(.08, .06, .8, 'navy', [-2.16, 1.1 + i * .13, 0], [0, 0, 0], .02);
    for (const z of [-.55, .55]) k.ball(.15, 'yellow', [-2.24, 1, z], [.6, 1, 1.1]); k.box(.16, .2, 1.7, 'steel', [-2.2, .62, 0], [0, 0, 0], .07);
    for (const x of [-1.45, .9, 1.85]) for (const z of [-.8, .8]) k.wheel(x, .42, z, .43, .34);
  },
  water: (k) => { // катер
    const hull = (c, y, h, sc) => { const m = k.ext((s) => { s.moveTo(-2.25 * sc, 0); s.quadraticCurveTo(-1.2 * sc, .85 * sc, .2, .85 * sc); s.lineTo(1.9 * sc, .75 * sc); s.lineTo(1.9 * sc, -.75 * sc); s.lineTo(.2, -.85 * sc); s.quadraticCurveTo(-1.2 * sc, -.85 * sc, -2.25 * sc, 0); }, h, c, [0, y, 0], [P / 2, 0, 0], .1); return m; };
    hull('blue', .4, .5, .92); hull('white', .78, .36, 1); hull('sand', .95, .1, .86);
    k.ext((s) => { s.moveTo(-.55, 0); s.lineTo(-.1, .6); s.lineTo(.02, .6); s.lineTo(-.12, 0); s.closePath(); }, 1.25, 'sky', [-.3, .98, 0], [0, 0, 0], .05);
    for (const z of [-.36, .36]) { k.box(.5, .24, .5, 'red', [.35, 1.12, z], [0, 0, 0], .08); k.box(.16, .55, .5, 'red', [.62, 1.3, z], [0, 0, -.12], .07); }
    k.box(.36, .22, 1.3, 'red', [1.35, 1.1, 0], [0, 0, 0], .08); k.box(.4, .75, .46, 'navy', [2.05, 1.02, 0], [0, 0, -.08], .12); k.box(.16, .6, .18, 'navy', [2.1, .45, 0], [0, 0, 0], .05);
  },
  parts: (k) => { // колесо и гаечный ключ
    k.cyl(1.15, .72, 'dark', [.35, 1.15, -.2], [P / 2, 0, 0], .24); k.cyl(.78, .78, 'steel', [.35, 1.15, -.2], [P / 2, 0, 0], .05); k.cyl(.66, .8, 'navy', [.35, 1.15, -.19], [P / 2, 0, 0], .03);
    for (let i = 0; i < 5; i++) { const a = i * P * 2 / 5 + P / 2; k.box(.6, .2, .14, 'white', [.35 + Math.cos(a) * .4, 1.15 + Math.sin(a) * .4, .22], [0, 0, a], .06); } k.cyl(.2, .2, 'red', [.35, 1.15, .27], [P / 2, 0, 0], .06);
    const w = (s) => { const r = .42; s.moveTo(-.15, -1.1); s.lineTo(-.15, .72); s.absarc(0, 1.12, r, -P / 2 - .37, P / 2 + .42, true); s.lineTo(-.17, 1.1); s.lineTo(0, .98); s.lineTo(.17, 1.1); s.lineTo(.17, 1.5); s.absarc(0, 1.12, r, P / 2 - .42, -P / 2 + .37, true); s.lineTo(.15, -1.1); s.absarc(0, -1.1, .15, 0, -P, true); };
    k.ext(w, .24, 'orange', [-1.35, 1.15, .62], [-.12, .1, .3], .05);
  }
};
