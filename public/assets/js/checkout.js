// 1.95.0: смена «Магазин» ↔ «Магазин Про» по видео владельца «Payment checkout V5». Нажали другой тариф — через
// карточку проходит переливающаяся дуга (цвета логотипа: к «Про» — снизу вверх, к «Магазину» — сверху вниз),
// карточка мягко размывается; пока размыта — встаёт другой тариф. Проявляется, от значка расходится кольцо
// (у «Про» — коралловое, у «Магазина» — синее) и гаснет свечение снизу. Все шаги — по времени от нажатия;
// нажали снова посреди смены — начинается заново. «Уменьшение движения» — просто смена содержимого.
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** card — .ck-card; swap() — поставить новое содержимое в .ck-body; tone — 'pro' | 'shop'. */
export function morphCard(card, swap, tone) {
  const body = card.querySelector('.ck-body');
  (card.ckTimers || []).forEach(clearTimeout);
  card.classList.remove('ck-aur', 'ck-clear', 'ck-ok');
  card.style.height = '';
  if (reduce()) { swap(); return; }
  void card.offsetWidth;                                // перезапуск анимаций
  card.dataset.tone = tone;
  card.dataset.dir = tone === 'pro' ? 'up' : 'down';
  card.classList.add('ck-aur');                         // дуга пошла, карточка размывается
  const at = (ms, fn) => card.ckTimers.push(setTimeout(fn, ms));
  card.ckTimers = [];
  at(430, () => {                                       // пока размыто — другой тариф, высота — плавно
    const h0 = card.offsetHeight; swap(); const h1 = card.offsetHeight;
    card.style.height = `${h0}px`; void card.offsetHeight; card.style.height = `${h1}px`;
  });
  at(560, () => card.classList.add('ck-clear'));        // проявляется
  at(720, () => {                                       // кольцо от значка и свечение
    const ic = body.querySelector('.ck-ic');
    if (ic) {
      const c = card.getBoundingClientRect(); const r = ic.getBoundingClientRect();
      card.style.setProperty('--rx', `${r.left - c.left + r.width / 2}px`);
      card.style.setProperty('--ry', `${r.top - c.top + r.height / 2}px`);
    }
    card.classList.add('ck-ok');
  });
  at(2000, () => { card.classList.remove('ck-aur', 'ck-clear', 'ck-ok'); card.style.height = ''; });
}
