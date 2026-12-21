# The Holy Yoga — Telegram Mini App: архитектура

## 1. Структура монорепозитория (pnpm workspaces)

```
yoga-booking/
├─ package.json                 # корневые скрипты, packageManager: pnpm
├─ pnpm-workspace.yaml          # frontend, backend, shared
├─ .nvmrc                       # 24 (Node LTS)
├─ .github/workflows/
│  └─ deploy.yml                # сборка и деплой фронта на GitHub Pages
├─ deploy/                      # всё для VPS
│  ├─ nginx/api.conf
│  ├─ ecosystem.config.cjs      # PM2
│  ├─ deploy-backend.sh         # git pull → build → migrate → pm2 reload
│  └─ backup-db.sh              # ежедневный бэкап SQLite
│
├─ shared/                      # общие типы и zod-схемы API (импортируют фронт и бэк)
│  └─ src/
│     ├─ api.ts                 # DTO: ClassDto, BookingDto, MeDto, запросы/ответы
│     └─ index.ts
│
├─ frontend/                    # React + Vite + Tailwind v4 + Motion → GitHub Pages
│  ├─ index.html                # подключает telegram-web-app.js
│  ├─ vite.config.ts            # base из VITE_BASE_PATH
│  └─ src/
│     ├─ main.tsx / App.tsx
│     ├─ app/                   # провайдеры (QueryClient), инициализация Telegram, тема
│     ├─ api/                   # client.ts: fetch + заголовок `Authorization: tma <initData>`
│     ├─ features/
│     │  ├─ schedule/           # WeekStrip, DayList, ClassCard, Filters (стиль, преподаватель)
│     │  ├─ class-details/      # нижняя шторка с деталями + запись/отмена через MainButton
│     │  ├─ my-bookings/        # предстоящие записи
│     │  └─ studio/             # Teacher Studio: форма занятия + локации, записавшиеся, Asana Lab, Team (admin и админы группы: заявки, учителя, инвайты)
│     ├─ components/ui/         # Button, Sheet, Chip, Skeleton, EmptyState
│     ├─ hooks/                 # useTelegram, useMainButton, useBackButton, useHaptic
│     ├─ lib/                   # даты/часовой пояс, пресеты анимаций (motion variants)
│     └─ styles/index.css       # Tailwind v4 @theme: палитра, шрифты
│
└─ backend/                     # Node + Fastify + grammY + SQLite/Drizzle → VPS
   ├─ drizzle.config.ts
   ├─ drizzle/                  # сгенерированные SQL-миграции (коммитятся в git)
   ├─ data/                     # yoga.db (в .gitignore)
   ├─ .env.example
   └─ src/
      ├─ index.ts               # старт: миграции → Fastify → бот → cron (один процесс)
      ├─ config.ts              # env через zod
      ├─ server.ts              # Fastify: CORS, multipart, /uploads (static), обработчик ошибок
      ├─ db/{schema.ts, client.ts, seed.ts, backup.ts}
      ├─ lib/{init-data.ts, time.ts, errors.ts}   # HMAC initData, часовой пояс студии
      ├─ middleware/auth.ts     # tma initData → upsert users → req.user / req.actor (role, teacherId)
      ├─ routes/{index,me,classes,asanas,studio,admin}.ts
      ├─ services/
      │  ├─ bookings.ts         # транзакция записи/отмены (BEGIN IMMEDIATE)
      │  ├─ classes.ts, asanas.ts, users.ts, mappers.ts
      │  ├─ reminderCron.ts     # node-cron каждые 15 мин — напоминание за ~2 ч
      │  └─ shabbatScheduler.ts # анонс недели: Havdalah (@hebcal/core, Tel Aviv) + 20 мин
      └─ bot/{bot.ts, instance.ts, notify.ts, group.ts}  # команды, личка, посты в топики группы
```

## 2. Ключевые решения

| Тема | Решение | Почему |
|---|---|---|
| Процессы на VPS | **Один Node-процесс**: Fastify + grammY + cron, PM2 в режиме `fork`, 1 инстанс | SQLite лучше всего работает с одним писателем; cron не задвоится; меньше RAM |
| Мониторинг | Ошибки уровня error из логов и бота → тревога админу в Telegram (одинаковые — раз в 10 мин). Необработанная ошибка → причина в `data/.crash.json`, выход, PM2 сразу поднимает, новый процесс пишет админу. Отдельный процесс **yoga-watchdog**: раз в минуту `/health` (база + бот получает обновления), 3 неудачи → тревога и `pm2 restart`, не больше 3 раз в час, затем «нужна помощь»; при восстановлении — «снова работает» | Узнаём о проблемах раньше учеников; зависание и «тихо умерший» бот PM2 сам не видит |
| Бот | Long polling (не webhook) | Для одного инстанса проще; не нужен публичный путь для бота |
| SQLite | `better-sqlite3`, `PRAGMA journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000` | Быстро, синхронные транзакции |
| Гонка за последнее место | Запись = синхронная транзакция better-sqlite3: проверить `count(active) < capacity` → insert. Плюс частичный уникальный индекс «одна активная запись на (user, class)» | В одном процессе транзакции better-sqlite3 сериализуются, двойная запись невозможна |
| Авторизация | Заголовок `Authorization: tma <initData>`; HMAC-SHA256 с ключом `HMAC("WebAppData", BOT_TOKEN)`; проверка `auth_date` (не старше 24 ч) | Стандартная схема Telegram; сессии и JWT не нужны |
| Роли | `users.role`: `student` / `teacher` / `admin`. `admin` — только id из `ADMIN_IDS` (синхронизируется при старте и входе). `teacher` выдаёт команда студии (admin + админы Telegram-группы `GROUP_CHAT_ID`, список из `getChatAdministrators`, кэш 10 мин) по @username, одноразовой ссылкой `t.me/<bot>?start=invite_<token>` (7 дней) или принимая заявку ученика «стать учителем» (Моя практика → форма; админам приходит DM с кнопками `ta:ok|no:<id>`, при принятии карточка учителя заполняется из заявки) | Права проверяются на сервере: учитель управляет только своими занятиями (создал или ведёт) и своими асанами, admin — всеми; фронт только прячет UI |
| Преподаватель ↔ аккаунт | `teachers.telegram_id` (уникальный) — карточка создаётся при выдаче роли | Ученики видят имя карточки; по ней определяется «своё» занятие |
| Кнопки в напоминании | Напоминание за `REMINDER_MINUTES_BEFORE` (120) мин: «I'm coming 🙏» (→ `bookings.confirmed_at`, учитель видит «✓ confirmed») и «Can't make it» → «Yes, release my spot» / «Keep my spot». Освобождённое место сразу уходит листу ожидания. Логика — `services/reminderActions.ts`, callback `rm:<action>:<bookingId>`, нажать может только владелец записи | Бот слушает `message` и `callback_query` |
| Повторяющиеся занятия | `classes.series_id`: форма «Repeat weekly» (дни недели + до какой даты, до 4 месяцев и 60 занятий) создаёт отдельные занятия одной транзакцией; время одно по часам студии (переход на летнее время не сдвигает). Каждое занятие правится и отменяется отдельно; «This & following» отменяет это и все следующие в серии | Нет бесконечных правил повторения — проще редактировать и анонсировать |
| Лист ожидания | Таблица `waitlist`. Освободилось место: до начала > `WAITLIST_AUTO_BOOK_MINUTES` (120) — первый в очереди записывается автоматически и получает сообщение; ближе — всем в очереди «место освободилось», записывается кто успел | Синхронно в одном процессе — гонок нет |
| Посещаемость | `bookings.attendance` (attended / no_show), `late_cancel`, `from_waitlist`. «Не пришёл» не считается практикой; учитель видит no-show и поздние отмены ученика за 90 дней | Неотмеченные записи по-прежнему считаются практикой |
| Локации | Таблица `locations` (name, address, maps_url, notes, is_active), `classes.location_id`. Архив вместо удаления | Прошлые занятия сохраняют место; кнопка Google Maps → `WebApp.openLink` |
| Время | Храним UTC (ms) в `integer`; часовой пояс студии в env `STUDIO_TZ` | Без путаницы с переводом часов; фронт показывает в TZ студии |
| «Реальное время» мест | TanStack Query: `refetchInterval` 15 с + refetch при открытии шторки + оптимистичное обновление при записи | Для MVP хватит; SSE можно добавить позже |
| Удаление занятия | Есть записи → `status = 'cancelled'` + уведомление записавшимся; пустое → физическое удаление | Люди не теряют информацию молча |
| Напоминания | Каждые 15 мин: `starts_at ≤ now + 2ч AND starts_at > now AND reminder_sent_at IS NULL` → отправить → проставить `reminder_sent_at` | Идемпотентно, переживает рестарты |
| Права бота на сообщения | Бот может писать только тем, кто нажал /start **или** дал доступ через `WebApp.requestWriteAccess()`. Флаг `users.can_message`, ошибку 403 обрабатываем | Иначе подтверждения молча не дойдут |
| Роутинг фронта | Без URL-роутера (стек экранов в состоянии + BackButton Telegram) или HashRouter | GitHub Pages не умеет SPA-fallback; внутри TMA URL не нужен |
| Анимации | Пакет `motion` (бывший Framer Motion, импорт `motion/react`) | Тот же API, актуальное название пакета |
| Tailwind | v4 через `@tailwindcss/vite`, тема в CSS (`@theme`) | Конфиг-файл в v4 не нужен |
| Язык интерфейса | EN / HE / RU. Фронт: словари `defineMessages({en,ru,he})` рядом с экранами (`features/*/messages.ts`, общие — `i18n/common.ts`), TypeScript требует одинаковые ключи; множественные формы — `Intl.PluralRules`; даты — `Intl` в локали языка; иврит — `dir="rtl"` и логические классы Tailwind (`ms-`/`ps-`/`text-start`). Выбор — меню 🌐 в шапке, хранится в `users.ui_lang` (по умолчанию — язык Telegram). Бот пишет в личку на языке ученика (`backend/src/i18n`), посты в группу — английские с меткой языка занятия | Аудитория студии — англо-, иврито- и русскоязычные |
| Язык занятия | `classes.languages` (JSON, 1–3 из en/he/ru, по умолчанию `["en"]`). Метка EN·RU на карточке, фильтр «язык» в расписании (запоминается), строка 🗣 в сообщениях бота | Йога в студии идёт на разных языках |
| Абонементы (ручной учёт) | Ученик платит в студии, admin вносит абонемент в «Studio → Passes»: пакет на N занятий или безлимит, срок действия, заметка. Запись списывает занятие (`bookings.membership_id`; выбирается безлимит, иначе пакет с ближайшим концом срока; день занятия — в сроке действия). «Использовано» вычисляется: активные записи и поздние отмены на неотменённых занятиях — обычная отмена и отмена занятия студией возвращают занятие. Нет абонемента — запись всё равно проходит, «оплата в студии». Новый абонемент сразу покрывает предстоящие неоплаченные записи; аннулирование — переносит их на другой абонемент или в «оплату в студии» | Без онлайн-оплаты, но учёт и остаток видны ученику и учителю |
| Цена занятия | `classes.price` — целые шекели, задаёт учитель в форме («Платное» ₪ / «Бесплатно»). `0` — бесплатно: метка «🎁 Free» с переливом и подсветка карточки, абонемент не списывается (учитель сделал занятие бесплатным — списания снимаются, снова платным — списываются). `null` — цена не указана (старые занятия). Цена есть в личных сообщениях бота и в постах группы | Ученик сразу видит стоимость |
| «Мой йог» (прототип) | Вкладка с 3D-йогом на three.js + `@pixiv/three-vrm`, грузится лениво (отдельный чанк, основной бандл не растёт). Аватар — VRM из VRoid Studio в `frontend/public/avatars/yogi.vrm`, пока его нет — манекен с тем же скелетом. Асаны заданы поворотами нормализованных костей VRM (`features/yogi/poses.ts`), подходят любому VRM; переходы, дыхание, моргание, «пол» не даёт стопам провалиться. Уровень = число практик (`me.stats.attended`: 0, 1, 3, 6, 10… практик), награды до 30-го уровня (`features/yogi/level.ts`): вещи гардероба, украшения (`jewelry.ts`, слот `jewelry`), предметы у коврика (`decor.ts`, слот `decor`) и наборы цветов; украшения и декор строятся в коде, без моделей. Превью-карточка над расписанием. Окружение (небо, солнце, свет, пляж) — отдельный модуль `features/yogi/environment.ts` с ТЗ `ENVIRONMENT_BRIEF.md`; песочница без бэкенда — `/yogi-sandbox.html` в dev-сервере (в сборку не входит) | Игровая мотивация ходить на занятия |
| Погода для занятий на улице | У локации флаг `outdoor` («Под открытым небом» в выборе места; миграция отметила места с beach/park/пляж/парк/חוף/פארק в названии). Прогноз — Open-Meteo без ключа (`backend/src/services/weather.ts`): cron раз в 15 минут обновляет кеш в памяти (не чаще раза в час на точку), `ClassDto.weather` берётся только из кеша — расписание не ждёт внешний сервис. Координаты — из ссылки на карту (`@lat,lng`, `q=`), иначе набережная Тель-Авива. Худший час занятия: дождь, ветер, код WMO; закат — если занятие ближе к вечеру; `bad` = гроза, дождь ≥ 60% (или дождь ≥ 40% по коду) или ветер ≥ 35 км/ч. Видно в карточке занятия, на странице мероприятия и в напоминании бота. Смена места занятия (например, перенос в зал) — записавшимся уходит сообщение «Занятие переехало» | Пляж и парк зависят от погоды; закат — главный повод прийти |
| Добавить в календарь | В раскрытой карточке своей записи: Google Calendar (ссылка-шаблон) и `.ics` (Apple / Outlook / Android) с `GET /api/calendar/class/<id>.ics` — публичный, без авторизации (в файле только то, что видно в расписании); в Telegram ≥ 8.0 — `WebApp.downloadFile` | Работает во всех календарях без OAuth |
| Анонс недели | Проверка раз в минуту: `now ∈ [Havdalah+20 мин, +12 ч]` и нет записи в `scheduled_posts` → пост в `TOPIC_ANNOUNCEMENTS_ID`. Йом-Тов сразу после Шаббата → берётся Хавдала по его окончании. Пустую неделю не публикуем | Точность до минуты, переживает рестарты, не задваивается |
| Кнопки в группе | URL-кнопка `https://t.me/<bot>/<APP_NAME>` (или `?startapp`) | web_app-кнопки в группах запрещены |
| Фото асан | `@fastify/multipart` → `UPLOADS_DIR`, имя — UUID, формат по сигнатуре файла (JPEG/PNG/WebP), раздаются через `/uploads/` | Не доверяем присланному mimetype |

## 3. API

| Метод | Путь | Кто | Назначение |
|---|---|---|---|
| GET | `/api/me` | все | профиль + `role` / `isAdmin` / `isStaff` / `teacherId` + `config` + активные записи (`bookings`) |
| POST | `/api/me/write-access` | все | после `requestWriteAccess()` — бот может писать |
| GET | `/api/styles`, `/api/teachers` | все | справочники для фильтров |
| GET | `/api/classes?from=YYYY-MM-DD&days=14` | все | расписание + `bookedCount`, `freeSpots`, `capacity`, `isBookedByMe`; `from` по умолчанию — сегодня |
| GET | `/api/classes/:id` | все | одно занятие (живые места в шторке) |
| POST | `/api/classes/:id/book` | все | записаться (409: `CLASS_FULL` / `ALREADY_BOOKED` / …), подтверждение в личку |
| DELETE | `/api/classes/:id/book` | все | отменить запись (позже `LATE_CANCEL_MINUTES` — отмечается как поздняя), подтверждение в личку; освободившееся место уходит листу ожидания |
| POST/DELETE | `/api/classes/:id/waitlist` | все | встать в лист ожидания заполненного занятия / выйти (409 `SPOTS_AVAILABLE`, если места есть) |
| GET | `/api/me/waitlist` | все | предстоящие занятия, где я в очереди |
| GET | `/api/studio/classes/:id/waitlist` | автор / ведущий, admin | очередь занятия |
| POST | `/api/studio/classes/:id/attendance` | автор / ведущий, admin | `{bookingId, attendance: attended / no_show / null}` — с 30 мин до начала и 14 дней после |
| POST | `/api/studio/classes` + `repeat: {weekdays, until}` | учитель, admin | создать серию; ответ `seriesCount`, анонс — только первого занятия |
| DELETE | `/api/studio/classes/:id` + `{series: true}` | автор / ведущий, admin | отменить это и все следующие занятия серии |
| POST | `/api/studio/classes/:id/attendance/all` | автор / ведущий, admin | «Mark all present» — неотмеченные становятся пришедшими |
| GET | `/api/asanas`, `/api/asanas/:id` | все | Asana Lab (вкладка обучения) |
| GET | `/api/me/bookings` | все | предстоящие записи |
| GET | `/api/studio/classes?scope=mine/all` | teacher, admin | мои предстоящие занятия (`all` — все, только admin) |
| POST | `/api/studio/classes` | teacher, admin | создать занятие (`startsAtLocal` — время студии, `locationId`, `announce` — пост в топик анонсов) |
| PATCH | `/api/studio/classes/:id` | автор / ведущий, admin | изменить; при переносе — уведомление записавшимся |
| DELETE | `/api/studio/classes/:id` | автор / ведущий, admin | Cancel Class: удалить (без записей) или отменить с уведомлением в личку |
| GET | `/api/studio/classes/:id/attendees` | автор / ведущий, admin | записавшиеся (имя, @username) |
| GET/POST | `/api/studio/locations` | teacher, admin | список / новая локация (из формы занятия) |
| PATCH | `/api/studio/locations/:id`, POST `…/:id/active` | автор локации, admin | изменить / архивировать |
| POST | `/api/studio/asanas` | teacher, admin | multipart: `nameEn`, `nameSanskrit`, `description`, `alignmentTips`, `level?`, `publish?`, `photo?` → каталог + пост в `TOPIC_ASANAS_ID` с подписью «Shared by …» |
| POST/DELETE | `/api/studio/asanas/:id/publish`, `/api/studio/asanas/:id` | автор, admin | опубликовать повторно / удалить |
| GET/POST | `/api/me/teacher-application` | любой | моя заявка «стать учителем» / подать (одна на рассмотрении) |
| GET | `/api/admin/applications` | команда | заявки на рассмотрении |
| POST | `/api/admin/applications/:id/decision` | команда | `{approve}` — принять (роль + карточка) / отклонить; ответ ученику в бот |
| GET/POST | `/api/admin/team` | команда | команда / выдать роль teacher по @username |
| DELETE | `/api/admin/team/:userId` | команда | снять роль teacher (занятия остаются) |
| GET/POST/DELETE | `/api/admin/invites` | команда | одноразовые инвайт-ссылки |
| PATCH | `/api/me/settings` | все | `{lang: en/he/ru}` — язык интерфейса и сообщений бота |
| GET | `/api/me/memberships` | все | мои абонементы: остаток, срок, статус |
| GET | `/api/admin/students?q=` | admin | поиск ученика по имени / @username |
| GET/POST | `/api/admin/memberships` (`?all=true`) | admin | абонементы студии / внести новый (`userId, kind: pack/unlimited, totalClasses, startsOn, expiresOn, note`) |
| DELETE | `/api/admin/memberships/:id` | admin | аннулировать |
| GET | `/api/teachers/:id` | все | карточка учителя: био, опыт, языки, направления, сертификаты, ближайшие занятия, `isFollowing` |
| POST/DELETE | `/api/teachers/:id/follow` | все | следить за учителем — бот пишет о его новых занятиях (серия — одним сообщением) и заменах |
| GET | `/api/events` | все | мероприятия (`kind`: workshop / retreat / special) на 4 месяца вперёд |
| GET/PATCH | `/api/studio/teachers/:id/profile` | сам учитель, admin | профиль; `paymentNote` (как оплатить учителю) видят только записавшиеся на платное — поле `payTo` в занятии и строка в подтверждении записи |
| POST | `/api/studio/classes/:id/paid` | автор / ведущий, admin | `{bookingId, paid}` — оплата напрямую преподавателю получена; ученику — подтверждение в личку, реквизиты у него скрываются |
| POST | `/api/studio/classes/:id/message` | автор / ведущий, admin | `{text}` — бот пишет всем записавшимся в личку с подписью преподавателя (раз в минуту на занятие) |
| POST | `/api/studio/teachers/:id/photo` | сам учитель, admin | multipart `photo` |
| POST/DELETE | `/api/studio/classes/:id/cover` | автор / ведущий, admin | обложка мероприятия (multipart `photo`) |
| GET | `/api/calendar/class/:id.ics` | — (публично) | файл календаря занятия |
| GET | `/health` | — | для мониторинга |

**Мероприятия и оплата.** Мероприятие — то же занятие (`classes`) с `kind` ≠ `class`, длительностью до 7 дней, обложкой и предоплатой (`deposit`); запись, лист ожидания, напоминания и отмена работают как у занятий. Абонементы на мероприятия не списываются. Копия занятия — `POST /api/studio/classes` с `copyCoverFrom` (берёт обложку). Ссылка `t.me/<bot>?startapp=class_<id>` (кнопка «Поделиться», анонс в группе) открывает занятие прямо в приложении. Экраны абонементов спрятаны (`frontend/src/features/passes/flags.ts`), пока нет платёжной системы: ученики платят напрямую преподавателю.

**Преподавателю в личку.** О каждой записи, отмене и записи из очереди — с «записано X/Y · не оплатили N» (по умолчанию только на мероприятия; настройка в профиле: мероприятия / все / выкл.). В 20:00 по времени студии — сводка занятий на завтра (`services/teacherAlerts.ts`, проход в reminder-cron; `teachers.digest_sent_on` — не чаще раза в вечер).

**Статистика медитаций.** `GET /api/me` → `stats`: дни, минуты всего, серия дней подряд (по сегодня, а если сегодня ещё не было — по вчера, чтобы серия не сгорала до конца дня), лучшая серия и минуты по дням за 7 дней. Дни — по часовому поясу студии, считаются только досиженные медитации (`services/meditations.ts → meditationStats`). Показывается блоком «Медитации» в «Моей практике».

**Команды бота.** Личка: `/start`, `/schedule`, `/my`. Админам: `/preview_announcement` (опубликовать анонс в топик сейчас; `/preview_announcement here` — показать в текущем чате), `/whereami` (id чата и топика для `.env`). В группе бот не отвечает на обычные сообщения.

**Подключение группы.** Супергруппа с включёнными топиками → добавить бота администратором (право «Публиковать сообщения») → в каждом нужном топике отправить `/whereami` → вписать `GROUP_CHAT_ID`, `TOPIC_ANNOUNCEMENTS_ID`, `TOPIC_ASANAS_ID` в `backend/.env` → `pm2 restart yoga-backend --update-env`.

## 4. Пошаговый план

### A. Репозиторий
1. Создать **публичный** репозиторий на GitHub (Pages для приватных — только на платных тарифах).
2. Корень: `package.json`, `pnpm-workspace.yaml`, `.nvmrc`, `.gitignore` (из этого черновика).
3. Код уже лежит в этой папке — достаточно `pnpm install` в корне (зависимости и lockfile на месте).
4. Shared: пакет `@yoga/shared` — только типы DTO (`import type`), рантайм-кода нет, собирать не нужно.
5. Миграция `backend/drizzle/0000_init.sql` уже сгенерирована; бэкенд применяет миграции сам при старте.
6. Rate limiting — на уровне Nginx (`limit_req`), отдельный плагин Fastify не нужен.

### B. GitHub Pages и Actions
1. Settings → Pages → Source: **GitHub Actions**.
2. Settings → Secrets and variables → Actions → **Variables**: `VITE_API_URL = https://api.<домен>`.
3. Workflow `.github/workflows/deploy.yml` срабатывает на push в `main` при изменениях в `frontend/` или `shared/`.
4. `vite.config.ts`: `base: process.env.VITE_BASE_PATH ?? '/'` (workflow передаёт `/<имя-репо>/`). С собственным доменом для фронта base = `/`.
5. Итоговый URL Mini App: `https://<user>.github.io/<repo>/`.

### C. BotFather
1. `/mybots` → бот → Bot Settings → **Configure Mini App** → URL с шага B5.
2. Кнопку меню «Записаться» и команды `/start`, `/schedule`, `/my` бэкенд выставляет сам при каждом старте (из `WEBAPP_URL`).

### D. Сервер Vultr (Ubuntu 24.04, 1 vCPU / 1 GB достаточно)
1. DNS: A-запись `api.<домен>` → IP сервера. **Домен обязателен**: фронт на HTTPS не может ходить в API по HTTP.
2. Базовая защита:
   ```bash
   adduser deploy && usermod -aG sudo deploy
   rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
   # /etc/ssh/sshd_config: PermitRootLogin no, PasswordAuthentication no
   systemctl restart ssh
   ufw allow OpenSSH && ufw allow 'Nginx Full' && ufw enable
   apt update && apt upgrade -y && apt install -y unattended-upgrades
   ```
3. Софт:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
   sudo apt install -y nodejs nginx sqlite3 git build-essential
   sudo corepack enable
   sudo npm i -g pm2
   ```
4. Код (под пользователем `deploy`, доступ к репо по deploy key):
   ```bash
   git clone git@github.com:<user>/<repo>.git ~/yoga && cd ~/yoga
   cp backend/.env.example backend/.env && nano backend/.env
   pnpm install --frozen-lockfile
   pnpm --filter backend build
   pnpm --filter backend db:seed   # необязательно: демо-расписание на 2 недели
   ```
5. PM2:
   ```bash
   pm2 start deploy/ecosystem.config.cjs
   pm2 save
   pm2 startup systemd   # выполнить команду, которую он выведет
   pm2 install pm2-logrotate
   ```
6. Nginx:
   ```bash
   sudo cp deploy/nginx/api.conf /etc/nginx/sites-available/yoga-api
   sudo ln -s /etc/nginx/sites-available/yoga-api /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   ```
7. SSL (Let's Encrypt):
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d api.<домен> --redirect
   sudo certbot renew --dry-run
   ```
8. Бэкапы: `crontab -e` → `30 3 * * * /home/deploy/yoga/deploy/backup-db.sh`. Плюс включить автоматические бэкапы Vultr или копировать файл за пределы сервера.
9. Последующие деплои бэкенда: `bash deploy/deploy-backend.sh` (позже можно повесить на GitHub Actions через SSH).

### E. Локальная разработка
- Бэкенд: `pnpm --filter backend dev` (tsx watch), отдельный тестовый бот через BotFather.
- Фронт в Telegram требует HTTPS: туннель `cloudflared tunnel --url http://localhost:5173` → URL в Mini App тестового бота.
- Для работы в обычном браузере: dev-флаг с мок-initData **только при `NODE_ENV=development`**, в проде отключён.

## 5. Вопросы до начала кода
1. Домен для API (и нужен ли свой домен для фронта вместо `github.io`)?
2. Часовой пояс студии?
3. Правила отмены: до какого момента можно отменить запись (например, не позже чем за 3 часа)?
4. Повторяющиеся занятия: админ создаёт каждое занятие вручную, или сразу нужен шаблон недели / «скопировать неделю»?
5. Лист ожидания, абонементы, оплата — вне MVP?
