/**
 * Абонементы: выбор при записи, возврат при ранней отмене и отмене занятия студией,
 * поздняя отмена списывается, привязка к уже сделанным записям, аннулирование.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-pass-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.ADMIN_IDS = '100';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';
process.env.LATE_CANCEL_MINUTES = '180';
process.env.CANCEL_DEADLINE_MINUTES = '0';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const { upsertTelegramUser } = await import('./users.js');
const team = await import('./team.js');
const bookingsSvc = await import('./bookings.js');
const classesSvc = await import('./classes.js');
const pass = await import('./memberships.js');
const { getClassDto } = classesSvc;
const { utcToLocalDate, addDays } = await import('../lib/time.js');
const { eq } = await import('drizzle-orm');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'hatha', name: 'Hatha' }).returning().all();
const [teacher] = db.insert(schema.teachers).values({ name: 'Noa' }).returning().all();
const admin = upsertTelegramUser({ id: 100, first_name: 'Owner' });
const adminActor = { id: admin.id, role: admin.role, teacherId: team.teacherIdFor(admin.id) };

const H = 3_600_000;
const NOW = Date.now();
const TODAY = utcToLocalDate(new Date(NOW), 'Asia/Jerusalem');

function makeClass(hours: number) {
  return db
    .insert(schema.classes)
    .values({ styleId: style!.id, teacherId: teacher!.id, startsAt: new Date(NOW + hours * H), capacity: 10, durationMin: 60 })
    .returning()
    .get();
}
const left = (id: number) => pass.listStudioMemberships({ all: true }, NOW).find((m) => m.id === id)!;
let uid = 800;
const newStudent = () => upsertTelegramUser({ id: ++uid, first_name: `Student${uid}` });

test('booking without a pass is allowed and marked "pay at studio"', () => {
  const s = newStudent();
  const c = makeClass(24);
  const b = bookingsSvc.bookClass(s.id, c.id, NOW);
  assert.equal(b.membershipId, null);
  assert.equal(getClassDto(c.id, s.id).myPayment, 'studio');
  const [a] = classesSvc.listAttendees(c.id, adminActor, NOW);
  assert.deepEqual(a!.payment, { kind: 'studio' });
});

test('a pack is used on booking; early cancel refunds, late cancel does not', () => {
  const s = newStudent();
  const { membership: m } = pass.createMembership(
    { userId: s.id, kind: 'pack', totalClasses: 2, startsOn: TODAY, expiresOn: addDays(TODAY, 30) },
    admin.id,
    NOW,
  );
  assert.equal(m.left, 2);
  const early = makeClass(48);
  const late = makeClass(2);
  bookingsSvc.bookClass(s.id, early.id, NOW);
  bookingsSvc.bookClass(s.id, late.id, NOW);
  assert.equal(left(m.id).left, 0);
  assert.equal(left(m.id).status, 'used_up');
  assert.equal(getClassDto(early.id, s.id).myPayment, 'pass');

  bookingsSvc.cancelBooking(s.id, early.id, 0, NOW); // за 48 ч — вернулось
  assert.equal(left(m.id).left, 1);
  bookingsSvc.cancelBooking(s.id, late.id, 0, NOW); // за 2 ч — поздняя, списано
  assert.equal(left(m.id).left, 1);

  // третья запись — с остатка, четвёртая — уже «в студии»
  const c3 = makeClass(72);
  const c4 = makeClass(96);
  assert.equal(bookingsSvc.bookClass(s.id, c3.id, NOW).membershipId, m.id);
  assert.equal(bookingsSvc.bookClass(s.id, c4.id, NOW).membershipId, null);
  const [att] = classesSvc.listAttendees(c3.id, adminActor, NOW);
  assert.deepEqual(att!.payment, { kind: 'pass', membershipId: m.id, left: 0, expiresOn: addDays(TODAY, 30) });
});

test('studio cancelling the class gives the class back', () => {
  const s = newStudent();
  const { membership: m } = pass.createMembership(
    { userId: s.id, kind: 'pack', totalClasses: 1, startsOn: TODAY, expiresOn: addDays(TODAY, 10) },
    admin.id,
    NOW,
  );
  const c = makeClass(30);
  bookingsSvc.bookClass(s.id, c.id, NOW);
  assert.equal(left(m.id).left, 0);
  classesSvc.deleteOrCancelClass(c.id, 'Storm', adminActor);
  assert.equal(left(m.id).left, 1);
});

test('unlimited is preferred, validity dates are respected, passes apply to earlier bookings', () => {
  const s = newStudent();
  const soon = makeClass(24);
  const far = makeClass(24 * 40); // за пределами срока
  bookingsSvc.bookClass(s.id, soon.id, NOW);
  bookingsSvc.bookClass(s.id, far.id, NOW);

  const { membership: pack, appliedToBookings } = pass.createMembership(
    { userId: s.id, kind: 'pack', totalClasses: 5, startsOn: TODAY, expiresOn: addDays(TODAY, 20) },
    admin.id,
    NOW,
  );
  assert.equal(appliedToBookings, 1); // только занятие в пределах срока
  assert.equal(left(pack.id).left, 4);

  const { membership: unl } = pass.createMembership(
    { userId: s.id, kind: 'unlimited', startsOn: TODAY, expiresOn: addDays(TODAY, 20) },
    admin.id,
    NOW,
  );
  assert.equal(unl.left, null);
  const c = makeClass(50);
  assert.equal(bookingsSvc.bookClass(s.id, c.id, NOW).membershipId, unl.id);

  // аннулировали безлимит — запись перекинулась на пакет
  const voided = pass.voidMembership(unl.id, NOW);
  assert.equal(voided.status, 'void');
  const row = db.select().from(schema.bookings).where(eq(schema.bookings.classId, c.id)).get()!;
  assert.equal(row.membershipId, pack.id);
  assert.equal(left(pack.id).left, 3);

  assert.deepEqual(
    pass.myMemberships(s.id, NOW).map((m) => m.id),
    [pack.id],
  );
});

test('validation and student search', () => {
  const s = newStudent();
  const bad = (input: Partial<Parameters<typeof pass.createMembership>[0]>) =>
    assert.throws(() =>
      pass.createMembership(
        { userId: s.id, kind: 'pack', totalClasses: 5, startsOn: TODAY, expiresOn: addDays(TODAY, 30), ...input },
        admin.id,
        NOW,
      ),
    );
  bad({ expiresOn: addDays(TODAY, -1) });
  bad({ totalClasses: 0 });
  bad({ expiresOn: addDays(TODAY, 500) });
  bad({ userId: 999_999 });
  assert.ok(pass.searchStudents(`Student${s.id}`).some((x) => x.id === s.id));
  assert.equal(pass.searchStudents('').length > 0, true);
});

test('free classes never use a pass; making a class free gives the class back', () => {
  const s = newStudent();
  const { membership: m } = pass.createMembership(
    { userId: s.id, kind: 'pack', totalClasses: 5, startsOn: TODAY, expiresOn: addDays(TODAY, 30) },
    admin.id,
    NOW,
  );
  const free = db.update(schema.classes).set({ price: 0 }).where(eq(schema.classes.id, makeClass(24).id)).returning().get();
  assert.equal(bookingsSvc.bookClass(s.id, free!.id, NOW).membershipId, null);
  assert.equal(getClassDto(free!.id, s.id).myPayment, 'free');
  assert.equal(getClassDto(free!.id, s.id).price, 0);
  assert.deepEqual(classesSvc.listAttendees(free!.id, adminActor, NOW)[0]!.payment, { kind: 'free' });
  assert.equal(left(m.id).left, 5);

  // платное занятие → учитель делает его бесплатным → занятие возвращается на абонемент
  const paid = makeClass(30);
  bookingsSvc.bookClass(s.id, paid.id, NOW);
  assert.equal(left(m.id).left, 4);
  db.transaction((tx) => pass.syncClassPayments(tx, paid.id, 0, paid.startsAt, 'class', NOW));
  assert.equal(left(m.id).left, 5);
  // и обратно платное — снова списывается
  db.transaction((tx) => pass.syncClassPayments(tx, paid.id, 60, paid.startsAt, 'class', NOW));
  assert.equal(left(m.id).left, 4);
});
