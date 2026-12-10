/**
 * Команда студии: роль teacher, карточки преподавателей и одноразовые инвайты.
 *
 * У каждого пользователя с ролью teacher есть карточка в `teachers` (telegram_id = users.id):
 * её имя видят ученики в расписании, а по ней определяется «своё» занятие.
 */
import type { InviteDto, TeamMemberDto } from '@yoga/shared';
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { botStartLink } from '../bot/instance.js';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { classes, invites, teachers, users, type Invite, type User } from '../db/schema.js';
import { AppError, notFound, validation } from '../lib/errors.js';
import { displayName } from './users.js';

export const INVITE_PREFIX = 'invite_';
const INVITE_TTL_DAYS = 7;

export function teacherIdFor(userId: number): number | null {
  return db.select({ id: teachers.id }).from(teachers).where(eq(teachers.telegramId, userId)).get()?.id ?? null;
}

/** Карточка преподавателя для аккаунта: создаётся при первой выдаче роли, при повторной — активируется. */
export function ensureTeacherCard(user: User): number {
  const existing = db.select().from(teachers).where(eq(teachers.telegramId, user.id)).get();
  if (existing) {
    if (!existing.isActive) db.update(teachers).set({ isActive: true }).where(eq(teachers.id, existing.id)).run();
    return existing.id;
  }
  return db
    .insert(teachers)
    .values({ name: displayName(user), photoUrl: user.photoUrl, telegramId: user.id })
    .returning({ id: teachers.id })
    .get().id;
}

function getUserOrThrow(userId: number): User {
  const u = db.select().from(users).where(eq(users.id, userId)).get();
  if (!u) throw notFound('User not found');
  return u;
}

/** Выдать роль teacher. Админа не понижаем (он и так может всё). */
export function grantTeacher(userId: number): TeamMemberDto {
  const user = getUserOrThrow(userId);
  if (user.role === 'student') db.update(users).set({ role: 'teacher' }).where(eq(users.id, userId)).run();
  ensureTeacherCard(user);
  return memberDto(getUserOrThrow(userId));
}

/** По @username — человек должен хотя бы раз открыть бота или приложение. */
export function grantTeacherByUsername(raw: string): TeamMemberDto {
  const username = raw.trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, '');
  if (!/^[A-Za-z0-9_]{4,32}$/.test(username)) throw validation('Please enter a valid Telegram @username');
  const user = db
    .select()
    .from(users)
    .where(sql`lower(${users.username}) = ${username.toLowerCase()}`)
    .get();
  if (!user) {
    throw new AppError(
      404,
      'NOT_FOUND',
      `@${username} hasn't opened the studio app yet. Send them an invite link instead.`,
    );
  }
  return grantTeacher(user.id);
}

/** Снять роль teacher: занятия остаются в расписании, карточка скрывается из списка для новых занятий. */
export function revokeTeacher(userId: number): void {
  const user = getUserOrThrow(userId);
  if (user.role === 'admin') throw validation('Studio admins are managed through the server settings (ADMIN_IDS)');
  db.transaction((tx) => {
    tx.update(users).set({ role: 'student' }).where(eq(users.id, userId)).run();
    tx.update(teachers).set({ isActive: false }).where(eq(teachers.telegramId, userId)).run();
  });
}

function memberDto(u: User, upcoming = 0): TeamMemberDto {
  return {
    userId: u.id,
    firstName: u.firstName,
    lastName: u.lastName,
    username: u.username,
    photoUrl: u.photoUrl,
    role: u.role,
    teacherId: teacherIdFor(u.id),
    upcomingClasses: upcoming,
    locked: config.adminIds.has(u.id),
  };
}

export function listTeam(): TeamMemberDto[] {
  const members = db
    .select()
    .from(users)
    .where(inArray(users.role, ['teacher', 'admin']))
    .orderBy(desc(sql`${users.role} = 'admin'`), asc(users.firstName))
    .all();

  const now = new Date();
  const upcoming = new Map(
    db
      .select({ userId: teachers.telegramId, n: count() })
      .from(classes)
      .innerJoin(teachers, eq(classes.teacherId, teachers.id))
      .where(and(eq(classes.status, 'scheduled'), gte(classes.startsAt, now)))
      .groupBy(teachers.telegramId)
      .all()
      .map((r) => [r.userId, r.n]),
  );
  return members.map((u) => memberDto(u, upcoming.get(u.id) ?? 0));
}

/* ---------------- инвайты ---------------- */

const toInviteDto = (i: Invite): InviteDto => ({
  token: i.token,
  link: botStartLink(INVITE_PREFIX + i.token) ?? `${INVITE_PREFIX}${i.token}`,
  createdAt: i.createdAt.toISOString(),
  expiresAt: i.expiresAt.toISOString(),
});

export function createInvite(adminId: number): InviteDto {
  // 16 байт → 22 символа base64url; payload /start ≤ 64 символа [A-Za-z0-9_-]
  const token = randomBytes(16).toString('base64url');
  const row = db
    .insert(invites)
    .values({ token, createdBy: adminId, expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000) })
    .returning()
    .get();
  return toInviteDto(row);
}

export function listActiveInvites(): InviteDto[] {
  return db
    .select()
    .from(invites)
    .where(and(isNull(invites.usedAt), gt(invites.expiresAt, new Date())))
    .orderBy(desc(invites.createdAt))
    .all()
    .map(toInviteDto);
}

export function revokeInvite(token: string): void {
  db.delete(invites).where(and(eq(invites.token, token), isNull(invites.usedAt))).run();
}

export type RedeemResult = 'granted' | 'already' | 'invalid' | 'expired' | 'used';

/** /start invite_<token>: одноразово делает пользователя преподавателем. */
export function redeemInvite(token: string, user: User): RedeemResult {
  const result = db.transaction((tx): RedeemResult => {
    const inv = tx.select().from(invites).where(eq(invites.token, token)).get();
    if (!inv) return 'invalid';
    if (inv.usedAt) return inv.usedBy === user.id ? 'already' : 'used';
    if (inv.expiresAt.getTime() < Date.now()) return 'expired';
    // Уже в команде — ссылку не «сжигаем», её можно переслать другому.
    if (user.role !== 'student') return 'already';

    tx.update(invites).set({ usedAt: new Date(), usedBy: user.id }).where(eq(invites.token, token)).run();
    tx.update(users).set({ role: 'teacher' }).where(eq(users.id, user.id)).run();
    return 'granted';
  });
  if (result === 'granted' || result === 'already') ensureTeacherCard(getUserOrThrow(user.id));
  return result;
}
