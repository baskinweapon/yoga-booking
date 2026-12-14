import type { FastifyPluginAsync } from 'fastify';
import { authenticate } from '../middleware/auth.js';
import { adminRoutes } from './admin.js';
import { membershipRoutes } from './memberships.js';
import { asanaRoutes } from './asanas.js';
import { classRoutes } from './classes.js';
import { meRoutes } from './me.js';
import { studioRoutes } from './studio.js';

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
 *   ── Teacher Studio (role teacher | admin; учитель — только свои занятия/асаны) ──
 *   GET    /studio/classes?scope=mine|all
 *   POST   /studio/classes   PATCH/DELETE /studio/classes/:id   GET /studio/classes/:id/attendees
 *   GET    /studio/locations   POST /studio/locations   PATCH /studio/locations/:id   POST /studio/locations/:id/active
 *   POST   /studio/asanas (multipart)   POST /studio/asanas/:id/publish   DELETE /studio/asanas/:id
 *   ── admin (ADMIN_IDS) ──
 *   GET/POST /admin/team   DELETE /admin/team/:userId
 *   GET/POST /admin/invites   DELETE /admin/invites/:token
 *   GET /admin/students   GET/POST /admin/memberships   DELETE /admin/memberships/:id
 */
export const apiRoutes: FastifyPluginAsync = async (app) => {
  app.decorateRequest('user', null as never);
  app.decorateRequest('isAdmin', false);
  app.decorateRequest('isStaff', false);
  app.decorateRequest('actor', null as never);
  app.addHook('onRequest', authenticate);

  await app.register(meRoutes);
  await app.register(classRoutes);
  await app.register(asanaRoutes);
  await app.register(studioRoutes, { prefix: '/studio' });
  await app.register(adminRoutes, { prefix: '/admin' });
  await app.register(membershipRoutes, { prefix: '/admin' });
};
