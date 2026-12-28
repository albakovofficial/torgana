// Вход и регистрация (26.12, макет «Торгана: вид в приложении», выбор владельца; то же в приложении — LoginView.swift).
// Карточка с фигурой (authcard.js), одно поле за раз. Вход: почта → пароль (→ код, если почта не подтверждена).
// Регистрация (28.12, владелец: «сделаем как у других»): почта → код из письма → имя → пароль с условиями и согласием. Почта
// занята — сразу шаг «Введите пароль». По кнопке из письма-напоминания (/confirm?k=…) — сразу шаг с кодом (resume). Верно — фигура зеленеет, вспышка, «Вы вошли»,
// затем загрузка (loader.js) — и открывается главная (или ?next). Неверно — всё вздрагивает и краснеет.
import { $, $$, NATIVE, S, api, app, html } from './core.js';
import { ic } from './icons.js';
import { go, setCleanup, setTitle } from './router.js';
import { refreshMe, srcOf } from './main.js';
import { metrikaGoal, themeSet } from './layout.js';
import { veil } from './loader.js';
import { pause } from './motion.js';
import { appleGo } from './auth.js';
import { codeHelp } from './guest-support.js';
import { authCard, codeNote, looksLikeMail, mailChip, strong } from './authcard.js';

const darkNow = () => document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
const safePath = (p) => (p.startsWith('/') && !p.startsWith('//') ? p : '/');

export const viewLogin = (_, q) => authFlow(false, q);
export const viewRegister = (_, q) => authFlow(true, q);

// Верхняя строка экрана: «назад» и тема. Общая для входа, «Забыли пароль?» и подтверждения почты.
export function authPageShell(extra = '') {
  app.innerHTML = String(html`<div class="af">
    <div class="af-top"><button type="button" class="af-ib" data-af-back aria-label="Назад">${ic('left', 20, 2.4)}</button>
      <div class="af-tt" role="group" aria-label="Тема"><button type="button" data-th="light" aria-label="Светлая тема">${ic('sun', 17, 2.2)}</button><button type="button" data-th="dark" aria-label="Тёмная тема">${ic('moon', 16, 2.2)}</button></div></div>
    <div id="af-card"></div>${extra}</div>`);
  const paint = () => $$('[data-th]', app).forEach((b) => b.classList.toggle('on', (b.dataset.th === 'dark') === darkNow()));
  $$('[data-th]', app).forEach((b) => { b.onclick = () => { themeSet(b.dataset.th); paint(); }; });
  paint();
  return $('#af-card');
}
export const bindBack = (card) => { $('[data-af-back]').onclick = () => { if (card.busy || card.back()) return; if (history.length > 1) history.back(); else go('/', true); }; };
// «Открываем Торгану»: вошедший человек подтягивается под загрузкой.
export async function openTorgana(url = '/') { const hide = veil('Открываем Торгану'); await Promise.all([refreshMe(), pause(900)]); go(url, true); await hide(); }
// Неверный или просроченный код: клетки очищаются; текст — от сервера.
export const badCode = (e) => { if (e.status === 400) e.bad = { title: 'Неверный код', sub: 'Проверьте цифры и попробуйте ещё раз.', note: String(html`${/Неверный/.test(e.message) ? 'Код не подошёл' : e.message}`) }; throw e; };

export function authFlow(register, q, resume = null) {
  const next = q.get('next') || '';
  if (S.user) { go(safePath(next), true); return; }
  const post = /^\/new\b/.test(next); // пришёл разместить объявление
  const v = { name: '', email: '', ticket: '', known: false, ...resume }; let until = 0;
  const mail = (t) => { v.email = t.trim().toLowerCase(); v.known = false; };
  const signedIn = (up) => ({ done: { title: up ? 'Аккаунт создан' : 'Вы вошли', sub: post ? 'Теперь — ваше объявление.' : up ? 'Добро пожаловать в Торгану.' : 'Рады видеть вас снова.', pill: up ? 'Пароль сохранён' : 'Вход выполнен', safe: up ? 'Аккаунт защищён паролем' : 'Вход защищён', then: () => openTorgana(safePath(next)) } });
  const toCode = (r, step, mid) => { if (r.email) v.email = r.email; until = Date.now() + (r.wait || 60) * 1000; return { to: step, mid }; };
  const codeStep = (up) => ({
    fig: 'mail', kind: 'code', title: up ? 'Код подтверждения' : 'Подтвердите почту', sub: () => mailChip(v.email), note: () => codeNote(until), cta: 'Подтвердить', busy: 'Проверяем код…', ok: (t) => t.length === 6,
    dots: up ? [2, 4] : [3, 3], prev: up ? 'upMail' : 'inMail', ...codeHelp(() => v.email, () => v.name),
    resend: async () => { const r = await api('POST', '/api/auth/code/resend', { email: v.email }); until = Date.now() + (r.wait || 60) * 1000; },
    // Регистрация: верный код даёт ключ — с ним имя и пароль. Вход: код подтверждает почту и сразу пускает.
    submit: (code) => (up ? api('POST', '/api/auth/start/code', { email: v.email, code }).then((r) => { v.ticket = r.ticket; v.name = v.name || r.name || ''; return { to: 'upName', mid: 'Почта подтверждена' }; }, badCode)
      : api('POST', '/api/auth/code', { email: v.email, code }).then((r) => { if (r.created) metrikaGoal('signup'); return signedIn(false); }, badCode))
  });
  const MAIL = { kind: 'email', name: 'email', label: 'Почта', ac: 'username', cta: 'Продолжить', ok: looksLikeMail, instant: true, value: () => v.email };
  const steps = {
    inMail: { ...MAIL, fig: 'user', seg: 'in', dy: -23, title: 'С возвращением', sub: post ? 'Войдите, чтобы разместить' : 'Войдите в Торгану', dots: [1, 2], submit: (t) => { mail(t); return { to: 'inPass' }; } },
    inPass: {
      fig: 'lock', kind: 'password', name: 'password', label: 'Пароль', ac: 'current-password', user: () => v.email, title: () => (v.known ? 'Аккаунт уже есть' : 'Введите пароль'), sub: () => mailChip(v.email), note: S.config.mail ? '<a href="/forgot">Забыли пароль?</a>' : '',
      cta: 'Войти', busy: 'Проверяем пароль…', ok: (t) => t.length > 0, dots: [2, 2], prev: 'inMail',
      submit: async (password) => {
        try { const r = await api('POST', '/api/auth/login', { email: v.email, password }); return r.needCode ? toCode(r, 'inCode', 'Пароль верный') : signedIn(false); } catch (e) {
          if (e.status === 401) e.bad = { title: 'Неверный пароль', sub: 'Проверьте раскладку и буквы.', note: `Не подошёл.${S.config.mail ? ' <a href="/forgot">Забыли пароль?</a>' : ''}` };
          throw e;
        }
      }
    },
    inCode: codeStep(false),
    upMail: { ...MAIL, fig: 'mail', seg: 'up', instant: false, title: post ? 'Создайте аккаунт' : 'Создать аккаунт', sub: post ? 'Полминуты — и сразу к объявлению' : S.config.mail ? 'Пришлём код на вашу почту.' : 'Это займёт полминуты', note: 'Почту никто не увидит',
      cta: S.config.mail ? 'Получить код' : 'Продолжить', busy: S.config.mail ? 'Отправляем код…' : 'Проверяем почту…', dots: [1, 4],
      submit: async (t) => {
        mail(t); v.ticket = '';
        const r = await api('POST', '/api/auth/start', { email: v.email, src: srcOf() });
        if (r.exists) { v.known = true; return { to: 'inPass', mid: 'Осталось войти' }; }
        return r.skip ? { to: 'upName', mid: 'Почта свободна' } : toCode(r, 'upCode', 'Код отправлен');
      } },
    upCode: codeStep(true),
    upName: { fig: 'user', kind: 'text', name: 'name', max: 60, label: 'Ваше имя', ac: 'given-name', dy: -23, title: 'Как вас зовут?', sub: 'Имя увидят покупатели и продавцы.', cta: 'Продолжить', ok: (t) => t.trim().length > 1, dots: [3, 4], prev: 'upMail', instant: true, fill: true, value: () => v.name, submit: (t) => { v.name = t.trim(); return { to: 'upPass' }; } },
    upPass: {
      fig: 'lock', shut: true, kind: 'password', name: 'password', label: 'Пароль', ac: 'new-password', user: () => v.email, title: 'Придумайте пароль', sub: 'Он защитит ваш аккаунт.', rules: true, consent: true,
      cta: 'Создать аккаунт', busy: 'Создаём аккаунт…', ok: strong, dots: [4, 4], prev: 'upName',
      submit: async (password) => { // без ключа — письма выключены, код не нужен
        await api('POST', v.ticket ? '/api/auth/finish' : '/api/auth/register', { ...(v.ticket ? { ticket: v.ticket } : { email: v.email }), name: v.name, password, consent: true, src: srcOf() });
        metrikaGoal('signup'); // рекламе — только готовый аккаунт
        return signedIn(true);
      }
    }
  };
  const host = authPageShell(NATIVE ? html`<div class="af-alt" id="af-alt"><small>или</small><button type="button" class="af-apple" data-apple><span class="apple-glyph" aria-hidden="true">\uF8FF</span>Войти с Apple</button></div>` : '');
  const titleOf = (k) => setTitle(k.startsWith('up') ? 'Регистрация' : 'Вход');
  const first = resume ? (resume.ticket ? 'upName' : 'upCode') : register ? 'upMail' : 'inMail';
  titleOf(first);
  const card = authCard(host, {
    steps, start: first, seg: [['in', 'Вход'], ['up', 'Регистрация']],
    onStep: (k) => { titleOf(k); history.replaceState(history.state, '', `/${k.startsWith('up') ? 'register' : 'login'}${next ? `?next=${encodeURIComponent(next)}` : ''}`); },
    onLayout: ({ st, compact, over }) => { const a = $('#af-alt'); if (a) a.classList.toggle('hide', compact || over || !st.seg); }
  });
  bindBack(card);
  setCleanup(() => card.destroy());
  const ap = $('[data-apple]'); if (ap) ap.onclick = () => appleGo({ next: next || '/profile' });
}
