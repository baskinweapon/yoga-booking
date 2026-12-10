# Yoga Booking — Telegram Mini App: архитектура (черновик на утверждение)

## 1. Структура монорепозитория (pnpm workspaces)

```
yoga-booking/
├─ package.json                 # корневые скрипты, packageManager: pnpm
├─ pnpm-workspace.yaml          # frontend, backend, shared
├─ .nvmrc                       # 24 (Node LTS)
├─ .github/workflows/
│  └─ deploy-frontend.yml       # сборка и деплой фронта на GitHub Pages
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
│     │  └─ admin/              # ClassForm, AttendeesList (только для ADMIN_IDS)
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
      ├─ db/{schema.ts, client.ts, seed.ts}
      ├─ auth/init-data.ts      # HMAC-валидация initData
      ├─ api/
      │  ├─ server.ts
      │  ├─ plugins/auth.ts     # preHandler: валидирует initData, upsert пользователя, req.user/isAdmin
      │  └─ routes/{schedule,bookings,me,admin}.ts
      ├─ services/              # booking.service.ts (транзакция записи), class.service.ts
      ├─ bot/{bot.ts, commands.ts, notify.ts}
      └─ jobs/reminders.ts      # node-cron, каждые 5 минут
```

## 2. Ключевые решения

| Тема | Решение | Почему |
|---|---|---|
| Процессы на VPS | **Один Node-процесс**: Fastify + grammY + cron, PM2 в режиме `fork`, 1 инстанс | SQLite лучше всего работает с одним писателем; cron не задвоится; меньше RAM |
| Бот | Long polling (не webhook) | Для одного инстанса проще; не нужен публичный путь для бота |
| SQLite | `better-sqlite3`, `PRAGMA journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000` | Быстро, синхронные транзакции |
| Гонка за последнее место | Запись = синхронная транзакция better-sqlite3: проверить `count(active) < capacity` → insert. Плюс частичный уникальный индекс «одна активная запись на (user, class)» | В одном процессе транзакции better-sqlite3 сериализуются, двойная запись невозможна |
| Авторизация | Заголовок `Authorization: tma <initData>`; HMAC-SHA256 с ключом `HMAC("WebAppData", BOT_TOKEN)`; проверка `auth_date` (не старше 24 ч) | Стандартная схема Telegram; сессии и JWT не нужны |
| Админ | `ADMIN_IDS` из env; бэкенд сам вычисляет `isAdmin`, фронт только прячет UI | Права проверяются на сервере в каждом admin-роуте |
| Время | Храним UTC (ms) в `integer`; часовой пояс студии в env `STUDIO_TZ` | Без путаницы с переводом часов; фронт показывает в TZ студии |
| «Реальное время» мест | TanStack Query: `refetchInterval` 15 с + refetch при открытии шторки + оптимистичное обновление при записи | Для MVP хватит; SSE можно добавить позже |
| Удаление занятия | Есть записи → `status = 'cancelled'` + уведомление записавшимся; пустое → физическое удаление | Люди не теряют информацию молча |
| Напоминания | Каждые 5 мин: `starts_at ≤ now + 2ч AND starts_at > now AND reminder_sent_at IS NULL` → отправить → проставить `reminder_sent_at` | Идемпотентно, переживает рестарты |
| Права бота на сообщения | Бот может писать только тем, кто нажал /start **или** дал доступ через `WebApp.requestWriteAccess()`. Флаг `users.can_message`, ошибку 403 обрабатываем | Иначе подтверждения молча не дойдут |
| Роутинг фронта | Без URL-роутера (стек экранов в состоянии + BackButton Telegram) или HashRouter | GitHub Pages не умеет SPA-fallback; внутри TMA URL не нужен |
| Анимации | Пакет `motion` (бывший Framer Motion, импорт `motion/react`) | Тот же API, актуальное название пакета |
| Tailwind | v4 через `@tailwindcss/vite`, тема в CSS (`@theme`) | Конфиг-файл в v4 не нужен |

## 3. API (черновик)

| Метод | Путь | Кто | Назначение |
|---|---|---|---|
| GET | `/api/me` | все | профиль + `isAdmin` + `config` (часовой пояс, дедлайн отмены) |
| POST | `/api/me/write-access` | все | после `requestWriteAccess()` — бот может писать |
| GET | `/api/styles`, `/api/teachers` | все | справочники для фильтров |
| GET | `/api/classes?from=YYYY-MM-DD&days=14` | все | расписание + `bookedCount`, `isBookedByMe` (фильтры на клиенте) |
| GET | `/api/classes/:id` | все | одно занятие (живые места в шторке) |
| POST | `/api/classes/:id/booking` | все | записаться (409: `CLASS_FULL` / `ALREADY_BOOKED` / …) |
| DELETE | `/api/classes/:id/booking` | все | отменить запись |
| GET | `/api/me/bookings` | все | предстоящие записи |
| POST | `/api/admin/classes` | админ | создать занятие (`startsAtLocal` — время студии) |
| PATCH | `/api/admin/classes/:id` | админ | изменить; при переносе — уведомление записавшимся |
| DELETE | `/api/admin/classes/:id` | админ | удалить (или отменить с уведомлением, если есть записи) |
| GET | `/api/admin/classes/:id/attendees` | админ | список записавшихся |
| GET | `/health` | — | для мониторинга |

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
3. Workflow `.github/workflows/deploy-frontend.yml` срабатывает на push в `main` при изменениях в `frontend/` или `shared/`.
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
