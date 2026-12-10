# Yoga Booking — Telegram Mini App

Запись на занятия йогой внутри Telegram: расписание, запись в одно касание, «Мои записи»,
админка для студии, подтверждения и напоминания от бота.

- `frontend/` — React 19 + Vite + Tailwind v4 + Motion → GitHub Pages
- `backend/` — Fastify + grammY + SQLite/Drizzle + node-cron → VPS (один процесс под PM2)
- `shared/` — типы API (только `import type`)
- `deploy/` — Nginx, PM2, скрипты деплоя и бэкапа

Архитектура и пошаговая настройка сервера — в [ARCHITECTURE.md](ARCHITECTURE.md).

## Локальный запуск

```bash
corepack enable
pnpm install

# бэкенд
cp backend/.env.example backend/.env
# в backend/.env: NODE_ENV=development, BOT_ENABLED=false, DEV_AUTH_BYPASS=true,
#                 ADMIN_IDS=1, WEBAPP_URL=http://localhost:5173/
pnpm --filter backend db:seed      # демо-расписание на 2 недели
pnpm --filter backend dev          # http://localhost:3000

# фронтенд (в другом терминале)
cp frontend/.env.example frontend/.env
pnpm --filter frontend dev         # http://localhost:5173
```

В обычном браузере приложение ходит в API от имени `dev <VITE_DEV_USER_ID>`.
Чтобы проверить внутри Telegram, заведите тестового бота, поднимите туннель
(`cloudflared tunnel --url http://localhost:5173`) и укажите его URL как Mini App URL в BotFather.

## Проверки

```bash
pnpm --filter backend test         # подпись initData
pnpm -r typecheck
pnpm -r build
```

## Изменение схемы БД

1. Правка `backend/src/db/schema.ts`
2. `pnpm --filter backend db:generate` — SQL-миграция в `backend/drizzle/` (коммитится)
3. При старте бэкенд применит её сам
