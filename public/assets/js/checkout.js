// 1.95.0: подключение тарифа по видео владельца «Payment checkout V5». Нажали «Подключить» — снизу через карточку
// проходит переливающаяся дуга (цвета логотипа), карточка мягко размывается; пока размыта — вместо тарифа встаёт
// «Тариф подключён». Проявляется, от значка расходится зелёное кольцо, снизу поднимается и гаснет зелёное свечение.
// Все шаги — по времени от нажатия; «Уменьшение движения» — без дуги и кольца, просто смена содержимого.
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * card — .ck-card; work — промис подключения (запрос на сервер); done() — разметка «Тариф подключён».
 * Ошибка в work — дуга уходит, карточка возвращается как была; ошибку бросаем дальше.
 */
export async function playCheckout(card, work, done) {
  const body = card.querySelector('.ck-body');
  if (reduce()) { await work; body.innerHTML = done(); return; }
  card.classList.add('ck-run');
  await wait(180);
  card.classList.add('ck-aur');                       // дуга пошла снизу вверх, карточка размывается
  const [res] = await Promise.allSettled([work, wait(950)]);
  if (res.status === 'rejected') { card.classList.remove('ck-aur', 'ck-run'); throw res.reason; }
  const h0 = card.offsetHeight;
  body.innerHTML = done();                             // пока размыто — новое содержимое
  const h1 = card.offsetHeight;
  card.style.height = `${h0}px`; void card.offsetHeight;
  card.style.height = `${h1}px`;
  await wait(120);
  card.classList.add('ck-clear');                      // проявляется
  await wait(220);
  const ic = body.querySelector('.ck-ic');
  if (ic) {
    const c = card.getBoundingClientRect(); const r = ic.getBoundingClientRect();
    card.style.setProperty('--rx', `${r.left - c.left + r.width / 2}px`);
    card.style.setProperty('--ry', `${r.top - c.top + r.height / 2}px`);
  }
  card.classList.add('ck-ok');                         // кольцо, значок, зелёное свечение
  await wait(1400);
  card.classList.remove('ck-run', 'ck-aur', 'ck-clear');
  card.style.height = '';
}
