#!/usr/bin/env bash
# Читает из stdin две строки: токен бота и ADMIN_IDS — и включает бота.
# Токен не попадает в аргументы командной строки и историю shell.
# Использование: printf '%s\n%s\n' "$TOKEN" "123,456" | deploy/set-bot-token.sh
set -euo pipefail
read -r T
read -r A
T="${T//$'\r'/}"
A="${A//$'\r'/}"
[[ "$T" =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]] || { echo "Bad token format, nothing changed"; exit 1; }
[[ "$A" =~ ^[0-9]+(,[0-9]+)*$ ]] || { echo "Bad ADMIN_IDS, nothing changed"; exit 1; }

cd "$(dirname "$0")/../backend"
sed -i "s#^BOT_TOKEN=.*#BOT_TOKEN=${T}#; s#^ADMIN_IDS=.*#ADMIN_IDS=${A}#; s#^BOT_ENABLED=.*#BOT_ENABLED=true#" .env
export PATH="/usr/local/bin:$PATH"
pm2 restart yoga-backend --update-env >/dev/null
sleep 6
pm2 logs yoga-backend --lines 40 --nostream --no-color 2>&1 | grep -E 'Bot @|rror' | tail -3 || true
