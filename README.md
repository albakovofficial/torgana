# Торгана

Площадка объявлений по всей России — [torgana.ru](https://torgana.ru). Node.js 22+, встроенная база SQLite, **ноль внешних зависимостей** — `npm install` не нужен.

Как всё устроено, где что лежит и как выпускать — в [HANDOFF.md](HANDOFF.md). История версий — в [docs/HISTORY.md](docs/HISTORY.md).

## Что умеет

- **Объявления** в 11 категориях и 98 разделах: фото и видео, характеристики, варианты (цвета и размеры), черновики, срок 30 дней с продлением.
- **Поиск обычными словами** («коляска до 15 000 с доставкой в Казани»), фильтры, «Рядом» по расстоянию, карта, подписки на продавцов.
- **Переписка** с фото, видео и файлами, предложение цены, защита от мошенников, чат с поддержкой — отвечают люди.
- **Доверие**: каждое объявление проверяет модератор, статус продавца (частное лицо, самозанятый, ИП, компания), документы на услуги, отзывы после подтверждённой сделки.
- **Магазины**: витрина, статистика, скидки, сотрудники, автоответ; продвижение объявлений. Оплата — ЮKassa.
- **Модерация** на сайте и в приложении: очередь, люди, поддержка, деньги, посещаемость, копии базы.
- Светлая и тёмная тема, телефон, планшет и компьютер. Приложение для iPhone — отдельный репозиторий.

## Запуск на своём компьютере

```bash
cp .env.example .env        # укажите ADMIN_EMAIL
npm start                   # или: node server.js
```

Откройте http://localhost:3000. Зарегистрируйтесь с email из `ADMIN_EMAIL` — появится раздел «Модерация» в профиле.

Посмотреть сайт с объявлениями: «Модерация» → «Настройки» → «Примеры объявлений» → «Добавить примеры» (50 объявлений с фото от 25 продавцов, с пометкой «Пример»; удаляются там же одной кнопкой).

## Запуск на сервере (VPS, Ubuntu)

1. Установите Node.js 22 LTS:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
   ```
2. Скопируйте папку проекта, например в `/var/www/torgana`, создайте `.env` по образцу.
3. Сервис systemd `/etc/systemd/system/torgana.service`:
   ```ini
   [Unit]
   Description=Torgana
   After=network.target

   [Service]
   WorkingDirectory=/var/www/torgana
   ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning server.js
   Restart=always
   User=www-data
   Environment=NODE_ENV=production

   [Install]
   WantedBy=multi-user.target
   ```
   ```bash
   sudo chown -R www-data:www-data /var/www/torgana
   sudo systemctl enable --now torgana
   ```
4. nginx как прокси + HTTPS (certbot):
   ```nginx
   server {
     server_name torgana.ru www.torgana.ru;
     client_max_body_size 12m;
     location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
     }
   }
   ```
   ```bash
   sudo certbot --nginx -d torgana.ru -d www.torgana.ru
   ```

## Проверка перед выкладкой

```bash
npm test          # сценарии API на временной базе (боевую не трогает)
npm run test:ui   # вёрстка на телефоне (375 px) и компьютере, скриншоты в tests/screenshots
npm run check     # всё сразу
```

Для `test:ui` нужен Playwright с Chromium (`npm i --no-save playwright && npx playwright install chromium`).

Порядок работы (как в ALBAKOV, две ветки — `main` и `release`):
1. Доработка — коммит в `main` с номером версии в названии: «1.1.0: что сделано». Номер в `package.json` повышается
   в том же коммите: новая возможность — 1.1.0 → 1.2.0, исправление — 1.2.0 → 1.2.1. На сайт `main` сам не попадает.
2. **Выпуск** — pull request `main → release` с тем же названием; GitHub прогоняет проверку (`.github/workflows/check.yml`)
   и прикладывает скриншоты, владелец нажимает Merge.
3. Сервер каждые 30 секунд проверяет `release` (`deploy/update.sh`). Новую версию он проверяет во временной папке,
   делает копию базы, ставит код, перезапускает сайт и проверяет, что тот отвечает. Если нет — откатывает версию,
   а неудачную больше не ставит, пока не появится следующая. Ставятся только версии новее работающей. Состояние и номер версии — «Модерация → Версия сайта» и
   `sudo torgana-autoupdate --status` на сервере (команду ставит `deploy/apply-units.sh`).

## Резервные копии

Два уровня, оба включены:

1. **Весь диск сервера** — план «torgana-daily» в Selectel (Облачная платформа → Бэкапы), каждый день в 05:00,
   раз в неделю полная копия, хранятся последние 2 полные цепочки (≈2–3 недели). Копии лежат отдельно от сервера.
   *Сервер потерян или сломан целиком:* панель Selectel → Бэкапы → torgana-daily → нужная дата → «Восстановить»
   (на тот же диск или в новый диск, из которого создаётся сервер). Восстанавливается всё: система, сайт, база,
   фото, настройки, сертификаты.
2. **Сайт по отдельности** — `deploy/backup.sh` каждый день в 04:00 (служба `torgana-backup`), 14 дней:
   - `backups/db/torgana-ДАТА.db.gz` — база (согласованная копия, сайт не останавливается) и версия кода;
   - `backups/uploads/ДАТА/` — снимок всех фото (жёсткие ссылки, место почти не занимает);
   - `backups/config/config-ДАТА.tar.gz` — `.env`, nginx, HTTPS-сертификаты, службы, ключ GitHub.

   *Нужно откатить данные* (удалили лишнее, ошибка в обновлении) — на сервере под root:
   ```bash
   bash /var/www/torgana/deploy/restore.sh list              # какие даты есть
   bash /var/www/torgana/deploy/restore.sh 2026-11-07        # база и фото на эту дату
   bash /var/www/torgana/deploy/restore.sh 2026-11-07 --config   # + настройки сервера
   ```
   Перед восстановлением текущее состояние сохраняется в `backups/before-restore-ВРЕМЯ/` — откат можно отменить.

Полный цикл «копия → поломка → восстановление» проверяется тестом `tests/backup.test.js`.
После изменений в `deploy/*.service` и `deploy/*.timer` выполните на сервере `bash /var/www/torgana/deploy/apply-units.sh`.

## Перед запуском своей копии

- `.env`: `PUBLIC_URL`, `ADMIN_EMAIL` (первый адрес — владелец, остальные через запятую — модераторы), `SUPPORT_EMAIL`, реквизиты оператора.
- Почта — «Модерация → Почта», ключ Apple для push — «Модерация → Приложение iPhone», оплата — «Модерация → Деньги → Настройки оплаты».
- Документы — `lib/legal.js`, список запрещённого — `lib/prohibited.js` (из него строятся Правила, по нему же проверяются объявления).
- Персональные данные граждан РФ хранятся в России (152-ФЗ).
- Значки и знак рисует `ci/brand/make_brand.py` в torgana-ios, картинку для ссылок — `node scripts/make-og.js`.
