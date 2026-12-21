/**
 * Отзыв после занятия.
 *
 * На следующий день после FEEDBACK_HOUR бот спрашивает каждого, кто был записан (кроме отмеченных «не пришёл»):
 * 🙂 / 😐 / 🙁 и кнопка «Больше не спрашивать». После оценки — 2 часа на комментарий: следующее текстовое
 * сообщение ученика (или ответ на вопрос) сохраняется как комментарий. Видит отзыв только преподаватель.
 */
import { and, desc, eq, gt, gte, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, classFeedback, teachers, users, type FeedbackMood } from '../db/schema.js';
import { addDays, todayLocal, zonedToUtc } from '../lib/time.js';

export const FEEDBACK_HOUR = 10;
export const COMMENT_WINDOW_MS = 2 * 3_600_000;
export const COMMENT_MAX = 500;

export const FEEDBACK_CALLBACK_RE = /^fb:(good|ok|bad|off):(\d+)$/;
export const feedbackCallback = (action: FeedbackMood | 'off', bookingId: number) => `fb:${action}:${bookingId}`;

const localHour = (now: Date) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: config.STUDIO_TZ, hour: '2-digit', hourCycle: 'h23' }).format(now));

export interface DueFeedback {
  bookingId: number;
  classId: number;
  userId: number;
}

/**
 * Кого пора спросить: занятия вчерашнего дня (по времени студии), после FEEDBACK_HOUR.
 * Старые занятия не трогаем — после выкатки вопросы не придут за прошлую неделю.
 */
export function dueFeedback(now = new Date()): DueFeedback[] {
  const tz = config.STUDIO_TZ;
  if (localHour(now) < FEEDBACK_HOUR) return [];
  const today = todayLocal(tz, now);
  const from = zonedToUtc(`${addDays(today, -1)}T00:00`, tz);
  const to = zonedToUtc(`${today}T00:00`, tz);
  return db
    .select({ bookingId: bookings.id, classId: bookings.classId, userId: bookings.userId })
    .from(bookings)
    .innerJoin(classes, eq(bookings.classId, classes.id))
    .innerJoin(users, eq(bookings.userId, users.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .leftJoin(classFeedback, eq(classFeedback.bookingId, bookings.id))
    .where(
      and(
        eq(bookings.status, 'active'),
        or(isNull(bookings.attendance), ne(bookings.attendance, 'no_show')),
        eq(classes.status, 'scheduled'),
        gte(classes.startsAt, from),
        lt(classes.startsAt, to),
        sql`${classes.startsAt} + ${classes.durationMin} * 60000 <= ${now.getTime()}`,
        eq(users.canMessage, true),
        eq(users.feedbackOptOut, false),
        // преподаватель своего занятия себя не оценивает
        or(isNull(teachers.telegramId), ne(teachers.telegramId, bookings.userId)),
        isNull(classFeedback.bookingId),
      ),
    )
    .all();
}

/** Запомнить, что спросили (до отправки — чтобы при сбое не спросить дважды). */
export function markAsked(item: DueFeedback, now = new Date()): void {
  db.insert(classFeedback).values({ ...item, askedAt: now }).onConflictDoNothing().run();
}

export type FeedbackTap =
  | { kind: 'saved'; classId: number; mood: FeedbackMood }
  | { kind: 'opted-out' }
  | { kind: 'not-yours' }
  | { kind: 'gone' };

export function handleFeedbackTap(
  action: FeedbackMood | 'off',
  bookingId: number,
  telegramUserId: number,
  messageId: number | undefined,
  now = Date.now(),
): FeedbackTap {
  const row = db.select().from(classFeedback).where(eq(classFeedback.bookingId, bookingId)).get();
  if (!row) return { kind: 'gone' };
  if (row.userId !== telegramUserId) return { kind: 'not-yours' };
  if (action === 'off') {
    db.update(users).set({ feedbackOptOut: true }).where(eq(users.id, telegramUserId)).run();
    db.update(classFeedback).set({ commentOpenUntil: null }).where(eq(classFeedback.userId, telegramUserId)).run();
    return { kind: 'opted-out' };
  }
  // окно комментария — только у последнего отзыва
  db.update(classFeedback).set({ commentOpenUntil: null }).where(eq(classFeedback.userId, telegramUserId)).run();
  db.update(classFeedback)
    .set({ mood: action, answeredAt: new Date(now), commentOpenUntil: new Date(now + COMMENT_WINDOW_MS), messageId: messageId ?? row.messageId })
    .where(eq(classFeedback.bookingId, bookingId))
    .run();
  return { kind: 'saved', classId: row.classId, mood: action };
}

/**
 * Текстовое сообщение ученика — комментарий к отзыву? Да, если это ответ на вопрос об отзыве
 * или окно комментария ещё открыто. Возвращает сохранённый отзыв или null.
 */
export function takeComment(
  telegramUserId: number,
  text: string,
  replyToMessageId: number | undefined,
  now = Date.now(),
): { bookingId: number; classId: number; mood: FeedbackMood | null; comment: string } | null {
  const comment = text.trim().slice(0, COMMENT_MAX);
  if (!comment) return null;
  const byReply = replyToMessageId
    ? db
        .select()
        .from(classFeedback)
        .where(and(eq(classFeedback.userId, telegramUserId), eq(classFeedback.messageId, replyToMessageId)))
        .get()
    : undefined;
  const row =
    byReply ??
    db
      .select()
      .from(classFeedback)
      .where(and(eq(classFeedback.userId, telegramUserId), gt(classFeedback.commentOpenUntil, new Date(now))))
      .orderBy(desc(classFeedback.answeredAt))
      .get();
  if (!row) return null;
  db.update(classFeedback)
    .set({ comment, commentOpenUntil: null, answeredAt: row.answeredAt ?? new Date(now) })
    .where(eq(classFeedback.bookingId, row.bookingId))
    .run();
  return { bookingId: row.bookingId, classId: row.classId, mood: row.mood, comment };
}

/** Кому из преподавателей написать о комментарии (уведомления не выключены, не сам себе). */
export function feedbackTeacher(classId: number, studentId: number): number | null {
  const row = db
    .select({ teacherUser: teachers.telegramId, mode: teachers.notifyBookings })
    .from(classes)
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .where(eq(classes.id, classId))
    .get();
  if (!row?.teacherUser || row.teacherUser === studentId || row.mode === 'off') return null;
  return row.teacherUser;
}

/** Отзывы по занятию для списка участников: bookingId → оценка и комментарий */
export function feedbackForClass(classId: number): Map<number, { mood: FeedbackMood | null; comment: string | null }> {
  const rows = db
    .select({ bookingId: classFeedback.bookingId, mood: classFeedback.mood, comment: classFeedback.comment })
    .from(classFeedback)
    .where(and(eq(classFeedback.classId, classId), or(sql`${classFeedback.mood} is not null`, sql`${classFeedback.comment} is not null`)))
    .all();
  return new Map(rows.map((r) => [r.bookingId, { mood: r.mood, comment: r.comment }]));
}
