import type { ClassDto, MeDto } from '@yoga/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { notifyBookingConfirmed, notifyClassCancelled, notifyClassRescheduled } from '../bot/notify.js';
import { isLocalDate, isLocalDateTime } from '../lib/time.js';
import { bookClass, cancelBooking, listMyBookings } from '../services/bookings.js';
import {
  createClass,
  deleteOrCancelClass,
  getClassDto,
  listAttendees,
  listClasses,
  listStyles,
  listTeachers,
  updateClass,
} from '../services/classes.js';
import { setCanMessage } from '../services/users.js';
import { authenticate, requireAdmin } from './auth.js';

const IdParams = z.object({ id: z.coerce.number().int().positive() });

const ClassesQuery = z.object({
  from: z.string().refine(isLocalDate, 'from: ожидается YYYY-MM-DD'),
  days: z.coerce.number().int().min(1).max(31).default(14),
  styleId: z.coerce.number().int().positive().optional(),
  teacherId: z.coerce.number().int().positive().optional(),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const ClassBody = z.object({
  styleId: z.number().int().positive(),
  teacherId: z.number().int().positive(),
  title: optionalText(80),
  description: optionalText(1000),
  startsAtLocal: z.string().refine(isLocalDateTime, 'startsAtLocal: ожидается YYYY-MM-DDTHH:mm'),
  durationMin: z.number().int().min(15).max(480),
  capacity: z.number().int().min(1).max(500),
  location: optionalText(120),
});

const CancelBody = z.object({ reason: optionalText(300) }).optional();

/** Уведомления отправляются в фоне: ответ API не ждёт Telegram. */
function background(task: Promise<unknown>, log: { error: (o: object, m: string) => void }) {
  task.catch((err: unknown) => log.error({ err }, 'notification failed'));
}

export const apiRoutes: FastifyPluginAsync = async (app) => {
  app.decorateRequest('user', null as never);
  app.decorateRequest('isAdmin', false);
  app.addHook('onRequest', authenticate);

  /* ---------- профиль ---------- */

  app.get('/me', async (req): Promise<MeDto> => {
    const u = req.user;
    return {
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      username: u.username,
      photoUrl: u.photoUrl,
      isAdmin: req.isAdmin,
      canMessage: u.canMessage,
      config: { studioTz: config.STUDIO_TZ, cancelDeadlineMin: config.CANCEL_DEADLINE_MINUTES },
    };
  });

  /** Вызывается после успешного WebApp.requestWriteAccess(). */
  app.post('/me/write-access', async (req) => {
    setCanMessage(req.user.id, true);
    return { canMessage: true };
  });

  app.get('/me/bookings', async (req) => listMyBookings(req.user.id));

  /* ---------- расписание ---------- */

  app.get('/styles', async () => listStyles());
  app.get('/teachers', async () => listTeachers());

  app.get('/classes', async (req): Promise<ClassDto[]> => {
    const q = ClassesQuery.parse(req.query);
    return listClasses({ userId: req.user.id, fromDate: q.from, days: q.days, styleId: q.styleId, teacherId: q.teacherId });
  });

  app.get('/classes/:id', async (req): Promise<ClassDto> => {
    const { id } = IdParams.parse(req.params);
    return getClassDto(id, req.user.id);
  });

  /* ---------- запись ---------- */

  app.post('/classes/:id/booking', async (req, reply): Promise<ClassDto> => {
    const { id } = IdParams.parse(req.params);
    const booking = bookClass(req.user.id, id);
    background(notifyBookingConfirmed(booking.id), req.log);
    reply.status(201);
    return getClassDto(id, req.user.id);
  });

  app.delete('/classes/:id/booking', async (req): Promise<ClassDto> => {
    const { id } = IdParams.parse(req.params);
    cancelBooking(req.user.id, id, config.CANCEL_DEADLINE_MINUTES);
    return getClassDto(id, req.user.id);
  });

  /* ---------- админка ---------- */

  await app.register(async (admin) => {
    admin.addHook('preHandler', requireAdmin);

    admin.post('/classes', async (req, reply): Promise<ClassDto> => {
      const body = ClassBody.parse(req.body);
      reply.status(201);
      return createClass(body, req.user.id);
    });

    admin.patch('/classes/:id', async (req): Promise<ClassDto> => {
      const { id } = IdParams.parse(req.params);
      const body = ClassBody.parse(req.body);
      const { dto, rescheduledUserIds } = updateClass(id, body, req.user.id);
      if (rescheduledUserIds.length) background(notifyClassRescheduled(id, rescheduledUserIds), req.log);
      return dto;
    });

    admin.delete('/classes/:id', async (req) => {
      const { id } = IdParams.parse(req.params);
      const body = CancelBody.parse(req.body ?? undefined);
      const { notifyUserIds, ...result } = deleteOrCancelClass(id, body?.reason ?? null);
      if (notifyUserIds.length) background(notifyClassCancelled(id, notifyUserIds), req.log);
      return result;
    });

    admin.get('/classes/:id/attendees', async (req) => {
      const { id } = IdParams.parse(req.params);
      return listAttendees(id);
    });
  }, { prefix: '/admin' });
};
