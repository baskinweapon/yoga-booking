import type { ClassDto, TeacherProfileDto } from '@yoga/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notifyBookingCancelled, notifyBookingConfirmed, notifyTeacherBooking } from '../bot/notify.js';
import { config } from '../config.js';
import { isLocalDate, todayLocal } from '../lib/time.js';
import { bookClass, cancelBooking } from '../services/bookings.js';
import { getClassDto, listClasses, listEvents, listStyles, listTeachers } from '../services/classes.js';
import { followTeacher, getTeacherProfile, unfollowTeacher } from '../services/teachers.js';
import { joinWaitlist, leaveWaitlist } from '../services/waitlist.js';
import { background, fillWaitlistAndNotify, IdParams } from './common.js';

const ClassesQuery = z.object({
  /** Первый день (время студии). По умолчанию — сегодня. */
  from: z.string().refine(isLocalDate, 'from must be YYYY-MM-DD').optional(),
  days: z.coerce.number().int().min(1).max(31).default(14),
  styleId: z.coerce.number().int().positive().optional(),
  teacherId: z.coerce.number().int().positive().optional(),
});

export const classRoutes: FastifyPluginAsync = async (app) => {
  app.get('/styles', async () => listStyles());
  app.get('/teachers', async () => listTeachers());

  /** Карточка учителя: био, опыт, языки, направления, ближайшие занятия, подписка. */
  app.get('/teachers/:id', async (req): Promise<TeacherProfileDto> => {
    const { id } = IdParams.parse(req.params);
    return getTeacherProfile(id, req.user.id);
  });

  /** «Следить за учителем» — бот пишет о новых занятиях и заменах. */
  app.post('/teachers/:id/follow', async (req): Promise<TeacherProfileDto> => {
    const { id } = IdParams.parse(req.params);
    followTeacher(req.user.id, id);
    return getTeacherProfile(id, req.user.id);
  });

  app.delete('/teachers/:id/follow', async (req): Promise<TeacherProfileDto> => {
    const { id } = IdParams.parse(req.params);
    unfollowTeacher(req.user.id, id);
    return getTeacherProfile(id, req.user.id);
  });

  /** Мероприятия: воркшопы, ретриты, особые практики (на 4 месяца вперёд). */
  app.get('/events', async (req): Promise<ClassDto[]> => listEvents(req.user.id));

  /** Занятия с bookedCount / freeSpots / capacity / isBookedByMe. */
  app.get('/classes', async (req): Promise<ClassDto[]> => {
    const q = ClassesQuery.parse(req.query);
    return listClasses({
      userId: req.user.id,
      fromDate: q.from ?? todayLocal(config.STUDIO_TZ),
      days: q.days,
      styleId: q.styleId,
      teacherId: q.teacherId,
    });
  });

  app.get('/classes/:id', async (req): Promise<ClassDto> => {
    const { id } = IdParams.parse(req.params);
    return getClassDto(id, req.user.id);
  });

  /**
   * Запись / отмена. Транзакция SQLite (BEGIN IMMEDIATE) — овербукинг невозможен.
   * '/booking' — прежний путь, оставлен для совместимости с закэшированными клиентами.
   */
  for (const path of ['/classes/:id/book', '/classes/:id/booking']) {
    app.post(path, async (req, reply): Promise<ClassDto> => {
      const { id } = IdParams.parse(req.params);
      const booking = bookClass(req.user.id, id);
      background(notifyBookingConfirmed(booking.id), req.log);
      background(notifyTeacherBooking(id, req.user.id, 'booked'), req.log);
      reply.status(201);
      return getClassDto(id, req.user.id);
    });

    app.delete(path, async (req): Promise<ClassDto> => {
      const { id } = IdParams.parse(req.params);
      cancelBooking(req.user.id, id, config.CANCEL_DEADLINE_MINUTES);
      background(notifyBookingCancelled(req.user.id, id), req.log);
      background(notifyTeacherBooking(id, req.user.id, 'cancelled'), req.log);
      fillWaitlistAndNotify(id, req.log);
      return getClassDto(id, req.user.id);
    });
  }

  /** Лист ожидания: встать в очередь на заполненное занятие / выйти из неё. */
  app.post('/classes/:id/waitlist', async (req, reply): Promise<ClassDto> => {
    const { id } = IdParams.parse(req.params);
    joinWaitlist(req.user.id, id);
    reply.status(201);
    return getClassDto(id, req.user.id);
  });

  app.delete('/classes/:id/waitlist', async (req): Promise<ClassDto> => {
    const { id } = IdParams.parse(req.params);
    leaveWaitlist(req.user.id, id);
    return getClassDto(id, req.user.id);
  });
};
