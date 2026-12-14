/**
 * Повторяющиеся занятия: даты серии и отмена «это и все следующие».
 * Отдельная временная БД, бот выключен.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-series-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.ADMIN_IDS = '100';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const { upsertTelegramUser } = await import('./users.js');
const team = await import('./team.js');
const bookingsSvc = await import('./bookings.js');
const classesSvc = await import('./classes.js');
const { AppError } = await import('../lib/errors.js');
const { addDays, todayLocal, weekday } = await import('../lib/time.js');
const { asc, eq } = await import('drizzle-orm');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'hatha', name: 'Hatha' }).returning().all();
const [teacher] = db.insert(schema.teachers).values({ name: 'Noa' }).returning().all();
const admin = upsertTelegramUser({ id: 100, first_name: 'Owner' });
const student = upsertTelegramUser({ id: 501, first_name: 'Student' });
const adminActor = { id: admin.id, role: admin.role, teacherId: team.teacherIdFor(admin.id) };

const fields = (startsAtLocal: string) => ({
  styleId: style!.id,
  teacherId: teacher!.id,
  locationId: null,
  title: 'Weekly Hatha',
  description: null,
  startsAtLocal,
  durationMin: 60,
  capacity: 10,
  location: null,
  level: null,
  matsProvided: true,
});

const validationErr = (fn: () => unknown) =>
  assert.throws(fn, (e: unknown) => e instanceof AppError && e.code === 'VALIDATION');

test('seriesDates: first class plus chosen weekdays, same wall-clock time across DST', () => {
  // 2031-03-24 (пн) → до 2031-04-04; Израиль переходит на летнее время 28.03.2031
  const dates = classesSvc.seriesDates('2031-03-24T19:00', { weekdays: [1, 3], until: '2031-04-04' });
  assert.deepEqual(dates, ['2031-03-24T19:00', '2031-03-26T19:00', '2031-03-31T19:00', '2031-04-02T19:00']);
  // первое занятие входит, даже если его день не отмечен
  assert.deepEqual(classesSvc.seriesDates('2031-03-23T08:00', { weekdays: [2], until: '2031-03-26' }), [
    '2031-03-23T08:00',
    '2031-03-25T08:00',
  ]);
  validationErr(() => classesSvc.seriesDates('2031-03-24T19:00', { weekdays: [1], until: '2031-03-20' }));
  validationErr(() => classesSvc.seriesDates('2031-03-24T19:00', { weekdays: [1], until: '2031-12-31' }));
  validationErr(() =>
    classesSvc.seriesDates('2031-03-24T19:00', { weekdays: [0, 1, 2, 3, 4, 5, 6], until: '2031-06-01' }),
  );
});

test('createClassSeries stores one series; cancelling from the middle keeps earlier classes', () => {
  const tz = 'Asia/Jerusalem';
  let first = addDays(todayLocal(tz), 7);
  while (weekday(first) !== 2) first = addDays(first, 1); // ближайший вторник через неделю+
  const { first: dto, count } = classesSvc.createClassSeries(
    fields(`${first}T18:30`),
    { weekdays: [2, 4], until: addDays(first, 20) },
    adminActor,
  );
  assert.equal(count, 6); // вт, чт × 3 недели
  assert.ok(dto.seriesId);
  const rows = db.select().from(schema.classes).where(eq(schema.classes.seriesId, dto.seriesId!)).orderBy(asc(schema.classes.startsAt)).all();
  assert.equal(rows.length, 6);
  // время по часам студии одинаковое
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  assert.ok(rows.every((r) => fmt.format(r.startsAt) === '18:30'));

  // ученик записан на 4-е занятие серии
  bookingsSvc.bookClass(student.id, rows[3]!.id);

  // «отменить это и все следующие» с 3-го
  const r = classesSvc.cancelSeriesFrom(rows[2]!.id, 'Teacher on retreat', adminActor);
  assert.equal(r.deleted + r.cancelled, 4);
  assert.equal(r.cancelled, 1); // с записью — отменено, остальные удалены
  assert.deepEqual(r.notify, [{ classId: rows[3]!.id, userIds: [student.id] }]);

  const left = db.select().from(schema.classes).where(eq(schema.classes.seriesId, dto.seriesId!)).orderBy(asc(schema.classes.startsAt)).all();
  assert.deepEqual(
    left.map((c) => [c.id, c.status]),
    [
      [rows[0]!.id, 'scheduled'],
      [rows[1]!.id, 'scheduled'],
      [rows[3]!.id, 'cancelled'],
    ],
  );
});

test('series cancel on a one-off class behaves like a normal cancel', () => {
  const day = addDays(todayLocal('Asia/Jerusalem'), 3);
  const one = classesSvc.createClass(fields(`${day}T10:00`), adminActor);
  assert.equal(one.seriesId, null);
  const r = classesSvc.cancelSeriesFrom(one.id, null, adminActor);
  assert.deepEqual([r.deleted, r.cancelled], [1, 0]);
});
