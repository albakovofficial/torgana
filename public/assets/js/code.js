// Код из письма для входа в модерацию: шесть клеток, рамка фокуса и кнопка. У пользователей код — на карточке
// с фигурой (authcard.js).
import { $, $$, html } from './core.js';
import { ic } from './icons.js';
import { toast } from './ui.js';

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

// Код и «Отправить снова» с обратным отсчётом. send — повторная отправка, check(code) — проверка (бросает ошибку).
export function codeForm(root, { email, wait: left0 = 60, send, check }) {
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
