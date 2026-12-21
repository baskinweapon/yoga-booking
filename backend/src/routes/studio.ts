/**
 * Teacher Studio — роли teacher и admin.
 * Учитель управляет только своими занятиями (создал или ведёт) и своими асанами; admin — любыми.
 */
import type { AsanaLevel, AttendeeDto, MessageAttendeesResult, ClassDto, CreateAsanaResult, LocationDto, SaveClassResult, TeacherProfileEditDto } from '@yoga/shared';
import type { FastifyRequest } from 'fastify';
import { CLASS_KINDS, LANGS, TEACHER_NOTIFY } from '../db/schema.js';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { GroupNotConfiguredError, postAlbum } from '../bot/group.js';
import { assertCanPostGallery, galleryCaption, GALLERY_MAX_PHOTOS, GALLERY_NOTE_MAX, markGalleryPosted } from '../services/gallery.js';
import {
  notifyAttendeesMessage,
  notifyClassCancelled,
  notifyClassMoved,
  notifyClassRescheduled,
  notifyFollowersNewClass,
  notifyFollowersSubstitute,
  notifyPaymentReceived,
} from '../bot/notify.js';
import { followersToNotify, getTeacherEdit, setTeacherPhoto, updateTeacherProfile } from '../services/teachers.js';
import { AppError, validation } from '../lib/errors.js';
import { config } from '../config.js';
import { isLocalDate, isLocalDateTime } from '../lib/time.js';
import { copyUpload, removeUpload, saveImage } from '../lib/uploads.js';
import { requireStaff } from '../middleware/auth.js';
import { assertCanManageAsana, createAsana, deleteAsana, getAsana, imagePath, publishAsana, toAsanaDto } from '../services/asanas.js';
import { announceNewClass } from '../services/classAnnounce.js';
import {
  attendeeRecipients,
  coverFileOf,
  markPaid,
  cancelSeriesFrom,
  createClass,
  createClassSeries,
  deleteOrCancelClass,
  getClassDto,
  listAttendees,
  listStudioClasses,
  markAllAttended,
  markAttendance,
  setClassCover,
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
  description: optionalText(3000),
  startsAtLocal: z.string().refine(isLocalDateTime, 'startsAtLocal must be YYYY-MM-DDTHH:mm'),
  /** До 8 часов; у мероприятий — до 7 дней (ретрит) */
  durationMin: z.number().int().min(15).max(7 * 1440),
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
  kind: z.enum(CLASS_KINDS).default('class'),
  deposit: z.number().int('Deposit in whole shekels').min(1).max(20000).nullish().transform((v) => v ?? null),
  announce: z.boolean().default(false),
  /** Дублирование мероприятия: скопировать обложку этого занятия */
  copyCoverFrom: z.number().int().positive().optional(),
  /** Только при создании: серия повторяющихся занятий */
  repeat: z
    .object({
      weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day').max(7),
      until: z.string().refine(isLocalDate, 'until must be YYYY-MM-DD'),
    })
    .nullish(),
}).superRefine((v, ctx) => {
  if (v.kind === 'class' && v.durationMin > 480) {
    ctx.addIssue({ code: 'custom', path: ['durationMin'], message: 'A class can be up to 8 hours — make it an event for longer' });
  }
  if (v.kind === 'class' && v.deposit !== null) {
    ctx.addIssue({ code: 'custom', path: ['deposit'], message: 'A deposit is only for events' });
  }
});

/** Защита от двойного нажатия «Отправить»: classId → время последней рассылки */
const lastMessageAt = new Map<number, number>();
const MESSAGE_COOLDOWN_MS = 60_000;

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
  outdoor: z.boolean().default(false),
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

const TeacherProfileBody = z.object({
  name: z.string().trim().min(2, 'Name is required').max(60),
  tagline: optionalText(90),
  bio: optionalText(2000),
  languages: z
    .array(z.enum(LANGS))
    .max(LANGS.length)
    .default([])
    .transform((ls) => LANGS.filter((l) => ls.includes(l))),
  teachingSince: z.number().int().min(1960).max(new Date().getFullYear()).nullish().transform((v) => v ?? null),
  certifications: z.array(z.string().trim().min(1).max(80)).max(8, 'Up to 8 certifications').default([]),
  instagram: optionalText(40).transform((v) => (v ? v.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '') : null)).refine(
    (v) => v === null || /^[A-Za-z0-9._]{1,30}$/.test(v),
    'Instagram: just the username',
  ),
  paymentNote: optionalText(300),
  notifyBookings: z.enum(TEACHER_NOTIFY).optional(),
  dailyDigest: z.boolean().optional(),
});

/** multipart с одним файлом «photo» → имя файла в uploads. */
async function readPhoto(req: FastifyRequest): Promise<string> {
  if (!req.isMultipart()) throw validation('Expected multipart/form-data');
  let file: string | null = null;
  try {
    for await (const part of req.parts()) {
      if (part.type !== 'file') continue;
      if (part.fieldname !== 'photo' || file) {
        part.file.resume();
        continue;
      }
      file = await saveImage(part);
    }
  } catch (err) {
    if (file) await removeUpload(file);
    throw err;
  }
  if (!file) throw validation('Please attach a photo');
  return file;
}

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
    const { announce, repeat, copyCoverFrom, ...body } = ClassBody.parse(req.body);
    // Серия: анонсируется только первое занятие — остальные попадут в субботний анонс недели
    let { dto, seriesCount } = repeat
      ? (({ first, count }) => ({ dto: first, seriesCount: count }))(createClassSeries(body, repeat, req.actor))
      : { dto: createClass(body, req.actor), seriesCount: undefined };
    // Копия мероприятия — с той же обложкой (до анонса, чтобы пост вышел с картинкой)
    if (copyCoverFrom && body.kind !== 'class') {
      const src = coverFileOf(copyCoverFrom, req.actor);
      const copy = src ? await copyUpload(src) : null;
      if (copy) dto = setClassCover(dto.id, copy, req.actor).dto;
    }
    reply.status(201);
    // Подписчикам учителя — личное сообщение о новом занятии / серии
    const followers = followersToNotify(dto.teacher.id, [req.actor.id]);
    if (followers.length) background(notifyFollowersNewClass(dto.id, followers, seriesCount ?? 1), req.log);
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
    const { announce: _ignored, repeat: _noRepeat, copyCoverFrom: _noCopy, ...body } = ClassBody.parse(req.body);
    const { dto, rescheduledUserIds, movedUserIds, substituteTeacherId } = updateClass(id, body, req.actor);
    if (rescheduledUserIds.length) background(notifyClassRescheduled(id, rescheduledUserIds), req.log);
    if (movedUserIds.length) background(notifyClassMoved(id, movedUserIds), req.log);
    // Замена: подписчикам нового учителя (если занятие ещё впереди)
    if (substituteTeacherId && dto.status === 'scheduled' && new Date(dto.startsAt).getTime() > Date.now()) {
      const followers = followersToNotify(substituteTeacherId, [req.actor.id]);
      if (followers.length) background(notifyFollowersSubstitute(id, followers), req.log);
    }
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

  /** Оплата напрямую преподавателю: отметить / снять. Ученику при отметке — сообщение «оплата получена». */
  studio.post('/classes/:id/paid', async (req): Promise<AttendeeDto[]> => {
    const { id } = IdParams.parse(req.params);
    const body = z.object({ bookingId: z.number().int().positive(), paid: z.boolean() }).parse(req.body);
    const r = markPaid(id, body.bookingId, body.paid, req.actor);
    if (r.notifyUserId) background(notifyPaymentReceived(id, r.notifyUserId), req.log);
    return r.attendees;
  });

  /** Сообщение всем записавшимся в личку от имени преподавателя (не чаще раза в минуту на занятие). */
  studio.post('/classes/:id/message', async (req): Promise<MessageAttendeesResult> => {
    const { id } = IdParams.parse(req.params);
    const { text } = z.object({ text: z.string().trim().min(1).max(1000) }).parse(req.body);
    const r = attendeeRecipients(id, req.actor);
    const last = lastMessageAt.get(id) ?? 0;
    if (Date.now() - last < MESSAGE_COOLDOWN_MS) throw validation('You just sent a message — wait a minute before the next one');
    lastMessageAt.set(id, Date.now());
    const sent = await notifyAttendeesMessage(id, r.userIds, r.sender, text);
    return { sent, skipped: r.skipped + (r.userIds.length - sent) };
  });

  /** Обложка мероприятия (multipart: photo). */
  studio.post('/classes/:id/cover', async (req): Promise<ClassDto> => {
    const { id } = IdParams.parse(req.params);
    const file = await readPhoto(req);
    try {
      const { dto, oldFile } = setClassCover(id, file, req.actor);
      if (oldFile) await removeUpload(oldFile);
      return dto;
    } catch (err) {
      await removeUpload(file);
      throw err;
    }
  });

  /**
   * Фото с занятия → альбом в тему Gallery. multipart: photos (1–5 файлов), note? (до 300 символов).
   * Файлы нужны только для отправки — после неё удаляются.
   */
  studio.post('/classes/:id/gallery', async (req): Promise<{ posted: number }> => {
    const { id } = IdParams.parse(req.params);
    if (!req.isMultipart()) throw validation('Expected multipart/form-data');
    assertCanPostGallery(id, req.actor);
    const files: string[] = [];
    let note: string | null = null;
    try {
      // общий лимит — 2 файла на запрос; здесь альбом до GALLERY_MAX_PHOTOS
      for await (const part of req.parts({ limits: { files: GALLERY_MAX_PHOTOS, fileSize: config.MAX_UPLOAD_MB * 1024 * 1024 } })) {
        if (part.type === 'file') {
          if (part.fieldname !== 'photos' || files.length >= GALLERY_MAX_PHOTOS) {
            part.file.resume();
            continue;
          }
          files.push(await saveImage(part));
        } else if (part.fieldname === 'note' && typeof part.value === 'string') {
          note = part.value.slice(0, GALLERY_NOTE_MAX);
        }
      }
      if (!files.length) throw validation('Add at least one photo');
      const caption = galleryCaption(id, note);
      let messageId: number;
      try {
        messageId = await postAlbum('gallery', files.map(imagePath), caption);
      } catch (err) {
        if (err instanceof GroupNotConfiguredError) throw validation('The studio group is not connected yet');
        req.log.error({ err }, 'gallery post failed');
        throw new AppError(502, 'INTERNAL', "Couldn't post to the group — please try again");
      }
      markGalleryPosted(id, messageId);
      return { posted: files.length };
    } finally {
      await Promise.all(files.map(removeUpload));
    }
  });

  studio.delete('/classes/:id/cover', async (req): Promise<ClassDto> => {
    const { id } = IdParams.parse(req.params);
    const { dto, oldFile } = setClassCover(id, null, req.actor);
    if (oldFile) await removeUpload(oldFile);
    return dto;
  });

  /* ---------- профиль преподавателя ---------- */

  studio.get('/teachers/:id/profile', async (req): Promise<TeacherProfileEditDto> => {
    const { id } = IdParams.parse(req.params);
    return getTeacherEdit(id, req.actor);
  });

  studio.patch('/teachers/:id/profile', async (req): Promise<TeacherProfileEditDto> => {
    const { id } = IdParams.parse(req.params);
    return updateTeacherProfile(id, TeacherProfileBody.parse(req.body), req.actor);
  });

  studio.post('/teachers/:id/photo', async (req): Promise<TeacherProfileEditDto> => {
    const { id } = IdParams.parse(req.params);
    const file = await readPhoto(req);
    try {
      const { dto, oldFile } = setTeacherPhoto(id, file, req.actor);
      if (oldFile) await removeUpload(oldFile);
      return dto;
    } catch (err) {
      await removeUpload(file);
      throw err;
    }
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
