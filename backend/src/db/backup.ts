/**
 * Консистентный бэкап SQLite через better-sqlite3 (безопасен при работающем приложении, WAL).
 * Запуск: node --env-file=.env dist/db/backup.js   (deploy/backup-db.sh, cron раз в сутки)
 */
import Database from 'better-sqlite3';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

const dbPath = process.env.DATABASE_PATH ?? './data/yoga.db';
const dir = process.env.BACKUP_DIR ?? './backups';
const keepDays = Number(process.env.BACKUP_KEEP_DAYS ?? 14);

if (!existsSync(dbPath)) {
  console.log('No database yet, skipping');
  process.exit(0);
}
mkdirSync(dir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const raw = join(dir, `yoga-${stamp}.db`);

const db = new Database(dbPath, { readonly: true, fileMustExist: true });
await db.backup(raw);
db.close();

await pipeline(createReadStream(raw), createGzip(), createWriteStream(`${raw}.gz`));
unlinkSync(raw);

const cutoff = Date.now() - keepDays * 86_400_000;
for (const f of readdirSync(dir)) {
  const p = join(dir, f);
  if (f.startsWith('yoga-') && f.endsWith('.db.gz') && statSync(p).mtimeMs < cutoff) unlinkSync(p);
}
console.log(`Backup: ${raw}.gz`);
