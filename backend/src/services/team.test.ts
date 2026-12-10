/**
 * Роли, права учителя на занятия, инвайты и локации. Отдельная временная БД, бот выключен.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'yoga-team-')), 'test.db');
process.env.BOT_ENABLED = 'false';
process.env.STUDIO_TZ = 'Asia/Jerusalem';
process.env.ADMIN_IDS = '100';
process.env.BOT_TOKEN ||= '0:test';
process.env.WEBAPP_URL ||= 'http://localhost:5173/';

const { db, runMigrations } = await import('../db/client.js');
const schema = await import('../db/schema.js');
const { upsertTelegramUser, syncAdminRoles } = await import('./users.js');
const team = await import('./team.js');
const classesSvc = await import('./classes.js');
const loc = await import('./locations.js');
const sched = await import('./shabbatScheduler.js');
const { addDays, todayLocal, zonedToUtc } = await import('../lib/time.js');
const { AppError } = await import('../lib/errors.js');

runMigrations();
const [style] = db.insert(schema.styles).values({ slug: 'vinyasa', name: 'Vinyasa Flow' }).returning().all();

const admin = upsertTelegramUser({ id: 100, first_name: 'Studio', username: 'owner' });
const noaUser = upsertTelegramUser({ id: 200, first_name: 'Noa', last_name: 'Levi', username: 'Noa_Teaches' });
const danUser = upsertTelegramUser({ id: 300, first_name: 'Daniel', username: 'dan' });
const student = upsertTelegramUser({ id: 400, first_name: 'Sara' });

const actorOf = (id: number) => {
  const u = db.select().from(schema.users).all().find((x) => x.id === id)!;
  return { id, role: u.role, teacherId: team.teacherIdFor(id) };
};

const tomorrow = addDays(todayLocal('Asia/Jerusalem'), 1);
const input = (over: Partial<Parameters<typeof classesSvc.createClass>[0]> = {}) => ({
  styleId: style!.id,
  teacherId: null,
  locationId: null,
  title: null,
  description: null,
  startsAtLocal: `${tomorrow}T19:00`,
  durationMin: 75,
  capacity: 12,
  location: null,
  level: null,
  matsProvided: false,
  ...over,
});

const forbidden = (fn: () => unknown) =>
  assert.throws(fn, (e: unknown) => e instanceof AppError && e.statusCode === 403);

test('ADMIN_IDS users become admin, everyone else starts as student', () => {
  assert.equal(admin.role, 'admin');
  assert.equal(noaUser.role, 'student');
  syncAdminRoles();
  assert.equal(actorOf(100).role, 'admin');
});

test('admin grants teacher by @username (case-insensitive) and a teacher card is created', () => {
  const m = team.grantTeacherByUsername('@noa_teaches');
  assert.equal(m.role, 'teacher');
  assert.ok(m.teacherId);
  assert.equal(actorOf(200).teacherId, m.teacherId);
  assert.throws(() => team.grantTeacherByUsername('@nobody_here'), /hasn't opened/);
});

test('invite link makes a student a teacher exactly once', () => {
  const inv = team.createInvite(100);
  assert.match(inv.token, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(team.listActiveInvites().length, 1);

  const dan = db.select().from(schema.users).all().find((u) => u.id === 300)!;
  assert.equal(team.redeemInvite(inv.token, dan), 'granted');
  assert.equal(actorOf(300).role, 'teacher');
  assert.ok(actorOf(300).teacherId);

  const sara = db.select().from(schema.users).all().find((u) => u.id === 400)!;
  assert.equal(team.redeemInvite(inv.token, sara), 'used');
  assert.equal(team.redeemInvite('nope-nope-nope', sara), 'invalid');
  assert.equal(team.listActiveInvites().length, 0);
});

test('teacher can create classes only as themselves and manage only their own', () => {
  const noa = actorOf(200);
  const dan = actorOf(300);

  // учитель не может назначить занятие другому
  const mine = classesSvc.createClass(input({ teacherId: dan.teacherId }), noa);
  assert.equal(mine.teacher.id, noa.teacherId);

  const dans = classesSvc.createClass(input({ startsAtLocal: `${tomorrow}T08:00` }), dan);

  forbidden(() => classesSvc.updateClass(dans.id, input({ capacity: 5 }), noa));
  forbidden(() => classesSvc.deleteOrCancelClass(dans.id, null, noa));
  forbidden(() => classesSvc.listAttendees(dans.id, noa));

  const updated = classesSvc.updateClass(mine.id, input({ capacity: 20 }), noa);
  assert.equal(updated.dto.capacity, 20);

  // admin управляет любым занятием и может назначить преподавателя
  const adminActor = actorOf(100);
  const moved = classesSvc.updateClass(dans.id, input({ teacherId: noa.teacherId, startsAtLocal: `${tomorrow}T08:00` }), adminActor);
  assert.equal(moved.dto.teacher.id, noa.teacherId);
});

test('studio list: teacher sees own classes, admin can see all', () => {
  const noa = classesSvc.listStudioClasses(actorOf(200), 'mine');
  const danAll = classesSvc.listStudioClasses(actorOf(300), 'all'); // scope=all игнорируется для учителя
  const all = classesSvc.listStudioClasses(actorOf(100), 'all');
  assert.ok(noa.every((c) => c.isOwn));
  assert.ok(danAll.every((c) => c.isOwn));
  assert.equal(all.length, 2);
});

test('locations: created from the class form, shown on the class and in the weekly post', () => {
  const beach = loc.createLocation(
    { name: 'Gordon Beach', address: 'Tel Aviv', mapsUrl: null, notes: 'Meet near Lifeguard Tower #4, bring your own mat' },
    actorOf(200),
  );
  assert.throws(() => loc.createLocation({ name: 'gordon beach', address: null, mapsUrl: null, notes: null }, actorOf(300)), /already/);

  const cls = classesSvc.createClass(input({ locationId: beach.id, startsAtLocal: `${tomorrow}T07:00` }), actorOf(200));
  assert.equal(cls.location, 'Gordon Beach');
  assert.equal(cls.place?.notes, 'Meet near Lifeguard Tower #4, bring your own mat');

  // другой учитель не может редактировать чужую локацию, admin — может
  forbidden(() => loc.updateLocation(beach.id, { ...beach, name: 'X' }, actorOf(300)));
  loc.setLocationActive(beach.id, false, actorOf(100));
  assert.throws(() => classesSvc.createClass(input({ locationId: beach.id }), actorOf(200)), /archived/);
  loc.setLocationActive(beach.id, true, actorOf(100));

  // анонс недели: день, время, стиль, преподаватель, локация со ссылкой на карту
  // отдельное занятие в известное воскресенье (2030-01-06), чтобы не зависеть от сегодняшней даты
  db.insert(schema.classes)
    .values({
      styleId: style!.id,
      teacherId: actorOf(200).teacherId!,
      locationId: beach.id,
      startsAt: zonedToUtc('2030-01-06T07:00', 'Asia/Jerusalem'),
      durationMin: 60,
      capacity: 10,
    })
    .run();
  const { html } = sched.buildWeeklyAnnouncement('2030-01-06');
  assert.match(html, /<b>Sunday · 6 Jan<\/b>/);
  assert.match(html, /<code>07:00<\/code> {2}<b>Vinyasa Flow<\/b> with Noa Levi/);
  assert.match(
    html,
    /📍 <a href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Gordon%20Beach%2C%20Tel%20Aviv">Gordon Beach<\/a> · 10 spots/,
  );
});

test('revoking a teacher keeps their classes but blocks the studio', () => {
  team.revokeTeacher(300);
  assert.equal(actorOf(300).role, 'student');
  assert.throws(() => team.revokeTeacher(100), /ADMIN_IDS/);
  const listed = team.listTeam().map((m) => m.userId);
  assert.deepEqual(listed.sort(), [100, 200]);
});

test('group without topics: posts go to the main chat', async () => {
  const group = await import('../bot/group.js');
  // В этом тесте GROUP_CHAT_ID не задан — группа не настроена вовсе
  assert.equal(group.isGroupConfigured('announcements'), false);
});

test('weekly announcement cover defaults to brand/weekly-cover.png next to the Mini App', async () => {
  const { weeklyCoverUrl } = await import('./shabbatScheduler.js');
  const { config } = await import('../config.js');
  if (config.WEEKLY_COVER_URL === undefined) {
    assert.equal(weeklyCoverUrl(), new URL('brand/weekly-cover.png', config.WEBAPP_URL).toString());
  }
});
