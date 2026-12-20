import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import { notifySpotOpen, notifyWaitlistBooked, notifyTeacherBooking } from '../bot/notify.js';
import { fillFromWaitlist } from '../services/waitlist.js';

export const IdParams = z.object({ id: z.coerce.number().int().positive() });

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Уведомления и посты уходят в фоне: ответ API не ждёт Telegram. */
/** Хватает и логгера Fastify, и простого консольного (бот). */
export type Log = Pick<FastifyBaseLogger, 'info' | 'error'>;

export function background(task: Promise<unknown>, log: Log, what = 'notification') {
  task.catch((err: unknown) => log.error({ err }, `${what} failed`));
}

/** Место освободилось (отмена записи, рост вместимости) — отдать его очереди и уведомить. */
export function fillWaitlistAndNotify(classId: number, log: Log): void {
  const { booked, spotOpenUserIds } = fillFromWaitlist(classId);
  for (const b of booked) {
    background(notifyWaitlistBooked(b.userId, classId), log);
    background(notifyTeacherBooking(classId, b.userId, 'waitlist'), log);
  }
  if (spotOpenUserIds.length) background(notifySpotOpen(classId, spotOpenUserIds), log);
  if (booked.length) log.info({ classId, booked: booked.length }, 'waitlist: spots filled');
}
