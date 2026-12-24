// Подвал (24.12, владелец: «перерисуй целиком с нуля»): слоган крупно, две главные кнопки и сцена из предметов разделов
// (/assets/news/scene.webp, tools/icons3d/news.js), под ними все ссылки колонками — без раскрывающихся строк, внизу
// реквизиты и документы. На телефоне — на главной, в поиске и в разделах (app.css).
import { $, PAY, S, html } from './core.js';
import { ic, logo } from './icons.js';

const APP_STORE = 'https://apps.apple.com/ru/app/torgana/id6833858954';
const SOCIAL = [['Telegram', 'https://t.me/torganaofficial'], ['ВКонтакте', 'https://vk.com/torganaofficial']];
const COLS = [
  ['Покупателям', [['/page/search', 'Как искать'], ['/page/safety', 'Безопасные покупки'], ['/favorites', 'Избранное'], ['/search', 'Все объявления']]],
  ['Продавцам', [['/page/sell', 'Как продавать'], ...(PAY ? [['/business', 'Для бизнеса']] : []), ['/page/rules', 'Правила площадки']]],
  ['Торгана', [['/page/help', 'Помощь'], ['/page/contacts', 'Реквизиты и контакты']]]
];
const DOCS = [['/page/terms', 'Пользовательское соглашение'], ['/page/privacy', 'Конфиденциальность'], ['/page/consent', 'Согласие на обработку данных']];

const link = ([href, label]) => html`<li><a href="${href}">${label}</a></li>`;
const out = ([label, href]) => html`<li><a href="${href}" target="_blank" rel="noopener">${label}</a></li>`;

export function renderFooter() {
  const { operator: op, supportEmail: mail, metrika } = S.config;
  $('#footer').innerHTML = String(html`<div class="wrap">
    <div class="ft-top">
      <div class="ft-lead">
        <h2>Найдётся всё —<br>и все</h2>
        <p>Бесплатные объявления по всей России. Каждое проверяет модератор.</p>
        <div class="ft-go"><a class="btn btn-accent" href="/new">${ic('plus', 18, 2.4)}Разместить</a><a class="btn ft-app" href="${APP_STORE}" target="_blank" rel="noopener">${ic('phone', 18, 1.9)}App Store</a></div>
      </div>
      <img class="ft-pic" src="/assets/news/scene.webp" width="1000" height="471" alt="" loading="lazy" decoding="async">
    </div>
    <nav class="ft-cols" aria-label="Разделы сайта">
      ${COLS.map(([t, ls]) => html`<div><h3>${t}</h3><ul>${ls.map(link)}</ul></div>`)}
      <div><h3>На связи</h3><ul>${link(['/messages/support', 'Написать в поддержку'])}${mail ? link([`mailto:${mail}`, mail]) : ''}${SOCIAL.map(out)}</ul></div>
    </nav>
    <div class="ft-end">
      <div class="ft-own">${logo()}<span>© ${new Date().getFullYear()}${op ? html` · ${op.name}<br>ИНН ${op.inn} · ОГРНИП ${op.ogrnip}` : ''}</span></div>
      <nav class="ft-docs" aria-label="Документы">${DOCS.map(([href, label]) => html`<a href="${href}">${label}</a>`)}${Number(metrika) ? html`<a href="#" data-cookie-settings>Настройки cookie</a>` : ''}</nav>
    </div>
  </div>`);
}
