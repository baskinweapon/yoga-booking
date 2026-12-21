/**
 * Карточка учителя, подписки и мероприятия. Отдельная временная БД, бот выключен.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-teachers-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.ADMIN_IDS = '100';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const { upsertTelegramUser, setCanMessage } = await import('./users.js');
const team = await import('./team.js');
const classesSvc = await import('./classes.js');
const teachersSvc = await import('./teachers.js');
const { bookClass } = await import('./bookings.js');
const { addDays, todayLocal } = await import('../lib/time.js');
const { AppError } = await import('../lib/errors.js');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'yin', name: 'Yin' }).returning().all();

upsertTelegramUser({ id: 100, first_name: 'Studio' });
upsertTelegramUser({ id: 200, first_name: 'Noa', username: 'noa' });
upsertTelegramUser({ id: 300, first_name: 'Dan', username: 'dan' });
upsertTelegramUser({ id: 400, first_name: 'Sara' });
upsertTelegramUser({ id: 500, first_name: 'Lior' });

const noaTeacher = team.grantTeacher(200).teacherId!;
const danTeacher = team.grantTeacher(300).teacherId!;
const actor = (id: number) => {
  const u = db.select().from(schema.users).all().find((x) => x.id === id)!;
  return { id, role: u.role, teacherId: team.teacherIdFor(id) };
};

const day = (n: number) => addDays(todayLocal('Asia/Jerusalem'), n);
const input = (over: Partial<Parameters<typeof classesSvc.createClass>[0]> = {}) => ({
  styleId: style!.id,
  teacherId: null,
  locationId: null,
  title: null,
  description: null,
  startsAtLocal: `${day(1)}T19:00`,
  durationMin: 75,
  capacity: 12,
  location: null,
  level: null,
  matsProvided: true,
  price: 60,
  languages: ['en' as const],
  kind: 'class' as const,
  deposit: null,
  ...over,
});

test('teacher edits own profile, not someone else’s; admin edits any', () => {
  const dto = teachersSvc.updateTeacherProfile(
    noaTeacher,
    {
      name: 'Noa Levi',
      tagline: 'Hatha & Yin',
      bio: 'Long bio',
      languages: ['he', 'en'],
      teachingSince: 2016,
      certifications: ['RYT-500'],
      instagram: 'noa.yoga',
      paymentNote: 'Bit 050-0000000',
    },
    actor(200),
  );
  assert.equal(dto.tagline, 'Hatha & Yin');
  assert.deepEqual(dto.certifications, ['RYT-500']);
  assert.throws(
    () => teachersSvc.getTeacherEdit(noaTeacher, actor(300)),
    (e: unknown) => e instanceof AppError && e.statusCode === 403,
  );
  assert.equal(teachersSvc.getTeacherEdit(noaTeacher, actor(100)).paymentNote, 'Bit 050-0000000');
});

test('profile shows upcoming classes, styles and follow state', () => {
  classesSvc.createClass(input(), actor(200));
  const p = teachersSvc.getTeacherProfile(noaTeacher, 400);
  assert.equal(p.upcoming.length, 1);
  assert.deepEqual(p.styles.map((s) => s.slug), ['yin']);
  assert.equal(p.isFollowing, false);
  assert.equal(p.followers, 0);

  teachersSvc.followTeacher(400, noaTeacher);
  teachersSvc.followTeacher(400, noaTeacher); // повтор — без ошибки
  const after = teachersSvc.getTeacherProfile(noaTeacher, 400);
  assert.equal(after.isFollowing, true);
  assert.equal(after.followers, 1);

  teachersSvc.unfollowTeacher(400, noaTeacher);
  assert.equal(teachersSvc.getTeacherProfile(noaTeacher, 400).followers, 0);
});

test('followers to notify: only those the bot can message, never the teacher or the author', () => {
  teachersSvc.followTeacher(400, noaTeacher);
  teachersSvc.followTeacher(500, noaTeacher);
  teachersSvc.followTeacher(200, noaTeacher); // учитель подписан на себя
  setCanMessage(400, true);
  setCanMessage(200, true);
  assert.deepEqual(teachersSvc.followersToNotify(noaTeacher), [400]);
  assert.deepEqual(teachersSvc.followersToNotify(noaTeacher, [400]), []);
});

test('payment note goes only to a booked student of a paid class', () => {
  const cls = classesSvc.createClass(input({ startsAtLocal: `${day(2)}T08:00` }), actor(200));
  assert.equal(cls.payTo, null);
  bookClass(500, cls.id);
  assert.equal(classesSvc.getClassDto(cls.id, 500).payTo, 'Bit 050-0000000');
  assert.equal(classesSvc.getClassDto(cls.id, 400).payTo, null);

  const free = classesSvc.createClass(input({ startsAtLocal: `${day(2)}T10:00`, price: 0 }), actor(200));
  bookClass(500, free.id);
  assert.equal(classesSvc.getClassDto(free.id, 500).payTo, null);
});

test('events: listed separately, with deposit and kind; plain classes are not events', () => {
  const ev = classesSvc.createClass(
    input({ kind: 'retreat', startsAtLocal: `${day(10)}T10:00`, durationMin: 2 * 1440, deposit: 500, price: 1800, title: 'Desert retreat' }),
    actor(300),
  );
  assert.equal(ev.kind, 'retreat');
  assert.equal(ev.deposit, 500);
  const events = classesSvc.listEvents(400);
  assert.deepEqual(events.map((e) => e.id), [ev.id]);
  assert.equal(teachersSvc.getTeacherProfile(danTeacher, 400).upcoming[0]?.kind, 'retreat');
});

test('substitution is reported when admin changes the teacher', () => {
  const cls = classesSvc.createClass(input({ startsAtLocal: `${day(3)}T19:00` }), actor(200));
  const r = classesSvc.updateClass(cls.id, input({ startsAtLocal: `${day(3)}T19:00`, teacherId: danTeacher }), actor(100));
  assert.equal(r.substituteTeacherId, danTeacher);
  const same = classesSvc.updateClass(cls.id, input({ startsAtLocal: `${day(3)}T19:00`, teacherId: danTeacher }), actor(100));
  assert.equal(same.substituteTeacherId, null);
});

test('an event never uses a class pass, a regular class does', async () => {
  const pass = await import('./memberships.js');
  pass.createMembership(
    { userId: 400, kind: 'unlimited', totalClasses: null, startsOn: day(0), expiresOn: day(30), note: null },
    100,
  );
  const cls = classesSvc.createClass(input({ startsAtLocal: `${day(4)}T09:00` }), actor(200));
  const ev = classesSvc.createClass(
    input({ kind: 'workshop', title: 'Inversions workshop', startsAtLocal: `${day(4)}T12:00`, durationMin: 180, price: 150 }),
    actor(200),
  );
  assert.ok(bookClass(400, cls.id).membershipId);
  assert.equal(bookClass(400, ev.id).membershipId, null);
  assert.equal(classesSvc.getClassDto(ev.id, 400).myPayment, 'studio');
  assert.equal(classesSvc.getClassDto(ev.id, 400).payTo, 'Bit 050-0000000');
});

test('teacher marks a direct payment: student sees it, payment details hide', () => {
  const cls = classesSvc.createClass(input({ startsAtLocal: `${day(6)}T18:00` }), actor(200));
  bookClass(500, cls.id);
  const bookingId = classesSvc.listAttendees(cls.id, actor(200))[0]!.bookingId;
  assert.equal(classesSvc.getClassDto(cls.id, 500).payTo, 'Bit 050-0000000');

  // чужой преподаватель не может отмечать
  assert.throws(() => classesSvc.markPaid(cls.id, bookingId, true, actor(300)), AppError);

  const r = classesSvc.markPaid(cls.id, bookingId, true, actor(200));
  assert.ok(r.attendees[0]!.paidAt);
  assert.equal(r.notifyUserId, 500);
  const seen = classesSvc.getClassDto(cls.id, 500);
  assert.equal(seen.paidConfirmed, true);
  assert.equal(seen.payTo, null);
  // повторная отметка не шлёт второе сообщение
  assert.equal(classesSvc.markPaid(cls.id, bookingId, true, actor(200)).notifyUserId, null);

  const undone = classesSvc.markPaid(cls.id, bookingId, false, actor(200));
  assert.equal(undone.attendees[0]!.paidAt, null);
  assert.equal(classesSvc.getClassDto(cls.id, 500).paidConfirmed, false);

  const free = classesSvc.createClass(input({ startsAtLocal: `${day(6)}T20:00`, price: 0 }), actor(200));
  bookClass(500, free.id);
  const fb = classesSvc.listAttendees(free.id, actor(200))[0]!.bookingId;
  assert.throws(() => classesSvc.markPaid(free.id, fb, true, actor(200)), AppError);
});

test('message recipients: only students the bot can write to; signed by the teacher card', () => {
  const cls = classesSvc.createClass(input({ startsAtLocal: `${day(7)}T18:00` }), actor(200));
  bookClass(400, cls.id);
  bookClass(500, cls.id);
  setCanMessage(400, false);
  setCanMessage(500, true);
  const r = classesSvc.attendeeRecipients(cls.id, actor(200));
  assert.deepEqual(r.userIds, [500]);
  assert.equal(r.skipped, 1);
  assert.equal(r.sender, 'Noa Levi');
  assert.throws(() => classesSvc.attendeeRecipients(cls.id, actor(300)), AppError);
});

test('teacher alerts: events only by default, never about own booking, can be switched', async () => {
  const alerts = await import('./teacherAlerts.js');
  const plain = classesSvc.createClass(input({ startsAtLocal: `${day(9)}T18:00` }), actor(200));
  const ev = classesSvc.createClass(
    input({ startsAtLocal: `${day(9)}T09:00`, kind: 'workshop', title: 'Arm balance workshop', durationMin: 180 }),
    actor(200),
  );
  assert.equal(alerts.teacherToAlert(plain.id, 500), null);
  assert.equal(alerts.teacherToAlert(ev.id, 500), 200);
  assert.equal(alerts.teacherToAlert(ev.id, 200), null); // сам записался

  teachersSvc.updateTeacherProfile(noaTeacher, { ...teachersSvc.getTeacherEdit(noaTeacher, actor(200)), notifyBookings: 'all' }, actor(200));
  assert.equal(alerts.teacherToAlert(plain.id, 500), 200);
  teachersSvc.updateTeacherProfile(noaTeacher, { ...teachersSvc.getTeacherEdit(noaTeacher, actor(200)), notifyBookings: 'off' }, actor(200));
  assert.equal(alerts.teacherToAlert(ev.id, 500), null);
  // без настроек в запросе (старый клиент) — остаются прежними
  const kept = teachersSvc.updateTeacherProfile(noaTeacher, { ...teachersSvc.getTeacherEdit(noaTeacher, actor(200)), notifyBookings: undefined }, actor(200));
  assert.equal(kept.notifyBookings, 'off');
  teachersSvc.updateTeacherProfile(noaTeacher, { ...kept, notifyBookings: 'events' }, actor(200));

  bookClass(400, ev.id);
  bookClass(500, ev.id);
  const c = alerts.classCounts(ev.id);
  assert.deepEqual([c.booked, c.payable, c.unpaid], [2, 2, 2]);
  const b = classesSvc.listAttendees(ev.id, actor(200)).find((a) => a.userId === 500)!;
  classesSvc.markPaid(ev.id, b.bookingId, true, actor(200));
  assert.equal(alerts.classCounts(ev.id).unpaid, 1);
  assert.equal(classesSvc.listStudioClasses(actor(200), 'mine').find((x) => x.id === ev.id)?.unpaidCount, 1);
});

test('evening digest: after 20:00 once per evening, only teachers with classes tomorrow', async () => {
  const alerts = await import('./teacherAlerts.js');
  const { zonedToUtc } = await import('../lib/time.js');
  setCanMessage(200, true);
  setCanMessage(300, true);
  const today = day(0);
  // у Noa завтра есть занятия (созданы выше на day(1)), у Dan — нет
  assert.deepEqual(alerts.dueDigests(zonedToUtc(`${today}T18:00`, 'Asia/Jerusalem')).due, []);
  const evening = zonedToUtc(`${today}T20:30`, 'Asia/Jerusalem');
  const { due } = alerts.dueDigests(evening);
  assert.deepEqual(due.map((d) => d.userId), [200]);
  assert.ok(due[0]!.items.length >= 1);
  assert.ok(due[0]!.items.every((i) => i.startsAt.getTime() >= zonedToUtc(`${day(1)}T00:00`, 'Asia/Jerusalem').getTime()));
  alerts.markDigestSent(noaTeacher, today);
  assert.deepEqual(alerts.dueDigests(evening).due, []);
  // выключил сводку — не приходит и завтра
  teachersSvc.updateTeacherProfile(noaTeacher, { ...teachersSvc.getTeacherEdit(noaTeacher, actor(200)), dailyDigest: false }, actor(200));
  db.update(schema.teachers).set({ digestSentOn: null }).run();
  assert.deepEqual(alerts.dueDigests(evening).due, []);
});

test('moving a class to another place notifies the booked, a plain save does not', async () => {
  const beach = db.insert(schema.locations).values({ name: 'Test Beach', outdoor: true }).returning().get();
  const hall = db.insert(schema.locations).values({ name: 'Test Hall' }).returning().get();
  const at = `${day(5)}T07:00`;
  const cls = classesSvc.createClass(input({ startsAtLocal: at, locationId: beach.id }), actor(200));
  bookClass(500, cls.id);

  const same = classesSvc.updateClass(cls.id, input({ startsAtLocal: at, locationId: beach.id }), actor(200));
  assert.deepEqual(same.movedUserIds, []);

  const moved = classesSvc.updateClass(cls.id, input({ startsAtLocal: at, locationId: hall.id }), actor(200));
  assert.deepEqual(moved.movedUserIds, [500]);
  assert.equal(moved.dto.place?.outdoor, false);
  assert.equal(moved.dto.weather, null);

  // и время, и место — одно сообщение «новое время» (в нём уже новое место)
  const both = classesSvc.updateClass(cls.id, input({ startsAtLocal: `${day(5)}T08:00`, locationId: beach.id }), actor(200));
  assert.deepEqual(both.movedUserIds, []);
  assert.deepEqual(both.rescheduledUserIds, [500]);
});
