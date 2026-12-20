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
  const st = med.meditationStats(u.id, new Date(next + 120_000));
  assert.equal(st.days, 2);
  assert.equal(st.minutes, 5 + 1 + 1 + 2);
  assert.equal(st.streak, 2);
  assert.deepEqual(st.week, [0, 0, 0, 0, 0, 7, 2]);
});

test('длительность в пределах', () => {
  assert.throws(() => med.startMeditation(u.id, 'bowls', 30, T0), AppError);
  assert.throws(() => med.startMeditation(u.id, 'bowls', 7200, T0), AppError);
  assert.deepEqual(med.meditationStats(other.id), { days: 0, minutes: 0, streak: 0, bestStreak: 0, week: [0, 0, 0, 0, 0, 0, 0] });
});

test('серия дней: подряд по сегодня или по вчера, лучшая серия', () => {
  const s = upsertTelegramUser({ id: 503, first_name: 'Streak' });
  // 10:00 по Иерусалиму в эти дни; 12–14 и 16–18 декабря, 15-го пропуск
  for (const d of ['12', '13', '14', '16', '17', '18']) {
    const at = Date.parse(`2026-12-${d}T08:00:00Z`);
    const { id } = med.startMeditation(s.id, 'bowls', 600, at);
    med.finishMeditation(s.id, id, at + 600_000);
  }
  const on = (d: string) => med.meditationStats(s.id, new Date(`2026-12-${d}T12:00:00Z`));
  assert.equal(on('18').streak, 3);
  assert.equal(on('18').bestStreak, 3);
  assert.deepEqual(on('18').week, [10, 10, 10, 0, 10, 10, 10]);
  // 19-го ещё не медитировал — серия держится до конца дня
  assert.equal(on('19').streak, 3);
  // 20-го пропущен вчерашний день — серия сгорела
  assert.equal(on('20').streak, 0);
  assert.equal(on('20').minutes, 60);
});
