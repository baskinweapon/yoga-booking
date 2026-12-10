import type { ClassDto, StyleDto, TeacherDto } from '@yoga/shared';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { classes, styles, teachers, type Style, type Teacher, type YogaClass } from '../db/schema.js';

export interface ClassRow {
  c: YogaClass;
  s: Style;
  t: Teacher;
  bookedCount: number;
  mine: number;
}

export const toStyleDto = (s: Style): StyleDto => ({
  id: s.id,
  slug: s.slug,
  name: s.name,
  description: s.description,
  color: s.color,
});

export const toTeacherDto = (t: Teacher): TeacherDto => ({
  id: t.id,
  name: t.name,
  bio: t.bio,
  photoUrl: t.photoUrl,
});

export const toClassDto = (r: ClassRow): ClassDto => ({
  id: r.c.id,
  title: r.c.title,
  description: r.c.description,
  startsAt: r.c.startsAt.toISOString(),
  durationMin: r.c.durationMin,
  capacity: r.c.capacity,
  location: r.c.location,
  level: r.c.level,
  matsProvided: r.c.matsProvided,
  status: r.c.status,
  cancelReason: r.c.cancelReason,
  style: toStyleDto(r.s),
  teacher: toTeacherDto(r.t),
  bookedCount: r.bookedCount,
  freeSpots: Math.max(0, r.c.capacity - r.bookedCount),
  isBookedByMe: r.mine === 1,
});

/** Кол-во активных записей на занятие (коррелированный подзапрос). */
export const bookedCountSql = sql<number>`(select count(*) from bookings b where b.class_id = ${classes.id} and b.status = 'active')`.mapWith(Number);

export const isMineSql = (userId: number) =>
  sql<number>`exists(select 1 from bookings b where b.class_id = ${classes.id} and b.user_id = ${userId} and b.status = 'active')`.mapWith(Number);

/** Базовый select занятия со стилем, преподавателем и счётчиками. */
export function selectClassRows(userId: number) {
  return db
    .select({ c: classes, s: styles, t: teachers, bookedCount: bookedCountSql, mine: isMineSql(userId) })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id));
}
