import type { ClassDto, MeDto, MembershipDto, MyBookingDto } from '@yoga/shared';
import { myMemberships } from '../services/memberships.js';
import type { FastifyPluginAsync } from 'fastify';
import { config } from '../config.js';
import { listMyBookings, practiceStats } from '../services/bookings.js';
import { getClassDto } from '../services/classes.js';
import { setCanMessage } from '../services/users.js';
import { myWaitlistClassIds } from '../services/waitlist.js';
import { LANGS } from '../db/schema.js';
import { z } from 'zod';
import { setUiLang, userLang } from '../services/users.js';

const SettingsBody = z.object({ lang: z.enum(LANGS) });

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
      lang: userLang(u),
      config: {
        studioName: config.STUDIO_NAME,
        studioTz: config.STUDIO_TZ,
        cancelDeadlineMin: config.CANCEL_DEADLINE_MINUTES,
        lateCancelMin: config.LATE_CANCEL_MINUTES,
      },
      bookings: listMyBookings(u.id),
      stats: practiceStats(u.id),
    };
  });

  /** Настройки пользователя: язык интерфейса (и сообщений бота). */
  app.patch('/me/settings', async (req) => {
    const { lang } = SettingsBody.parse(req.body);
    setUiLang(req.user.id, lang);
    return { lang };
  });

  /** Мои абонементы (действующие, будущие и закончившиеся за месяц) */
  app.get('/me/memberships', async (req): Promise<MembershipDto[]> => myMemberships(req.user.id));

  app.get('/me/bookings', async (req): Promise<MyBookingDto[]> => listMyBookings(req.user.id));

  /** Предстоящие занятия, где я в листе ожидания (с моим местом в очереди). */
  app.get('/me/waitlist', async (req): Promise<ClassDto[]> =>
    myWaitlistClassIds(req.user.id).map((id) => getClassDto(id, req.user.id)),
  );

  app.get('/me/stats', async (req) => practiceStats(req.user.id));

  /** Вызывается после успешного WebApp.requestWriteAccess(). */
  app.post('/me/write-access', async (req) => {
    setCanMessage(req.user.id, true);
    return { canMessage: true };
  });
};
