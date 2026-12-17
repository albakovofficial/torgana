// 1.109.0: подтверждение от самой компании (холст 17.12) — рабочая почта на домене компании (код подтверждается сам,
// как только введена шестая цифра) → на кого оформлен домен (проверяет сервер) → если владелец скрыт — TXT-запись
// в настройках домена (экран сам спрашивает раз в 20 секунд, сервер — раз в минуту). Нужна для галочки бренда.
import { $, $$, api, html } from './core.js';
import { ic } from './icons.js';
import { toast } from './ui.js';

let poll = null;
const fact = (tone, icon, title, text) => html`<div class="cv-fact ${tone}"><span class="cv-fi">${ic(icon, 18, 2)}</span><span><b>${title}</b><span>${text}</span></span></div>`;

export async function renderCompany(box) {
  if (!box) return;
  clearInterval(poll);
  let c;
  try { c = (await api('GET', '/api/me/company')).company; } catch { box.innerHTML = ''; return; }
  const steps = ['Почта', 'Домен', 'Готово'];
  const at = c.step === 'email' || c.step === 'code' ? 0 : c.step === 'domain' ? 1 : 2;
  box.innerHTML = String(html`<div class="cv-head"><b>Подтверждение компании</b>${c.step === 'done' ? html`<span class="ml-tag ok"><i></i>Подтверждено</span>` : ''}</div>
    <div class="cv-steps">${steps.map((s, i) => html`<span class="${i < at ? 'done' : i === at ? 'on' : ''}"><i></i>${i < at ? '✓ ' : ''}${s}</span>`)}</div>
    ${c.step === 'email' || c.step === 'code' ? html`
      <p class="muted cv-p">Пришлём код на рабочую почту на домене вашего сайта — так мы убедимся, что заявку подаёт сама компания. Бесплатные ящики (mail.ru, gmail, yandex) не подходят.</p>
      <form class="cv-mail" id="cv-mail"><div class="field" style="flex:1"><label for="cv-email">Почта компании</label><input id="cv-email" name="email" class="input" type="email" autocomplete="email" placeholder="info@ваш-сайт.ru" value="${c.email || ''}"></div>
        <button type="submit" class="btn btn-dark">${c.step === 'code' ? 'Отправить код ещё раз' : 'Отправить код'}</button></form>
      ${c.step === 'code' ? html`<div class="cv-code"><span class="muted">Код отправлен на ${c.email} — действует 15 минут. Подтвердится сам, как только введёте последнюю цифру.</span>
        <div class="cv-digits">${[0, 1, 2, 3, 4, 5].map((i) => html`<input class="input" inputmode="numeric" maxlength="1" aria-label="Цифра ${i + 1}" data-d="${i}">`)}</div></div>` : ''}` : ''}
    ${c.emailOk ? fact('ok', 'check', 'Почта подтверждена', `Код с ${c.email} введён верно.`) : ''}
    ${c.whois && c.whois.match ? fact('ok', 'globe', 'Домен оформлен на вашу компанию', `В реестре доменов владелец ${c.domain} — «${c.whois.org}».`) : ''}
    ${c.dnsOk ? fact('ok', 'globe', 'Сайт подтверждён записью в домене', `${c.domain}. Запись можно удалить.`) : ''}
    ${c.step === 'domain' ? html`
      ${fact('wait', 'globe', c.whois && c.whois.org ? `Домен оформлен на «${c.whois.org}»` : 'Владелец домена скрыт', 'Покажите, что сайт ваш: добавьте одну запись в настройках домена — после подтверждения её можно удалить.')}
      <div class="cv-rec"><span>TXT</span><code>${c.record}</code><button type="button" class="btn btn-soft btn-sm" data-copy-rec>${ic('copy', 16, 2)}Скопировать</button></div>
      <p class="muted cv-p">Добавьте TXT-запись для ${c.domain} у регистратора (REG.RU, Timeweb, Beget…). Обычно появляется за 5–30 минут — проверяем сами каждую минуту, нажимать ничего не нужно.</p>` : ''}`);
  const mail = $('#cv-mail', box);
  if (mail) mail.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/api/me/company/email', { email: mail.email.value });
      toast(r.sent ? 'Код отправлен' : `Новый код — через ${r.wait} с`);
      renderCompany(box);
    } catch (ex) { toast(ex.message, true); }
  };
  const digits = $$('[data-d]', box);
  digits.forEach((inp, i) => {
    inp.oninput = async () => {
      inp.value = inp.value.replace(/\D/g, '').slice(-1);
      if (inp.value && digits[i + 1]) digits[i + 1].focus();
      const code = digits.map((x) => x.value).join('');
      if (code.length === 6) {
        try { await api('POST', '/api/me/company/code', { code }); toast('Почта подтверждена'); renderCompany(box); } catch (ex) { toast(ex.message, true); digits.forEach((x) => { x.value = ''; }); digits[0].focus(); }
      }
    };
    inp.onkeydown = (e) => { if (e.key === 'Backspace' && !inp.value && digits[i - 1]) digits[i - 1].focus(); };
    inp.onpaste = (e) => { const t = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6); if (t.length === 6) { e.preventDefault(); digits.forEach((x, k) => { x.value = t[k]; }); digits[5].dispatchEvent(new Event('input')); } };
  });
  const copy = $('[data-copy-rec]', box);
  if (copy) copy.onclick = async () => { try { await navigator.clipboard.writeText(c.record); toast('Скопировано'); } catch { toast('Не получилось скопировать', true); } };
  if (c.step === 'domain') {
    poll = setInterval(async () => {
      if (!document.body.contains(box)) { clearInterval(poll); return; }
      try { const r = (await api('POST', '/api/me/company/check')).company; if (r.domainOk) { toast('Сайт подтверждён'); renderCompany(box); } } catch { /* сеть — попробуем снова */ }
    }, 20000);
  }
}
