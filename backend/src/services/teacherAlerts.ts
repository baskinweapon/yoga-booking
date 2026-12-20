/**
 * Преподаватель в курсе без открытия приложения:
 *  - сообщение о каждой записи / отмене (по умолчанию — только на мероприятия);
 *  - вечерняя сводка на завтра: занятия, сколько записано, кто ещё не оплатил.
 */
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { classes, styles, teachers, users, type Teacher } from '../db/schema.js';
import { addDays, todayLocal, zonedToUtc } from '../lib/time.js';

/** Сводка приходит после этого часа по времени студии (cron — каждые 15 минут). */
export const DIGEST_HOUR = 20;

export interface ClassCounts {
  booked: number;
  capacity: number;
  /** Платят напрямую преподавателю (не абонементом); 0 — бесплатное занятие */
  payable: number;
  /** Из них ещё не отмечены как оплатившие */
  unpaid: number;
}

/** Записано / вместимость / оплаты напрямую — одним запросом. */
export function classCounts(classId: number): ClassCounts {
  const row = db
    .select({
      capacity: classes.capacity,
      price: classes.price,
      booked: sql<number>`(select count(*) from bookings b where b.class_id = ${classId} and b.status = 'active')`.mapWith(Number),
      payable: sql<number>`(select count(*) from bookings b where b.class_id = ${classId} and b.status = 'active' and b.membership_id is null)`.mapWith(Number),
      unpaid: sql<number>`(select count(*) from bookings b where b.class_id = ${classId} and b.status = 'active' and b.membership_id is null and b.paid_at is null)`.mapWith(Number),
    })
    .from(classes)
    .where(eq(classes.id, classId))
    .get();
  if (!row) return { booked: 0, capacity: 0, payable: 0, unpaid: 0 };
  const free = row.price === 0;
  return { booked: row.booked, capacity: row.capacity, payable: free ? 0 : row.payable, unpaid: free ? 0 : row.unpaid };
}

/**
 * Кому из преподавателей писать о записи на занятие: его аккаунт Telegram,
 * настройка подходит под вид занятия, и это не он сам записался.
 */
export function teacherToAlert(classId: number, studentId: number): number | null {
  const row = db
    .select({ kind: classes.kind, teacherUser: teachers.telegramId, mode: teachers.notifyBookings })
    .from(classes)
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .where(eq(classes.id, classId))
    .get();
  if (!row?.teacherUser || row.teacherUser === studentId) return null;
  if (row.mode === 'off' || (row.mode === 'events' && row.kind === 'class')) return null;
  return row.teacherUser;
}

export interface DigestItem {
  classId: number;
  name: string;
  startsAt: Date;
  counts: ClassCounts;
}

export interface Digest {
  teacher: Teacher;
  userId: number;
  items: DigestItem[];
}

/** Занятия преподавателя, которые начинаются в указанный локальный день. */
function classesOn(teacherId: number, localDate: string): DigestItem[] {
  const from = zonedToUtc(`${localDate}T00:00`, config.STUDIO_TZ);
  const to = zonedToUtc(`${addDays(localDate, 1)}T00:00`, config.STUDIO_TZ);
  return db
    .select({ id: classes.id, title: classes.title, style: styles.name, startsAt: classes.startsAt })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .where(and(eq(classes.teacherId, teacherId), eq(classes.status, 'scheduled'), gte(classes.startsAt, from), lt(classes.startsAt, to)))
    .orderBy(asc(classes.startsAt))
    .all()
    .map((c) => ({ classId: c.id, name: c.title ?? c.style, startsAt: c.startsAt, counts: classCounts(c.id) }));
}

/**
 * Сводки, которые пора отправить: после DIGEST_HOUR, один раз за вечер.
 * Преподаватели, у которых завтра ничего нет, тоже отмечаются (чтобы не проверять каждые 15 минут).
 */
export function dueDigests(now = new Date()): { due: Digest[]; today: string } {
  const tz = config.STUDIO_TZ;
  const today = todayLocal(tz, now);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < DIGEST_HOUR) return { due: [], today };
  const tomorrow = addDays(today, 1);
  const list = db
    .select({ t: teachers, canMessage: users.canMessage })
    .from(teachers)
    .innerJoin(users, eq(teachers.telegramId, users.id))
    .where(and(eq(teachers.isActive, true), eq(teachers.dailyDigest, true), sql`coalesce(${teachers.digestSentOn}, '') <> ${today}`))
    .all();
  const due: Digest[] = [];
  for (const { t, canMessage } of list) {
    const items = canMessage ? classesOn(t.id, tomorrow) : [];
    if (items.length) due.push({ teacher: t, userId: t.telegramId!, items });
    else markDigestSent(t.id, today);
  }
  return { due, today };
}

export function markDigestSent(teacherId: number, today: string): void {
  db.update(teachers).set({ digestSentOn: today }).where(eq(teachers.id, teacherId)).run();
}

