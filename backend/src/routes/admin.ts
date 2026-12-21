/**
 * Команда преподавателей, инвайты и заявки «стать учителем».
 * Доступ: admin (ADMIN_IDS) и админы Telegram-группы студии.
 */
import type { InviteDto, TeacherApplicationDto, TeamMemberDto } from '@yoga/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { notifyApplicationDecision, notifyTeacherWelcome } from '../bot/notify.js';
import { requireTeamManager } from '../middleware/auth.js';
import { decideApplication, listPendingApplications } from '../services/teacherApplications.js';
import { createInvite, grantTeacherByUsername, listActiveInvites, listTeam, revokeInvite, revokeTeacher } from '../services/team.js';
import { background } from './common.js';

const UserParams = z.object({ userId: z.coerce.number().int().positive() });
const TokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{10,64}$/, 'Invalid invite') });
const IdParams = z.object({ id: z.coerce.number().int().positive() });
const DecisionBody = z.object({ approve: z.boolean() });
const GrantBody = z.object({ username: z.string().trim().min(1, 'username is required').max(64) });

export const adminRoutes: FastifyPluginAsync = async (admin) => {
  admin.addHook('preHandler', requireTeamManager);

  admin.get('/applications', async (): Promise<TeacherApplicationDto[]> => listPendingApplications());

  /** Принять / отклонить заявку. Ответ ученику — в личку бота. */
  admin.post('/applications/:id/decision', async (req): Promise<TeacherApplicationDto> => {
    const { id } = IdParams.parse(req.params);
    const { approve } = DecisionBody.parse(req.body);
    const r = decideApplication(id, approve, req.user.id);
    if (r.kind === 'decided') background(notifyApplicationDecision(r.application.userId, approve), req.log);
    return r.application;
  });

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
