// Модерация: настройки площадки — источники, приложение iPhone, поиск, копии и сервер, примеры, вход модератора с нового устройства.
import { $, $$, NF, S, api, dateShort, hm, html, plural, raw, when } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { go, render, setCleanup, setTitle } from './router.js';
import { authPage } from './auth.js';
import { codeForm } from './code.js';

// ---------- откуда приходят люди ----------
const SRC_NAME = { vk: 'ВКонтакте', instagram: 'Instagram', telegram: 'Telegram', max: 'MAX', yandex: 'Яндекс', 'yandex-direct': 'Яндекс Директ', google: 'Google', dzen: 'Дзен', ok: 'Одноклассники', avito: 'Авито', direct: 'Прямые заходы', unknown: 'До начала учёта' };
export async function renderSourcesAdmin(box, q) {
  const days = ['7', '30', '90', '365'].includes(q.get('days')) ? q.get('days') : '30';
  const d = await api('GET', `/api/admin/sources?days=${days}`);
  const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}`.replace('.', ',') + '%' : '—');
  const max = Math.max(1, ...d.items.map((r) => r.signups));
  box.innerHTML = String(html`<div class="adm-head"><h1>Откуда приходят</h1></div>
    <div class="pf-status">${[['7', '7 дней'], ['30', '30 дней'], ['90', '90 дней'], ['365', 'Год']].map(([k, t]) => html`<a class="chip ${k === days ? 'active' : ''}" href="/admin?status=sources&days=${k}">${t}</a>`)}</div>
    <div class="stats">${[['заходов', d.total.visits], ['регистраций', d.total.signups], ['стали продавцами', d.total.sellers], ['объявлений от них', d.total.listings]].map(([k, n]) => html`<div class="stat"><div class="n">${NF.format(n)}</div><div class="k">${k}</div></div>`)}</div>
    ${d.items.length ? html`<div class="src-tbl" role="table">
      <div class="src-row src-h" role="row"><span>Источник</span><span>Заходы</span><span>Регистрации</span><span>Конверсия</span><span>Продавцы</span><span>Объявления</span></div>
      ${d.items.map((r) => html`<div class="src-row" role="row"><span class="src-name"><b>${SRC_NAME[r.src] || r.src}</b>${r.campaign ? html`<small>${r.campaign}</small>` : ''}<i style="width:${Math.round((r.signups / max) * 100)}%"></i></span>
        <span data-l="заходов">${NF.format(r.visits)}</span><span data-l="регистраций"><b>${NF.format(r.signups)}</b></span><span>${pct(r.signups, r.visits)}</span><span>${NF.format(r.sellers)}</span><span data-l="объявлений">${NF.format(r.listings)}</span></div>`)}</div>`
  : html`<div class="empty"><h3>Пока пусто</h3><p>Заходы начнут считаться с этой версии сайта.</p></div>`}
    <section class="panel src-link"><h2 class="h2" style="margin:0">Ссылка с меткой</h2>
      <p class="muted" style="margin:0;font-size:14px">Ставьте такие ссылки в посты, рекламу и сторис — и здесь будет видно, сколько людей пришло и сколько из них стали продавцами.</p>
      <div class="row stack-m"><div class="field" style="flex:1"><label for="sl-src">Где разместите</label><select id="sl-src" class="select">${['vk', 'max', 'telegram', 'instagram', 'yandex-direct', 'dzen', 'ok'].map((k) => html`<option value="${k}">${SRC_NAME[k]}</option>`)}</select></div>
        <div class="field" style="flex:1"><label for="sl-c">Метка кампании <small class="muted">— по желанию</small></label><input id="sl-c" class="input" placeholder="например, post-velosiped" autocomplete="off"></div></div>
      <div class="oa-copy"><code id="sl-url"></code><button type="button" class="btn btn-soft btn-sm" id="sl-copy">Скопировать</button></div>
      <p class="muted" style="margin:0;font-size:13px">Без метки тоже считаем: если человек перешёл из ВКонтакте, Яндекса или Google, источник определится по сайту, с которого он пришёл. «Прямые заходы» — набрали адрес сами или открыли из закладок и мессенджеров, которые не сообщают источник.</p>
    </section>`);
  const upd = () => { const c = $('#sl-c').value.trim().toLowerCase().replace(/[^a-z0-9а-яё_.-]+/gi, '-'); $('#sl-url').textContent = `${location.origin}/?utm_source=${$('#sl-src').value}${c ? `&utm_campaign=${encodeURIComponent(c)}` : ''}`; };
  $('#sl-src').onchange = upd; $('#sl-c').oninput = upd; upd();
  $('#sl-copy').onclick = async () => { const t = $('#sl-url').textContent; try { await navigator.clipboard.writeText(t); toast('Скопировано'); } catch { toast(t); } };
}

// 1.56.0: приложение для iPhone — ключ Apple для push (APNs). Он же даёт Team ID для ссылок torgana.ru → приложение.
/** Поставить push и карту на паузу или включить — с вопросом. Одна функция для плитки «Push» и страницы «Приложение iPhone». */
export async function pausePush(on) {
  if (!(await confirmModal(on ? 'Поставить на паузу?' : 'Включить уведомления и карту?', on ? 'На iPhone перестанут приходить уведомления, и у вас тоже, а карта в приложении скроется. Письма и колокольчик останутся.' : 'Приложение снова начнёт обращаться к Apple. Сначала убедитесь, что срок рассмотрения прошёл.', on ? 'На паузу' : 'Включить'))) return false;
  try { await api('POST', '/api/admin/apns/pause', { on }); toast(on ? 'Уведомления и карта на паузе' : 'Уведомления и карта включены'); return true; } catch (ex) { toast(ex.message, true); return false; }
}
export async function renderApnsAdmin(box) {
  const a = await api('GET', '/api/admin/apns');
  box.innerHTML = String(html`<div class="adm-head"><h1>Приложение iPhone</h1><span class="pf-badge ${a.ready && !a.pausedAt ? 'ok' : ''}">${!a.ready ? 'не подключено' : a.pausedAt ? 'на паузе' : 'push подключены'}</span></div>
    <p class="muted" style="margin:0;max-width:720px">Push в приложение Торгана приходят через Apple. Нужен ключ APNs из Apple Developer — один на все приложения команды.
      С ним же ссылки torgana.ru открываются сразу в приложении. Устройств с приложением: <b>${NF.format(a.devices)}</b>.</p>
    <div class="nt-dev${a.pausedAt ? ' warn' : ''}"><span class="nt-dev-ic">${ic('bell', 20, 2)}</span><span><b>${a.pausedAt ? 'Уведомления и карта на паузе' : 'Уведомления и карта включены'}</b>
      <small>${a.pausedAt ? `С ${dateShort(a.pausedAt)} уведомления в Apple не уходят. Карта Apple скрыта в приложении с версии 2.3. Письма и колокольчик работают` : 'Пауза остановит уведомления и скроет карту в приложении. Письма и колокольчик останутся'}</small></span>
      <button class="btn ${a.pausedAt ? 'btn-dark' : 'btn-line'} btn-sm" type="button" id="ap-pause">${a.pausedAt ? 'Включить' : 'Поставить на паузу'}</button></div>
    <form id="apns-f" class="oa-grid"><section class="panel oa-card">
      <div class="oa-head"><h2 class="h2">Ключ Apple Push</h2><span class="pf-badge ${a.ready ? 'ok' : ''}">${a.ready ? 'сохранён' : 'нет ключа'}</span></div>
      <ol class="ai-steps">
        <li><a href="https://developer.apple.com/account/resources/authkeys/list" target="_blank" rel="noopener">Certificates, Identifiers &amp; Profiles → Keys</a> → «+».</li>
        <li>Имя «Torgana Push», галочка <b>Apple Push Notifications service (APNs)</b> → Continue → Register.</li>
        <li>Скачайте файл <code>AuthKey_….p8</code> (его дают один раз), откройте в Блокноте и вставьте ниже целиком. Key ID — рядом с ключом.</li>
        <li>Team ID — <a href="https://developer.apple.com/account#MembershipDetailsCard" target="_blank" rel="noopener">Membership details</a>.</li>
      </ol>
      <div class="row stack-m"><div class="field" style="flex:1"><label for="ap-team">Team ID</label><input id="ap-team" name="teamId" class="input" value="${a.teamId}" autocomplete="off" maxlength="10" placeholder="10 символов"></div>
        <div class="field" style="flex:1"><label for="ap-kid">Key ID</label><input id="ap-kid" name="keyId" class="input" value="${a.keyId}" autocomplete="off" maxlength="10" placeholder="10 символов"></div></div>
      <div class="field"><label for="ap-key">Ключ .p8</label><textarea id="ap-key" name="key" class="input" rows="5" autocomplete="off" spellcheck="false" style="height:auto;font-family:ui-monospace,monospace;font-size:13px" placeholder="${a.hasKey ? 'сохранён — оставьте пустым, чтобы не менять' : '-----BEGIN PRIVATE KEY-----'}"></textarea></div>
      <details class="ai-more"><summary>Bundle ID</summary><div class="field"><label for="ap-topic">Bundle ID приложения</label><input id="ap-topic" name="topic" class="input" value="${a.topic}" autocomplete="off"></div></details>
      <div class="ai-act"><button class="btn btn-dark" type="submit">Сохранить</button><button class="btn btn-soft" type="button" id="ap-test" ${a.ready ? '' : raw('disabled')}>Проверить на моём iPhone</button>${a.ready ? html`<button class="btn btn-line" type="button" id="ap-off">Удалить ключ</button>` : ''}</div>
      <p class="muted" style="margin:0;font-size:13px">Проверка придёт на iPhone, где открыто приложение Торгана под вашим аккаунтом и разрешены уведомления${a.mine ? ` (у вас: ${a.mine})` : ''}.</p>
      ${a.lastError ? html`<p style="margin:0;font-size:13px;color:var(--danger)">Последняя ошибка Apple (${new Date(a.lastError.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}): ${a.lastError.text}</p>` : ''}
    </section></form>`);
  $('#apns-f').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await api('PUT', '/api/admin/apns', { teamId: f.teamId.value, keyId: f.keyId.value, key: f.key.value, topic: f.topic.value }); toast('Ключ сохранён'); renderApnsAdmin(box); } catch (ex) { toast(ex.message, true); }
  };
  $('#ap-test').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { await api('POST', '/api/admin/apns/test'); toast('Отправили — посмотрите на iPhone'); } catch (ex) { toast(ex.message, true); renderApnsAdmin(box); return; }
    b.disabled = false;
  };
  $('#ap-pause').onclick = async () => { if (await pausePush(!a.pausedAt)) renderApnsAdmin(box); };
  const off = $('#ap-off');
  if (off) off.onclick = async () => { if (!(await confirmModal('Удалить ключ Apple?', 'Push в приложение перестанут приходить, ссылки torgana.ru перестанут открываться в приложении.', 'Удалить', true))) return; try { await api('PUT', '/api/admin/apns', { clear: true }); toast('Ключ удалён'); renderApnsAdmin(box); } catch (ex) { toast(ex.message, true); } };
}

// ---------- поиск и статистика: Вебмастер, Search Console, Метрика ----------
export async function renderSeoAdmin(box) {
  const d = await api('GET', '/api/admin/seo');
  const s = d.seo;
  const step = (n, t, body) => html`<li><span class="seo-n">${n}</span><div><b>${t}</b><p>${body}</p></div></li>`;
  box.innerHTML = String(html`<div class="adm-head"><h1>Поиск и статистика</h1></div>
    <div class="mail-grid">
      <form class="panel settings" id="seo-f" style="max-width:none">
        <h2 class="h2" style="margin:0">Подключение</h2>
        <div class="field"><label for="sy">Яндекс.Вебмастер — код подтверждения</label><input id="sy" name="yandex" class="input" value="${s.yandex}" placeholder="например 1a2b3c4d5e6f7a8b" autocomplete="off"><span class="help">Можно вставить весь тег &lt;meta name="yandex-verification" …&gt; — возьмём код сами.</span></div>
        <div class="field"><label for="sg">Google Search Console — код подтверждения</label><input id="sg" name="google" class="input" value="${s.google}" placeholder="необязательно" autocomplete="off"></div>
        <div class="field"><label for="sm">Яндекс.Метрика — номер счётчика</label><input id="sm" name="metrika" class="input" inputmode="numeric" value="${s.metrika}" placeholder="например 98765432" autocomplete="off"><span class="help">Счётчик включается только у тех, кто нажал «Хорошо» в плашке cookie. Вебвизор выключен.</span></div>
        <div class="field"><label for="smk">Яндекс Карты — ключ JavaScript API</label><input id="smk" name="mapsKey" class="input" value="${s.mapsKey}" placeholder="например 0a1b2c3d-…" autocomplete="off"><span class="help">С ключом в поиске появляется переключатель «Список | Карта». Без ключа карты нет.</span></div>
        <div class="set-btns"><button class="btn btn-dark" type="submit">Сохранить</button></div>
      </form>
      <section class="panel settings" style="max-width:none">
        <h2 class="h2" style="margin:0">Как подключить</h2>
        <ol class="seo-steps">
          ${step(1, 'Вебмастер', html`На <a href="https://webmaster.yandex.ru" target="_blank" rel="noopener" style="text-decoration:underline">webmaster.yandex.ru</a> добавьте сайт https://torgana.ru → способ «Мета-тег» → скопируйте код сюда и сохраните → нажмите «Проверить» в Вебмастере.`)}
          ${step(2, 'Карта сайта', html`В Вебмастере: «Индексирование → Файлы Sitemap» → добавьте <code>${d.sitemap}</code>. Она обновляется сама.`)}
          ${step(3, 'Яндекс Товары', html`В Вебмастере: «Товары и цены → Фиды» → «Добавить фид» → <code>${d.feed}</code>. Объявления-вещи с ценой и фото появятся в товарном блоке выдачи. Фид обновляется раз в час.`)}
          ${step(4, 'Метрика', html`На <a href="https://metrika.yandex.ru" target="_blank" rel="noopener" style="text-decoration:underline">metrika.yandex.ru</a> создайте счётчик для torgana.ru без Вебвизора → номер счётчика — сюда.`)}
          ${step(5, 'Mail.ru', html`Права на torgana.ru в Постмастере и Вебмастере Mail.ru подтверждаются файлом в корне сайта (<code>public/mailru-verification….html</code>, он уже на месте). В <a href="https://webmaster.mail.ru" target="_blank" rel="noopener" style="text-decoration:underline">Вебмастере Mail.ru</a> добавьте ту же карту сайта.`)}
          ${step(6, 'Google', 'По желанию: Search Console → «Тег HTML» → код сюда, затем добавьте ту же карту сайта.')}
          ${step(7, 'Карта объявлений', html`В <a href="https://developer.tech.yandex.ru" target="_blank" rel="noopener" style="text-decoration:underline">Кабинете разработчика Яндекса</a> → «Подключить API» → «JavaScript API и HTTP Геокодер» → в ограничениях укажите сайт torgana.ru → ключ сюда.`)}
        </ol>
        <div class="oa-copy"><code>${d.robots}</code><a class="btn btn-soft btn-sm" href="${d.robots}" target="_blank" rel="noopener">Открыть</a></div>
        <div class="seo-now"><b>IndexNow</b> — Яндекс узнаёт о новых, изменённых и снятых объявлениях за минуты, настраивать ничего не нужно.
          ${d.indexnow.on ? html`${d.indexnow.lastAt ? html`Последняя отправка — ${new Date(d.indexnow.lastAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}, адресов: ${d.indexnow.lastCount}. Всего отправлено: ${d.indexnow.sent}.` : 'Первая отправка — в ближайшие минуты.'}${d.indexnow.error ? html` <span style="color:var(--danger)">Ошибка: ${d.indexnow.error}</span>` : ''}` : 'Включится на настоящем адресе сайта (https).'}</div>
      </section>
    </div>`);
  $('#seo-f', box).onsubmit = async (e) => {
    e.preventDefault();
    try { await api('PUT', '/api/admin/seo', Object.fromEntries(new FormData(e.target).entries())); S.config = await api('GET', '/api/config'); toast('Сохранено'); render(); } catch (ex) { toast(ex.message, true); }
  };
}

// ---------- копии в облако, состояние сервера, устройства модератора ----------
const fmtBytes = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1).replace('.', ',')} ГБ` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)} МБ` : `${Math.max(1, Math.round(b / 1024))} КБ`);
export async function renderBackupAdmin(box) {
  const [d, dev] = await Promise.all([api('GET', '/api/admin/backup'), api('GET', '/api/admin/devices')]);
  const c = d.config;
  const sv = d.server;
  const owner = S.user.isOwner || !sv.owner;
  const L = d.last;
  const lastLine = d.running ? html`<div class="bk-state run"><span class="bk-dot"></span><div><b>Делаем копию…</b><span>${d.running.step || 'база'} · начали ${hm(d.running.at)}</span></div></div>`
    : L ? (L.ok ? html`<div class="bk-state ok">${ic('check', 20, 2.4)}<div><b>Последняя копия — ${when(L.at)}</b><span>база ${fmtBytes(L.dbSize)} · ${L.files ? `новых фото и видео: ${NF.format(L.files)} (${fmtBytes(L.bytes)})` : 'новых фото не было'} · ${L.seconds} с</span></div></div>`
      : html`<div class="bk-state bad">${ic('warn', 20, 2)}<div><b>Копия не сделана — ${when(L.at)}</b><span>${L.error}</span></div></div>`)
      : html`<div class="bk-state">${ic('clock', 20, 2)}<div><b>Копий в облаке ещё не было</b><span>${d.ready ? 'Первая — сегодня ночью или по кнопке «Сделать копию сейчас»' : 'Укажите хранилище слева'}</span></div></div>`;
  const V = d.verify;
  const verifyLine = V ? html`<div class="bk-state ${V.ok ? 'ok' : 'bad'}">${ic(V.ok ? 'shield' : 'warn', 20, 2)}<div><b>${V.ok ? 'Копия проверена' : 'Проверка нашла расхождения'} — ${when(V.at)}</b>
      <span>копия от ${when(V.made)} (${fmtBytes(V.size)}), всего копий базы: ${V.copies}. В копии: ${NF.format(V.copy.users)} польз., ${NF.format(V.copy.listings)} объявл., ${NF.format(V.copy.messages)} сообщ.; на сайте сейчас: ${NF.format(V.live.users)}, ${NF.format(V.live.listings)}, ${NF.format(V.live.messages)}. Фото: проверено ${V.photos.ok} из ${V.photos.checked}, в облаке ${NF.format(V.photos.total)}.</span></div></div>` : '';
  const disk = sv.disk ? Math.round((1 - sv.disk.free / sv.disk.total) * 100) : null;
  box.innerHTML = String(html`<div class="adm-head"><h1>Копии и защита</h1></div>
    <div class="mail-grid">
      <form class="panel settings" id="bk-f" style="max-width:none">
        <div><h2 class="h2" style="margin:0">Копия в облако Selectel</h2>
          <p class="muted" style="margin:6px 0 0;font-size:14px">Каждую ночь с 3:00 до 6:00 по Москве база (сжатая, хранится 30 дней) и новые фото и видео уходят в объектное хранилище. Даже если сервер сломается целиком, всё восстановится из облака.</p></div>
        <div class="field"><label for="bk-e">Адрес хранилища (S3)</label><input id="bk-e" name="endpoint" class="input" value="${c.endpoint}" placeholder="s3.ru-1.storage.selcloud.ru" autocomplete="off" ${owner ? '' : raw('disabled')}></div>
        <div class="row2"><div class="field"><label for="bk-b">Контейнер</label><input id="bk-b" name="bucket" class="input" value="${c.bucket}" placeholder="torgana-backup" autocomplete="off" ${owner ? '' : raw('disabled')}></div>
          <div class="field"><label for="bk-r">Регион</label><input id="bk-r" name="region" class="input" value="${c.region}" placeholder="ru-1" autocomplete="off" ${owner ? '' : raw('disabled')}></div></div>
        <div class="field"><label for="bk-a">Access key</label><input id="bk-a" name="accessKey" class="input" value="${c.accessKey}" autocomplete="off" spellcheck="false" ${owner ? '' : raw('disabled')}></div>
        <div class="field"><label for="bk-s">Secret key</label><input id="bk-s" name="secretKey" class="input" type="password" autocomplete="new-password" placeholder="${c.hasSecret ? 'сохранён — оставьте пустым, чтобы не менять' : ''}" ${owner ? '' : raw('disabled')}></div>
        <div class="field"><label for="bk-p">Папка в контейнере</label><input id="bk-p" name="prefix" class="input" value="${c.prefix}" placeholder="torgana" autocomplete="off" ${owner ? '' : raw('disabled')}><span class="help">При сохранении проверим доступ: запишем и удалим маленький файл.</span></div>
        ${owner ? html`<div class="set-btns"><button class="btn btn-dark" type="submit">Сохранить и проверить</button>${d.ready ? html`<button type="button" class="btn btn-line" data-bk-clear>Отключить</button>` : ''}</div>` : html`<p class="muted" style="margin:0;font-size:13px">Ключи хранилища меняет только владелец сайта.</p>`}
      </form>
      <section class="panel settings" style="max-width:none">
        <h2 class="h2" style="margin:0">Состояние копий</h2>
        ${lastLine}
        ${verifyLine}
        <div class="set-btns"><button type="button" class="btn btn-accent" data-bk-run ${d.ready && !d.running ? '' : raw('disabled')}>${ic('refresh', 18, 2)}Сделать копию сейчас</button>
          <button type="button" class="btn btn-soft" data-bk-verify ${d.ready && d.lastOk ? '' : raw('disabled')}>${ic('shield', 18, 2)}Проверить копию</button></div>
        <p class="muted" style="margin:0;font-size:13px">«Проверить копию» скачивает последнюю копию базы из облака, проверяет её целостность, сравнивает с сайтом и сверяет несколько фото. В облаке уже ${NF.format(d.uploaded.n)} фото и видео (${fmtBytes(d.uploaded.b)}).</p>
        <details class="bk-how"><summary>Как получить ключи в Selectel</summary><ol>
          <li>Панель Selectel → «Объектное хранилище» → создайте <b>приватный</b> контейнер, например <code>torgana-backup</code>.</li>
          <li>«Управление доступом» → «Сервисные пользователи» → добавьте пользователя с ролью «Пользователь объектного хранилища» для этого проекта.</li>
          <li>У пользователя → «S3-ключи» → «Добавить ключ»: Access key и Secret key — сюда.</li>
          <li>Адрес и регион — в настройках контейнера (например, <code>s3.ru-1.storage.selcloud.ru</code>, регион <code>ru-1</code>).</li></ol></details>
      </section>
    </div>
    <div class="mail-grid" style="margin-top:20px">
      <section class="panel settings" style="max-width:none">
        <h2 class="h2" style="margin:0">Сервер</h2>
        <div class="kv">
          <span>Свободно на диске</span><b class="${disk !== null && disk > 90 ? 'danger-t' : ''}">${sv.disk ? `${fmtBytes(sv.disk.free)} из ${fmtBytes(sv.disk.total)} (занято ${disk}%)` : '—'}</b>
          <span>Копия на самом сервере</span><b>${sv.localBackup ? when(sv.localBackup) : 'нет данных'}</b>
          ${sv.video ? html`<span>Обработка видео</span><b class="${sv.video.ffmpeg && !sv.video.failed ? '' : 'warn-t'}">${sv.video.ffmpeg
    ? `ffmpeg ${sv.video.ffmpeg}${sv.video.queue || sv.video.waiting ? ` · в очереди: ${Math.max(sv.video.queue, sv.video.waiting)}` : ''}${sv.video.failed ? ` · не удалось обработать: ${sv.video.failed}` : ''}`
    : `${sv.video.reason} — видео показываются как загружены${sv.video.waiting ? `, ждут обработки: ${sv.video.waiting}` : ''}. Установите на сервере: sudo apt install -y ffmpeg`}</b>` : ''}
          <span>Ошибок за час / сутки</span><b class="${sv.errorsHour >= 5 ? 'warn-t' : ''}">${sv.errorsHour} / ${sv.errorsDay}</b>
          <span>Письма о сбоях</span><b>${sv.mail ? sv.owner || 'первому модератору' : 'почта не подключена'}</b>
        </div>
        ${sv.lastErrors.length ? html`<ul class="bk-errs">${sv.lastErrors.map((e) => html`<li><span>${hm(e.at)}</span>${e.msg}</li>`)}</ul>` : ''}
        <p class="muted" style="margin:0;font-size:13px">Сервер пишет владельцу, если копия не сделана, на диске меньше 2 ГБ, копия на сервере старше суток или за 10 минут больше 10 ошибок. Доступность сайта снаружи каждые 5 минут проверяет GitHub — при падении придёт письмо от GitHub.</p>
      </section>
      <section class="panel settings" style="max-width:none">
        <h2 class="h2" style="margin:0">Мои устройства</h2>
        <p class="muted" style="margin:0;font-size:14px">Когда защита включена, модерация открывается только на подтверждённых устройствах: на новом — код из письма. Устройство помним 30 дней. Включается защита первым подтверждённым кодом — так никто не окажется заперт, если письма не доходят.</p>
        ${dev.items.length ? html`<div class="bk-devs">${dev.items.map((x) => html`<div class="bk-dev"><span class="bk-dev-ic">${ic(/iPhone|Android/.test(x.label) ? 'chat' : 'eye', 18, 2)}</span>
            <span class="bk-dev-t"><b>${x.label}${x.current ? html` <span class="tag accent">это устройство</span>` : ''}</b><span>${x.ip ? `IP ${x.ip} · ` : ''}заходили ${when(x.lastAt)} · до ${dateShort(x.until)}</span></span>
            <button type="button" class="btn btn-line btn-sm" data-dev-rm="${x.id}">${x.current ? 'Выйти' : 'Забыть'}</button></div>`)}</div>`
  : html`<div class="qr-empty">${S.config.mail ? 'Подтверждённых устройств нет.' : 'Почта не подключена — коды не отправить, поэтому модерация пока открывается без кода.'}</div>`}
      </section>
    </div>`);
  const f = $('#bk-f', box);
  if (owner) {
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = $('button[type=submit]', f); b.disabled = true; b.textContent = 'Проверяем доступ…';
      try { await api('PUT', '/api/admin/backup', Object.fromEntries(new FormData(f).entries())); toast('Хранилище подключено — доступ проверен'); renderBackupAdmin(box); } catch (ex) { toast(ex.message, true); b.disabled = false; b.textContent = 'Сохранить и проверить'; }
    };
    const cl = $('[data-bk-clear]', box);
    if (cl) cl.onclick = async () => { if (!(await confirmModal('Отключить копию в облако?', 'Новые копии перестанут уходить в хранилище. Уже сделанные останутся в Selectel.', 'Отключить', true))) return; try { await api('PUT', '/api/admin/backup', { clear: true }); toast('Отключено'); renderBackupAdmin(box); } catch (ex) { toast(ex.message, true); } };
  }
  const run = $('[data-bk-run]', box);
  run.onclick = async () => {
    run.disabled = true;
    try {
      await api('POST', '/api/admin/backup/run');
      toast('Копия началась — это займёт от минуты до нескольких');
      const poll = async () => { if (!box.isConnected) return; const x = await api('GET', '/api/admin/backup'); if (x.running) setTimeout(poll, 3000); else { renderBackupAdmin(box); toast(x.last && x.last.ok ? 'Копия готова' : 'Копия не сделана — подробности на странице', !(x.last && x.last.ok)); } };
      setTimeout(poll, 1500);
      renderBackupAdmin(box);
    } catch (ex) { toast(ex.message, true); run.disabled = false; }
  };
  if (d.running) setTimeout(async () => { if (box.isConnected && $('[data-bk-run]', box)) renderBackupAdmin(box); }, 4000);
  const ver = $('[data-bk-verify]', box);
  ver.onclick = async () => {
    ver.disabled = true; ver.textContent = 'Скачиваем и проверяем…';
    try { const r = await api('POST', '/api/admin/backup/verify'); toast(r.verify.ok ? 'Копия в порядке' : 'Проверка нашла расхождения', !r.verify.ok); renderBackupAdmin(box); } catch (ex) { toast(ex.message, true); renderBackupAdmin(box); }
  };
  $$('[data-dev-rm]', box).forEach((b) => {
    b.onclick = async () => { try { await api('DELETE', `/api/admin/devices/${b.dataset.devRm}`); toast('Устройство забыто'); render(); } catch (ex) { toast(ex.message, true); } };
  });
}

// Модерация с нового устройства: код из письма (lib/ops.js). Ниже кода — что стало с письмом:
// принято почтовым сервисом (тогда искать в «Спаме») или не ушло (с текстом ошибки).
// ---------- примеры объявлений (1.67.0, lib/demo.js) ----------
// 25 продавцов и 50 объявлений с объёмными фото: видны всем с пометкой «Пример», написать продавцу нельзя,
// в поисковики и в сводку не попадают. Добавляются и удаляются разом.
export async function renderDemoAdmin(box) {
  const d = await api('GET', '/api/admin/demo');
  const on = d.listings > 0;
  box.innerHTML = String(html`<div class="adm-head"><h1>Примеры объявлений</h1><span class="pf-badge ${on ? 'ok' : ''}">${on ? 'на сайте' : 'не добавлены'}</span></div>
    <section class="panel settings" style="max-width:640px">
      <p style="margin:0">${on ? html`Сейчас на сайте <b>${NF.format(d.listings)} ${plural(d.listings, 'пример', 'примера', 'примеров')}</b> от ${NF.format(d.sellers)} ${plural(d.sellers, 'продавца', 'продавцов', 'продавцов')}.`
    : html`Добавим <b>${d.available.listings} оформленных объявлений</b> с фото от ${d.available.sellers} продавцов из разных городов — у кого-то одно, у кого-то два-три.`}</p>
      <ul class="demo-rules">
        <li>${ic('tag', 16, 2)}В ленте и поиске — с пометкой «Пример»</li>
        <li>${ic('ban', 16, 2)}Написать продавцу и предложить цену нельзя — вместо кнопок подсказка «Разместить своё»</li>
        <li>${ic('search', 16, 2)}Яндекс и Google их не видят: не в карте сайта, закрыты от индекса</li>
        <li>${ic('chart', 16, 2)}Не входят в сводку, «Итоги дня» и счётчики модерации</li>
      </ul>
      <div class="set-btns">${on ? html`<button type="button" class="btn btn-danger" data-demo="remove">${ic('trash', 18, 2)}Удалить все примеры</button>`
    : html`<button type="button" class="btn btn-accent" data-demo="add">${ic('plus', 18, 2.2)}Добавить примеры</button>`}</div>
    </section>`);
  const b = $('[data-demo]', box);
  b.onclick = async () => {
    const add = b.dataset.demo === 'add';
    if (!add && !(await confirmModal('Удалить все примеры?', 'Уйдут все примеры объявлений, их фото и продавцы. Настоящие объявления не затронутся.', 'Удалить', true))) return;
    b.disabled = true; b.lastChild.textContent = add ? 'Добавляем…' : 'Удаляем…';
    try {
      const r = await api('POST', '/api/admin/demo', { action: b.dataset.demo });
      toast(add ? `Добавлено ${r.listings} ${plural(r.listings, 'пример', 'примера', 'примеров')}` : 'Примеры удалены');
    } catch (e) { toast(e.message, true); }
    renderDemoAdmin(box);
  };
}

export async function viewDevice() {
  setTitle('Вход в модерацию');
  const st = await api('GET', '/api/admin/device').catch(() => ({}));
  if (st.confirmed || (st.trusted && st.armed)) { if (location.pathname === '/admin/device') go('/admin', true); else render(); return; }
  const arming = !st.armed; // защита ещё не включена — человек включает её сам
  authPage(arming ? 'Защита модерации' : 'Вход в модерацию', arming
    ? `Пришлём код на ${st.email || 'вашу почту'}. Когда введёте его, модерация на новых устройствах будет открываться только по коду из письма — даже если кто-то узнает пароль. Это устройство запомним на 30 дней.`
    : `Это устройство мы видим впервые. Чтобы модерацию не открыл никто, кроме вас, — даже зная пароль, — пришлём код на ${st.email || 'вашу почту'}. Устройство запомним на 30 дней.`,
    html`<div id="dev-code"><button type="button" class="btn btn-dark btn-lg btn-block" data-dev-send>${ic('mail', 18, 2)}Отправить код</button></div><div id="dev-mail" class="dev-mail" aria-live="polite"></div>`,
    html`<p class="alt"><a href="/">На главную</a></p>`);
  let timer = null;
  const paint = (x) => {
    const box = $('#dev-mail');
    if (!box || !x) return;
    const L = x.letter;
    if (x.armed && x.trusted && !x.confirmed) { clearTimeout(timer); toast('Почта сейчас не работает — модерация открыта без кода. Почините её в разделе «Почта»', true); render(); return; }
    box.innerHTML = String(!L ? '' : L.status === 'sent'
      ? html`<div class="bk-state ok">${ic('check', 20, 2.4)}<div><b>Письмо отправлено в ${hm(L.sentAt)}</b><span>Почтовый сервис его принял. Если письма нет пару минут — посмотрите «Спам» и «Рассылки», найдите «код для входа в модерацию».</span></div></div>`
      : L.error
        ? html`<div class="bk-state bad">${ic('warn', 20, 2)}<div><b>${L.status === 'failed' ? 'Письмо не отправлено' : `Письмо пока не ушло — пробуем ещё раз (попытка ${L.attempts})`}</b><span>Ответ почтового сервиса: ${L.error}</span></div></div>`
        : html`<div class="bk-state run"><span class="bk-dot"></span><div><b>Отправляем письмо…</b><span>Обычно это несколько секунд.</span></div></div>`);
    clearTimeout(timer);
    if (L && L.status === 'pending' && box.isConnected) timer = setTimeout(async () => paint(await api('GET', '/api/admin/device').catch(() => null)), 2500);
  };
  setCleanup(() => clearTimeout(timer));
  const watch = async () => paint(await api('GET', '/api/admin/device').catch(() => null));
  const startCode = (r) => codeForm($('#dev-code'), {
    email: r.email || st.email, wait: r.wait || 60,
    send: async () => { const x = await api('POST', '/api/admin/device/send'); setTimeout(watch, 800); return x; },
    check: async (code) => { await api('POST', '/api/admin/device/verify', { code }); toast(arming ? 'Защита включена — это устройство подтверждено на 30 дней' : 'Устройство подтверждено на 30 дней'); if (location.pathname === '/admin/device') go('/admin?status=backup', true); else render(); }
  });
  if (st.letter && st.letter.createdAt > Date.now() - 15 * 60 * 1000) { startCode({ email: st.email, wait: Math.max(0, 60 - Math.round((Date.now() - st.letter.createdAt) / 1000)) }); paint(st); return; }
  $('[data-dev-send]').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try { const r = await api('POST', '/api/admin/device/send'); startCode(r); setTimeout(watch, 800); } catch (ex) { toast(ex.message, true); e.currentTarget.disabled = false; }
  };
}
