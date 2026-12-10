import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';

export const IdParams = z.object({ id: z.coerce.number().int().positive() });

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Уведомления и посты уходят в фоне: ответ API не ждёт Telegram. */
export function background(task: Promise<unknown>, log: FastifyBaseLogger, what = 'notification') {
  task.catch((err: unknown) => log.error({ err }, `${what} failed`));
}
