#!/usr/bin/env bash
# Ежедневный бэкап SQLite (через Node/better-sqlite3, sqlite3 CLI не нужен).
# crontab: 30 3 * * * /opt/yoga-booking/deploy/backup-db.sh >> /opt/yoga-booking/backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/../backend"
export PATH="/usr/local/bin:$PATH"
BACKUP_DIR="${BACKUP_DIR:-/opt/yoga-booking/backups}" node --env-file=.env dist/db/backup.js
