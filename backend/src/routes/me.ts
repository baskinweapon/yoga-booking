import type { ClassDto, MeDto, MeditationFinishDto, MembershipDto, MyBookingDto, TeacherApplicationDto, YogiLook } from '@yoga/shared';
import { background } from './common.js';
import { notifyTeacherApplication } from '../bot/notify.js';
import { myApplication, submitApplication } from '../services/teacherApplications.js';
import { myMemberships } from '../services/memberships.js';
import type { FastifyPluginAsync } from 'fastify';
import { config } from '../config.js';
import { miniAppBase } from '../bot/instance.js';
import { listMyBookings, practiceStats } from '../services/bookings.js';
import { getClassDto } from '../services/classes.js';
import { setCanMessage } from '../services/users.js';
import { myWaitlistClassIds } from '../services/waitlist.js';
import { LANGS } from '../db/schema.js';
import { z } from 'zod';
import { setUiLang, setYogiLook, userLang } from '../services/users.js';
import { finishMeditation, meditationStats, startMeditation } from '../services/meditations.js';
import { checkYogiLevel } from '../services/yogiLevel.js';

const ApplicationBody = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(80),
  styles: z.string().trim().min(2, 'Which styles do you teach?').max(160),
  languages: z.array(z.enum(LANGS)).min(1, 'Pick at least one language').max(LANGS.length),
  about: z.string().trim().min(20, 'Tell us a little more about yourself (at least 20 characters)').max(1500),
  experience: z.string().trim().max(300).nullish().transform((v) => v || null),
});

const MeditationBody = z.object({
  track: z.string().regex(/^[a-z0-9-]{1,24}$/),
  plannedSec: z.number().int(),
});

const SettingsBody = z.object({ lang: z.enum(LANGS) });

/** id вариантов из каталога фронтенда; уровни проверяет приложение (обход даёт только косметику) */
const LookId = z.string().regex(/^[a-z0-9-]{1,24}$/);
const YogiLookBody = z.object({
  skin: LookId,
  hair: LookId,
  hairColor: LookId,
  top: LookId,
  topColor: LookId,
  bottom: LookId,
  bottomColor: LookId,
  accessory: LookId,
  mat: LookId,
  eyes: LookId.optional(),
  eyeColor: LookId.optional(),
  brows: LookId.optional(),
  mouth: LookId.optional(),
  body: LookId.optional(),
  facial: LookId.optional(),
  jewelry: LookId.optional(),
  decor: LookId.optional(),
});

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
      canManageTeam: req.canManageTeam,
      teacherId: req.actor.teacherId,
      canMessage: u.canMessage,
      lang: userLang(u),
      config: {
        studioName: config.STUDIO_NAME,
        studioTz: config.STUDIO_TZ,
        cancelDeadlineMin: config.CANCEL_DEADLINE_MINUTES,
        lateCancelMin: config.LATE_CANCEL_MINUTES,
        appLink: miniAppBase(),
      },
      bookings: listMyBookings(u.id),
      stats: { ...practiceStats(u.id), ...meditationsDto(u.id) },
      yogiLook: u.yogiLook ?? null,
    };
  });

  /** Настройки пользователя: язык интерфейса (и сообщений бота). */
  app.patch('/me/settings', async (req) => {
    const { lang } = SettingsBody.parse(req.body);
    setUiLang(req.user.id, lang);
    return { lang };
  });

  /** Внешность йога */
  app.patch('/me/yogi', async (req): Promise<YogiLook> => {
    const look = YogiLookBody.parse(req.body);
    setYogiLook(req.user.id, look);
    return look;
  });

  /** Медитация с йогом: старт (время отсчитывает сервер) */
  /** Моя заявка «стать учителем» (последняя) — null, если не подавал. */
  app.get('/me/teacher-application', async (req): Promise<TeacherApplicationDto | null> => myApplication(req.user.id));

  app.post('/me/teacher-application', async (req, reply): Promise<TeacherApplicationDto> => {
    const body = ApplicationBody.parse(req.body);
    const a = submitApplication(req.user.id, body);
    background(notifyTeacherApplication(a), req.log);
    reply.status(201);
    return a;
  });

  app.post('/me/meditations', async (req) => {
    const { track, plannedSec } = MeditationBody.parse(req.body);
    return startMeditation(req.user.id, track, plannedSec);
  });

  /** Конец медитации; counted — пошла в практику (одна в день) */
  app.post('/me/meditations/:id/finish', async (req): Promise<MeditationFinishDto> => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const { counted } = finishMeditation(req.user.id, id);
    // новый уровень — бот поздравит (не задерживая ответ)
    if (counted) void checkYogiLevel(req.user.id).catch((err) => req.log.error({ err }, 'yogi level check failed'));
    return { counted, stats: { ...practiceStats(req.user.id), ...meditationsDto(req.user.id) } };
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

function meditationsDto(userId: number) {
  const m = meditationStats(userId);
  return {
    meditationDays: m.days,
    meditationMinutes: m.minutes,
    meditationStreak: m.streak,
    meditationBestStreak: m.bestStreak,
    meditationWeek: m.week,
  };
}
