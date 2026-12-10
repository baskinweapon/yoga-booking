#!/usr/bin/env bash
# Деплой бэкенда на VPS: запускать из /home/deploy/yoga
# Миграции БД применяются автоматически при старте приложения.
set -euo pipefail

cd "$(dirname "$0")/.."

git pull --ff-only
pnpm install --frozen-lockfile
"$(dirname "$0")/backup-db.sh"           # бэкап перед возможной миграцией
pnpm --filter backend build
pm2 reload deploy/ecosystem.config.cjs --update-env
pm2 save

echo "Backend deployed: $(git rev-parse --short HEAD)"
