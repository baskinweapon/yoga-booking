/**
 * Teacher Studio — роли teacher и admin.
 * Учитель управляет только своими занятиями (создал или ведёт) и своими асанами; admin — любыми.
 */
import type { AsanaLevel, AttendeeDto, ClassDto, CreateAsanaResult, LocationDto, SaveClassResult } from '@yoga/shared';
import { LANGS } from '../db/schema.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { GroupNotConfiguredError } from '../bot/group.js';
import { notifyClassCancelled, notifyClassRescheduled } from '../bot/notify.js';
import { validation } from '../lib/errors.js';
import { isLocalDate, isLocalDateTime } from '../lib/time.js';
import { removeUpload, saveImage } from '../lib/uploads.js';
import { requireStaff } from '../middleware/auth.js';
import { assertCanManageAsana, createAsana, deleteAsana, getAsana, publishAsana, toAsanaDto } from '../services/asanas.js';
import { announceNewClass } from '../services/classAnnounce.js';
import {
  cancelSeriesFrom,
  createClass,
  createClassSeries,
  deleteOrCancelClass,
  getClassDto,
  listAttendees,
  listStudioClasses,
  markAllAttended,
  markAttendance,
  updateClass,
} from '../services/classes.js';
import { listWaitlist } from '../services/waitlist.js';
import { createLocation, listLocations, setLocationActive, updateLocation } from '../services/locations.js';
import { background, fillWaitlistAndNotify, IdParams, optionalText } from './common.js';

const ClassBody = z.object({
  styleId: z.number().int().positive(),
  teacherId: z.number().int().positive().nullish().transform((v) => v ?? null),
  locationId: z.number().int().positive().nullish().transform((v) => v ?? null),
  title: optionalText(80),
  description: optionalText(1000),
  startsAtLocal: z.string().refine(isLocalDateTime, 'startsAtLocal must be YYYY-MM-DDTHH:mm'),
  durationMin: z.number().int().min(15).max(480),
  capacity: z.number().int().min(1).max(500),
  location: optionalText(120),
  level: z.enum(['all', 'beginner', 'intermediate', 'advanced']).nullish().transform((v) => v ?? null),
  matsProvided: z.boolean().default(true),
  price: z.number().int('Price in whole shekels').min(0).max(5000).nullish().transform((v) => v ?? null),
  languages: z
    .array(z.enum(LANGS))
    .min(1, 'Pick at least one language')
    .max(LANGS.length)
    .default(['en'])
    .transform((ls) => LANGS.filter((l) => ls.includes(l))),
  announce: z.boolean().default(false),
  /** Только при создании: серия повторяющихся занятий */
  repeat: z
    .object({
      weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day').max(7),
      until: z.string().refine(isLocalDate, 'until must be YYYY-MM-DD'),
    })
    .nullish(),
});

const CancelBody = z
  .object({
    reason: optionalText(300),
    /** Отменить и все следующие занятия этой серии */
    series: z.boolean().default(false),
  })
  .optional();

const StudioClassesQuery = z.object({ scope: z.enum(['mine', 'all']).default('mine') });

const mapsUrl = optionalText(500).refine(
  (v) => v === null || /^https:\/\/\S+$/i.test(v),
  'Maps link must start with https://',
);

const LocationBody = z.object({
  name: z.string().trim().min(2, 'Location name is required').max(80),
  address: optionalText(160),
  mapsUrl,
  notes: optionalText(300),
});

const LocationActiveBody = z.object({ isActive: z.boolean() });

const AsanaFieldsSchema = z.object({
  nameEn: z.string().trim().min(1, 'English name is required').max(80),
  nameSanskrit: z.string().trim().min(1, 'Sanskrit name is required').max(80),
  description: z.string().trim().min(1, 'Description is required').max(2000),
  /** Одна подсказка на строку или JSON-массив строк */
  alignmentTips: z
    .string()
    .optional()
    .transform((raw) => {
      if (!raw?.trim()) return [];
      const t = raw.trim();
      if (t.startsWith('[')) {
        try {
          const parsed = z.array(z.string()).safeParse(JSON.parse(t));
          if (parsed.success) return parsed.data.map((s) => s.trim()).filter(Boolean);
        } catch {
          // не JSON — читаем построчно
        }
      }
      return t.split('\n').map((s) => s.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);
    })
    .pipe(z.array(z.string().max(200)).max(12, 'Up to 12 alignment tips')),
  level: z
    .enum(['beginner', 'intermediate', 'advanced', ''])
    .optional()
    .transform((v): AsanaLevel | null => (v ? v : null)),
  publish: z.stringbool().default(true),
});

function announceErrorText(err: unknown): string {
  return err instanceof GroupNotConfiguredError
    ? 'The class is live, but the announcements topic is not connected yet.'
    : 'The class is live, but posting the announcement failed.';
}

export const studioRoutes: FastifyPluginAsync = async (studio) => {
  studio.addHook('preHandler', requireStaff);

  /* ---------- занятия ---------- */

  /** Мои предстоящие занятия (scope=all — все, только admin). */
  studio.get('/classes', async (req): Promise<ClassDto[]> => {
    const { scope } = StudioClassesQuery.parse(req.query);
    return listStudioClasses(req.actor, scope);
  });

  studio.post('/classes', async (req, reply): Promise<SaveClassResult> => {
    const { announce, repeat, ...body } = ClassBody.parse(req.body);
    // Серия: анонсируется только первое занятие — остальные попадут в субботний анонс недели
    const { dto, seriesCount } = repeat
      ? (({ first, count }) => ({ dto: first, seriesCount: count }))(createClassSeries(body, repeat, req.actor))
      : { dto: createClass(body, req.actor), seriesCount: undefined };
    reply.status(201);
    const base = { class: dto, ...(seriesCount ? { seriesCount } : {}) };
    if (!announce) return { ...base, announced: null };
    try {
      await announceNewClass(dto.id, dto.freeSpots);
      return { ...base, announced: true };
    } catch (err) {
      if (!(err instanceof GroupNotConfiguredError)) req.log.error({ err }, 'new class announcement failed');
      return { ...base, announced: false, announceError: announceErrorText(err) };
    }
  });

  studio.patch('/classes/:id', async (req): Promise<SaveClassResult> => {
    const { id } = IdParams.parse(req.params);
    const { announce: _ignored, repeat: _noRepeat, ...body } = ClassBody.parse(req.body);
    const { rescheduledUserIds } = updateClass(id, body, req.actor);
    if (rescheduledUserIds.length) background(notifyClassRescheduled(id, rescheduledUserIds), req.log);
    // Вместимость могли увеличить — новые места достаются очереди.
    fillWaitlistAndNotify(id, req.log);
    return { class: getClassDto(id, req.actor.id), announced: null };
  });

  /** Cancel Class: без записей — удаляется; с записями — отменяется, а записавшимся уходит сообщение в личку. */
  studio.delete('/classes/:id', async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = CancelBody.parse(req.body ?? undefined);
    if (body?.series) {
      const r = cancelSeriesFrom(id, body.reason ?? null, req.actor);
      for (const n of r.notify) background(notifyClassCancelled(n.classId, n.userIds), req.log);
      const notified = r.notify.reduce((sum, n) => sum + n.userIds.length, 0);
      return { deleted: r.cancelled === 0, notified, classes: r.deleted + r.cancelled };
    }
    const { notifyUserIds, ...result } = deleteOrCancelClass(id, body?.reason ?? null, req.actor);
    if (notifyUserIds.length) background(notifyClassCancelled(id, notifyUserIds), req.log);
    return result;
  });

  studio.get('/classes/:id/attendees', async (req): Promise<AttendeeDto[]> => {
    const { id } = IdParams.parse(req.params);
    return listAttendees(id, req.actor);
  });

  studio.get('/classes/:id/waitlist', async (req) => {
    const { id } = IdParams.parse(req.params);
    return listWaitlist(id, req.actor);
  });

  /** Посещаемость: отметить одного (null — снять отметку). Возвращает обновлённый список. */
  studio.post('/classes/:id/attendance', async (req): Promise<AttendeeDto[]> => {
    const { id } = IdParams.parse(req.params);
    const body = z
      .object({ bookingId: z.number().int().positive(), attendance: z.enum(['attended', 'no_show']).nullable() })
      .parse(req.body);
    return markAttendance(id, body.bookingId, body.attendance, req.actor);
  });

  /** «Все пришли» — неотмеченные становятся пришедшими. */
  studio.post('/classes/:id/attendance/all', async (req): Promise<AttendeeDto[]> => {
    const { id } = IdParams.parse(req.params);
    return markAllAttended(id, req.actor);
  });

  /* ---------- локации ---------- */

  studio.get('/locations', async (req): Promise<LocationDto[]> => {
    const all = z.object({ all: z.stringbool().default(false) }).parse(req.query).all;
    return listLocations(all);
  });

  studio.post('/locations', async (req, reply): Promise<LocationDto> => {
    const body = LocationBody.parse(req.body);
    reply.status(201);
    return createLocation(body, req.actor);
  });

  studio.patch('/locations/:id', async (req): Promise<LocationDto> => {
    const { id } = IdParams.parse(req.params);
    return updateLocation(id, LocationBody.parse(req.body), req.actor);
  });

  /** Архивировать / вернуть локацию. */
  studio.post('/locations/:id/active', async (req): Promise<LocationDto> => {
    const { id } = IdParams.parse(req.params);
    return setLocationActive(id, LocationActiveBody.parse(req.body).isActive, req.actor);
  });

  /* ---------- Asana Lab ---------- */

  /**
   * multipart/form-data: nameEn, nameSanskrit, description, alignmentTips, level?, publish?, photo?
   * Сохраняет асану и публикует пост в топик TOPIC_ASANAS_ID с подписью автора.
   */
  studio.post('/asanas', async (req, reply): Promise<CreateAsanaResult> => {
    if (!req.isMultipart()) throw validation('Expected multipart/form-data');

    const fields: Record<string, string> = {};
    let imageFile: string | null = null;
    let saved = false;
    try {
      for await (const part of req.parts()) {
        if (part.type === 'file') {
          if (part.fieldname !== 'photo' || imageFile) {
            part.file.resume(); // лишние файлы пропускаем
            continue;
          }
          imageFile = await saveImage(part);
        } else if (typeof part.value === 'string') {
          fields[part.fieldname] = part.value;
        }
      }

      const input = AsanaFieldsSchema.parse(fields);
      const asana = createAsana({ ...input, imageFile }, req.user.id);
      saved = true;
      reply.status(201);

      if (!input.publish) return { asana: toAsanaDto(asana), posted: false };
      try {
        await publishAsana(asana);
        return { asana: toAsanaDto(asana), posted: true };
      } catch (err) {
        const postError =
          err instanceof GroupNotConfiguredError
            ? 'Saved, but the Asana Lab topic is not connected yet.'
            : 'Saved, but posting to the Asana Lab topic failed. You can retry later.';
        if (!(err instanceof GroupNotConfiguredError)) req.log.error({ err }, 'asana post failed');
        return { asana: toAsanaDto(asana), posted: false, postError };
      }
    } catch (err) {
      // Асана не сохранена — не оставляем «осиротевший» файл.
      if (imageFile && !saved) await removeUpload(imageFile);
      throw err;
    }
  });

  /** Повторная публикация (например, если топик подключили позже). */
  studio.post('/asanas/:id/publish', async (req) => {
    const { id } = IdParams.parse(req.params);
    const asana = getAsana(id);
    assertCanManageAsana(asana, req.actor);
    try {
      await publishAsana(asana);
      return { posted: true };
    } catch (err) {
      if (err instanceof GroupNotConfiguredError) throw validation('The Asana Lab topic is not connected yet');
      throw err;
    }
  });

  studio.delete('/asanas/:id', async (req) => {
    const { id } = IdParams.parse(req.params);
    await deleteAsana(id, req.actor);
    return { deleted: true };
  });
};
