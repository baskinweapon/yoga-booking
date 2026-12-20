/**
 * Карточка учителя: публичный профиль, редактирование в Teacher Studio и подписки («следить за учителем»).
 */
import type { TeacherProfileDto, TeacherProfileEditDto, TeacherProfileInput } from '@yoga/shared';
import { and, asc, count, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { classes, styles, teacherFollows, teachers, users, type Teacher } from '../db/schema.js';
import { AppError, notFound } from '../lib/errors.js';
import type { Actor } from '../middleware/auth.js';
import { selectClassRows, toClassDto, toStyleDto, toTeacherDto } from './mappers.js';

const DAY = 86_400_000;

function getTeacher(id: number): Teacher {
  const t = db.select().from(teachers).where(eq(teachers.id, id)).get();
  if (!t) throw notFound('Teacher not found');
  return t;
}

export function getTeacherProfile(id: number, userId: number, now = Date.now()): TeacherProfileDto {
  const t = getTeacher(id);
  if (!t.isActive) throw notFound('Teacher not found');

  const upcoming = selectClassRows(userId)
    .where(
      and(
        eq(classes.teacherId, id),
        eq(classes.status, 'scheduled'),
        gte(classes.startsAt, new Date(now)),
        lt(classes.startsAt, new Date(now + 30 * DAY)),
      ),
    )
    .orderBy(asc(classes.startsAt))
    .limit(12)
    .all()
    .map(toClassDto);

  const taughtStyles = db
    .selectDistinct({ s: styles })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .where(and(eq(classes.teacherId, id), ne(classes.status, 'cancelled'), gte(classes.startsAt, new Date(now - 180 * DAY))))
    .orderBy(asc(styles.sortOrder), asc(styles.name))
    .all()
    .map((r) => toStyleDto(r.s));

  const classesTaught =
    db
      .select({ n: count() })
      .from(classes)
      .where(and(eq(classes.teacherId, id), eq(classes.status, 'scheduled'), lt(classes.startsAt, new Date(now))))
      .get()?.n ?? 0;

  const followers = db.select({ n: count() }).from(teacherFollows).where(eq(teacherFollows.teacherId, id)).get()?.n ?? 0;
  const isFollowing = !!db
    .select({ one: sql`1` })
    .from(teacherFollows)
    .where(and(eq(teacherFollows.teacherId, id), eq(teacherFollows.userId, userId)))
    .get();

  return {
    ...toTeacherDto(t),
    languages: t.languages,
    teachingSince: t.teachingSince,
    certifications: t.certifications,
    instagram: t.instagram,
    styles: taughtStyles,
    classesTaught,
    followers,
    isFollowing,
    upcoming,
  };
}

/* ---------------- редактирование ---------------- */

/** Учитель правит только свою карточку, admin — любую. */
export function assertCanEditTeacher(id: number, actor: Actor): Teacher {
  const t = getTeacher(id);
  if (actor.role !== 'admin' && actor.teacherId !== id) {
    throw new AppError(403, 'FORBIDDEN', 'You can only edit your own profile.');
  }
  return t;
}

export const toTeacherEditDto = (t: Teacher): TeacherProfileEditDto => ({
  ...toTeacherDto(t),
  languages: t.languages,
  teachingSince: t.teachingSince,
  certifications: t.certifications,
  instagram: t.instagram,
  paymentNote: t.paymentNote,
  notifyBookings: t.notifyBookings,
  dailyDigest: t.dailyDigest,
  hasAccount: t.telegramId !== null,
});

export function getTeacherEdit(id: number, actor: Actor): TeacherProfileEditDto {
  return toTeacherEditDto(assertCanEditTeacher(id, actor));
}

export function updateTeacherProfile(
  id: number,
  input: Required<Omit<TeacherProfileInput, 'notifyBookings' | 'dailyDigest'>> & Pick<TeacherProfileInput, 'notifyBookings' | 'dailyDigest'>,
  actor: Actor,
): TeacherProfileEditDto {
  assertCanEditTeacher(id, actor);
  const row = db
    .update(teachers)
    .set({
      name: input.name,
      tagline: input.tagline,
      bio: input.bio,
      languages: input.languages,
      teachingSince: input.teachingSince,
      certifications: input.certifications,
      instagram: input.instagram,
      paymentNote: input.paymentNote,
      // старые клиенты не присылают настройки уведомлений — не трогаем
      ...(input.notifyBookings ? { notifyBookings: input.notifyBookings } : {}),
      ...(input.dailyDigest !== undefined ? { dailyDigest: input.dailyDigest } : {}),
    })
    .where(eq(teachers.id, id))
    .returning()
    .get();
  return toTeacherEditDto(row!);
}

/** Файл фото в uploads, если фото загружено через приложение (иначе — внешняя ссылка). */
export function uploadedPhotoFile(photoUrl: string | null): string | null {
  const prefix = `${config.publicUrl}/uploads/`;
  return photoUrl?.startsWith(prefix) ? decodeURIComponent(photoUrl.slice(prefix.length)) : null;
}

/** Ставит новое фото; возвращает имя старого загруженного файла (удалить после ответа). */
export function setTeacherPhoto(id: number, file: string | null, actor: Actor): { dto: TeacherProfileEditDto; oldFile: string | null } {
  const t = assertCanEditTeacher(id, actor);
  const photoUrl = file ? `${config.publicUrl}/uploads/${encodeURIComponent(file)}` : null;
  const row = db.update(teachers).set({ photoUrl }).where(eq(teachers.id, id)).returning().get();
  return { dto: toTeacherEditDto(row!), oldFile: uploadedPhotoFile(t.photoUrl) };
}

/* ---------------- подписки ---------------- */

export function followTeacher(userId: number, teacherId: number): void {
  const t = getTeacher(teacherId);
  if (!t.isActive) throw notFound('Teacher not found');
  db.insert(teacherFollows).values({ userId, teacherId }).onConflictDoNothing().run();
}

export function unfollowTeacher(userId: number, teacherId: number): void {
  db.delete(teacherFollows)
    .where(and(eq(teacherFollows.userId, userId), eq(teacherFollows.teacherId, teacherId)))
    .run();
}

/** Подписчики учителя, которым бот может написать (без самого учителя и автора занятия). */
export function followersToNotify(teacherId: number, exclude: number[] = []): number[] {
  const own = db.select({ tg: teachers.telegramId }).from(teachers).where(eq(teachers.id, teacherId)).get()?.tg;
  const skip = new Set(own ? [...exclude, own] : exclude);
  return db
    .select({ id: users.id })
    .from(teacherFollows)
    .innerJoin(users, eq(teacherFollows.userId, users.id))
    .where(and(eq(teacherFollows.teacherId, teacherId), eq(users.canMessage, true)))
    .all()
    .map((r) => r.id)
    .filter((id) => !skip.has(id));
}
