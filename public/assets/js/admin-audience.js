// Модерация: посещаемость — сколько людей заходит за день на сайт и в приложение (lib/audience.js).
import { $, $$, MONTHS, NF, api, html, plural } from './core.js';

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const dm = (day) => { const [, m, d] = day.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1].slice(0, 3)}`; };
const dmFull = (day) => { const [, m, d] = day.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1]}`; };
const people = (n) => `${NF.format(n)} ${plural(n, 'человек', 'человека', 'человек')}`;
// [ключ, вкладка, подпись в подсказке]
const METRICS = [['all', 'Все'], ['users', 'Вошедшие'], ['guests', 'Гости'], ['site', 'Сайт'], ['app', 'Приложение']];

// Столбики по дням. «Все» — столбик из двух частей: внизу вошедшие, сверху гости.
function bars(days, key, label) {
  const max = Math.max(1, ...days.map((d) => d[key]));
  const n = days.length;
  const tip = (d) => (key === 'all' ? `${dm(d.day)}: ${d.all} — вошедших ${d.users}, гостей ${d.guests}` : `${dm(d.day)}: ${d[key]}`);
  return html`<div class="bars ${key === 'all' ? 'aud-stack' : ''} ${n > 45 ? 'aud-dense' : ''}" role="img" aria-label="${label}: максимум за день ${max}">
      <span class="bars-max">${max}</span>
      ${days.map((d) => html`<button type="button" class="bar" style="--h:${((d[key] / max) * 100).toFixed(1)}%;--u:${d.all ? ((d.users / d.all) * 100).toFixed(1) : 0}%" data-tip="${tip(d)}" aria-label="${tip(d)}"><i></i></button>`)}
    </div>
    <div class="bars-axis"><span>${dm(days[0].day)}</span><span>${dm(days[Math.floor(n / 2)].day)}</span><span>сегодня</span></div>
    ${key === 'all' ? html`<div class="aud-legend"><span><i class="u"></i>вошедшие в аккаунт</span><span><i class="g"></i>гости</span></div>` : ''}`;
}

export async function renderAudienceAdmin(box, q) {
  const days = ['7', '30', '90'].includes(q.get('days')) ? q.get('days') : '30';
  const d = await api('GET', `/api/admin/audience?days=${days}`);
  const s = d.summary;
  const fresh = d.since === s.today.day; // учёт начался сегодня
  const tile = (n, k, sub) => html`<div class="dash-tile"><b>${n}</b><span>${k}</span><small>${sub}</small></div>`;
  const split = (x) => `вошедших ${NF.format(x.users)} · гостей ${NF.format(x.guests)}`;
  const period = `${days} ${plural(Number(days), 'день', 'дня', 'дней')}`;
  const back = (r, when) => html`<div class="aud-ret"><b>${r.pct === null ? '—' : `${r.pct}%`}</b><span>${when}</span>
    <small>${r.cohort ? `${NF.format(r.back)} из ${NF.format(r.cohort)} новых` : 'пока рано — данные копятся'}</small></div>`;
  const cell = (r, key) => (r.day < d.since ? '—' : NF.format(r[key])); // до начала учёта заходов не знаем
  box.innerHTML = String(html`<div class="adm-head"><h1>Посещаемость</h1><span class="muted">${fresh ? 'учёт начался сегодня' : `учёт с ${dmFull(d.since)}`}</span></div>
    <div class="pf-status">${[['7', '7 дней'], ['30', '30 дней'], ['90', '90 дней']].map(([k, t]) => html`<a class="chip ${k === days ? 'active' : ''}" href="/admin?status=audience&days=${k}">${t}</a>`)}</div>
    <div class="dash-tiles aud-tiles">
      ${tile(NF.format(s.today.all), 'зашли сегодня', split(s.today))}
      ${tile(s.yesterday.day < d.since ? '—' : NF.format(s.yesterday.all), 'вчера', s.yesterday.day < d.since ? 'учёта ещё не было' : split(s.yesterday))}
      ${tile(s.avg7 === null ? '—' : NF.format(s.avg7), 'в среднем за день', s.avg7 === null ? 'появится завтра' : 'за последние 7 полных дней')}
      ${tile(NF.format(s.wau), 'за 7 дней', 'разных аккаунтов, без гостей')}
      ${tile(NF.format(s.mau), 'за 30 дней', 'разных аккаунтов, без гостей')}
      ${tile(s.appShare === null ? '—' : `${s.appShare}%`, 'из приложения', `доля заходов за ${period}`)}
    </div>
    <section class="panel dash-chart aud-chart">
      <div class="dash-chart-head"><h2 class="h2">Люди по дням</h2>
        <div class="seg" role="tablist">${METRICS.map(([k, t], i) => html`<a role="tab" href="#" data-aud="${k}" class="${i ? '' : 'on'}" aria-selected="${i ? 'false' : 'true'}">${t}</a>`)}</div></div>
      <div id="aud-chart">${bars(d.daily, 'all', 'Все')}</div>
    </section>
    <section class="panel aud-back"><h2 class="h2">Возвращаются ли новые</h2>
      <div class="aud-rets">${back(s.retention.d1, 'зашли на следующий день')}${back(s.retention.d7, 'зашли на седьмой день')}</div>
      <p class="fn-note muted">Из тех, кто зарегистрировался за последние 30 дней: сколько снова открыли сайт или приложение на следующий день после регистрации и ровно через неделю.</p>
    </section>
    <div class="aud-tbl" role="table" aria-label="Посещаемость по дням" tabindex="0">
      <div class="aud-row aud-h" role="row"><span>День</span><span>Все</span><span>Вошедшие</span><span>Гости</span><span>Сайт</span><span>Приложение</span><span>Регистрации</span><span>Объявления</span><span>Сообщения</span><span>Диалоги</span></div>
      ${[...d.daily].reverse().map((r, i) => html`<div class="aud-row" role="row"><span class="aud-day"><b>${i ? dm(r.day) : 'Сегодня'}</b><small>${WD[new Date(r.day).getUTCDay()]}</small></span>
        <span><b>${cell(r, 'all')}</b></span><span>${cell(r, 'users')}</span><span>${cell(r, 'guests')}</span><span>${cell(r, 'site')}</span><span>${cell(r, 'app')}</span>
        <span>${NF.format(r.signups)}</span><span>${NF.format(r.listings)}</span><span>${NF.format(r.messages)}</span><span>${NF.format(r.chats)}</span></div>`)}
      <div class="aud-row aud-f" role="row"><span class="aud-day"><b>Итого</b><small>за ${period}</small></span><span></span><span></span><span></span><span></span><span></span>
        <span>${NF.format(d.totals.signups)}</span><span>${NF.format(d.totals.listings)}</span><span>${NF.format(d.totals.messages)}</span><span>${NF.format(d.totals.chats)}</span></div>
    </div>
    <section class="panel aud-how"><h2 class="h2">Как мы считаем</h2>
      <ul class="aud-notes">
        <li>Человек считается один раз за день, сколько бы раз он ни открывал сайт или приложение. Сутки — по московскому времени. Сегодня зашли ${people(s.today.all)} — день ещё идёт.</li>
        <li><b>Вошедшие</b> — по аккаунту. <b>Гости</b> — по обезличенной метке браузера: адреса не храним, метка живёт одни сутки, поэтому завтра тот же гость посчитается заново. Сложить гостей за несколько дней в «разных людей» нельзя — и «за 7 дней», «за 30 дней» показаны только по аккаунтам.</li>
        <li><b>Сайт</b> и <b>Приложение</b>: кто за день заходил и там и там, попадает в оба столбца, а во «Все» — один раз.</li>
        <li>Модераторов, заблокированных, примеры продавцов и поисковых роботов не считаем. Сообщения — без автоответов и переписки с поддержкой.</li>
      </ul>
    </section>`);
  $$('[data-aud]', box).forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      $$('[data-aud]', box).forEach((x) => { x.classList.toggle('on', x === a); x.setAttribute('aria-selected', x === a ? 'true' : 'false'); });
      $('#aud-chart', box).innerHTML = String(bars(d.daily, a.dataset.aud, a.textContent));
    };
  });
}
