import type { ClassDto, StyleDto, TeacherDto } from '@yoga/shared';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { classes, locations, styles, teachers, type Location, type Style, type Teacher, type YogaClass } from '../db/schema.js';
import { toLocationDto } from './locations.js';
import { classWeather } from './weather.js';
import { config } from '../config.js';

/** Имя файла в uploads → публичный URL */
export const uploadUrl = (file: string | null) => (file ? `${config.publicUrl}/uploads/${encodeURIComponent(file)}` : null);

export interface ClassRow {
  c: YogaClass;
  s: Style;
  t: Teacher;
  l: Location | null;
  bookedCount: number;
  mine: number;
  own: number;
  /** Кол-во в листе ожидания */
  wl: number;
  /** Моё место в очереди, 0 — не в очереди */
  pos: number;
  /** Моя запись оплачена абонементом (1) или в студии (0) */
  paid?: number;
  /** Преподаватель отметил мою оплату (1) */
  paidMark?: number;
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
  tagline: t.tagline,
});

export const toClassDto = (r: ClassRow): ClassDto => ({
  id: r.c.id,
  title: r.c.title,
  description: r.c.description,
  startsAt: r.c.startsAt.toISOString(),
  durationMin: r.c.durationMin,
  capacity: r.c.capacity,
  location: r.l?.name ?? r.c.location,
  place: r.l ? toLocationDto(r.l) : null,
  level: r.c.level,
  matsProvided: r.c.matsProvided,
  status: r.c.status,
  cancelReason: r.c.cancelReason,
  style: toStyleDto(r.s),
  teacher: toTeacherDto(r.t),
  bookedCount: r.bookedCount,
  freeSpots: Math.max(0, r.c.capacity - r.bookedCount),
  isBookedByMe: r.mine === 1,
  isOwn: r.own === 1,
  waitlistCount: r.wl,
  myWaitlistPosition: r.pos > 0 ? r.pos : null,
  seriesId: r.c.seriesId,
  languages: r.c.languages,
  price: r.c.price,
  myPayment: r.mine ? (r.c.price === 0 ? 'free' : r.paid ? 'pass' : 'studio') : null,
  kind: r.c.kind,
  coverUrl: uploadUrl(r.c.coverUrl),
  deposit: r.c.deposit,
  // Платёжные реквизиты учителя — только тому, кто записан на платное
  payTo: r.mine === 1 && r.c.price !== 0 && !r.paid && !r.paidMark ? r.t.paymentNote : null,
  paidConfirmed: r.mine === 1 && r.paidMark === 1,
  weather: r.c.status === 'scheduled' ? classWeather(r.l, r.c.startsAt, r.c.durationMin) : null,
});

/** Кол-во активных записей на занятие (коррелированный подзапрос). */
export const bookedCountSql = sql<number>`(select count(*) from bookings b where b.class_id = ${classes.id} and b.status = 'active')`.mapWith(Number);

export const isMineSql = (userId: number) =>
  sql<number>`exists(select 1 from bookings b where b.class_id = ${classes.id} and b.user_id = ${userId} and b.status = 'active')`.mapWith(Number);

/** Моя активная запись списана с абонемента */
export const isPaidSql = (userId: number) =>
  sql<number>`exists(select 1 from bookings b where b.class_id = ${classes.id} and b.user_id = ${userId} and b.status = 'active' and b.membership_id is not null)`.mapWith(Number);

/** Преподаватель отметил оплату моей активной записи */
export const isPaidMarkSql = (userId: number) =>
  sql<number>`exists(select 1 from bookings b where b.class_id = ${classes.id} and b.user_id = ${userId} and b.status = 'active' and b.paid_at is not null)`.mapWith(Number);

/** Сколько человек ждёт места. */
export const waitlistCountSql = sql<number>`(select count(*) from waitlist w where w.class_id = ${classes.id} and w.status = 'waiting')`.mapWith(Number);

/** Моё место в очереди (по времени вступления), 0 — я не в очереди. */
export const myWaitlistPosSql = (userId: number) =>
  sql<number>`(select count(*) from waitlist w2 join waitlist me on me.class_id = w2.class_id
    where me.class_id = ${classes.id} and me.user_id = ${userId} and me.status = 'waiting' and w2.status = 'waiting'
      and (w2.created_at < me.created_at or (w2.created_at = me.created_at and w2.id <= me.id)))`.mapWith(Number);

/** «Своё» занятие: создано пользователем или он его ведёт. */
export const isOwnSql = (userId: number) =>
  sql<number>`(coalesce(${classes.createdBy} = ${userId}, 0) or coalesce(${teachers.telegramId} = ${userId}, 0))`.mapWith(Number);

/** Базовый select занятия со стилем, преподавателем, локацией и счётчиками. */
export function selectClassRows(userId: number) {
  return db
    .select({
      c: classes,
      s: styles,
      t: teachers,
      l: locations,
      bookedCount: bookedCountSql,
      mine: isMineSql(userId),
      own: isOwnSql(userId),
      wl: waitlistCountSql,
      pos: myWaitlistPosSql(userId),
      paid: isPaidSql(userId),
      paidMark: isPaidMarkSql(userId),
    })
    .from(classes)
    .innerJoin(styles, eq(classes.styleId, styles.id))
    .innerJoin(teachers, eq(classes.teacherId, teachers.id))
    .leftJoin(locations, eq(classes.locationId, locations.id));
}
