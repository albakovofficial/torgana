// Код из письма (1.88.0 — по видео владельца, сверено кадр в кадр).
// Шесть клеток и рамка фокуса, которая переезжает от клетки к клетке; под клетками — кнопка «Подтвердить»
// и «Отправить снова через 0:25». Ввели шесть цифр — кнопка вспыхивает и становится «Проверяем…», клетки
// расходятся в шестиугольник. Верный код — кнопка зелёная «Подтверждено», по диагоналям одна за другой
// бегут линии и красят клетки в зелёный, затем линии втягиваются в точку, клетки слетаются в центр и
// превращаются в одну зелёную плитку (она выпрямляется из наклона), точка в ней становится галочкой,
// вокруг расходится кольцо. Неверный — клетки возвращаются в ряд, красные, встряхиваются.
// После подтверждения почты — экран «Почта подтверждена» (verifiedPage) и «Продолжить».
import { $, $$, html } from './core.js';
import { ic } from './icons.js';
import { toast } from './ui.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const N = 6;

// Клетки: цифры, вставка из буфера, автоподстановка кода на телефоне (one-time-code), стирание — назад.
function codeBoxes(stage, onDone) {
  stage.innerHTML = String(html`<div class="code-boxes" role="group" aria-label="Код из письма">${[0, 1, 2, 3, 4, 5].map((i) => html`<input class="code-box" inputmode="numeric" pattern="[0-9]*" maxlength="${i ? 1 : 6}" autocomplete="${i ? 'off' : 'one-time-code'}" aria-label="Цифра ${i + 1} из 6">`)}</div><span class="code-ring" aria-hidden="true"></span>`);
  const ins = $$('.code-box', stage);
  const ring = $('.code-ring', stage);
  const value = () => ins.map((x) => x.value).join('');
  // Рамка фокуса переезжает к клетке (на видео — за 0,07 с).
  const place = (el) => {
    const s = stage.getBoundingClientRect(), b = el.getBoundingClientRect();
    ring.style.transform = `translate(${(b.left - s.left).toFixed(1)}px, ${(b.top - s.top).toFixed(1)}px)`;
    ring.style.width = `${b.width}px`; ring.style.height = `${b.height}px`;
    ring.classList.add('on');
  };
  const pop = (el) => { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); };
  const fill = (digits, from) => {
    digits.split('').forEach((d, k) => { const x = ins[from + k]; if (x) { x.value = d; pop(x); } });
    stage.classList.remove('bad');
    ins[Math.min(from + digits.length, N - 1)].focus();
    if (/^\d{6}$/.test(value())) onDone(value());
  };
  ins.forEach((inp, i) => {
    inp.onfocus = () => { inp.select(); place(inp); };
    inp.onblur = () => setTimeout(() => { if (!stage.contains(document.activeElement)) ring.classList.remove('on'); }, 0);
    inp.oninput = () => { const d = inp.value.replace(/\D/g, ''); inp.value = ''; if (d) fill(d.slice(0, N - i), i); };
    inp.onkeydown = (e) => {
      if (e.key === 'Backspace' && !inp.value && i > 0) { e.preventDefault(); ins[i - 1].value = ''; ins[i - 1].focus(); }
      if (e.key === 'ArrowLeft' && i > 0) ins[i - 1].focus();
      if (e.key === 'ArrowRight' && i < N - 1) ins[i + 1].focus();
    };
    inp.onpaste = (e) => { const d = ((e.clipboardData && e.clipboardData.getData('text')) || '').replace(/\D/g, '').slice(0, N); if (d) { e.preventDefault(); ins.forEach((x) => { x.value = ''; }); fill(d, 0); } };
  });
  return {
    value,
    focus: () => ins[0].focus(),
    fail: () => { stage.classList.add('bad'); ins.forEach((x) => { x.value = ''; }); ins[0].focus(); },
    lock: (on) => { ins.forEach((x) => { x.disabled = on; }); if (on) ring.classList.remove('on'); }
  };
}

// Кнопка под клетками: ready — можно нажать; busy — «Проверяем…»; ok — «Подтверждено».
function goState(btn, st) {
  btn.classList.remove('ready', 'busy', 'ok');
  if (st) btn.classList.add(st);
  btn.disabled = st !== 'ready';
  btn.innerHTML = String(st === 'busy' ? html`<span class="code-spin" aria-hidden="true"></span>Проверяем…`
    : st === 'ok' ? html`${ic('check', 18, 2.6)}Подтверждено` : html`Подтвердить`);
}

// Шестиугольник, линии и зелёная плитка. ok — код верный. Возвращает ok.
async function codeFx(stage, verifyP, onOk) {
  const host = $('.code-boxes', stage);
  const cells = $$('.code-box', stage);
  const r = stage.getBoundingClientRect();
  const cx = r.width / 2, cy = r.height / 2, R = 62;
  const base = cells.map((c) => { const b = c.getBoundingClientRect(); return [b.left - r.left + b.width / 2, b.top - r.top + b.height / 2]; });
  const to = (i, x, y, extra = '') => `translate(${(x - base[i][0]).toFixed(1)}px, ${(y - base[i][1]).toFixed(1)}px)${extra}`;
  const hex = cells.map((_, i) => { const a = (-120 + 60 * i) * Math.PI / 180; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
  stage.classList.add('fx');
  cells.forEach((c, i) => {
    c.style.transition = `transform .34s cubic-bezier(.3, 1.3, .5, 1) ${i * 30}ms, background-color .25s, border-color .25s, color .25s, box-shadow .25s, opacity .15s`;
    c.style.transform = to(i, hex[i][0], hex[i][1], ' scale(.8)');
  });
  const [ok] = await Promise.all([verifyP, wait(950)]);
  if (!ok) {
    cells.forEach((c) => { c.style.transform = ''; });
    await wait(340);
    stage.classList.remove('fx');
    cells.forEach((c) => { c.style.transition = ''; });
    return false;
  }
  onOk();
  // Диагонали одна за другой; клетка зеленеет, когда к ней подходит линия.
  stage.insertAdjacentHTML('beforeend', `<svg class="code-lines" viewBox="0 0 ${r.width} ${r.height}" aria-hidden="true"><g style="transform-origin:${cx}px ${cy}px">${[0, 1, 2].map((i) => `<line pathLength="1" x1="${hex[i][0]}" y1="${hex[i][1]}" x2="${hex[i + 3][0]}" y2="${hex[i + 3][1]}" style="transition-delay:${i * 130}ms"/>`).join('')}</g><circle cx="${cx}" cy="${cy}" r="4"/></svg>`);
  requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add('link')));
  [0, 1, 2].forEach((i) => {
    setTimeout(() => cells[i].classList.add('g'), i * 130);
    setTimeout(() => cells[i + 3].classList.add('g'), i * 130 + 200);
  });
  await wait(2 * 130 + 200 + 380);
  // Линии втягиваются в точку, клетки слетаются в центр.
  stage.classList.add('pull');
  await wait(110);
  cells.forEach((c, i) => {
    const a = (-120 + 60 * i) * Math.PI / 180;
    c.style.transition = 'transform .26s cubic-bezier(.55, 0, 1, .45), opacity .08s linear .2s';
    c.style.transform = to(i, cx + 9 * Math.cos(a), cy + 9 * Math.sin(a), ' scale(.42)');
    c.style.opacity = '0';
  });
  await wait(230);
  stage.insertAdjacentHTML('beforeend', `<span class="code-win" style="left:${cx - 34}px;top:${cy - 34}px"><i class="code-win-dot"></i><svg viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5.5 12.5l4.2 4.2L18.5 8"/></svg></span>`);
  requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add('win')));
  await wait(420);
  stage.classList.add('tick');
  await wait(1150);
  return true;
}

// Код и «Отправить снова» с обратным отсчётом. send — повторная отправка. verify(code) — проверка (бросает
// ошибку), after(ответ) — что дальше; с verify играет анимация. check(code) — проверка без анимации (модерация).
export function codeForm(root, { email, wait: left0 = 60, send, check, verify, after }) {
  root.innerHTML = String(html`<div class="code-form">
    <div class="code-to">${ic('mail', 16, 2)}<span>${email}</span></div>
    <div class="code-stage" id="code-cells"></div>
    <div class="code-err hidden" role="alert"></div>
    <button type="button" class="btn btn-lg btn-block code-go" disabled>Подтвердить</button>
    <div class="code-again"><span class="muted">Не пришло письмо?</span><button type="button" class="code-again-b" data-again disabled></button></div>
  </div>`);
  const err = $('.code-err', root);
  const go = $('.code-go', root);
  const again = $('[data-again]', root);
  let left = left0; let timer = null;
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const tick = () => {
    again.disabled = left > 0;
    again.innerHTML = String(html`${ic('refresh', 14, 2.2)}${left > 0 ? `Отправить снова через ${mmss(left)}` : 'Отправить снова'}`);
    if (left-- > 0) timer = setTimeout(tick, 1000);
  };
  const stage = $('#code-cells', root);
  const failed = (e) => { boxes.lock(false); boxes.fail(); goState(go, null); err.textContent = e.message; err.classList.remove('hidden'); };
  const submit = async (code) => {
    err.classList.add('hidden'); boxes.lock(true);
    go.classList.add('flash');
    goState(go, 'busy');
    if (verify) {
      let res; let bad = null;
      const p = verify(code).then((x) => { res = x; return true; }, (e) => { bad = e; return false; });
      const ok = reduce() ? await p : await codeFx(stage, p, () => goState(go, 'ok'));
      if (!ok) { failed(bad); return; }
      goState(go, 'ok');
      await after(res);
      return;
    }
    try { await check(code); } catch (e) { failed(e); }
  };
  const boxes = codeBoxes(stage, submit);
  stage.addEventListener('input', () => { const full = /^\d{6}$/.test(boxes.value()); if (!go.classList.contains('busy')) goState(go, full ? 'ready' : null); });
  go.onclick = () => { if (/^\d{6}$/.test(boxes.value())) submit(boxes.value()); };
  again.onclick = async () => {
    again.disabled = true;
    try { const r = await send(); left = r.wait || 60; toast('Отправили новый код'); err.classList.add('hidden'); boxes.focus(); } catch (e) { toast(e.message, true); left = 0; }
    clearTimeout(timer); tick();
  };
  tick();
  setTimeout(() => boxes.focus(), 50);
  return () => clearTimeout(timer);
}

// Шапка страницы кода: значок письма, «Проверьте почту» и пояснение — по центру.
export const codeHead = () => html`<div class="code-head"><span class="code-head-ic">${ic('mail', 24, 2)}</span>
  <h1>Проверьте почту</h1><p class="sub">Введите 6 цифр из письма — так мы убедимся, что почта ваша. Код действует 15 минут.</p></div>`;

// Экран «Почта подтверждена»: большая галочка с расходящимся кольцом, две строки с галочками, «Продолжить».
export async function verifiedPage(box, { email, name, onNext }) {
  const card = box.querySelector('.auth');
  if (card && !reduce()) { card.classList.add('code-leave'); await wait(180); }
  box.innerHTML = String(html`<div class="wrap"><div class="auth code-done">
    <span class="cd-ok">${ic('check', 34, 2.8)}</span>
    <h1>Почта подтверждена</h1>
    <p class="sub">Добро пожаловать в Торгану${name ? `, ${name}` : ''}! Эта почта — для входа и важных писем.</p>
    <div class="cd-rows">
      <div class="cd-row"><span class="cd-ic">${ic('mail', 18, 2)}</span><span><b>Почта подтверждена</b><small>${email}</small></span><i>${ic('check', 12, 3)}</i></div>
      <div class="cd-row"><span class="cd-ic">${ic('user', 18, 2)}</span><span><b>Профиль готов</b><small>Можно писать продавцам и размещать объявления</small></span><i>${ic('check', 12, 3)}</i></div>
    </div>
    <button type="button" class="btn btn-dark btn-lg btn-block cd-next">Продолжить ${ic('right', 18, 2.2)}</button>
  </div></div>`);
  const btn = $('.cd-next', box);
  btn.onclick = () => { btn.disabled = true; onNext(); };
  btn.focus({ preventScroll: true });
}
