import type { AttendeeDto, ClassLevel, ClassDto, DeleteClassResult, StyleDto, TeacherDto } from '@yoga/shared';
import { and, asc, count, eq, gte, lt, type SQL } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, styles, teachers, users } from '../db/schema.js';
import { AppError, notFound, validation } from '../lib/errors.js';
import { addDays, zonedToUtc } from '../lib/time.js';
import { selectClassRows, toClassDto, toStyleDto, toTeacherDto } from './mappers.js';

export interface ClassFields {
  styleId: number;
  teacherId: number;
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

function assertRefs(styleId: number, teacherId: number) {
  if (!db.select({ id: styles.id }).from(styles).where(eq(styles.id, styleId)).get()) {
    throw validation('Style not found');
  }
  if (!db.select({ id: teachers.id }).from(teachers).where(eq(teachers.id, teacherId)).get()) {
    throw validation('Teacher not found');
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

export function createClass(input: ClassFields, adminId: number): ClassDto {
  assertRefs(input.styleId, input.teacherId);
  const startsAt = zonedToUtc(input.startsAtLocal, config.STUDIO_TZ);
  if (startsAt.getTime() <= Date.now()) throw validation('The class time must be in the future');

  const { startsAtLocal: _ignored, ...rest } = input;
  const created = db
    .insert(classes)
    .values({ ...rest, startsAt, createdBy: adminId })
    .returning({ id: classes.id })
    .get();
  return getClassDto(created.id, adminId);
}

export interface UpdateResult {
  dto: ClassDto;
  /** Пользователи, которых надо уведомить о переносе (пусто, если время не менялось). */
  rescheduledUserIds: number[];
}

export function updateClass(classId: number, input: ClassFields, adminId: number): UpdateResult {
  assertRefs(input.styleId, input.teacherId);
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
    tx.update(classes).set({ ...rest, startsAt }).where(eq(classes.id, classId)).run();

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

  return { dto: getClassDto(classId, adminId), rescheduledUserIds };
}

/**
 * Удалить занятие. Если на него кто-то записан — не удаляем, а отменяем
 * (записи остаются, у людей в «Моих записях» видно «Отменено»), и возвращаем, кого уведомить.
 */
export function deleteOrCancelClass(
  classId: number,
  reason: string | null,
): DeleteClassResult & { notifyUserIds: number[] } {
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
    return { deleted: false, notified: userIds.length, notifyUserIds: userIds };
  });
}

export function listAttendees(classId: number): AttendeeDto[] {
  if (!db.select({ id: classes.id }).from(classes).where(eq(classes.id, classId)).get()) {
    throw notFound('Class not found');
  }
  return db
    .select({
      bookingId: bookings.id,
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      bookedAt: bookings.createdAt,
    })
    .from(bookings)
    .innerJoin(users, eq(bookings.userId, users.id))
    .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
    .orderBy(asc(bookings.createdAt))
    .all()
    .map((r) => ({ ...r, bookedAt: r.bookedAt.toISOString() }));
}
