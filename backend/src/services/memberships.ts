/**
 * Абонементы с ручным учётом: ученик платит в студии (наличные, Bit, перевод),
 * админ заносит абонемент в приложение — дальше списание автоматическое.
 *
 * Правила:
 *  - занятие списывается при записи (bookings.membership_id) с подходящего абонемента:
 *    сначала безлимит, затем пакет с самым ранним сроком; день занятия должен попадать в срок;
 *  - «использовано» вычисляется, а не хранится: активные записи + поздние отмены
 *    (неявка — это активная запись с attendance = no_show, тоже считается).
 *    Отмена заранее или отмена занятия студией — занятие возвращается само;
 *  - нет абонемента — запись всё равно проходит, «оплата в студии».
 */
import type {
  AttendeePayment,
  MembershipDto,
  MembershipInput,
  MembershipStatus,
  StudentDto,
  StudioMembershipDto,
} from '@yoga/shared';
import { and, asc, desc, eq, gt, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { config } from '../config.js';
import { db } from '../db/client.js';
import { bookings, classes, memberships, users, type Membership } from '../db/schema.js';
import type { ClassKind } from '@yoga/shared';
import { AppError, notFound, validation } from '../lib/errors.js';
import { addDays, isLocalDate, todayLocal, utcToLocalDate } from '../lib/time.js';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Db = typeof db | Tx;

/** Сколько занятий списано с абонемента */
/** (записи на занятия, отменённые студией, остаются active — их не считаем: занятие возвращается) */
const usedSql = sql<number>`(select count(*) from bookings ub join classes uc on uc.id = ub.class_id where ub.membership_id = "memberships"."id" and uc.status = 'scheduled' and (ub.status = 'active' or ub.late_cancel = 1))`.mapWith(Number);

const classDay = (startsAt: Date) => utcToLocalDate(startsAt, config.STUDIO_TZ);

function statusOf(m: Membership, used: number, today: string): MembershipStatus {
  if (m.voidedAt) return 'void';
  if (today < m.startsOn) return 'upcoming';
  if (today > m.expiresOn) return 'expired';
  if (m.kind === 'pack' && used >= (m.totalClasses ?? 0)) return 'used_up';
  return 'active';
}

function toDto(m: Membership, used: number, today: string): MembershipDto {
  return {
    id: m.id,
    kind: m.kind,
    totalClasses: m.totalClasses,
    used,
    left: m.kind === 'pack' ? Math.max(0, (m.totalClasses ?? 0) - used) : null,
    startsOn: m.startsOn,
    expiresOn: m.expiresOn,
    status: statusOf(m, used, today),
    createdAt: m.createdAt.toISOString(),
  };
}

/**
 * Абонемент для новой записи на занятие (или null — оплата в студии).
 * Вызывается внутри транзакции записи — до вставки самой записи.
 */
export function pickMembership(
  tx: Db,
  userId: number,
  startsAt: Date,
  price: number | null = null,
  kind: ClassKind = 'class',
): number | null {
  if (price === 0) return null; // бесплатное занятие — абонемент не тратим
  if (kind !== 'class') return null; // мероприятия (воркшоп, ретрит) оплачиваются отдельно
  const day = classDay(startsAt);
  const rows = tx
    .select({ m: memberships, used: usedSql })
    .from(memberships)
    .where(
      and(
        eq(memberships.userId, userId),
        isNull(memberships.voidedAt),
        sql`${memberships.startsOn} <= ${day}`,
        sql`${memberships.expiresOn} >= ${day}`,
      ),
    )
    .orderBy(asc(memberships.expiresOn), asc(memberships.id))
    .all();
  const unlimited = rows.find((r) => r.m.kind === 'unlimited');
  if (unlimited) return unlimited.m.id;
  const pack = rows.find((r) => r.used < (r.m.totalClasses ?? 0));
  return pack?.m.id ?? null;
}

/**
 * Предстоящие записи «с оплатой в студии» — пробуем оплатить абонементом
 * (после покупки абонемента или аннулирования другого). Возвращает, сколько записей привязано.
 */
function applyToUnpaidBookings(tx: Db, userId: number, now: number): number {
  const unpaid = tx
    .select({ id: bookings.id, startsAt: classes.startsAt, price: classes.price, kind: classes.kind })
    .from(bookings)
    .innerJoin(classes, eq(bookings.classId, classes.id))
    .where(
      and(
        eq(bookings.userId, userId),
        eq(bookings.status, 'active'),
        isNull(bookings.membershipId),
        eq(classes.status, 'scheduled'),
        gt(classes.startsAt, new Date(now)),
      ),
    )
    .orderBy(asc(classes.startsAt))
    .all();
  let applied = 0;
  for (const b of unpaid) {
    const membershipId = pickMembership(tx, userId, b.startsAt, b.price, b.kind);
    if (!membershipId) continue;
    tx.update(bookings).set({ membershipId }).where(eq(bookings.id, b.id)).run();
    applied++;
  }
  return applied;
}

function validateInput(input: MembershipInput): void {
  if (!isLocalDate(input.startsOn) || !isLocalDate(input.expiresOn)) throw validation('Dates must be YYYY-MM-DD');
  if (input.expiresOn < input.startsOn) throw validation('The pass must end after it starts');
  if (input.expiresOn > addDays(input.startsOn, 400)) throw validation('A pass can last up to about a year');
  if (input.kind === 'pack') {
    const n = input.totalClasses ?? 0;
    if (!Number.isInteger(n) || n < 1 || n > 200) throw validation('A class pack needs 1–200 classes');
  }
}

export function createMembership(
  input: MembershipInput,
  actorId: number,
  now = Date.now(),
): { membership: StudioMembershipDto; appliedToBookings: number } {
  validateInput(input);
  const student = db.select({ id: users.id }).from(users).where(eq(users.id, input.userId)).get();
  if (!student) throw notFound('Student not found');

  const { id, applied } = db.transaction(
    (tx) => {
      const created = tx
        .insert(memberships)
        .values({
          userId: input.userId,
          kind: input.kind,
          totalClasses: input.kind === 'pack' ? input.totalClasses! : null,
          startsOn: input.startsOn,
          expiresOn: input.expiresOn,
          note: input.note?.trim() || null,
          createdBy: actorId,
        })
        .returning({ id: memberships.id })
        .get();
      return { id: created.id, applied: applyToUnpaidBookings(tx, input.userId, now) };
    },
    { behavior: 'immediate' },
  );
  return { membership: getStudioMembership(id, now), appliedToBookings: applied };
}

/** Аннулировать (ошибка, возврат денег). Предстоящие записи с него перекидываются на другой абонемент или в «оплату в студии». */
export function voidMembership(id: number, now = Date.now()): StudioMembershipDto {
  db.transaction(
    (tx) => {
      const m = tx.select().from(memberships).where(eq(memberships.id, id)).get();
      if (!m) throw notFound('Pass not found');
      if (m.voidedAt) throw new AppError(409, 'CONFLICT', 'This pass is already cancelled');
      tx.update(memberships).set({ voidedAt: new Date(now) }).where(eq(memberships.id, id)).run();
      const upcoming = tx
        .select({ id: bookings.id })
        .from(bookings)
        .innerJoin(classes, eq(bookings.classId, classes.id))
        .where(and(eq(bookings.membershipId, id), eq(bookings.status, 'active'), gt(classes.startsAt, new Date(now))))
        .all()
        .map((b) => b.id);
      if (upcoming.length) tx.update(bookings).set({ membershipId: null }).where(inArray(bookings.id, upcoming)).run();
      applyToUnpaidBookings(tx, m.userId, now);
    },
    { behavior: 'immediate' },
  );
  return getStudioMembership(id, now);
}

const studentCols = {
  id: users.id,
  firstName: users.firstName,
  lastName: users.lastName,
  username: users.username,
};

function getStudioMembership(id: number, now = Date.now()): StudioMembershipDto {
  const r = db
    .select({ m: memberships, used: usedSql, student: studentCols })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.id, id))
    .get();
  if (!r) throw notFound('Pass not found');
  return { ...toDto(r.m, r.used, todayLocal(config.STUDIO_TZ, new Date(now))), student: r.student, note: r.m.note };
}

/** Для админа: все абонементы (по умолчанию — кроме давно закончившихся и аннулированных), новые сверху. */
export function listStudioMemberships(opts: { all?: boolean } = {}, now = Date.now()): StudioMembershipDto[] {
  const today = todayLocal(config.STUDIO_TZ, new Date(now));
  const rows = db
    .select({ m: memberships, used: usedSql, student: studentCols })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(opts.all ? undefined : and(isNull(memberships.voidedAt), sql`${memberships.expiresOn} >= ${addDays(today, -30)}`))
    .orderBy(desc(memberships.createdAt), desc(memberships.id))
    .all();
  return rows.map((r) => ({ ...toDto(r.m, r.used, today), student: r.student, note: r.m.note }));
}

/** Мои абонементы: действующие, будущие и закончившиеся за последний месяц. */
export function myMemberships(userId: number, now = Date.now()): MembershipDto[] {
  const today = todayLocal(config.STUDIO_TZ, new Date(now));
  return db
    .select({ m: memberships, used: usedSql })
    .from(memberships)
    .where(
      and(eq(memberships.userId, userId), isNull(memberships.voidedAt), sql`${memberships.expiresOn} >= ${addDays(today, -30)}`),
    )
    .orderBy(asc(memberships.expiresOn))
    .all()
    .map((r) => toDto(r.m, r.used, today));
}

/** Поиск учеников для «добавить абонемент» (admin). */
export function searchStudents(q: string, limit = 30): StudentDto[] {
  const term = q.trim().replace(/^@/, '');
  const pattern = `%${term.replace(/[%_]/g, (c) => `\\${c}`)}%`;
  return db
    .select(studentCols)
    .from(users)
    .where(
      term
        ? or(
            like(users.firstName, pattern),
            like(users.lastName, pattern),
            like(users.username, pattern),
            sql`${users.firstName} || ' ' || coalesce(${users.lastName}, '') like ${pattern}`,
          )
        : undefined,
    )
    .orderBy(asc(users.firstName), asc(users.lastName))
    .limit(limit)
    .all();
}

/** Оплата записей для списка записавшихся: сколько останется на абонементе. */
export function paymentsFor(
  bookingRows: { bookingId: number; membershipId: number | null }[],
  now = Date.now(),
  free = false,
): Map<number, AttendeePayment> {
  if (free) return new Map(bookingRows.map((b) => [b.bookingId, { kind: 'free' } as const]));
  const ids = [...new Set(bookingRows.map((b) => b.membershipId).filter((x): x is number => x !== null))];
  const today = todayLocal(config.STUDIO_TZ, new Date(now));
  const byId = new Map(
    ids.length
      ? db
          .select({ m: memberships, used: usedSql })
          .from(memberships)
          .where(inArray(memberships.id, ids))
          .all()
          .map((r) => [r.m.id, toDto(r.m, r.used, today)] as const)
      : [],
  );
  const out = new Map<number, AttendeePayment>();
  for (const b of bookingRows) {
    const m = b.membershipId !== null ? byId.get(b.membershipId) : undefined;
    out.set(b.bookingId, m ? { kind: 'pass', membershipId: m.id, left: m.left, expiresOn: m.expiresOn } : { kind: 'studio' });
  }
  return out;
}

/**
 * Учитель поменял цену занятия: бесплатное — снимаем списания с абонементов (занятия вернутся);
 * снова платное — пробуем оплатить абонементом записи «в студии». Только для будущего занятия.
 */
export function syncClassPayments(
  tx: Db,
  classId: number,
  price: number | null,
  startsAt: Date,
  kind: ClassKind = 'class',
  now = Date.now(),
): void {
  if (startsAt.getTime() <= now) return;
  const active = tx
    .select({ id: bookings.id, userId: bookings.userId, membershipId: bookings.membershipId })
    .from(bookings)
    .where(and(eq(bookings.classId, classId), eq(bookings.status, 'active')))
    .all();
  for (const b of active) {
    const membershipId = price === 0 || kind !== 'class' ? null : (b.membershipId ?? pickMembership(tx, b.userId, startsAt, price, kind));
    if (membershipId !== b.membershipId) tx.update(bookings).set({ membershipId }).where(eq(bookings.id, b.id)).run();
  }
}
