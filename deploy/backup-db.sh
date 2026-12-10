#!/usr/bin/env bash
# Консистентный бэкап SQLite (безопасен при работающем приложении, WAL).
# crontab: 30 3 * * * /home/deploy/yoga/deploy/backup-db.sh
set -euo pipefail

DB="/home/deploy/yoga/backend/data/yoga.db"
DIR="/home/deploy/backups"
KEEP_DAYS=14

mkdir -p "$DIR"
[ -f "$DB" ] || { echo "No database yet, skipping"; exit 0; }

OUT="$DIR/yoga-$(date +%Y%m%d-%H%M%S).db"
sqlite3 "$DB" ".backup '$OUT'"
gzip "$OUT"
find "$DIR" -name 'yoga-*.db.gz' -mtime +"$KEEP_DAYS" -delete
