import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import * as schema from './schema.js';

mkdirSync(dirname(config.DATABASE_PATH), { recursive: true });

export const sqlite = new Database(config.DATABASE_PATH);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');
sqlite.pragma('busy_timeout = 5000');
sqlite.pragma('synchronous = NORMAL');

export const db = drizzle(sqlite, { schema });
export type Db = typeof db;

/** backend/drizzle — и из src/db, и из dist/db это ../../drizzle */
const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

export function runMigrations() {
  migrate(db, { migrationsFolder });
}
