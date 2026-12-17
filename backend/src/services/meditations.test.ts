/** Медитации: засчитываются только досиженные, в практику — одна в день студии. */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-med-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';

const { runMigrations } = await import('../db/client.js');
const { upsertTelegramUser } = await import('./users.js');
const med = await import('./meditations.js');
const { AppError } = await import('../lib/errors.js');
runMigrations();

const u = upsertTelegramUser({ id: 501, first_name: 'Med' });
const other = upsertTelegramUser({ id: 502, first_name: 'Other' });
// 10:00 по Иерусалиму
const T0 = Date.parse('2026-12-17T08:00:00Z');

test('нельзя закончить раньше времени и чужую сессию', () => {
  const { id } = med.startMeditation(u.id, 'bowls', 300, T0);
  assert.throws(() => med.finishMeditation(u.id, id, T0 + 200_000), AppError);
  assert.throws(() => med.finishMeditation(other.id, id, T0 + 300_000), AppError);
  assert.deepEqual(med.finishMeditation(u.id, id, T0 + 300_000), { counted: true });
  // повтор — не засчитывается второй раз
  assert.deepEqual(med.finishMeditation(u.id, id, T0 + 301_000), { counted: false });
});

test('вторая за день не идёт в практику, на следующий день — идёт', () => {
  const a = med.startMeditation(u.id, 'ocean', 60, T0 + 3_600_000);
  assert.equal(med.finishMeditation(u.id, a.id, T0 + 3_660_000).counted, false);
  // 23:30 того же дня по Иерусалиму — ещё тот же день
  const late = Date.parse('2026-12-17T21:30:00Z');
  const b = med.startMeditation(u.id, 'ocean', 60, late);
  assert.equal(med.finishMeditation(u.id, b.id, late + 60_000).counted, false);
  // 00:10 следующего дня
  const next = Date.parse('2026-12-17T22:10:00Z');
  const c = med.startMeditation(u.id, 'drone', 120, next);
  assert.equal(med.finishMeditation(u.id, c.id, next + 120_000).counted, true);
  assert.deepEqual(med.meditationStats(u.id), { days: 2, minutes: 5 + 1 + 1 + 2 });
});

test('длительность в пределах', () => {
  assert.throws(() => med.startMeditation(u.id, 'bowls', 30, T0), AppError);
  assert.throws(() => med.startMeditation(u.id, 'bowls', 7200, T0), AppError);
  assert.deepEqual(med.meditationStats(other.id), { days: 0, minutes: 0 });
});
