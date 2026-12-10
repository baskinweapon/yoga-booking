import type { FastifyReply, FastifyRequest } from 'fastify';
import { InitDataError, validateInitData } from '../auth/init-data.js';
import { config } from '../config.js';
import type { User } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { upsertTelegramUser } from '../services/users.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: User;
    isAdmin: boolean;
  }
}

/**
 * onRequest-хук для всех /api/* роутов.
 * Ожидает `Authorization: tma <Telegram.WebApp.initData>`.
 */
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
      if (err instanceof InitDataError) throw new AppError(401, 'UNAUTHORIZED', err.message);
      throw err;
    }
  } else if (scheme === 'dev' && config.devAuthBypass) {
    const id = Number(value) || 1;
    req.user = upsertTelegramUser({ id, first_name: `Dev ${id}`, username: `dev${id}` });
  } else {
    throw new AppError(401, 'UNAUTHORIZED', 'Откройте приложение из Telegram');
  }

  req.isAdmin = config.adminIds.has(req.user.id);
}

export async function requireAdmin(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.isAdmin) throw new AppError(403, 'FORBIDDEN', 'Доступно только администраторам');
}
