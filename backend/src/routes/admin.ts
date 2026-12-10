import type { AsanaLevel, ClassDto, CreateAsanaResult } from '@yoga/shared';
import type { MultipartFile } from '@fastify/multipart';
import type { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { GroupNotConfiguredError } from '../bot/group.js';
import { notifyClassCancelled, notifyClassRescheduled } from '../bot/notify.js';
import { config } from '../config.js';
import { AppError, validation } from '../lib/errors.js';
import { isLocalDateTime } from '../lib/time.js';
import { requireAdmin } from '../middleware/auth.js';
import { createAsana, deleteAsana, getAsana, publishAsana, toAsanaDto } from '../services/asanas.js';
import { createClass, deleteOrCancelClass, listAttendees, updateClass } from '../services/classes.js';
import { background, IdParams, optionalText } from './common.js';

const ClassBody = z.object({
  styleId: z.number().int().positive(),
  teacherId: z.number().int().positive(),
  title: optionalText(80),
  description: optionalText(1000),
  startsAtLocal: z.string().refine(isLocalDateTime, 'startsAtLocal must be YYYY-MM-DDTHH:mm'),
  durationMin: z.number().int().min(15).max(480),
  capacity: z.number().int().min(1).max(500),
  location: optionalText(120),
  level: z.enum(['all', 'beginner', 'intermediate', 'advanced']).nullish().transform((v) => v ?? null),
  matsProvided: z.boolean().default(true),
});

const CancelBody = z.object({ reason: optionalText(300) }).optional();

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
        const parsed = z.array(z.string()).safeParse(JSON.parse(t));
        if (parsed.success) return parsed.data.map((s) => s.trim()).filter(Boolean);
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

/** Определяем формат по сигнатуре файла, а не по присланному mimetype. */
async function sniffImage(path: string): Promise<'jpg' | 'png' | 'webp' | null> {
  const fh = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(12), 0, 12, 0);
    if (bytesRead < 12) return null;
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    return null;
  } finally {
    await fh.close();
  }
}

/** Сохраняет загруженный файл в UPLOADS_DIR под случайным именем. Возвращает имя файла. */
async function saveImage(part: MultipartFile): Promise<string> {
  const id = randomUUID();
  const tmp = join(config.uploadsDir, `${id}.upload`);
  try {
    await pipeline(part.file, createWriteStream(tmp));
    if (part.file.truncated) throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Photo must be under ${config.MAX_UPLOAD_MB} MB`);
    const ext = await sniffImage(tmp);
    if (!ext) throw validation('Photo must be a JPEG, PNG or WebP image');
    const name = `${id}.${ext}`;
    await rename(tmp, join(config.uploadsDir, name));
    return name;
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

export const adminRoutes: FastifyPluginAsync = async (admin) => {
  admin.addHook('preHandler', requireAdmin);

  /* ---------- занятия ---------- */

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

  /** Без записей — удаляется; с записями — отменяется, а записавшимся уходит сообщение. */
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

  /* ---------- Asana Lab ---------- */

  /**
   * multipart/form-data: nameEn, nameSanskrit, description, alignmentTips, level?, publish?, photo?
   * Сохраняет асану и сразу публикует пост в топик TOPIC_ASANAS_ID.
   */
  admin.post('/asanas', async (req, reply): Promise<CreateAsanaResult> => {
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
            ? 'Saved, but the Asana Lab topic is not configured (GROUP_CHAT_ID / TOPIC_ASANAS_ID).'
            : 'Saved, but posting to the Asana Lab topic failed. You can retry from the admin panel.';
        req.log.error({ err }, 'asana post failed');
        return { asana: toAsanaDto(asana), posted: false, postError };
      }
    } catch (err) {
      // Асана не сохранена — не оставляем «осиротевший» файл.
      if (imageFile && !saved) {
        await unlink(join(config.uploadsDir, imageFile)).catch(() => undefined);
      }
      throw err;
    }
  });

  /** Повторная публикация (например, если топик настроили позже). */
  admin.post('/asanas/:id/publish', async (req) => {
    const { id } = IdParams.parse(req.params);
    try {
      await publishAsana(getAsana(id));
      return { posted: true };
    } catch (err) {
      if (err instanceof GroupNotConfiguredError) throw validation('Asana Lab topic is not configured');
      throw err;
    }
  });

  admin.delete('/asanas/:id', async (req) => {
    const { id } = IdParams.parse(req.params);
    await deleteAsana(id);
    return { deleted: true };
  });
};
