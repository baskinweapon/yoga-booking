/**
 * Авторизация Mini App.
 *  1. `Authorization: tma <Telegram.WebApp.initData>` — подпись проверяется HMAC-SHA256
 *     (ключ = HMAC_SHA256("WebAppData", BOT_TOKEN)), плюс свежесть auth_date.
 *  2. Пользователь создаётся/обновляется в users (id, username, first_name, photo_url …).
 *  3. isAdmin = id ∈ ADMIN_IDS.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import type { User } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { InitDataError, validateInitData } from '../lib/init-data.js';
import { upsertTelegramUser } from '../services/users.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: User;
    isAdmin: boolean;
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
        req.log.debug({ reason: err.message }, 'initData rejected');
        throw new AppError(401, 'UNAUTHORIZED', 'Your session has expired. Please reopen the app from Telegram.');
      }
      throw err;
    }
  } else if (scheme === 'dev' && config.devAuthBypass) {
    // Только NODE_ENV=development + DEV_AUTH_BYPASS=true (config запрещает это в production).
    const id = Number(value) || 1;
    req.user = upsertTelegramUser({ id, first_name: `Dev ${id}`, username: `dev${id}` });
  } else {
    throw new AppError(401, 'UNAUTHORIZED', 'Please open the app from Telegram.');
  }

  req.isAdmin = isAdminId(req.user.id);
}

export async function requireAdmin(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.isAdmin) throw new AppError(403, 'FORBIDDEN', 'This area is for studio admins only.');
}
