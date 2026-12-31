// Модерация → Уведомления и Почта: push и письма модератору, тексты для людей, SMTP и журнал отправки.
import { $, $$, NF, S, api, html, plural, raw, when } from './core.js';
import { MARK, MARK_VB, ic } from './icons.js';
import { confirmModal, toast } from './ui.js';
import { render } from './router.js';

// ---------- уведомления (1.66.0) ----------
// Одна страница: «Мне» — какие push присылать этому модератору, пробное у каждого вида, письма о новом;
// «Тексты» — все push людям и модераторам: текст по умолчанию, свой текст, пробное себе. Каталог — lib/push-texts.js.
export async function renderNotifyAdmin(box, tab = location.hash === '#texts' ? 'texts' : 'me') {
  const [cur, d] = await Promise.all([api('GET', '/api/admin/me/notify'), api('GET', '/api/admin/push/texts')]);
  const MODES = [['instant', 'Сразу', 'Одним письмом в течение минуты после нового'], ['hourly', 'Раз в час', 'Сводка всего нового за час'], ['off', 'Не присылать', 'Смотрю сам на сайте']];
  const KINDS = [['pending', 'Новые объявления на проверку', 'И изменённые — после правки они снова в очереди'], ['reports', 'Жалобы на объявления', ''], ['support', 'Сообщения в поддержку', 'Только те, что ещё никто не прочитал']];
  const firstKey = (k) => (d.items.find((x) => x.admin && x.group === k) || {}).key;
  const test = async (btn, body) => {
    btn.disabled = true;
    try { const r = await api('POST', '/api/admin/push/test', body); toast(r.sent > 1 ? `Отправлено: ${r.sent} — проверьте телефон` : 'Отправлено — проверьте телефон'); } catch (e) { toast(e.message, true); }
    btn.disabled = false;
  };
  // Состояние телефонов модератора: нет ключей → в «Приложение …»; всё на паузе; нет устройства → куда нажать в приложении.
  const n = d.devices + (d.androidDevices || 0); const able = (d.apple || d.android) && n > 0;
  const stop = (icon, title, sub, act = '') => html`<div class="nt-dev warn"><span class="nt-dev-ic">${ic(icon, 20, 2)}</span><span><b>${title}</b><small>${sub}</small></span>${act}</div>`;
  const phone = !d.apple && !d.android ? stop('warn', 'Push не подключены', 'Сначала вставьте ключи — без них уведомления не уходят никому', html`<a class="btn btn-dark btn-sm" href="/admin?status=apns">Подключить</a>`)
    : (!d.apple || d.paused) && (!d.android || d.androidPaused) ? stop('bell', 'Уведомления на паузе', 'Не уходят никому, вам тоже. Письма и колокольчик работают', html`<a class="btn btn-dark btn-sm" href="/admin?status=${d.apple ? 'apns' : 'android'}">Открыть</a>`)
    : !n ? stop('phone', 'На вашем телефоне уведомления не включены', 'Приложение Торгана → Профиль → Настройки → Уведомления → «Включить уведомления»')
      : html`<div class="nt-dev"><span class="nt-dev-ic">${ic('phone', 20, 2)}</span><span><b>Телефон подключён</b><small>Push приходят на ${n} ${plural(n, 'устройство', 'устройства', 'устройств')}</small></span><button class="btn btn-soft btn-sm" type="button" data-test-all>Все пробные</button></div>`;
  const meTab = html`${phone}
    <section class="nt-sec"><h2 class="h2">Push модератору</h2><p class="muted">Сразу, на телефон с приложением. Ваши собственные действия не присылаем.</p>
      <div class="nt-rows" id="ntp">${d.kinds.map(({ k, name, sub }) => html`<div class="nt-row"><span class="nt-t"><b>${name}</b><small>${sub}</small></span>
        <button class="btn btn-line btn-sm" type="button" data-test="${firstKey(k)}" ${able ? '' : raw('disabled')}>Пробное</button>
        <label class="mini-switch"><input type="checkbox" name="push" value="${k}" aria-label="${name}" ${cur.push.includes(k) ? raw('checked') : ''}><span class="track"></span></label></div>`)}</div></section>
    <section class="nt-sec"><h2 class="h2">Письма о новом</h2><p class="muted">${S.config.mail ? `На ${S.user.email}. У каждого модератора — свои настройки.` : raw('Почта ещё не подключена — письма начнут приходить после настройки в разделе <a href="/admin?status=mail">«Почта»</a>.')}</p>
      <form id="nt" class="nt-form">
        <div class="nt-modes" role="radiogroup" aria-label="Как часто">${MODES.map(([k, t, sub]) => html`<label class="nt-mode"><input type="radio" name="mode" value="${k}" ${cur.mode === k ? raw('checked') : ''}><span><b>${t}</b><small>${sub}</small></span></label>`)}</div>
        <div class="nt-rows nt-kinds ${cur.mode === 'off' ? 'off' : ''}">${KINDS.map(([k, t, sub]) => html`<label class="nt-row"><span class="nt-t"><b>${t}</b>${sub ? html`<small>${sub}</small>` : ''}</span><span class="mini-switch"><input type="checkbox" name="kinds" value="${k}" aria-label="${t}" ${cur.kinds.includes(k) ? raw('checked') : ''}><span class="track"></span></span></label>`)}</div>
      </form></section>`;
  // Тексты: людям — по группам переключателей, модераторам — по видам.
  const own = (x) => !!(x.title || x.body);
  const row = (x) => html`<details class="pt-item" data-key="${x.key}"><summary><span class="nt-t"><b>${x.name}</b><small>${x.sample.title}</small></span>${own(x) ? html`<span class="tag accent">свой текст</span>` : ''}${ic('down', 18, 2)}</summary>
    <form class="pt-edit" data-key="${x.key}">
      <div class="pt-banner"><span class="pt-logo"><svg width="17" height="20" viewBox="${MARK_VB}" aria-hidden="true">${raw(MARK)}</svg></span><span><b data-pv-t>${x.sample.title}</b><small data-pv-b>${x.sample.body}</small></span></div>
      <label class="field"><span>Заголовок</span><input class="input" name="title" maxlength="30" value="${x.title || x.defTitle}"></label>
      <label class="field"><span>Текст</span><textarea class="input" name="body" rows="3" maxlength="300">${x.body || x.defBody}</textarea></label>
      ${x.vars.length ? html`<div class="pt-vars"><small class="muted">Подставится само — нажмите, чтобы вставить:</small>${x.vars.map((v) => html`<button type="button" class="chip" data-var="${v}">{${v}}</button>`)}</div>` : ''}
      <div class="pt-act"><button class="btn btn-accent" type="submit">Сохранить</button><button class="btn btn-soft" type="button" data-test="${x.key}" ${able ? '' : raw('disabled')}>${ic('phone', 16, 2)}Прислать себе</button>
        <button class="btn btn-line" type="button" data-reset ${own(x) ? '' : raw('disabled')}>${ic('refresh', 16, 2)}Стандартный</button></div>
    </form></details>`;
  const block = (title, sub, items) => (items.length ? html`<section class="nt-sec"><h2 class="h2">${title}</h2>${sub ? html`<p class="muted">${sub}</p>` : ''}<div class="pt-list">${items.map(row)}</div></section>` : '');
  const textsTab = html`<p class="muted nt-lead">Тексты по умолчанию уже стоят везде. Меняйте только то, что хотите сказать иначе, — «Стандартный» вернёт исходный текст. Слова в {скобках} подставятся сами.</p>
    <nav class="seg adm-tabs nt-aud" aria-label="Кому"><a href="#texts" data-aud="user" class="on">Пользователям</a><a href="#texts" data-aud="admin">Модераторам</a></nav>
    <div data-aud-box="user">${d.groups.map((g) => block(g.name, g.sub, d.items.filter((x) => !x.admin && x.group === g.k)))}</div>
    <div data-aud-box="admin" hidden>${d.kinds.map((g) => block(g.name, g.sub, d.items.filter((x) => x.admin && x.group === g.k)))}</div>`;
  box.innerHTML = String(html`<div class="adm-head"><h1>Уведомления</h1></div>
    <nav class="seg adm-tabs nt-tabs" aria-label="Раздел"><a href="/admin?status=notify" class="${tab === 'me' ? 'on' : ''}" data-tab="me">Мне</a><a href="/admin?status=notify#texts" class="${tab === 'texts' ? 'on' : ''}" data-tab="texts">Тексты</a></nav>
    <div class="nt-page">${tab === 'me' ? meTab : textsTab}</div>`);
  $$('[data-tab]', box).forEach((a) => { a.onclick = (e) => { e.preventDefault(); history.replaceState(history.state, '', a.getAttribute('href')); renderNotifyAdmin(box, a.dataset.tab); }; });
  $$('[data-test]', box).forEach((b) => { b.onclick = () => test(b, { key: b.dataset.test }); });
  const all = $('[data-test-all]', box); if (all) all.onclick = () => test(all, { all: true });
  if (tab === 'me') {
    const fp = $('#ntp');
    fp.onchange = async (e) => {
      if (e.target.name !== 'push') return;
      try { await api('PUT', '/api/admin/me/notify', { push: $$('input[name=push]:checked', fp).map((x) => x.value) }); toast('Сохранено'); } catch (ex) { toast(ex.message, true); }
    };
    const f = $('#nt');
    f.onchange = async () => {
      const mode = f.mode.value;
      $('.nt-kinds', f).classList.toggle('off', mode === 'off');
      try { await api('PUT', '/api/admin/me/notify', { mode, kinds: $$('input[name=kinds]:checked', f).map((x) => x.value) }); toast(mode === 'off' ? 'Письма о новом отключены' : 'Сохранено'); } catch (e) { toast(e.message, true); }
    };
    return;
  }
  $$('[data-aud]', box).forEach((a) => { a.onclick = (e) => { e.preventDefault(); $$('[data-aud]', box).forEach((x) => x.classList.toggle('on', x === a)); $$('[data-aud-box]', box).forEach((x) => { x.hidden = x.dataset.audBox !== a.dataset.aud; }); }; });
  // Живой пример: как увидит человек — с примером подстановок.
  const sample = (key) => d.items.find((x) => x.key === key);
  const fill = (t) => t.replace(/\{([^{}]+)\}/g, (m, v) => (v in d.samples ? d.samples[v] : m));
  $$('.pt-edit', box).forEach((f) => {
    const key = f.dataset.key;
    const pv = () => { $('[data-pv-t]', f).textContent = fill(f.title.value || sample(key).defTitle); $('[data-pv-b]', f).textContent = fill(f.body.value || sample(key).defBody); };
    f.oninput = pv;
    let last = f.body;
    f.title.onfocus = () => { last = f.title; }; f.body.onfocus = () => { last = f.body; };
    $$('[data-var]', f).forEach((c) => { c.onclick = () => { const el = last; const at = el.selectionStart ?? el.value.length; el.value = `${el.value.slice(0, at)}{${c.dataset.var}}${el.value.slice(el.selectionEnd ?? at)}`; el.focus(); pv(); }; });
    const save = async (title, body, msg) => {
      try { await api('PUT', `/api/admin/push/texts/${key}`, { title, body }); toast(msg); renderNotifyAdmin(box, 'texts').then(() => { const el = $(`.pt-item[data-key="${key}"]`, box); if (el) { el.open = true; if (el.closest('[data-aud-box="admin"]')) $('[data-aud="admin"]', box).click(); } }); } catch (e) { toast(e.message, true); }
    };
    f.onsubmit = (e) => { e.preventDefault(); save(f.title.value, f.body.value, 'Текст сохранён'); };
    $('[data-reset]', f).onclick = () => save('', '', 'Вернули стандартный текст');
  });
}

// Модерация → Почта: подключение SMTP, проверка письмом, журнал отправки.
export function renderMailAdmin(box, { config: c, stats: st, codes, delivery: dv = {} }) {
  const SECURITY = [['ssl', 'SSL (обычно порт 465)'], ['starttls', 'STARTTLS (порт 587 или 2525)']];
  const STATUS = { pending: 'в очереди', sent: 'отправлено', failed: 'не доставлено' };
  const KIND = { device: 'Код для модерации', ops: 'Владельцу о сбое', verify: 'Подтверждение email', reset: 'Восстановление пароля', message: 'Новое сообщение', moderation: 'Модерация', support: 'Ответ поддержки', account: 'Блокировка аккаунта', mod: 'Модератору о новом', billing: 'Оплата и тарифы', code: 'Код подтверждения', test: 'Проверка' };
  const domain = (c.from || 'no-reply@torgana.ru').split('@')[1];
  box.innerHTML = String(html`
    <div class="stats">
      <div class="stat"><div class="n">${c.ready ? 'Подключена' : 'Нет'}</div><div class="k">${c.ready ? `письма уходят с ${c.from}` : 'письма не отправляются'}</div></div>
      <div class="stat"><div class="n">${NF.format(st.sent)}</div><div class="k">отправлено за 30 дней</div></div>
      <div class="stat"><div class="n">${NF.format(st.pending)}</div><div class="k">в очереди</div></div>
      <div class="stat"><div class="n">${NF.format(st.failed)}</div><div class="k">не доставлено</div></div>
    </div>
    ${c.ready ? '' : html`<div class="banner warn" style="margin-bottom:20px"><strong>Почта не подключена.</strong> Пока её нет, на сайте скрыты «Забыли пароль?» и подтверждение email, письма о сообщениях и решениях модерации не уходят.</div>`}
    <div class="mail-grid">
      <form class="panel settings" id="mf" style="max-width:none">
        <div style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><h2 class="h2" style="margin:0">Подключение</h2>
          <button type="button" class="btn btn-soft btn-sm" id="preset">Заполнить для SMTP.BZ</button></div>
        <div class="row stack-m"><div class="field" style="flex:2"><label for="m-host">Сервер SMTP</label><input id="m-host" name="host" class="input" value="${c.host || ''}" placeholder="connect.smtp.bz"></div>
          <div class="field" style="flex:1"><label for="m-port">Порт</label><input id="m-port" name="port" class="input" inputmode="numeric" value="${c.port || ''}" placeholder="2525"></div></div>
        <div class="field"><label for="m-sec">Шифрование</label><select id="m-sec" name="security" class="select">${SECURITY.map(([v, t]) => html`<option value="${v}" ${c.security === v ? raw('selected') : ''}>${t}</option>`)}</select></div>
        <div class="field"><label for="m-user">Логин</label><input id="m-user" name="user" class="input" value="${c.user || ''}" autocomplete="off" placeholder="Логин из личного кабинета SMTP.BZ"></div>
        <div class="field"><label for="m-pass">Пароль</label><input id="m-pass" name="pass" type="password" class="input" autocomplete="new-password" placeholder="${c.hasPass ? 'Сохранён — оставьте пустым, чтобы не менять' : 'Пароль SMTP из личного кабинета'}"></div>
        <div class="row stack-m"><div class="field" style="flex:1"><label for="m-from">Адрес отправителя</label><input id="m-from" name="from" class="input" value="${c.from || ''}" placeholder="no-reply@torgana.ru"></div>
          <div class="field" style="flex:1"><label for="m-name">Имя отправителя</label><input id="m-name" name="fromName" class="input" value="${c.fromName || ''}" placeholder="Торгана"></div></div>
        <div class="field"><label for="m-reply">Ответы на письма — на адрес</label><input id="m-reply" name="replyTo" class="input" type="email" value="${c.replyTo || ''}" placeholder="${S.config.supportEmail || 'support@torgana.ru'}">
          <span class="help">Если человек ответит на уведомление, письмо придёт сюда, а не на адрес отправителя. По умолчанию — адрес поддержки.</span></div>
        <div class="field"><label for="m-key">Ключ API SMTP.BZ</label><input id="m-key" name="apiKey" type="password" class="input" autocomplete="new-password" placeholder="${c.hasKey ? 'Сохранён — оставьте пустым, чтобы не менять' : 'Ключ из личного кабинета SMTP.BZ'}">
          ${c.hasKey && dv.at ? html`<span class="help ${dv.ok ? 'mk-ok' : 'mk-bad'}">${dv.ok ? `Ключ работает. Вернулось писем за 30 дней: ${dv.returned}` : dv.error}</span>` : ''}
          ${dv.fields ? html`<span class="help mk-bad">Ответ SMTP.BZ незнакомого вида, поля: ${dv.fields}</span>` : ''}
          <span class="help">С ключом сайт узнаёт, что письмо вернулось, и сразу говорит человеку: «Такого ящика нет — проверьте адрес».</span></div>
        <div class="form-error hidden" id="m-err" role="alert"></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-dark" type="submit">Сохранить</button></div>
        <p class="muted" style="margin:0;font-size:13px">Чтобы письма не попадали в спам, домен ${domain} подтверждается в SMTP.BZ, а в DNS домена добавляются записи SPF и DKIM, которые выдаст сервис.</p>
      </form>
      <div style="display:flex;flex-direction:column;gap:20px">
        <div class="panel" style="display:flex;flex-direction:column;gap:12px">
          <h2 class="h2" style="margin:0">Коды по почте</h2>
          <label class="switch"><span>Спрашивать код из письма<small>6 цифр при регистрации и входе с неподтверждённой почтой, код для входа в модерацию с нового устройства</small></span><input type="checkbox" id="m-codes" ${codes ? raw('checked') : ''} ${c.ready ? '' : raw('disabled')}><span class="track"></span></label>
          ${codes ? '' : html`<div class="banner warn" style="font-size:14px">${c.ready ? 'Коды выключены: регистрация и вход — без кода, модерация — без подтверждения устройства. Включите, когда тестовое письмо дойдёт до почты.' : 'Почта не подключена — коды не отправить, поэтому они выключены.'}</div>`}
        </div>
        <form class="panel" id="mt" style="display:flex;flex-direction:column;gap:14px">
          <h2 class="h2" style="margin:0">Проверка</h2>
          <p class="muted" style="margin:0;font-size:14px">Отправим тестовое письмо сразу, минуя очередь, и покажем ответ почтового сервиса.</p>
          <div class="row"><label class="sr" for="mt-to">Кому</label><input id="mt-to" class="input" type="email" value="${S.user.email}">
            <button class="btn btn-accent" type="submit" ${c.ready ? '' : raw('disabled')}>Отправить</button></div>
          <div class="form-error hidden" id="mt-err" role="alert"></div>
        </form>
        <div class="panel" id="avatar"><h2 class="h2" style="margin:0">Аватарка отправителя</h2>
          <p class="muted" style="margin:0;font-size:14px">Картинку рядом с письмом каждая почта берёт из своего источника. Сайт сам её не передаёт: подключите один раз в каждой почте, затем проверьте тестовым письмом.</p>
          <ol class="avatar-steps">
            <li><strong>Mail.ru</strong> — <a href="https://postmaster.mail.ru/" target="_blank" rel="noopener">postmaster.mail.ru</a>: добавить домен ${domain}, «Настройки» → «Изменить аватар», загрузить <a href="/assets/icons/apple-touch-icon.png" download="torgana-avatar-180.png">картинку 180×180</a>. Действует на весь домен после модерации Mail.ru.</li>
            <li><strong>Яндекс Почта</strong> — портрет Яндекс ID ящика ${c.from || `no-reply@${domain}`} в Яндекс 360: <a href="https://id.yandex.ru/" target="_blank" rel="noopener">id.yandex.ru</a> → фото, <a href="/assets/icons/icon-512.png" download="torgana-avatar-512.png">картинка 512×512</a>. Яндекс не обещает показ для писем через сторонний сервис отправки — проверьте письмом.</li>
            <li><strong>Gmail</strong> — Google-аккаунт на адрес ${c.from || `no-reply@${domain}`} («Использовать существующий адрес» при регистрации), фото профиля — <a href="/assets/icons/icon-512.png" download="torgana-avatar-512.png">та же картинка</a>. Появляется через несколько дней.</li>
          </ol>
        </div>
        <div class="panel"><h2 class="h2" style="margin:0 0 12px">Последние письма</h2>
          ${st.recent.length ? html`<div style="display:flex;flex-direction:column;gap:10px">${st.recent.map((r) => html`<div style="display:flex;gap:10px;justify-content:space-between;font-size:14px;border-bottom:1px solid var(--line);padding-bottom:10px">
            <span style="min-width:0"><strong>${KIND[r.kind] || r.kind}</strong> · ${r.to_email}<br><span class="muted">${when(r.created_at)}${r.last_error ? html` · ${r.last_error}` : ''}</span></span>
            <span class="tag ${r.status === 'sent' ? 'accent' : ''}" style="flex:none;align-self:flex-start">${STATUS[r.status]}</span></div>`)}</div>` : html`<p class="muted" style="margin:0">Писем пока не было.</p>`}
        </div>
      </div>
    </div>`);
  const mc = $('#m-codes', box);
  mc.onchange = async () => {
    if (mc.checked && !(await confirmModal('Включить коды по почте?', 'Убедитесь, что тестовое письмо дошло: иначе новые пользователи не смогут зарегистрироваться, а вы — войти в модерацию с нового устройства.', 'Включить'))) { mc.checked = false; return; }
    try { await api('PUT', '/api/admin/mail/codes', { on: mc.checked }); toast(mc.checked ? 'Коды включены' : 'Коды выключены'); render(); } catch (ex) { mc.checked = !mc.checked; toast(ex.message, true); }
  };
  const f = $('#mf', box);
  // Selectel закрывает исходящий порт 465 — SMTP.BZ подключаем через 2525 со STARTTLS (как в ALBAKOV).
  $('#preset', box).onclick = () => { f.host.value = 'connect.smtp.bz'; f.port.value = '2525'; f.security.value = 'starttls'; if (!f.from.value) f.from.value = 'no-reply@torgana.ru'; if (!f.fromName.value) f.fromName.value = 'Торгана'; f.user.focus(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#m-err', box); err.classList.add('hidden');
    try {
      const sent = Object.fromEntries(new FormData(f).entries());
      const { delivery } = await api('PUT', '/api/admin/mail', sent);
      S.config = await api('GET', '/api/config');
      if (sent.apiKey) toast(delivery.ok ? 'Ключ подошёл' : delivery.error, !delivery.ok); else toast('Сохранено. Отправьте тестовое письмо, чтобы проверить.');
      render();
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  };
  $('#mt', box).onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#mt-err', box); err.classList.add('hidden');
    const b = $('button', e.target); b.disabled = true; b.textContent = 'Отправляем…';
    try { const r = await api('POST', '/api/admin/mail/test', { to: $('#mt-to', box).value }); toast(`Письмо отправлено на ${r.to}`); render(); } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); b.disabled = false; b.textContent = 'Отправить'; }
  };
}
