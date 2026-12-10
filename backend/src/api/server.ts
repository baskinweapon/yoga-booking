import cors from '@fastify/cors';
import type { ApiErrorBody } from '@yoga/shared';
import Fastify from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { apiRoutes } from './routes.js';

export async function buildServer() {
  const app = Fastify({
    logger: {
      level: config.isDev ? 'debug' : 'info',
      redact: ['req.headers.authorization'],
    },
    trustProxy: true,
    bodyLimit: 64 * 1024,
  });

  await app.register(cors, {
    // В dev разрешаем любой origin; в проде — только CORS_ORIGIN (GitHub Pages).
    origin: config.corsOrigins.length ? config.corsOrigins : config.isDev,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 86_400,
  });

  app.setErrorHandler((err, req, reply) => {
    let status = 500;
    let body: ApiErrorBody = { code: 'INTERNAL', message: 'Что-то пошло не так. Попробуйте ещё раз.' };

    if (err instanceof AppError) {
      status = err.statusCode;
      body = { code: err.code, message: err.message };
    } else if (err instanceof z.ZodError) {
      status = 400;
      body = { code: 'VALIDATION', message: z.prettifyError(err) };
    } else if (
      typeof err === 'object' && err !== null && 'statusCode' in err &&
      typeof err.statusCode === 'number' && err.statusCode < 500
    ) {
      status = err.statusCode;
      body = { code: 'VALIDATION', message: err instanceof Error ? err.message : 'Bad request' };
    }

    if (status >= 500) req.log.error({ err }, 'unhandled error');
    reply.status(status).send(body);
  });

  app.get('/health', async () => ({ ok: true }));
  await app.register(apiRoutes, { prefix: '/api' });

  return app;
}
