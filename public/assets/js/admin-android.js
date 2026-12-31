// Модерация → Настройки → «Приложение Android» (1.157.0): ключи RuStore и Google для push и отпечатки подписи для ссылок в приложение.
// У каждого сервиса своя пауза: Google — за рубежом (США), его включают, только когда передача разрешена.
import { $, $$, NF, api, html, raw } from './core.js';
import { ic } from './icons.js';
import { confirmModal, toast } from './ui.js';

const URL_ = '/api/admin/android-push';
const mono = raw('style="height:auto;padding:12px 16px;font-family:ui-monospace,monospace;font-size:13px" autocomplete="off" spellcheck="false"');

export async function renderAndroidAdmin(box) {
  const d = await api('GET', URL_); const r = d.rustore; const g = d.google; const again = () => renderAndroidAdmin(box);
  const badge = (x) => html`<span class="pf-badge ${x.ready && !x.paused ? 'ok' : ''}">${!x.ready ? 'нет ключа' : x.paused ? 'на паузе' : 'отправляем'}</span>`;
  const acts = (via, x) => html`<div class="ai-act"><button class="btn btn-dark" type="submit">Сохранить</button>${x.ready ? html`<button class="btn btn-soft" type="button" data-pause="${via}">${x.paused ? 'Включить' : 'Поставить на паузу'}</button><button class="btn btn-line" type="button" data-clear="${via}">Удалить ключ</button>` : ''}</div>`;
  box.innerHTML = String(html`<div class="adm-head"><h1>Приложение Android</h1><span class="pf-badge ${(r.ready && !r.paused) || (g.ready && !g.paused) ? 'ok' : ''}">${!r.ready && !g.ready ? 'не подключено' : r.paused && g.paused ? 'на паузе' : 'push подключены'}</span></div>
    <p class="muted" style="margin:0;max-width:720px">Уведомления доставляет RuStore, а на телефонах без него — Google. Они видят только общую фразу вроде «Новое сообщение»: имя, фото и текст приложение берёт у Торганы само. Устройств с приложением: <b>${NF.format(d.devices)}</b>.</p>
    <div class="nt-dev"><span class="nt-dev-ic">${ic('bell', 20, 2)}</span><span><b>Проверка</b><small>Придёт на телефон, где открыто приложение под вашим аккаунтом и включены уведомления${d.mine ? ` (у вас: ${d.mine})` : ''}</small></span><button class="btn btn-soft btn-sm" type="button" id="an-test" ${r.ready || g.ready ? '' : raw('disabled')}>Отправить</button></div>
    ${d.lastError ? html`<p style="margin:0;font-size:13px;color:var(--danger)">Последняя ошибка (${new Date(d.lastError.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}): ${d.lastError.text}</p>` : ''}
    <div class="oa-grid">
      <form class="panel oa-card" data-f="rustore"><div class="oa-head"><h2 class="h2">RuStore</h2>${badge(r)}</div>
        <ol class="ai-steps"><li><a href="https://console.rustore.ru" target="_blank" rel="noopener">RuStore Консоль</a> → приложение «Торгана» → «Push-уведомления» → создайте проект.</li><li>Скопируйте <b>ID проекта</b> и <b>сервисный токен</b> — они рядом.</li></ol>
        <div class="field"><label for="an-pid">ID проекта</label><input id="an-pid" name="projectId" class="input" value="${r.projectId}" autocomplete="off"></div>
        <div class="field"><label for="an-tok">Сервисный токен</label><input id="an-tok" name="token" type="password" class="input" autocomplete="off" placeholder="${r.hasToken ? 'сохранён — оставьте пустым, чтобы не менять' : ''}"></div>
        ${acts('rustore', r)}</form>
      <form class="panel oa-card" data-f="google"><div class="oa-head"><h2 class="h2">Google</h2>${badge(g)}</div>
        <p class="muted" style="margin:0;font-size:14px">Для телефонов без RuStore и для Google Play. Google — в США: включайте, только когда о передаче за рубеж сообщили Роскомнадзору и срок рассмотрения прошёл.</p>
        <ol class="ai-steps"><li><a href="https://console.firebase.google.com" target="_blank" rel="noopener">Firebase</a> → создайте проект → «Добавить приложение» → Android, имя пакета <code>ru.torgana.app</code>.</li><li>Скачайте <code>google-services.json</code>, откройте в Блокноте и вставьте целиком.</li><li>«Настройки проекта» → «Сервисные аккаунты» → «Создать закрытый ключ» — файл вставьте ниже.</li></ol>
        <div class="field"><label for="an-app">google-services.json</label><textarea id="an-app" name="app" class="input" rows="3" ${mono} placeholder="${g.projectId ? `сохранён: ${g.projectId}` : '{ "project_info": …'}"></textarea></div>
        <div class="field"><label for="an-key">Ключ сервисного аккаунта</label><textarea id="an-key" name="key" class="input" rows="3" ${mono} placeholder="${g.hasKey ? 'сохранён — оставьте пустым, чтобы не менять' : '{ "type": "service_account", …'}"></textarea></div>
        ${acts('google', g)}</form>
      <form class="panel oa-card" data-f="prints"><div class="oa-head"><h2 class="h2">Ссылки в приложение</h2><span class="pf-badge ${d.prints.length ? 'ok' : ''}">${d.prints.length ? 'подключены' : 'нет отпечатка'}</span></div>
        <p class="muted" style="margin:0;font-size:14px">Чтобы ссылки torgana.ru открывались сразу в приложении, Android сверяет отпечаток ключа подписи. Он не секретный. Отпечатков может быть два: ваш ключ (RuStore) и ключ Google Play (Play Console → «Целостность приложения»).</p>
        <div class="field"><label for="an-pr">Отпечатки SHA-256, по одному в строке</label><textarea id="an-pr" name="prints" class="input" rows="3" ${mono} placeholder="14:6D:E9:…">${d.prints.join('\n')}</textarea></div>
        <div class="ai-act"><button class="btn btn-dark" type="submit">Сохранить</button></div></form>
    </div>`);
  const run = async (fn, ok) => { try { await fn(); toast(ok); again(); } catch (e) { toast(e.message, true); } };
  $$('form[data-f]', box).forEach((f) => {
    f.onsubmit = (e) => {
      e.preventDefault();
      const k = f.dataset.f; const v = Object.fromEntries(new FormData(f));
      run(() => api('PUT', URL_, { [k]: k === 'prints' ? v.prints : v }), 'Сохранено');
    };
  });
  $$('[data-pause]', box).forEach((b) => {
    b.onclick = async () => {
      const via = b.dataset.pause; const on = !d[via].paused; const name = via === 'google' ? 'Google' : 'RuStore';
      const text = on ? `Через ${name} перестанут приходить уведомления, и у вас тоже. Письма и колокольчик останутся.` : via === 'google' ? 'Адреса телефонов начнут уходить в Google (США). Сначала убедитесь, что Роскомнадзор уведомлён и срок рассмотрения прошёл.' : 'Приложение начнёт получать адреса для уведомлений в RuStore и сохранять их у нас.';
      if (await confirmModal(on ? 'Поставить на паузу?' : `Включить ${name}?`, text, on ? 'На паузу' : 'Включить')) run(() => api('POST', `${URL_}/pause`, { via, on }), on ? 'Поставили на паузу' : 'Уведомления включены');
    };
  });
  $$('[data-clear]', box).forEach((b) => { b.onclick = async () => { if (await confirmModal('Удалить ключ?', 'Уведомления через этот сервис перестанут приходить.', 'Удалить', true)) run(() => api('PUT', URL_, { clear: b.dataset.clear }), 'Ключ удалён'); }; });
  $('#an-test', box).onclick = () => run(() => api('POST', `${URL_}/test`), 'Отправили — посмотрите на телефон');
}
