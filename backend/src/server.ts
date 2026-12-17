import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import type { ApiErrorBody, ApiErrorCode } from '@yoga/shared';
import Fastify from 'fastify';
import { mkdirSync } from 'node:fs';
import { z } from 'zod';
import { config } from './config.js';
import { AppError } from './lib/errors.js';
import { onLogError } from './lib/alerts.js';
import { health } from './lib/health.js';
import { apiRoutes } from './routes/index.js';
import { calendarRoutes } from './routes/calendar.js';

export async function buildServer() {
  mkdirSync(config.uploadsDir, { recursive: true });

  const app = Fastify({
    logger: {
      level: config.isDev ? 'debug' : 'info',
      redact: ['req.headers.authorization'],
      // всё уровня error и выше — тревога админу в Telegram (с ограничением частоты)
      hooks: {
        logMethod(args, method, level) {
          if (level >= 50) onLogError(args);
          return method.apply(this, args);
        },
      },
    },
    trustProxy: true,
    bodyLimit: 64 * 1024,
  });

  await app.register(cors, {
    // В dev — любой origin; в проде — только CORS_ORIGIN (GitHub Pages).
    origin: config.corsOrigins.length ? config.corsOrigins : config.isDev,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 86_400,
  });

  await app.register(multipart, {
    limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 2, fields: 12, fieldSize: 16 * 1024 },
  });

  // Фото асан: публичные, имена — случайные UUID.
  await app.register(fastifyStatic, {
    root: config.uploadsDir,
    prefix: '/uploads/',
    index: false,
    list: false,
    dotfiles: 'deny',
    maxAge: '30d',
    immutable: true,
  });

  app.setErrorHandler((err, req, reply) => {
    let status = 500;
    let body: ApiErrorBody = { code: 'INTERNAL', message: 'Something went wrong. Please try again.' };

    if (err instanceof AppError) {
      status = err.statusCode;
      body = { code: err.code, message: err.message };
    } else if (err instanceof z.ZodError) {
      status = 400;
      const issue = err.issues[0];
      const field = issue?.path.join('.');
      // Свои сообщения схем — как есть; общие сообщения Zod — с именем поля.
      const message = !issue
        ? 'Invalid request'
        : issue.message.startsWith('Invalid input') && field
          ? issue.message.includes('received undefined')
            ? `${field} is required`
            : `${field}: ${issue.message}`
          : issue.message;
      body = { code: 'VALIDATION', message };
    } else if (
      typeof err === 'object' && err !== null && 'statusCode' in err &&
      typeof err.statusCode === 'number' && err.statusCode < 500
    ) {
      status = err.statusCode;
      const code: ApiErrorCode = status === 413 ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION';
      const message = status === 413 ? `Photo must be under ${config.MAX_UPLOAD_MB} MB` : err instanceof Error ? err.message : 'Bad request';
      body = { code, message };
    }

    if (status >= 500) req.log.error({ err }, 'unhandled error');
    reply.status(status).send(body);
  });

  // для сторожа и внешнего мониторинга: 503, если база или бот не в порядке
  app.get('/health', async (_req, reply) => {
    const h = health();
    return reply.status(h.ok ? 200 : 503).send(h);
  });
  // Публичный .ics — вне apiRoutes (там проверка подписи Telegram)
  await app.register(calendarRoutes, { prefix: '/api/calendar' });
  await app.register(apiRoutes, { prefix: '/api' });

  return app;
}
