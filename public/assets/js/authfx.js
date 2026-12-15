// Анимации входа: вуаль «Входим в аккаунт» с загрузкой Торганы (loader.js). Поле пароля — в pwfield.js,
// код из письма — в code.js, «Забыли пароль?» — в forgot.js.
import { brandLoader } from './loader.js';

// Вуаль поверх размытого экрана (1.98.0, вместо шара-монеты): экран размывается и светлеет, по центру — загрузка
// Торганы с подписью. Работа идёт под вуалью; возвращает функцию «готово» — вуаль уходит, когда знак закрасился
// целиком и растаял (пока работа не закончилась — загрузка идёт по кругу).
export function veil(title = 'Входим в аккаунт') {
  const el = document.createElement('div');
  el.className = 'veil';
  document.body.appendChild(el);
  const done = brandLoader(el, title);
  return async () => { await done(); el.remove(); };
}
