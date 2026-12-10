import type { MeDto, MyBookingDto } from '@yoga/shared';
import type { FastifyPluginAsync } from 'fastify';
import { config } from '../config.js';
import { listMyBookings, practiceStats } from '../services/bookings.js';
import { setCanMessage } from '../services/users.js';

export const meRoutes: FastifyPluginAsync = async (app) => {
  /** Профиль, роль и активные предстоящие записи. */
  app.get('/me', async (req): Promise<MeDto> => {
    const u = req.user;
    return {
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      username: u.username,
      photoUrl: u.photoUrl,
      role: u.role,
      isAdmin: req.isAdmin,
      isStaff: req.isStaff,
      teacherId: req.actor.teacherId,
      canMessage: u.canMessage,
      config: {
        studioName: config.STUDIO_NAME,
        studioTz: config.STUDIO_TZ,
        cancelDeadlineMin: config.CANCEL_DEADLINE_MINUTES,
      },
      bookings: listMyBookings(u.id),
      stats: practiceStats(u.id),
    };
  });

  app.get('/me/bookings', async (req): Promise<MyBookingDto[]> => listMyBookings(req.user.id));

  app.get('/me/stats', async (req) => practiceStats(req.user.id));

  /** Вызывается после успешного WebApp.requestWriteAccess(). */
  app.post('/me/write-access', async (req) => {
    setCanMessage(req.user.id, true);
    return { canMessage: true };
  });
};
