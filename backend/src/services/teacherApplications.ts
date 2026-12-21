/**
 * Заявки «стать учителем»: ученик заполняет короткую форму, админы студии и админы группы
 * принимают или отклоняют (в приложении или кнопками в личке бота).
 * Принятая заявка делает человека учителем и заполняет его карточку: имя, био, языки, стили, опыт.
 */
import type { TeacherApplicationDto, TeacherApplicationInput } from '@yoga/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { teacherApplications, teachers, users, type TeacherApplication } from '../db/schema.js';
import { AppError, notFound } from '../lib/errors.js';
import { grantTeacher, teacherIdFor } from './team.js';

const toDto = (a: TeacherApplication, u?: { username: string | null; photoUrl: string | null }): TeacherApplicationDto => ({
  id: a.id,
  userId: a.userId,
  name: a.name,
  username: u?.username ?? null,
  photoUrl: u?.photoUrl ?? null,
  styles: a.styles,
  languages: a.languages,
  about: a.about,
  experience: a.experience,
  status: a.status,
  createdAt: a.createdAt.toISOString(),
  decidedAt: a.decidedAt?.toISOString() ?? null,
});

function withUser(a: TeacherApplication): TeacherApplicationDto {
  const u = db.select({ username: users.username, photoUrl: users.photoUrl }).from(users).where(eq(users.id, a.userId)).get();
  return toDto(a, u);
}

/** Последняя заявка пользователя (чтобы показать «на рассмотрении» или «отклонена»). */
export function myApplication(userId: number): TeacherApplicationDto | null {
  const a = db
    .select()
    .from(teacherApplications)
    .where(eq(teacherApplications.userId, userId))
    .orderBy(desc(teacherApplications.id))
    .get();
  return a ? withUser(a) : null;
}

/** Подать заявку. Учителю и админу — не нужно; вторая заявка, пока первая не рассмотрена, — нельзя. */
export function submitApplication(userId: number, input: TeacherApplicationInput): TeacherApplicationDto {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) throw notFound('User not found');
  if (user.role !== 'student') throw new AppError(409, 'CONFLICT', 'You already teach at the studio 🙂');
  const pending = db
    .select({ id: teacherApplications.id })
    .from(teacherApplications)
    .where(and(eq(teacherApplications.userId, userId), eq(teacherApplications.status, 'pending')))
    .get();
  if (pending) throw new AppError(409, 'CONFLICT', 'Your application is already with the studio — we’ll reply in Telegram.');
  const row = db
    .insert(teacherApplications)
    .values({
      userId,
      name: input.name,
      styles: input.styles,
      languages: input.languages,
      about: input.about,
      experience: input.experience ?? null,
    })
    .returning()
    .get();
  return withUser(row);
}

export function listPendingApplications(): TeacherApplicationDto[] {
  return db
    .select()
    .from(teacherApplications)
    .where(eq(teacherApplications.status, 'pending'))
    .orderBy(asc(teacherApplications.id))
    .all()
    .map(withUser);
}

export function getApplication(id: number): TeacherApplicationDto {
  const a = db.select().from(teacherApplications).where(eq(teacherApplications.id, id)).get();
  if (!a) throw notFound('Application not found');
  return withUser(a);
}

export type DecideResult =
  | { kind: 'decided'; application: TeacherApplicationDto }
  /** Уже рассмотрена (например, другим админом) */
  | { kind: 'already'; application: TeacherApplicationDto };

/** Принять или отклонить. Принять — выдать роль и заполнить пустые поля карточки учителя из заявки. */
export function decideApplication(id: number, approve: boolean, deciderId: number): DecideResult {
  const a = db.select().from(teacherApplications).where(eq(teacherApplications.id, id)).get();
  if (!a) throw notFound('Application not found');
  if (a.status !== 'pending') return { kind: 'already', application: withUser(a) };

  db.transaction((tx) => {
    tx.update(teacherApplications)
      .set({ status: approve ? 'approved' : 'rejected', decidedAt: new Date(), decidedBy: deciderId })
      .where(eq(teacherApplications.id, id))
      .run();
  });

  if (approve) {
    grantTeacher(a.userId);
    const teacherId = teacherIdFor(a.userId);
    const card = teacherId ? db.select().from(teachers).where(eq(teachers.id, teacherId)).get() : undefined;
    if (card) {
      db.update(teachers)
        .set({
          name: a.name,
          bio: card.bio || a.about,
          tagline: card.tagline || a.styles,
          languages: card.languages.length ? card.languages : a.languages,
          certifications: card.certifications.length || !a.experience ? card.certifications : [a.experience],
        })
        .where(eq(teachers.id, card.id))
        .run();
    }
  }
  return { kind: 'decided', application: getApplication(id) };
}

/** Кнопки заявки в личке админа: «ta:ok:<id>» / «ta:no:<id>» */
export const APPLICATION_CALLBACK_RE = /^ta:(ok|no):(\d+)$/;
export const applicationCallback = (approve: boolean, id: number) => `ta:${approve ? 'ok' : 'no'}:${id}`;
