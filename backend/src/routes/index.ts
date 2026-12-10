import type { FastifyPluginAsync } from 'fastify';
import { authenticate } from '../middleware/auth.js';
import { adminRoutes } from './admin.js';
import { asanaRoutes } from './asanas.js';
import { classRoutes } from './classes.js';
import { meRoutes } from './me.js';

/**
 * /api/*  — всё требует валидный initData (onRequest authenticate).
 *
 *   GET    /me                          профиль + isAdmin + активные записи
 *   GET    /me/bookings                 активные записи
 *   POST   /me/write-access             пользователь разрешил боту писать в личку
 *   GET    /styles, /teachers           справочники для фильтров
 *   GET    /classes?from&days&styleId&teacherId
 *   GET    /classes/:id
 *   POST   /classes/:id/book            записаться
 *   DELETE /classes/:id/book            отменить запись
 *   GET    /asanas, /asanas/:id         Asana Lab
 *   ── admin (ADMIN_IDS) ──
 *   POST   /admin/classes   PATCH/DELETE /admin/classes/:id   GET /admin/classes/:id/attendees
 *   POST   /admin/asanas (multipart)    POST /admin/asanas/:id/publish   DELETE /admin/asanas/:id
 */
export const apiRoutes: FastifyPluginAsync = async (app) => {
  app.decorateRequest('user', null as never);
  app.decorateRequest('isAdmin', false);
  app.addHook('onRequest', authenticate);

  await app.register(meRoutes);
  await app.register(classRoutes);
  await app.register(asanaRoutes);
  await app.register(adminRoutes, { prefix: '/admin' });
};
