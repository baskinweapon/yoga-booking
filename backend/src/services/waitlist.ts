import type { WaitlistEntryDto } from '@yoga/shared';
import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, users, waitlist } from '../db/schema.js';
import { pickMembership } from './memberships.js';
import type { Actor } from '../middleware/auth.js';
import { AppError, notFound } from '../lib/errors.js';
import { assertCanManage } from './classes.js';

/**
 * Лист ожидания.
 *
 * Встать в очередь можно только на заполненное занятие. Когда место освобождается
 * (кто-то отменил запись, учитель увеличил вместимость), вызывается fillFromWaitlist:
 * - до начала больше WAITLIST_AUTO_BOOK_MINUTES → первые в очереди записываются автоматически;
 * - ближе к началу автоматически записывать нельзя (человек может не успеть увидеть) —
 *   всем в очереди уходит «место освободилось», записывается тот, кто успел.
 *
 * Всё синхронно (better-sqlite3, один процесс) — между отменой и заполнением никто не вклинится.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const activeCount = (tx: Tx, classId: number) =>
  tx
    .select({ n: count() })
    .from(bookings)
    .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
    .get()?.n ?? 0;

const waitingOrder = [asc(waitlist.createdAt), asc(waitlist.id)];

/** Место пользователя в очереди (1 — следующий) или 0. */
function positionOf(tx: Tx, userId: number, classId: number): number {
  const ids = tx
    .select({ userId: waitlist.userId })
    .from(waitlist)
    .where(and(eq(waitlist.classId, classId), eq(waitlist.status, 'waiting')))
    .orderBy(...waitingOrder)
    .all();
  return ids.findIndex((r) => r.userId === userId) + 1;
}

export function joinWaitlist(userId: number, classId: number, now = Date.now()): { position: number } {
  return db.transaction(
    (tx) => {
      const cls = tx.select().from(classes).where(eq(classes.id, classId)).get();
      if (!cls) throw notFound('Class not found');
      if (cls.status === 'cancelled') throw new AppError(409, 'CLASS_CANCELLED', 'This class has been cancelled');
      if (cls.startsAt.getTime() <= now) throw new AppError(409, 'CLASS_STARTED', 'This class has already started');

      const booked = tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.userId, userId), eq(bookings.classId, classId), eq(bookings.status, 'active')))
        .get();
      if (booked) throw new AppError(409, 'ALREADY_BOOKED', "You're already booked for this class");

      // Повторное нажатие — просто вернуть текущее место.
      const existing = positionOf(tx, userId, classId);
      if (existing > 0) return { position: existing };

      if (activeCount(tx, classId) < cls.capacity) {
        throw new AppError(409, 'SPOTS_AVAILABLE', 'Good news — there are free spots. Book directly!');
      }

      tx.insert(waitlist).values({ userId, classId, createdAt: new Date(now) }).run();
      return { position: positionOf(tx, userId, classId) };
    },
    { behavior: 'immediate' },
  );
}

export function leaveWaitlist(userId: number, classId: number, now = Date.now()): void {
  const res = db
    .update(waitlist)
    .set({ status: 'left', resolvedAt: new Date(now) })
    .where(and(eq(waitlist.userId, userId), eq(waitlist.classId, classId), eq(waitlist.status, 'waiting')))
    .run();
  if (res.changes === 0) throw new AppError(409, 'NOT_ON_WAITLIST', "You're not on the waitlist for this class");
}

/** Пользователь записался сам (например, после «место освободилось») — его место в очереди закрыто. */
export function resolveWaitlistOnBooking(tx: Tx, userId: number, classId: number, now: number): void {
  tx.update(waitlist)
    .set({ status: 'booked', resolvedAt: new Date(now) })
    .where(and(eq(waitlist.userId, userId), eq(waitlist.classId, classId), eq(waitlist.status, 'waiting')))
    .run();
}

/** Занятие отменено — очередь больше не нужна. */
export function expireWaitlist(tx: Tx, classId: number, now: number): void {
  tx.update(waitlist)
    .set({ status: 'expired', resolvedAt: new Date(now) })
    .where(and(eq(waitlist.classId, classId), eq(waitlist.status, 'waiting')))
    .run();
}

export interface FillResult {
  /** Записаны автоматически — им уходит «вы записаны». */
  booked: { userId: number; bookingId: number }[];
  /** Режим «кто первый»: им уходит «место освободилось». */
  spotOpenUserIds: number[];
}

/** Отдать свободные места очереди. Безопасно вызывать после любого изменения записей/вместимости. */
export function fillFromWaitlist(classId: number, now = Date.now()): FillResult {
  return db.transaction(
    (tx) => {
      const empty: FillResult = { booked: [], spotOpenUserIds: [] };
      const cls = tx.select().from(classes).where(eq(classes.id, classId)).get();
      if (!cls || cls.status !== 'scheduled' || cls.startsAt.getTime() <= now) return empty;

      const free = cls.capacity - activeCount(tx, classId);
      if (free <= 0) return empty;

      const autoBook = cls.startsAt.getTime() - now > config.WAITLIST_AUTO_BOOK_MINUTES * 60_000;
      if (!autoBook) {
        // Каждому — одно уведомление «место освободилось» на всё время ожидания.
        const toNotify = tx
          .select({ id: waitlist.id, userId: waitlist.userId })
          .from(waitlist)
          .where(and(eq(waitlist.classId, classId), eq(waitlist.status, 'waiting'), isNull(waitlist.notifiedAt)))
          .orderBy(...waitingOrder)
          .all();
        if (toNotify.length > 0) {
          tx.update(waitlist)
            .set({ notifiedAt: new Date(now) })
            .where(inArray(waitlist.id, toNotify.map((r) => r.id)))
            .run();
        }
        return { booked: [], spotOpenUserIds: toNotify.map((r) => r.userId) };
      }

      const next = tx
        .select()
        .from(waitlist)
        .where(and(eq(waitlist.classId, classId), eq(waitlist.status, 'waiting')))
        .orderBy(...waitingOrder)
        .limit(free)
        .all();

      const booked: FillResult['booked'] = [];
      for (const entry of next) {
        const already = tx
          .select({ id: bookings.id })
          .from(bookings)
          .where(and(eq(bookings.userId, entry.userId), eq(bookings.classId, classId), eq(bookings.status, 'active')))
          .get();
        if (!already) {
          const b = tx
            .insert(bookings)
            .values({
              userId: entry.userId,
              classId,
              fromWaitlist: true,
              createdAt: new Date(now),
              membershipId: pickMembership(tx, entry.userId, cls.startsAt, cls.price, cls.kind),
            })
            .returning({ id: bookings.id })
            .get();
          booked.push({ userId: entry.userId, bookingId: b.id });
        }
        tx.update(waitlist).set({ status: 'booked', resolvedAt: new Date(now) }).where(eq(waitlist.id, entry.id)).run();
      }
      return { booked, spotOpenUserIds: [] };
    },
    { behavior: 'immediate' },
  );
}

/** Очередь занятия для учителя / админа. */
export function listWaitlist(classId: number, actor: Actor): WaitlistEntryDto[] {
  assertCanManage(classId, actor);
  return db
    .select({
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      joinedAt: waitlist.createdAt,
    })
    .from(waitlist)
    .innerJoin(users, eq(waitlist.userId, users.id))
    .where(and(eq(waitlist.classId, classId), eq(waitlist.status, 'waiting')))
    .orderBy(...waitingOrder)
    .all()
    .map((r, i) => ({ ...r, position: i + 1, joinedAt: r.joinedAt.toISOString() }));
}

/** id предстоящих занятий, где пользователь в очереди (для «Моих записей»). */
export function myWaitlistClassIds(userId: number, now = Date.now()): number[] {
  return db
    .select({ classId: waitlist.classId })
    .from(waitlist)
    .innerJoin(classes, eq(waitlist.classId, classes.id))
    .where(
      and(
        eq(waitlist.userId, userId),
        eq(waitlist.status, 'waiting'),
        eq(classes.status, 'scheduled'),
        sql`${classes.startsAt} > ${now}`,
      ),
    )
    .orderBy(asc(classes.startsAt))
    .all()
    .map((r) => r.classId);
}
