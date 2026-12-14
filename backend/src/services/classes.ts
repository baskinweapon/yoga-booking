import type { Attendance, AttendeeDto, ClassLevel, ClassDto, DeleteClassResult, StyleDto, TeacherDto } from '@yoga/shared';
import { and, asc, count, eq, gte, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, locations, styles, teachers, users, type YogaClass } from '../db/schema.js';
import { AppError, notFound, validation } from '../lib/errors.js';
import { addDays, zonedToUtc } from '../lib/time.js';
import type { Actor } from '../middleware/auth.js';
import { selectClassRows, toClassDto, toStyleDto, toTeacherDto } from './mappers.js';
import { expireWaitlist } from './waitlist.js';

export interface ClassFields {
  styleId: number;
  /** null — учителю подставляется его карточка */
  teacherId: number | null;
  locationId: number | null;
  title: string | null;
  description: string | null;
  startsAtLocal: string;
  durationMin: number;
  capacity: number;
  location: string | null;
  level: ClassLevel | null;
  matsProvided: boolean;
}

export function listStyles(): StyleDto[] {
  return db
    .select()
    .from(styles)
    .where(eq(styles.isActive, true))
    .orderBy(asc(styles.sortOrder), asc(styles.name))
    .all()
    .map(toStyleDto);
}

export function listTeachers(): TeacherDto[] {
  return db.select().from(teachers).where(eq(teachers.isActive, true)).orderBy(asc(teachers.name)).all().map(toTeacherDto);
}

export function listClasses(opts: {
  userId: number;
  fromDate: string;
  days: number;
  styleId?: number | undefined;
  teacherId?: number | undefined;
}): ClassDto[] {
  const from = zonedToUtc(`${opts.fromDate}T00:00`, config.STUDIO_TZ);
  const to = zonedToUtc(`${addDays(opts.fromDate, opts.days)}T00:00`, config.STUDIO_TZ);

  const where: SQL[] = [gte(classes.startsAt, from), lt(classes.startsAt, to)];
  if (opts.styleId) where.push(eq(classes.styleId, opts.styleId));
  if (opts.teacherId) where.push(eq(classes.teacherId, opts.teacherId));

  return selectClassRows(opts.userId)
    .where(and(...where))
    .orderBy(asc(classes.startsAt))
    .all()
    .map(toClassDto);
}

export function getClassDto(classId: number, userId: number): ClassDto {
  const row = selectClassRows(userId).where(eq(classes.id, classId)).get();
  if (!row) throw notFound('Class not found');
  return toClassDto(row);
}

/**
 * Teacher Studio: предстоящие (и идущие сейчас) занятия.
 * scope=mine — свои (создал или ведёт), scope=all — все (только admin).
 */
export function listStudioClasses(actor: Actor, scope: 'mine' | 'all', days = 60): ClassDto[] {
  const now = Date.now();
  const where: SQL[] = [
    gte(classes.startsAt, new Date(now - 6 * 3_600_000)),
    lt(classes.startsAt, new Date(now + days * 86_400_000)),
  ];
  const rows = selectClassRows(actor.id)
    .where(and(...where))
    .orderBy(asc(classes.startsAt))
    .all()
    .map(toClassDto)
    // занятие ещё идёт — оставляем; закончилось — убираем
    .filter((c) => new Date(c.startsAt).getTime() + c.durationMin * 60_000 > now);
  return scope === 'all' && actor.role === 'admin' ? rows : rows.filter((c) => c.isOwn);
}

/** Учитель управляет только своими занятиями (создал или ведёт), admin — любыми. */
export function canManageClass(cls: Pick<YogaClass, 'createdBy' | 'teacherId'>, actor: Actor): boolean {
  return actor.role === 'admin' || cls.createdBy === actor.id || (actor.teacherId !== null && cls.teacherId === actor.teacherId);
}

export function assertCanManage(classId: number, actor: Actor): YogaClass {
  const cls = db.select().from(classes).where(eq(classes.id, classId)).get();
  if (!cls) throw notFound('Class not found');
  if (!canManageClass(cls, actor)) {
    throw new AppError(403, 'FORBIDDEN', 'You can only manage your own classes.');
  }
  return cls;
}

/** Какой преподаватель ведёт занятие: учитель — всегда он сам, admin — выбранный (или свой). */
function resolveTeacherId(input: ClassFields, actor: Actor, current?: YogaClass): number {
  if (actor.role !== 'admin') {
    if (actor.teacherId === null) throw validation('Your teacher profile is not set up yet — ask the studio admin');
    // Учитель не может «передать» занятие другому
    return current && current.teacherId !== actor.teacherId ? current.teacherId : actor.teacherId;
  }
  const id = input.teacherId ?? actor.teacherId;
  if (!id) throw validation('Please choose a teacher');
  return id;
}

function assertRefs(styleId: number, teacherId: number, locationId: number | null, currentLocationId?: number | null) {
  if (!db.select({ id: styles.id }).from(styles).where(eq(styles.id, styleId)).get()) {
    throw validation('Style not found');
  }
  if (!db.select({ id: teachers.id }).from(teachers).where(eq(teachers.id, teacherId)).get()) {
    throw validation('Teacher not found');
  }
  if (locationId !== null) {
    const loc = db.select().from(locations).where(eq(locations.id, locationId)).get();
    if (!loc) throw validation('Location not found');
    // архивное место можно оставить у существующего занятия, но не выбрать заново
    if (!loc.isActive && loc.id !== currentLocationId) throw validation('This location has been archived');
  }
}

function activeBookingCount(classId: number): number {
  return (
    db
      .select({ n: count() })
      .from(bookings)
      .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
      .get()?.n ?? 0
  );
}

export function createClass(input: ClassFields, actor: Actor): ClassDto {
  const teacherId = resolveTeacherId(input, actor);
  assertRefs(input.styleId, teacherId, input.locationId);
  const startsAt = zonedToUtc(input.startsAtLocal, config.STUDIO_TZ);
  if (startsAt.getTime() <= Date.now()) throw validation('The class time must be in the future');

  const { startsAtLocal: _ignored, ...rest } = input;
  const created = db
    .insert(classes)
    .values({ ...rest, teacherId, startsAt, createdBy: actor.id })
    .returning({ id: classes.id })
    .get();
  return getClassDto(created.id, actor.id);
}

export interface UpdateResult {
  dto: ClassDto;
  /** Пользователи, которых надо уведомить о переносе (пусто, если время не менялось). */
  rescheduledUserIds: number[];
}

export function updateClass(classId: number, input: ClassFields, actor: Actor): UpdateResult {
  const existing = assertCanManage(classId, actor);
  const teacherId = resolveTeacherId(input, actor, existing);
  assertRefs(input.styleId, teacherId, input.locationId, existing.locationId);
  const startsAt = zonedToUtc(input.startsAtLocal, config.STUDIO_TZ);

  const rescheduledUserIds = db.transaction((tx) => {
    const current = tx.select().from(classes).where(eq(classes.id, classId)).get();
    if (!current) throw notFound('Class not found');
    if (current.status === 'cancelled') throw new AppError(409, 'CLASS_CANCELLED', 'This class has been cancelled');

    const booked = activeBookingCount(classId);
    if (input.capacity < booked) {
      throw validation(`${booked} people are already booked — capacity can't be lower than that`);
    }

    const timeChanged = current.startsAt.getTime() !== startsAt.getTime();
    if (timeChanged && startsAt.getTime() <= Date.now()) throw validation('The class time must be in the future');

    const { startsAtLocal: _ignored, ...rest } = input;
    tx.update(classes).set({ ...rest, teacherId, startsAt }).where(eq(classes.id, classId)).run();

    if (!timeChanged) return [];
    // Новое время — напоминание нужно отправить заново.
    tx.update(bookings)
      .set({ reminderSentAt: null })
      .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
      .run();
    return tx
      .select({ userId: bookings.userId })
      .from(bookings)
      .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
      .all()
      .map((r) => r.userId);
  });

  return { dto: getClassDto(classId, actor.id), rescheduledUserIds };
}

/**
 * Удалить занятие. Если на него кто-то записан — не удаляем, а отменяем
 * (записи остаются, у людей в «Моих записях» видно «Отменено»), и возвращаем, кого уведомить.
 */
export function deleteOrCancelClass(
  classId: number,
  reason: string | null,
  actor: Actor,
): DeleteClassResult & { notifyUserIds: number[] } {
  assertCanManage(classId, actor);
  return db.transaction((tx) => {
    const current = tx.select().from(classes).where(eq(classes.id, classId)).get();
    if (!current) throw notFound('Class not found');

    const userIds = tx
      .select({ userId: bookings.userId })
      .from(bookings)
      .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
      .all()
      .map((r) => r.userId);

    if (userIds.length === 0) {
      tx.delete(classes).where(eq(classes.id, classId)).run();
      return { deleted: true, notified: 0, notifyUserIds: [] };
    }

    if (current.status === 'cancelled') {
      return { deleted: false, notified: 0, notifyUserIds: [] };
    }

    tx.update(classes)
      .set({ status: 'cancelled', cancelReason: reason })
      .where(eq(classes.id, classId))
      .run();
    expireWaitlist(tx, classId, Date.now());
    return { deleted: false, notified: userIds.length, notifyUserIds: userIds };
  });
}

const HISTORY_MS = 90 * 86_400_000;

export function listAttendees(classId: number, actor: Actor, now = Date.now()): AttendeeDto[] {
  assertCanManage(classId, actor);
  const since = now - HISTORY_MS;
  return db
    .select({
      bookingId: bookings.id,
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      bookedAt: bookings.createdAt,
      attendance: bookings.attendance,
      fromWaitlist: bookings.fromWaitlist,
      // История ученика за 90 дней по всем занятиям студии
      noShows90: sql<number>`(select count(*) from bookings h join classes hc on hc.id = h.class_id where h.user_id = ${users.id} and h.attendance = 'no_show' and hc.starts_at >= ${since})`.mapWith(Number),
      lateCancels90: sql<number>`(select count(*) from bookings h where h.user_id = ${users.id} and h.late_cancel = 1 and h.cancelled_at >= ${since})`.mapWith(Number),
    })
    .from(bookings)
    .innerJoin(users, eq(bookings.userId, users.id))
    .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
    .orderBy(asc(bookings.createdAt))
    .all()
    .map((r) => ({ ...r, bookedAt: r.bookedAt.toISOString() }));
}

/** Отмечать можно с ATTENDANCE_OPENS_MIN до начала и до 14 дней после. */
export const ATTENDANCE_OPENS_MIN = 30;
const ATTENDANCE_CLOSES_MS = 14 * 86_400_000;

function assertAttendanceWindow(cls: YogaClass, now: number): void {
  if (cls.status === 'cancelled') throw new AppError(409, 'CLASS_CANCELLED', 'This class has been cancelled');
  const start = cls.startsAt.getTime();
  if (now < start - ATTENDANCE_OPENS_MIN * 60_000) {
    throw validation(`Attendance opens ${ATTENDANCE_OPENS_MIN} minutes before class`);
  }
  if (now > start + cls.durationMin * 60_000 + ATTENDANCE_CLOSES_MS) {
    throw validation('Attendance for this class is closed');
  }
}

/** Отметить одного ученика (null — снять отметку). */
export function markAttendance(
  classId: number,
  bookingId: number,
  value: Attendance | null,
  actor: Actor,
  now = Date.now(),
): AttendeeDto[] {
  const cls = assertCanManage(classId, actor);
  assertAttendanceWindow(cls, now);
  const res = db
    .update(bookings)
    .set({
      attendance: value,
      attendanceMarkedAt: value ? new Date(now) : null,
      attendanceMarkedBy: value ? actor.id : null,
    })
    .where(and(eq(bookings.id, bookingId), eq(bookings.classId, classId), eq(bookings.status, 'active')))
    .run();
  if (res.changes === 0) throw notFound('Booking not found');
  return listAttendees(classId, actor, now);
}

/** «Все пришли»: отметить всех неотмеченных как пришедших. */
export function markAllAttended(classId: number, actor: Actor, now = Date.now()): AttendeeDto[] {
  const cls = assertCanManage(classId, actor);
  assertAttendanceWindow(cls, now);
  db.update(bookings)
    .set({ attendance: 'attended', attendanceMarkedAt: new Date(now), attendanceMarkedBy: actor.id })
    .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active'), isNull(bookings.attendance)))
    .run();
  return listAttendees(classId, actor, now);
}
