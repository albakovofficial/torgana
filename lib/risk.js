'use strict';
// Риск в сообщениях чата (1.48.0, с 1.75.0 — на сервере): ссылка на чужой сайт, номер карты, предоплата,
// мессенджер, коды из СМС. Сервер отдаёт { k, text } в каждом сообщении собеседника — сайт и приложение показывают
// одно и то же предупреждение. Здесь же — ссылки из текста, двойники домена Торганы и маскировка ссылок.

const luhn = (d) => { let sum = 0; for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; } return sum % 10 === 0; };
const hasCard = (t) => (String(t).match(/(?:\d[ -]?){15,18}\d/g) || []).some((m) => { const d = m.replace(/\D/g, ''); return d.length >= 16 && d.length <= 19 && luhn(d); });

const TLD = 'ru|рф|com|net|org|su|info|site|online|store|shop|xyz|top|link|app|pro|me|io|cc|biz|club|live|website|space';
const LINK_RE = new RegExp(`(?:https?:\\/\\/|www\\.)[^\\s]+|(?:^|(?<=[\\s(]))(?:[a-zа-яё0-9][a-zа-яё0-9-]*\\.)+(?:${TLD})(?:\\/[^\\s]*)?(?=$|[\\s),.!?])`, 'gi');
// Домен ссылки: без протокола, www, пути и порта; нижний регистр.
const hostOf = (link) => link.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0];
const OWN = /(^|\.)torgana\.ru$/;
/** Ссылки на чужие сайты в тексте: [{ link, host }]. */
const foreignLinks = (t) => (String(t || '').match(LINK_RE) || []).map((link) => ({ link, host: hostOf(link) })).filter((x) => x.host && !OWN.test(x.host));

// Двойник Торганы: в домене «torgana», в том числе с похожими буквами (0 → o, кириллица → латиница) и через дефис
// (torgana-pay.ru, t0rgana.shop, tor-gana.ru), но не torgana.ru.
const LOOK = { 0: 'o', а: 'a', о: 'o', е: 'e', с: 'c', р: 'p', х: 'x', у: 'y', к: 'k', т: 't' };
const skeleton = (s) => String(s).toLowerCase().replace(/[0аоесрхукт]/g, (c) => LOOK[c]).replace(/[^a-z]/g, '');
const isLookalike = (host) => skeleton(host).includes('torgana');

const RISKS = [
  ['code', /(код[а-я]* из (смс|sms)|смс[- ]?код|cvv|cvc|срок действия карты|код с обратной стороны)/i, 'Никому не называйте коды из СМС и данные карты — даже тем, кто представляется поддержкой или банком.'],
  ['link', null, 'Ссылка ведёт на другой сайт. Не вводите там данные карты и коды из СМС — так крадут деньги. Оплата «по ссылке» от продавца — частая уловка.'],
  ['card', null, 'В сообщении номер карты. Не переводите деньги, пока не увидели и не проверили товар: вернуть перевод почти невозможно.'],
  ['prepay', /(предоплат|аванс|задат(ок|ка)|переве(ди|дите|сти)|скинь(те)?( мне)? (деньги|на карт)|перевод(ом)? на карт|оплат(ите|и) (заранее|доставку|сначала)|ссылк[ауи] на оплату|оплат[аиу] по ссылке)/i, 'Просят деньги заранее? Безопаснее платить при встрече, когда увидите и проверите товар.'],
  ['messenger', /(telegram|телеграм|\btg\b|whats\s?app|ватсап|вотсап|вацап|viber|вайбер|t\.me|wa\.me|max\.ru|напиши(те)? (мне )?в (тг|телегу|вотс|ватс|макс))/i, 'Предлагают перейти в мессенджер? Оставайтесь в чате Торганы — переписка сохранится, и мы сможем помочь при споре.']
];
const HELD_TEXT = 'Аккаунту меньше недели, и телефон не подтверждён — ссылки от таких аккаунтов сначала проверяет модератор. Не вносите предоплату: платите при встрече, когда увидите товар.';

/** Первое найденное предупреждение для текста: { k, text } или null. */
function riskOf(t) {
  if (!t) return null;
  for (const [k, re, text] of RISKS) if (k === 'link' ? foreignLinks(t).length : k === 'card' ? hasCard(t) : re.test(t)) return { k, text };
  return null;
}
/** Текст без ссылок на чужие сайты — так его видит получатель, пока модератор не проверил ссылку. */
const maskLinks = (t) => String(t || '').replace(LINK_RE, (link) => (OWN.test(hostOf(link)) ? link : '')).replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?:])/g, '$1').trim();

module.exports = { riskOf, foreignLinks, isLookalike, maskLinks, HELD_TEXT };
