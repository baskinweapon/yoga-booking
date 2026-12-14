/**
 * Кнопки в напоминании о занятии (личка с ботом):
 *   «I'm coming 🙏»   → rm:ok:<bookingId>   — отметить, что ученик придёт (учитель видит «confirmed»)
 *   «Can't make it»   → rm:no:<bookingId>   — спросить подтверждение
 *   «Yes, release»    → rm:yes:<bookingId>  — отменить запись, место уходит листу ожидания
 *   «Keep my spot»    → rm:keep:<bookingId> — вернуть обычные кнопки
 * Логика здесь (без Telegram), bot.ts только переводит результат в правку сообщения.
 */
import { and, eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { cancelBooking } from './bookings.js';

export type ReminderAction = 'ok' | 'no' | 'yes' | 'keep';

export const REMINDER_CALLBACK_RE = /^rm:(ok|no|yes|keep):(\d+)$/;
export const reminderCallback = (action: ReminderAction, bookingId: number) => `rm:${action}:${bookingId}`;

export type ReminderActionResult =
  /** Обычные кнопки; confirmed — ученик уже нажал «I'm coming» */
  | { kind: 'buttons'; confirmed: boolean; toast?: string }
  /** Спросить «точно освободить место?»; late — это поздняя отмена */
  | { kind: 'ask-release'; late: boolean }
  /** Запись отменена — место освобождено */
  | { kind: 'released'; classId: number; late: boolean }
  /** Запись уже не активна / занятие началось или отменено — кнопки убрать */
  | { kind: 'gone'; toast: string }
  /** Кнопка из чужого сообщения */
  | { kind: 'not-yours' };

export function handleReminderAction(
  action: ReminderAction,
  bookingId: number,
  telegramUserId: number,
  now = Date.now(),
): ReminderActionResult {
  const row = db
    .select({ booking: bookings, cls: classes })
    .from(bookings)
    .innerJoin(classes, eq(bookings.classId, classes.id))
    .where(eq(bookings.id, bookingId))
    .get();
  // users.id = Telegram id
  if (!row) return { kind: 'gone', toast: 'This booking no longer exists' };
  if (row.booking.userId !== telegramUserId) return { kind: 'not-yours' };
  const { booking, cls } = row;

  if (booking.status !== 'active') return { kind: 'gone', toast: 'This booking is no longer active' };
  if (cls.status !== 'scheduled') return { kind: 'gone', toast: 'This class has been cancelled' };
  const msLeft = cls.startsAt.getTime() - now;
  if (msLeft <= 0) return { kind: 'gone', toast: 'This class has already started' };
  const late = config.LATE_CANCEL_MINUTES > 0 && msLeft < config.LATE_CANCEL_MINUTES * 60_000;

  switch (action) {
    case 'ok': {
      if (!booking.confirmedAt) {
        db.update(bookings)
          .set({ confirmedAt: new Date(now) })
          .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'active')))
          .run();
      }
      return { kind: 'buttons', confirmed: true, toast: 'Wonderful — see you on the mat 🌿' };
    }
    case 'keep':
      return { kind: 'buttons', confirmed: !!booking.confirmedAt, toast: 'Your spot is safe 🌿' };
    case 'no':
      return { kind: 'ask-release', late };
    case 'yes':
      try {
        const cancelled = cancelBooking(telegramUserId, cls.id, config.CANCEL_DEADLINE_MINUTES, now);
        return { kind: 'released', classId: cls.id, late: cancelled.lateCancel };
      } catch (err) {
        if (err instanceof AppError) return { kind: 'gone', toast: err.message };
        throw err;
      }
  }
}
