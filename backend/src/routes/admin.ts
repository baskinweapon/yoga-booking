/**
 * Только admin (ADMIN_IDS): команда преподавателей и инвайты.
 */
import type { InviteDto, TeamMemberDto } from '@yoga/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notifyTeacherWelcome } from '../bot/notify.js';
import { requireAdmin } from '../middleware/auth.js';
import { createInvite, grantTeacherByUsername, listActiveInvites, listTeam, revokeInvite, revokeTeacher } from '../services/team.js';
import { background } from './common.js';

const UserParams = z.object({ userId: z.coerce.number().int().positive() });
const TokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{10,64}$/, 'Invalid invite') });
const GrantBody = z.object({ username: z.string().trim().min(1, 'username is required').max(64) });

export const adminRoutes: FastifyPluginAsync = async (admin) => {
  admin.addHook('preHandler', requireAdmin);

  admin.get('/team', async (): Promise<TeamMemberDto[]> => listTeam());

  /** Выдать роль teacher по @username (человек уже открывал бота или приложение). */
  admin.post('/team', async (req, reply): Promise<TeamMemberDto> => {
    const { username } = GrantBody.parse(req.body);
    const member = grantTeacherByUsername(username);
    background(notifyTeacherWelcome(member.userId), req.log);
    reply.status(201);
    return member;
  });

  admin.delete('/team/:userId', async (req) => {
    const { userId } = UserParams.parse(req.params);
    revokeTeacher(userId);
    return { revoked: true };
  });

  admin.get('/invites', async (): Promise<InviteDto[]> => listActiveInvites());

  /** Одноразовая ссылка t.me/<bot>?start=invite_<token> (действует 7 дней). */
  admin.post('/invites', async (req, reply): Promise<InviteDto> => {
    reply.status(201);
    return createInvite(req.user.id);
  });

  admin.delete('/invites/:token', async (req) => {
    const { token } = TokenParams.parse(req.params);
    revokeInvite(token);
    return { revoked: true };
  });
};
