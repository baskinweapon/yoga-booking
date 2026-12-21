/**
 * Авторизация Mini App.
 *  1. `Authorization: tma <Telegram.WebApp.initData>` — подпись проверяется HMAC-SHA256
 *     (ключ = HMAC_SHA256("WebAppData", BOT_TOKEN)), плюс свежесть auth_date.
 *  2. Пользователь создаётся/обновляется в users (id, username, first_name, photo_url, role …).
 *  3. Роль: student / teacher / admin (admin — только id из ADMIN_IDS).
 *  4. Управлять командой (заявки, учителя, приглашения) могут admin и админы Telegram-группы студии.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import type { User, UserRole } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { InitDataError, validateInitData } from '../lib/init-data.js';
import { canManageTeam } from '../services/groupAdmins.js';
import { teacherIdFor } from '../services/team.js';
import { upsertTelegramUser } from '../services/users.js';

/** Кто выполняет действие — для проверки прав на занятия и асаны. */
export interface Actor {
  id: number;
  role: UserRole;
  /** Карточка преподавателя, связанная с аккаунтом */
  teacherId: number | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: User;
    isAdmin: boolean;
    /** teacher или admin */
    isStaff: boolean;
    /** admin или админ группы студии: заявки «стать учителем», учителя, приглашения */
    canManageTeam: boolean;
    actor: Actor;
  }
}

export const isAdminId = (id: number) => config.adminIds.has(id);

export async function authenticate(req: FastifyRequest): Promise<void> {
  const header = req.headers.authorization ?? '';
  const spaceAt = header.indexOf(' ');
  const scheme = spaceAt > 0 ? header.slice(0, spaceAt) : header;
  const value = spaceAt > 0 ? header.slice(spaceAt + 1).trim() : '';

  if (scheme === 'tma' && value) {
    try {
      const data = validateInitData(value, config.BOT_TOKEN, config.INIT_DATA_MAX_AGE_SEC);
      req.user = upsertTelegramUser(data.user);
    } catch (err) {
      if (err instanceof InitDataError) {
        // Причина без самих данных: подпись, срок, user…
        req.log.warn({ reason: err.message, initDataLength: value.length }, 'initData rejected');
        throw new AppError(401, 'UNAUTHORIZED', 'Your session has expired. Please reopen the app from Telegram.');
      }
      throw err;
    }
  } else if (scheme === 'dev' && config.devAuthBypass) {
    // Только NODE_ENV=development + DEV_AUTH_BYPASS=true (config запрещает это в production).
    const id = Number(value) || 1;
    req.user = upsertTelegramUser({ id, first_name: `Dev ${id}`, username: `dev${id}` });
  } else {
    // Нет initData: приложение открыто не как Mini App (обычная ссылка / браузер)
    req.log.warn({ scheme: scheme || 'none', origin: req.headers.origin ?? null }, 'request without Telegram initData');
    throw new AppError(401, 'UNAUTHORIZED', 'Please open the app from Telegram.');
  }

  const role = req.user.role;
  req.isAdmin = role === 'admin';
  req.isStaff = role === 'admin' || role === 'teacher';
  req.actor = { id: req.user.id, role, teacherId: req.isStaff ? teacherIdFor(req.user.id) : null };
  req.canManageTeam = req.isAdmin || (await canManageTeam(req.user.id));
}

export async function requireAdmin(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.isAdmin) throw new AppError(403, 'FORBIDDEN', 'This area is for studio admins only.');
}

export async function requireTeamManager(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.canManageTeam) throw new AppError(403, 'FORBIDDEN', 'Only studio admins and admins of the studio group can manage the team.');
}

export async function requireStaff(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.isStaff) throw new AppError(403, 'FORBIDDEN', 'Teacher Studio is for our teachers only.');
}
