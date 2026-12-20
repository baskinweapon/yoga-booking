import type { MyBookingDto } from '@yoga/shared';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { bookings, classes, locations, styles, teachers, type Booking } from '../db/schema.js';
import { AppError, notFound } from '../lib/errors.js';
import { config } from '../config.js';
import { bookedCountSql, isOwnSql, toClassDto, waitlistCountSql } from './mappers.js';
import { pickMembership } from './memberships.js';
import { resolveWaitlistOnBooking } from './waitlist.js';

/**
 * Запись на занятие. better-sqlite3 выполняет транзакцию синхронно и целиком,
 * а процесс один — поэтому «проверить места → вставить» атомарно, overbooking невозможен.
 * Частичный уникальный индекс дополнительно страхует от двойной записи.
 */
export function bookClass(userId: number, classId: number, now = Date.now()): Booking {
  return db.transaction(
    (tx) => {
      const cls = tx.select().from(classes).where(eq(classes.id, classId)).get();
      if (!cls) throw notFound('Class not found');
      if (cls.status === 'cancelled') throw new AppError(409, 'CLASS_CANCELLED', 'This class has been cancelled');
      if (cls.startsAt.getTime() <= now) throw new AppError(409, 'CLASS_STARTED', 'This class has already started');

      const existing = tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.userId, userId), eq(bookings.classId, classId), eq(bookings.status, 'active')))
        .get();
      if (existing) throw new AppError(409, 'ALREADY_BOOKED', "You're already booked for this class");

      const booked =
        tx
          .select({ n: count() })
          .from(bookings)
          .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
          .get()?.n ?? 0;
      if (booked >= cls.capacity) throw new AppError(409, 'CLASS_FULL', 'Sorry, this class is fully booked');

      resolveWaitlistOnBooking(tx, userId, classId, now);
      const membershipId = pickMembership(tx, userId, cls.startsAt, cls.price, cls.kind);
      return tx.insert(bookings).values({ userId, classId, membershipId }).returning().get();
    },
    { behavior: 'immediate' },
  );
}

export function cancelBooking(
  userId: number,
  classId: number,
  deadlineMin: number,
  now = Date.now(),
): Booking {
  return db.transaction(
    (tx) => {
      const cls = tx.select().from(classes).where(eq(classes.id, classId)).get();
      if (!cls) throw notFound('Class not found');

      const booking = tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.userId, userId), eq(bookings.classId, classId), eq(bookings.status, 'active')))
        .get();
      if (!booking) throw new AppError(409, 'NOT_BOOKED', "You're not booked for this class");

      // Для отменённого студией занятия ограничений нет — можно убрать его из своих записей.
      let late = false;
      if (cls.status === 'scheduled') {
        const msLeft = cls.startsAt.getTime() - now;
        if (msLeft <= 0) throw new AppError(409, 'CLASS_STARTED', 'This class has already started');
        if (msLeft < deadlineMin * 60_000) {
          throw new AppError(
            409,
            'CANCEL_DEADLINE_PASSED',
            `Bookings can be cancelled up to ${deadlineMin} minutes before class`,
          );
        }
        // Поздняя отмена разрешена, но отмечается — место ещё может занять кто-то из очереди.
        late = config.LATE_CANCEL_MINUTES > 0 && msLeft < config.LATE_CANCEL_MINUTES * 60_000;
      }

      return tx
        .update(bookings)
        .set({ status: 'cancelled', cancelledAt: new Date(now), cancelledBy: 'user', lateCancel: late })
        .where(eq(bookings.id, booking.id))
        .returning()
        .get()!;
    },
    { behavior: 'immediate' },
  );
}

/** Предстоящие (и идущие сейчас) активные записи пользователя. */
export function listMyBookings(userId: number, now = Date.now()): MyBookingDto[] {
  return db
    .select({
      bookingId: bookings.id,
      createdAt: bookings.createdAt,
      c: classes,
      s: styles,
      t: teachers,
      l: locations,
      bookedCount: bookedCountSql,
      own: isOwnSql(userId),
      wl: waitlistCountSql,
      membershipId: bookings.membershipId,
      paidAt: bookings.paidAt,
    })
    .from(bookings)
    .innerJoin(classes, eq(bookings.classId, classes.id))
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .leftJoin(locations, eq(classes.locationId, locations.id))
    .where(
      and(
        eq(bookings.userId, userId),
        eq(bookings.status, 'active'),
        sql`${classes.startsAt} + ${classes.durationMin} * 60000 > ${now}`,
      ),
    )
    .orderBy(asc(classes.startsAt))
    .all()
    .map((r) => ({
      id: r.bookingId,
      createdAt: r.createdAt.toISOString(),
      class: toClassDto({ c: r.c, s: r.s, t: r.t, l: r.l, bookedCount: r.bookedCount, mine: 1, own: r.own, wl: r.wl, pos: 0, paid: r.membershipId !== null ? 1 : 0, paidMark: r.paidAt ? 1 : 0 }),
    }));
}

/** Посещённые практики: активная запись на занятие, которое не отменено и уже закончилось. */
export function practiceStats(userId: number, now = Date.now()): { attended: number; attendedLast30: number } {
  const row = db
    .select({
      attended: sql<number>`count(*)`.mapWith(Number),
      last30: sql<number>`sum(case when ${classes.startsAt} >= ${now - 30 * 86_400_000} then 1 else 0 end)`.mapWith(Number),
    })
    .from(bookings)
    .innerJoin(classes, eq(bookings.classId, classes.id))
    .where(
      and(
        eq(bookings.userId, userId),
        eq(bookings.status, 'active'),
        eq(classes.status, 'scheduled'),
        // «Не пришёл» не считается практикой; неотмеченные — считаются (учитель отмечает не всегда).
        sql`coalesce(${bookings.attendance}, 'attended') = 'attended'`,
        sql`${classes.startsAt} + ${classes.durationMin} * 60000 <= ${now}`,
      ),
    )
    .get();
  return { attended: row?.attended ?? 0, attendedLast30: row?.last30 ?? 0 };
}
