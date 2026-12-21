import type { Attendance, AttendeeDto, ClassKind, ClassLevel, ClassDto, Lang, DeleteClassResult, StyleDto, TeacherDto } from '@yoga/shared';
import { feedbackForClass } from './feedback.js';
import { and, asc, count, eq, gte, isNull, lt, ne, sql, type SQL } from 'drizzle-orm';
import { removeUpload } from '../lib/uploads.js';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, locations, styles, teachers, users, type YogaClass } from '../db/schema.js';
import { AppError, notFound, validation } from '../lib/errors.js';
import { randomUUID } from 'node:crypto';
import { paymentsFor, syncClassPayments } from './memberships.js';
import { addDays, weekday, zonedToUtc } from '../lib/time.js';
import type { Actor } from '../middleware/auth.js';
import { selectClassRows, toClassDto, toStyleDto, toTeacherDto } from './mappers.js';
import { expireWaitlist } from './waitlist.js';
import { classCounts } from './teacherAlerts.js';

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
  price: number | null;
  languages: Lang[];
  kind: ClassKind;
  deposit: number | null;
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

/** Мероприятия (воркшопы, ретриты, особые практики) — ближайшие 4 месяца, включая идущие сейчас. */
export function listEvents(userId: number, now = Date.now()): ClassDto[] {
  return selectClassRows(userId)
    .where(
      and(
        ne(classes.kind, 'class'),
        eq(classes.status, 'scheduled'),
        gte(classes.startsAt, new Date(now - 7 * 86_400_000)),
        lt(classes.startsAt, new Date(now + 120 * 86_400_000)),
      ),
    )
    .orderBy(asc(classes.startsAt))
    .all()
    .map(toClassDto)
    .filter((c) => new Date(c.startsAt).getTime() + c.durationMin * 60_000 > now);
}

/** Обложка мероприятия: имя файла в uploads (null — убрать). Возвращает старый файл. */
export function setClassCover(classId: number, file: string | null, actor: Actor): { dto: ClassDto; oldFile: string | null } {
  const cls = assertCanManage(classId, actor);
  db.update(classes).set({ coverUrl: file }).where(eq(classes.id, classId)).run();
  return { dto: getClassDto(classId, actor.id), oldFile: cls.coverUrl };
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
  const list = scope === 'all' && actor.role === 'admin' ? rows : rows.filter((c) => c.isOwn);
  // Сколько записавшихся ещё не заплатили напрямую преподавателю — бейдж в списке Студии
  return list.map((c) => ({ ...c, unpaidCount: c.price === 0 ? 0 : classCounts(c.id).unpaid }));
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

/* ---------------- повторяющиеся занятия ---------------- */

/** Повторять по дням недели (0 = вс … 6 = сб) до даты включительно (время студии). */
export interface RepeatRule {
  weekdays: number[];
  until: string;
}

/** Серия — не дальше ~4 месяцев и не больше 60 занятий за раз. */
export const SERIES_MAX_DAYS = 120;
export const SERIES_MAX_CLASSES = 60;

/**
 * Даты серии: первое занятие (его выбрали в форме) + все дни из weekdays до until.
 * Время одно и то же по часам студии — переход на летнее время не сдвигает занятие.
 */
export function seriesDates(firstLocal: string, rule: RepeatRule): string[] {
  const date = firstLocal.slice(0, 10);
  const time = firstLocal.slice(11);
  if (rule.until < date) throw validation('"Repeat until" must be after the first class');
  if (rule.until > addDays(date, SERIES_MAX_DAYS)) throw validation('A series can run for up to 4 months at a time');
  const days = new Set(rule.weekdays);
  const out: string[] = [];
  for (let d = date; d <= rule.until; d = addDays(d, 1)) {
    if (d === date || days.has(weekday(d))) out.push(`${d}T${time}`);
  }
  if (out.length > SERIES_MAX_CLASSES) throw validation(`That's ${out.length} classes — up to ${SERIES_MAX_CLASSES} per series`);
  return out;
}

/** Создать серию одной транзакцией. Возвращает первое занятие и сколько создано. */
export function createClassSeries(input: ClassFields, rule: RepeatRule, actor: Actor): { first: ClassDto; count: number } {
  const teacherId = resolveTeacherId(input, actor);
  assertRefs(input.styleId, teacherId, input.locationId);
  const dates = seriesDates(input.startsAtLocal, rule);
  const now = Date.now();
  const startsAts = dates.map((d) => zonedToUtc(d, config.STUDIO_TZ));
  if (startsAts[0]!.getTime() <= now) throw validation('The class time must be in the future');

  const seriesId = randomUUID();
  const { startsAtLocal: _ignored, ...rest } = input;
  const ids = db.transaction((tx) =>
    startsAts.map(
      (startsAt) =>
        tx
          .insert(classes)
          .values({ ...rest, teacherId, startsAt, seriesId, createdBy: actor.id })
          .returning({ id: classes.id })
          .get().id,
    ),
  );
  return { first: getClassDto(ids[0]!, actor.id), count: ids.length };
}

/**
 * Отменить занятие и все следующие в его серии (которыми актёр может управлять).
 * Каждое — как обычный Cancel Class: без записей удаляется, с записями отменяется.
 */
export function cancelSeriesFrom(
  classId: number,
  reason: string | null,
  actor: Actor,
): { deleted: number; cancelled: number; notify: { classId: number; userIds: number[] }[] } {
  const cls = assertCanManage(classId, actor);
  const rows = cls.seriesId
    ? db
        .select({ id: classes.id, createdBy: classes.createdBy, teacherId: classes.teacherId })
        .from(classes)
        .where(and(eq(classes.seriesId, cls.seriesId), gte(classes.startsAt, cls.startsAt), eq(classes.status, 'scheduled')))
        .orderBy(asc(classes.startsAt))
        .all()
    : [cls];
  const out = { deleted: 0, cancelled: 0, notify: [] as { classId: number; userIds: number[] }[] };
  for (const row of rows) {
    if (!canManageClass(row, actor)) continue;
    const id = row.id;
    const r = deleteOrCancelClass(id, reason, actor);
    if (r.deleted) out.deleted++;
    else out.cancelled++;
    if (r.notifyUserIds.length) out.notify.push({ classId: id, userIds: r.notifyUserIds });
  }
  return out;
}

export interface UpdateResult {
  dto: ClassDto;
  /** Пользователи, которых надо уведомить о переносе (пусто, если время не менялось). */
  rescheduledUserIds: number[];
  /** Место сменилось, а время нет (например, перенос со пляжа в студию) — кого уведомить */
  movedUserIds: number[];
  /** Преподаватель сменился (замена) — новый teacherId, иначе null */
  substituteTeacherId: number | null;
}

export function updateClass(classId: number, input: ClassFields, actor: Actor): UpdateResult {
  const existing = assertCanManage(classId, actor);
  const teacherId = resolveTeacherId(input, actor, existing);
  assertRefs(input.styleId, teacherId, input.locationId, existing.locationId);
  const startsAt = zonedToUtc(input.startsAtLocal, config.STUDIO_TZ);

  let substituteTeacherId: number | null = null;
  let movedUserIds: number[] = [];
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
    if (current.teacherId !== teacherId) substituteTeacherId = teacherId;
    if (current.price !== input.price || current.kind !== input.kind) syncClassPayments(tx, classId, input.price, startsAt, input.kind);

    const activeUserIds = () =>
      tx
        .select({ userId: bookings.userId })
        .from(bookings)
        .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
        .all()
        .map((r) => r.userId);
    // Сменилось место: другая локация из справочника; свободный текст сравниваем, только если справочника нет ни там, ни там
    // (форма при сохранении обнуляет устаревший текст — это не переезд).
    const placeChanged =
      (current.locationId ?? null) !== (input.locationId ?? null) ||
      (!current.locationId && !input.locationId && (current.location ?? null) !== (input.location ?? null));
    if (!timeChanged) {
      if (placeChanged && current.startsAt.getTime() > Date.now()) movedUserIds = activeUserIds();
      return [];
    }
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

  return { dto: getClassDto(classId, actor.id), rescheduledUserIds, movedUserIds, substituteTeacherId };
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
      if (current.coverUrl) void removeUpload(current.coverUrl);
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
  const cls = assertCanManage(classId, actor);
  const since = now - HISTORY_MS;
  const rows = db
    .select({
      bookingId: bookings.id,
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      bookedAt: bookings.createdAt,
      attendance: bookings.attendance,
      fromWaitlist: bookings.fromWaitlist,
      confirmedAt: bookings.confirmedAt,
      membershipId: bookings.membershipId,
      paidAt: bookings.paidAt,
      // История ученика за 90 дней по всем занятиям студии
      noShows90: sql<number>`(select count(*) from bookings h join classes hc on hc.id = h.class_id where h.user_id = ${users.id} and h.attendance = 'no_show' and hc.starts_at >= ${since})`.mapWith(Number),
      lateCancels90: sql<number>`(select count(*) from bookings h where h.user_id = ${users.id} and h.late_cancel = 1 and h.cancelled_at >= ${since})`.mapWith(Number),
    })
    .from(bookings)
    .innerJoin(users, eq(bookings.userId, users.id))
    .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
    .orderBy(asc(bookings.createdAt))
    .all();
  const payments = paymentsFor(rows, now, cls.price === 0);
  const feedback = feedbackForClass(classId);
  return rows.map(({ confirmedAt, membershipId: _m, ...r }) => ({
    ...r,
    confirmed: confirmedAt !== null,
    bookedAt: r.bookedAt.toISOString(),
    paidAt: r.paidAt ? r.paidAt.toISOString() : null,
    payment: payments.get(r.bookingId) ?? { kind: 'studio' as const },
    feedback: feedback.get(r.bookingId) ?? null,
  }));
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

/**
 * Оплата напрямую преподавателю: отметить «получено» / снять отметку.
 * notifyUserId — ученик, которому только что поставили отметку (для сообщения).
 */
export function markPaid(
  classId: number,
  bookingId: number,
  paid: boolean,
  actor: Actor,
  now = Date.now(),
): { attendees: AttendeeDto[]; notifyUserId: number | null } {
  const cls = assertCanManage(classId, actor);
  if (cls.price === 0) throw validation('This class is free');
  const b = db
    .select({ userId: bookings.userId, paidAt: bookings.paidAt })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.classId, classId), eq(bookings.status, 'active')))
    .get();
  if (!b) throw notFound('Booking not found');
  db.update(bookings)
    .set(paid ? { paidAt: b.paidAt ?? new Date(now), paidMarkedBy: actor.id } : { paidAt: null, paidMarkedBy: null })
    .where(eq(bookings.id, bookingId))
    .run();
  return { attendees: listAttendees(classId, actor, now), notifyUserId: paid && !b.paidAt ? b.userId : null };
}

/** Кому писать от имени преподавателя: активные записи занятия, которое не отменено и закончилось не больше суток назад. */
export function attendeeRecipients(
  classId: number,
  actor: Actor,
  now = Date.now(),
): { cls: YogaClass; userIds: number[]; skipped: number; sender: string } {
  const cls = assertCanManage(classId, actor);
  if (cls.status === 'cancelled') throw new AppError(409, 'CLASS_CANCELLED', 'This class has been cancelled');
  if (cls.startsAt.getTime() + cls.durationMin * 60_000 + 86_400_000 < now) throw validation('This class is over');
  const rows = db
    .select({ id: users.id, canMessage: users.canMessage })
    .from(bookings)
    .innerJoin(users, eq(bookings.userId, users.id))
    .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
    .all();
  const ok = rows.filter((r) => r.canMessage).map((r) => r.id);
  // Подпись: карточка преподавателя отправителя, иначе его имя в Telegram
  const t = actor.teacherId ? db.select({ name: teachers.name }).from(teachers).where(eq(teachers.id, actor.teacherId)).get() : undefined;
  const u = db.select({ firstName: users.firstName }).from(users).where(eq(users.id, actor.id)).get();
  return { cls, userIds: ok, skipped: rows.length - ok.length, sender: t?.name ?? u?.firstName ?? config.STUDIO_NAME };
}

/** Файл обложки занятия, которым управляет actor, — для дублирования мероприятия. */
export function coverFileOf(classId: number, actor: Actor): string | null {
  const cls = db.select().from(classes).where(eq(classes.id, classId)).get();
  if (!cls || !canManageClass(cls, actor)) return null;
  return cls.coverUrl;
}
