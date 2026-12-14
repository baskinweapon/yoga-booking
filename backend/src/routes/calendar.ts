/**
 * Публичный .ics одного занятия — «Добавить в календарь» (Apple / Outlook / Android).
 * Без авторизации: Telegram (downloadFile) и системный календарь открывают ссылку сами,
 * а в файле нет ничего, чего не видно в расписании.
 *   GET /api/calendar/class/<id>.ics
 */
import type { FastifyPluginAsync } from 'fastify';
import { eq } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { classes, locations, styles, teachers } from '../db/schema.js';
import { buildIcs } from '../lib/ics.js';
import { mapsHref } from '../services/locations.js';

export const calendarRoutes: FastifyPluginAsync = async (app) => {
  app.get('/class/:file', async (req, reply) => {
    const m = /^(\d{1,10})\.ics$/.exec((req.params as { file: string }).file);
    if (!m) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Not found' });
    const row = db
      .select({ c: classes, s: styles, t: teachers, l: locations })
      .from(classes)
      .innerJoin(styles, eq(classes.styleId, styles.id))
      .innerJoin(teachers, eq(classes.teacherId, teachers.id))
      .leftJoin(locations, eq(classes.locationId, locations.id))
      .where(eq(classes.id, Number(m[1])))
      .get();
    if (!row) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Class not found' });

    const { c, s, t, l } = row;
    const name = c.title ?? s.name;
    const place = l ? [l.name, l.address].filter(Boolean).join(', ') : (c.location ?? undefined);
    const maps = l ? mapsHref(l) : null;
    const description = [
      `${name} with ${t.name} · ${config.STUDIO_NAME}`,
      l?.notes ?? null,
      c.matsProvided ? 'Mats & props provided.' : 'Bring your own mat.',
      maps ? `Map: ${maps}` : null,
      `Manage your booking: ${config.WEBAPP_URL}`,
    ]
      .filter(Boolean)
      .join('\n');

    const ics = buildIcs({
      uid: `class-${c.id}@${new URL(config.WEBAPP_URL).hostname}`,
      start: c.startsAt,
      end: new Date(c.startsAt.getTime() + c.durationMin * 60_000),
      summary: `${name} · ${config.STUDIO_NAME}`,
      description,
      location: place,
      url: maps ?? undefined,
      cancelled: c.status === 'cancelled',
      alarmMinutes: 60,
    });
    return reply
      .header('Content-Type', 'text/calendar; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="yoga-class-${c.id}.ics"`)
      .header('Cache-Control', 'no-cache')
      .send(ics);
  });
};
