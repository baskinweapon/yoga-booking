/**
 * Абонементы — только admin (ADMIN_IDS): деньги принимаются вне приложения, здесь — учёт.
 *   GET    /admin/students?q=       поиск учеников
 *   GET    /admin/memberships?all=1 абонементы (по умолчанию — действующие и недавние)
 *   POST   /admin/memberships       выдать абонемент (сразу оплачивает предстоящие записи «в студии»)
 *   DELETE /admin/memberships/:id   аннулировать
 */
import type { StudentDto, StudioMembershipDto } from '@yoga/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireAdmin } from '../middleware/auth.js';
import { isLocalDate } from '../lib/time.js';
import { createMembership, listStudioMemberships, searchStudents, voidMembership } from '../services/memberships.js';
import { IdParams, optionalText } from './common.js';

const localDate = z.string().refine(isLocalDate, 'Date must be YYYY-MM-DD');

const MembershipBody = z
  .object({
    userId: z.number().int().positive(),
    kind: z.enum(['pack', 'unlimited']),
    totalClasses: z.number().int().min(1).max(200).nullish(),
    startsOn: localDate,
    expiresOn: localDate,
    note: optionalText(200),
  })
  .refine((b) => b.kind === 'unlimited' || (b.totalClasses ?? 0) > 0, {
    message: 'A class pack needs a number of classes',
    path: ['totalClasses'],
  });

const StudentsQuery = z.object({ q: z.string().max(64).default('') });
const ListQuery = z.object({ all: z.stringbool().default(false) });

export const membershipRoutes: FastifyPluginAsync = async (r) => {
  r.addHook('preHandler', requireAdmin);

  r.get('/students', async (req): Promise<StudentDto[]> => searchStudents(StudentsQuery.parse(req.query).q));

  r.get('/memberships', async (req): Promise<StudioMembershipDto[]> =>
    listStudioMemberships({ all: ListQuery.parse(req.query).all }),
  );

  r.post('/memberships', async (req, reply) => {
    const body = MembershipBody.parse(req.body);
    const result = createMembership({ ...body, totalClasses: body.totalClasses ?? null }, req.user.id);
    reply.status(201);
    return result;
  });

  r.delete('/memberships/:id', async (req): Promise<StudioMembershipDto> => voidMembership(IdParams.parse(req.params).id));
};
