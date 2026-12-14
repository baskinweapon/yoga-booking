/**
 * Лист ожидания, поздняя отмена и посещаемость. Отдельная временная БД, бот выключен.
 * Время передаётся явно (now), занятия вставляются напрямую с нужным startsAt.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-waitlist-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.ADMIN_IDS = '100';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';
process.env.LATE_CANCEL_MINUTES = '180';
process.env.WAITLIST_AUTO_BOOK_MINUTES = '120';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const { upsertTelegramUser } = await import('./users.js');
const team = await import('./team.js');
const bookingsSvc = await import('./bookings.js');
const classesSvc = await import('./classes.js');
const wl = await import('./waitlist.js');
const { AppError } = await import('../lib/errors.js');
const { and, eq } = await import('drizzle-orm');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'yin', name: 'Yin' }).returning().all();
const [teacher] = db.insert(schema.teachers).values({ name: 'Maya' }).returning().all();

const admin = upsertTelegramUser({ id: 100, first_name: 'Owner' });
const [a, b, c, d] = [501, 502, 503, 504].map((id) => upsertTelegramUser({ id, first_name: `U${id}` }));
const adminActor = { id: admin.id, role: admin.role, teacherId: team.teacherIdFor(admin.id) };

const NOW = Date.UTC(2030, 0, 7, 8, 0); // фиксированное «сейчас»
const H = 3_600_000;

/** Занятие на 2 места через `hours` часов. */
function makeClass(hours: number, capacity = 2) {
  return db
    .insert(schema.classes)
    .values({ styleId: style!.id, teacherId: teacher!.id, startsAt: new Date(NOW + hours * H), capacity, durationMin: 60 })
    .returning()
    .get();
}

const code = (fn: () => unknown, expected: string) =>
  assert.throws(fn, (e: unknown) => e instanceof AppError && e.code === expected);

const activeUsers = (classId: number) =>
  db
    .select({ userId: schema.bookings.userId })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.classId, classId), eq(schema.bookings.status, 'active')))
    .all()
    .map((r) => r.userId)
    .sort();

test('waitlist opens only when the class is full; positions follow join order', () => {
  const cls = makeClass(24);
  code(() => wl.joinWaitlist(c!.id, cls.id, NOW), 'SPOTS_AVAILABLE');

  bookingsSvc.bookClass(a!.id, cls.id, NOW);
  bookingsSvc.bookClass(b!.id, cls.id, NOW);
  code(() => bookingsSvc.bookClass(c!.id, cls.id, NOW), 'CLASS_FULL');
  code(() => wl.joinWaitlist(a!.id, cls.id, NOW), 'ALREADY_BOOKED');

  assert.equal(wl.joinWaitlist(c!.id, cls.id, NOW).position, 1);
  assert.equal(wl.joinWaitlist(d!.id, cls.id, NOW + 1000).position, 2);
  // повторное нажатие не создаёт дубль
  assert.equal(wl.joinWaitlist(c!.id, cls.id, NOW + 2000).position, 1);

  const dto = classesSvc.getClassDto(cls.id, d!.id);
  assert.equal(dto.waitlistCount, 2);
  assert.equal(dto.myWaitlistPosition, 2);
  assert.deepEqual(wl.listWaitlist(cls.id, adminActor).map((e) => e.userId), [c!.id, d!.id]);

  wl.leaveWaitlist(c!.id, cls.id, NOW);
  assert.equal(classesSvc.getClassDto(cls.id, d!.id).myWaitlistPosition, 1);
  code(() => wl.leaveWaitlist(c!.id, cls.id, NOW), 'NOT_ON_WAITLIST');
});

test('far from class: a released spot goes to the first in line automatically', () => {
  const cls = makeClass(24);
  bookingsSvc.bookClass(a!.id, cls.id, NOW);
  bookingsSvc.bookClass(b!.id, cls.id, NOW);
  wl.joinWaitlist(c!.id, cls.id, NOW);
  wl.joinWaitlist(d!.id, cls.id, NOW + 1000);

  const cancelled = bookingsSvc.cancelBooking(a!.id, cls.id, 0, NOW);
  assert.equal(cancelled.lateCancel, false, '24h before is not late');

  const res = wl.fillFromWaitlist(cls.id, NOW);
  assert.deepEqual(res.booked.map((x) => x.userId), [c!.id]);
  assert.deepEqual(res.spotOpenUserIds, []);
  assert.deepEqual(activeUsers(cls.id), [b!.id, c!.id].sort());

  const dto = classesSvc.getClassDto(cls.id, d!.id);
  assert.equal(dto.freeSpots, 0);
  assert.equal(dto.myWaitlistPosition, 1, 'd moves up');
  assert.equal(classesSvc.getClassDto(cls.id, c!.id).isBookedByMe, true);

  // список учителя: c записан из очереди
  const att = classesSvc.listAttendees(cls.id, adminActor, NOW);
  assert.equal(att.find((x) => x.userId === c!.id)?.fromWaitlist, true);

  // мест нет — повторный вызов ничего не делает
  assert.deepEqual(wl.fillFromWaitlist(cls.id, NOW), { booked: [], spotOpenUserIds: [] });
});

test('close to class: a late cancel notifies the waitlist once, first to book gets it', () => {
  const cls = makeClass(1.5); // 90 минут — меньше WAITLIST_AUTO_BOOK и LATE_CANCEL
  bookingsSvc.bookClass(a!.id, cls.id, NOW - 48 * H);
  bookingsSvc.bookClass(b!.id, cls.id, NOW - 48 * H);
  wl.joinWaitlist(c!.id, cls.id, NOW - H);
  wl.joinWaitlist(d!.id, cls.id, NOW - H + 1000);

  const cancelled = bookingsSvc.cancelBooking(a!.id, cls.id, 0, NOW);
  assert.equal(cancelled.lateCancel, true);

  const res = wl.fillFromWaitlist(cls.id, NOW);
  assert.deepEqual(res.booked, []);
  assert.deepEqual(res.spotOpenUserIds, [c!.id, d!.id]);
  assert.deepEqual(wl.fillFromWaitlist(cls.id, NOW + 1000).spotOpenUserIds, [], 'notified only once');

  // d успел первым — его запись закрывает его место в очереди
  bookingsSvc.bookClass(d!.id, cls.id, NOW + 2000);
  const dDto = classesSvc.getClassDto(cls.id, d!.id);
  assert.equal(dDto.isBookedByMe, true);
  assert.equal(dDto.myWaitlistPosition, null);
  assert.equal(dDto.waitlistCount, 1);
  code(() => bookingsSvc.bookClass(c!.id, cls.id, NOW + 3000), 'CLASS_FULL');
});

test('cancelling the class expires its waitlist', () => {
  const cls = makeClass(24, 1);
  bookingsSvc.bookClass(a!.id, cls.id, NOW);
  wl.joinWaitlist(b!.id, cls.id, NOW);
  classesSvc.deleteOrCancelClass(cls.id, 'Storm warning', adminActor);
  assert.equal(classesSvc.getClassDto(cls.id, b!.id).waitlistCount, 0);
  assert.deepEqual(wl.myWaitlistClassIds(b!.id, NOW), []);
  assert.deepEqual(wl.fillFromWaitlist(cls.id, NOW).booked, []);
});

test('attendance: window, single mark, mark-all, no-shows excluded from practice stats', () => {
  const cls = makeClass(5, 3);
  const ba = bookingsSvc.bookClass(a!.id, cls.id, NOW);
  const bb = bookingsSvc.bookClass(b!.id, cls.id, NOW);
  bookingsSvc.bookClass(c!.id, cls.id, NOW);

  // за 5 часов — рано
  assert.throws(() => classesSvc.markAttendance(cls.id, ba.id, 'attended', adminActor, NOW), AppError);

  const during = NOW + 5 * H + 10 * 60_000;
  let list = classesSvc.markAttendance(cls.id, bb.id, 'no_show', adminActor, during);
  assert.equal(list.find((x) => x.bookingId === bb.id)?.attendance, 'no_show');

  list = classesSvc.markAllAttended(cls.id, adminActor, during);
  assert.deepEqual(
    list.map((x) => [x.userId, x.attendance]),
    [
      [a!.id, 'attended'],
      [b!.id, 'no_show'], // уже отмеченных «все пришли» не трогает
      [c!.id, 'attended'],
    ],
  );
  assert.equal(list.find((x) => x.userId === b!.id)?.noShows90, 1);

  // снять отметку: неотмеченная запись считается практикой, «не пришёл» — нет
  const after = NOW + 7 * H;
  list = classesSvc.markAttendance(cls.id, bb.id, null, adminActor, during);
  assert.equal(list.find((x) => x.bookingId === bb.id)?.attendance, null);
  const unmarked = bookingsSvc.practiceStats(b!.id, after).attended;
  classesSvc.markAttendance(cls.id, bb.id, 'no_show', adminActor, during);
  assert.equal(bookingsSvc.practiceStats(b!.id, after).attended, unmarked - 1, 'no-show does not count as practice');

  // через 15 дней отмечать уже нельзя
  assert.throws(() => classesSvc.markAttendance(cls.id, ba.id, null, adminActor, NOW + 16 * 24 * H), AppError);
});

test('late cancels show up in the student history the teacher sees', () => {
  const cls = makeClass(1, 2);
  bookingsSvc.bookClass(b!.id, cls.id, NOW);
  const other = makeClass(48, 2);
  bookingsSvc.bookClass(b!.id, other.id, NOW);
  bookingsSvc.cancelBooking(b!.id, cls.id, 0, NOW); // за час — поздняя
  const att = classesSvc.listAttendees(other.id, adminActor, NOW);
  assert.ok((att.find((x) => x.userId === b!.id)?.lateCancels90 ?? 0) >= 1);
});
