// 1.93.0: смена тарифа по видео владельца («Switch to Basic, Pro features fall off»). Переключили на «Магазин» —
// плашки «Про» по очереди, сверху вниз, отрываются от своих мест и падают в стопку под карточкой. 1.94.0: потом раздел
// «Только в «Магазин Про»» (.tf-pro) сворачивается — в карточке «Магазина» остаётся только то, что в него входит, а
// стопка едет вверх вместе с подложкой. Вернули «Магазин Про» (или нажали плашку в стопке) — раздел раскрывается,
// плашки взлетают на места, верхняя первой. Движение считается по времени в requestAnimationFrame (как PasswordFall);
// цели (места и стопка) пересчитываются каждый кадр, поэтому плашки едут вместе со сворачивающимся разделом.
// В стопке плашки «призрачные» (.ghost: пунктир, серые значки) — этого нет в «Магазине»; взлетая, снова цветные.
const PITCH = 36; // шаг стопки: плашки 44 px лежат внахлёст, у каждой видна строка
const CHIP = 44;
const SLOT = [[2, 0.6], [-5, -0.8], [6, 1], [-4, -0.6], [4, 0.7], [-3, -0.5]]; // сдвиг по x и наклон; 0 — нижняя
const io = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const out = (u) => 1 - (1 - u) ** 3;
const back = (u, c = 1.5) => 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2;
const clamp = (u) => Math.max(0, Math.min(1, u));
const now = () => performance.now();

/** Плашки .tf-chip[data-n] в box летают между строками .tf-row.lose[data-n] и стопкой в .tf-foot. */
export function tariffFx(box, { onPick, footText }) {
  const chips = [...box.querySelectorAll('.tf-chip')];
  const rows = chips.map((c) => box.querySelector(`.tf-row.lose[data-n="${c.dataset.n}"]`));
  const foot = box.querySelector('.tf-foot');
  const sect = box.querySelector('.tf-pro');
  const SHUT_AT = 420; const SHUT = 700; // раздел «Про» сворачивается: начало и длительность, мс
  let holdUntil = 0;
  const note = foot.querySelector('p');
  const n = chips.length;
  const st = chips.map(() => ({ x: 0, y: 0, r: 0 }));
  let key = null; let anims = []; let raf = 0;
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base = () => box.getBoundingClientRect();
  const rel = (el, b) => { const r = el.getBoundingClientRect(); return { x: r.left - b.left, y: r.top - b.top, w: r.width }; };
  const home = (i, b = base()) => ({ ...rel(rows[i], b), r: 0 });
  const slot = (i, b = base()) => { const h = home(i, b); const f = rel(foot, b); return { x: h.x + SLOT[i % 6][0], y: f.y + 10 + (n - 1 - i) * PITCH, r: SLOT[i % 6][1], w: h.w }; };
  const draw = (i) => { const s = st[i]; chips[i].style.transform = `translate(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px) rotate(${s.r.toFixed(2)}deg)`; };
  const footH = (k) => { const t = note.scrollHeight; return k === 'pro' || !n ? t : 10 + (n - 1) * PITCH + CHIP + 4 + t; }; // у подписи свои поля 14 + 14

  // Подпись под карточкой: сменилась — старая уходит вверх, новая встаёт снизу.
  const setNote = (k, fade) => {
    const text = k === 'pro' || !n ? footText(k) : `Это есть только в «Магазин Про». Нажмите любую — переключим.`;
    if (note.textContent === text) return;
    if (!fade) { note.textContent = text; return; }
    note.classList.add('swap'); setTimeout(() => { note.textContent = text; note.classList.remove('swap'); foot.style.height = `${footH(key)}px`; }, 160);
  };

  // Текст строк виден целиком: на узком экране шрифт строк и плашек уменьшается, пока всё не войдёт (не меньше 11,5 px).
  const fit = () => {
    const spans = [...box.querySelectorAll('.tf-row > span:not(.tile-ic), .tf-chip > span:not(.tile-ic)')];
    const over = () => spans.some((x) => x.scrollWidth > x.clientWidth + 0.5);
    let fs = 14.5; box.style.removeProperty('--tf-fs');
    while (over() && fs > 11.5) { fs -= 0.5; box.style.setProperty('--tf-fs', `${fs}px`); }
  };

  // Без анимации: всё на своих местах для текущего тарифа.
  const snap = () => {
    cancelAnimationFrame(raf); raf = 0; anims = [];
    const b = base();
    chips.forEach((c, i) => { c.style.width = `${home(i, b).w}px`; });
    fit();
    chips.forEach((c, i) => {
      const to = key === 'pro' ? home(i, b) : slot(i, b);
      st[i] = { x: to.x, y: to.y, r: to.r }; draw(i);
      c.style.zIndex = String(10 + i);
      c.classList.toggle('ghost', key !== 'pro');
      rows[i].classList.toggle('on', key !== 'pro');
    });
    sect.style.height = key === 'pro' ? '' : '0px'; sect.classList.toggle('shut', key !== 'pro');
    foot.style.height = `${footH(key)}px`;
    if (key !== 'pro') chips.forEach((c, i) => { const to = slot(i); st[i] = { x: to.x, y: to.y, r: to.r }; draw(i); });
  };

  // Камера за плашками: стопка ниже экрана — страница плавно едет вниз, пока они падают; карточка ушла вверх —
  // при возврате «Про» страница поднимается к ней. Так полёт всегда виден.
  let scrollRaf = 0;
  const follow = (fall) => {
    cancelAnimationFrame(scrollRaf);
    const vh = window.innerHeight;
    const nav = document.getElementById('bottom-nav');
    const nr = nav ? nav.getBoundingClientRect() : null;
    const low = (nr && nr.height && nr.top < vh ? nr.top : vh) - 12;
    const head = document.querySelector('.header');
    const high = (head ? head.offsetHeight : 0) + 12;
    let dy;
    if (fall) dy = Math.max(0, foot.getBoundingClientRect().top - sect.scrollHeight + footH('shop') - low);
    else dy = Math.min(0, box.getBoundingClientRect().top - high);
    if (Math.abs(dy) < 4) return;
    if (reduce()) { window.scrollBy(0, dy); return; }
    const y0 = window.scrollY; const t0 = now() + (fall ? 300 : 0); const dur = fall ? 900 : 450;
    const step = () => { const u = clamp((now() - t0) / dur); window.scrollTo(0, y0 + dy * io(u)); if (u < 1) scrollRaf = requestAnimationFrame(step); };
    scrollRaf = requestAnimationFrame(step);
  };

  const tick = () => {
    const t = now(); let busy = t < holdUntil;
    const b = base();
    anims.forEach((a) => {
      const i = a.i; const u = clamp((t - a.t0) / a.dur);
      // ждёт своей очереди взлететь — едет вместе со стопкой (подложка опускается, пока раскрывается раздел «Про»)
      if (t < a.t0) { busy = true; if (a.kind === 'rise' && a.follow) { const sl = slot(i, b); st[i] = { x: sl.x, y: sl.y, r: sl.r }; draw(i); } return; }
      if (!a.started) { a.started = true; if (a.kind === 'rise' && a.follow) a.from = { ...st[i] }; a.start(); }
      const { from } = a;
      const to = a.kind === 'fall' ? slot(i, b) : home(i, b);
      if (a.kind === 'fall') {
        const py = u < 0.8 ? (u / 0.8) ** 2 : 1;
        const bounce = u >= 0.8 ? -5 * Math.sin((Math.PI * (u - 0.8)) / 0.2) : 0;
        const lift = u < 0.25 ? 4 * Math.sin(Math.PI * (u / 0.25)) : 0;
        st[i] = { x: from.x + (to.x - from.x) * io(u), y: from.y + (to.y - from.y) * py + bounce - lift, r: from.r + (to.r - from.r) * io(u) + a.tilt * Math.sin(Math.PI * Math.min(1, u / 0.85)) };
        if (u >= 0.8 && !a.landed) { a.landed = true; chips[i].classList.add('ghost'); }
      } else {
        st[i] = { x: from.x + (to.x - from.x) * out(u), y: from.y + (to.y - from.y) * back(u), r: from.r * (1 - out(u)) - a.tilt * Math.sin(Math.PI * u) };
        if (u >= 0.9 && !a.landed) { a.landed = true; rows[i].classList.remove('on'); chips[i].classList.add('pop'); setTimeout(() => chips[i].classList.remove('pop'), 320); }
      }
      draw(i);
      if (u < 1) busy = true;
    });
    raf = busy ? requestAnimationFrame(tick) : 0;
    if (!busy) anims = [];
  };

  const set = (k, animate = true) => {
    if (k === key) return;
    const was = key; key = k;
    box.dataset.k = k;
    if (!was || !animate || reduce() || !n) { setNote(k, false); snap(); return; }
    cancelAnimationFrame(raf);
    const t = now(); const b = base();
    const fall = k !== 'pro';
    const wasShut = sect.classList.contains('shut'); // плашки лежали в стопке — до взлёта едут вместе с ней
    // Раздел «Про»: на «Магазине» сворачивается, когда упали первые плашки; на «Про» сразу раскрывается.
    sect.style.height = `${sect.scrollHeight}px`;
    if (fall) {
      holdUntil = t + SHUT_AT + SHUT + 60;
      setTimeout(() => { if (key === k) { sect.style.height = '0px'; sect.classList.add('shut'); } }, SHUT_AT);
    } else {
      sect.classList.remove('shut'); holdUntil = t + 900; sect.style.transitionDuration = '.9s, .5s';
      setTimeout(() => { if (key === k) { sect.style.height = ''; sect.style.transitionDuration = ''; } }, 900);
    }
    anims = chips.map((c, i) => {
      const from = { ...st[i] }; const to = fall ? slot(i, b) : home(i, b);
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      return fall
        ? { i, kind: 'fall', from, tilt: i % 2 ? -5 : 5, t0: t + (360 + i * 120), dur: (0.42 + dist / 1600) * 1000,
          start: () => { rows[i].classList.add('on'); c.style.zIndex = String(10 + i); } }
        : { i, kind: 'rise', from, follow: wasShut, tilt: i % 2 ? -4 : 4, t0: t + (50 + (n - 1 - i) * 180), dur: 850, // 1.94.1: неспешно, по очереди
          start: () => { c.style.zIndex = String(30 + n - i); c.classList.remove('ghost'); } };
    });
    // Подложка под стопкой растёт, пока падают первые плашки, и сжимается сразу, как только они взлетают.
    if (k !== 'pro') setTimeout(() => { if (key === k) { setNote(k, true); foot.style.height = `${footH(k)}px`; } }, 640);
    else setTimeout(() => { if (key === k) { setNote(k, true); foot.style.height = `${footH(k)}px`; } }, 50 + (n - 1) * 180); // после последней плашки
    raf = requestAnimationFrame(tick);
    follow(k !== 'pro');
  };

  chips.forEach((c) => {
    c.onclick = () => { if (key !== 'pro') onPick('pro'); };
  });
  const onResize = () => { if (!box.isConnected) { window.removeEventListener('resize', onResize); return; } snap(); };
  window.addEventListener('resize', onResize);
  return { set, refresh: () => { setNote(key, false); foot.style.height = `${footH(key)}px`; } };
}
