// 1.109.0: у модератора в заявке на галочку бренда — что проверилось само: почта на домене компании и домен
// (lib/company-verify.js). Без зелёных отметок «Выдать галочку» не нажать — сервер тоже не даст.
import { html, when } from './core.js';

const row = (ok, title, text) => html`<div class="adm-cv-row ${ok ? 'ok' : 'bad'}"><span>${ok ? '✓' : '✕'}</span><span><b>${title}</b><small>${text}</small></span></div>`;

export const companyOk = (c) => !!(c && c.emailOk && c.domainOk);

export function companyFacts(c) {
  if (!c) return '';
  return html`<div class="adm-cv"><b class="adm-cv-h">Проверили автоматически</b>
    ${row(c.emailOk, c.emailOk ? 'Почта на домене компании подтверждена кодом' : 'Почта компании не подтверждена', c.emailOk ? `${c.email} · ${when(c.emailAt)}` : c.email ? `Код отправлен на ${c.email}, не введён` : 'Продавец ещё не указал почту компании')}
    ${c.emailOk ? row(c.domainOk, c.whois && c.whois.match ? 'Домен оформлен на эту же компанию' : c.dnsOk ? 'Сайт подтверждён записью в домене' : 'Домен не подтверждён',
    c.whois && c.whois.match ? `Владелец ${c.domain} по реестру доменов: «${c.whois.org}»` : c.dnsOk ? `${c.domain} · ${when(c.dnsAt)}` : `${c.domain}: ${c.whois && c.whois.org ? `в реестре — «${c.whois.org}», не совпадает` : 'владелец скрыт'}, записи в домене пока нет`) : ''}
  </div>`;
}
