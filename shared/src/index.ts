/**
 * Контракт API между Mini App и бэкендом.
 * Даты-моменты передаются как ISO-строки (UTC).
 * «Локальные» дата/время (YYYY-MM-DD, YYYY-MM-DDTHH:mm) — всегда в часовом поясе студии.
 * Все тексты для пользователя (message в ошибках) — на английском.
 */

export interface StyleDto {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  color: string | null;
}

export interface TeacherDto {
  id: number;
  name: string;
  bio: string | null;
  photoUrl: string | null;
}

export type ClassStatus = 'scheduled' | 'cancelled';
export type ClassLevel = 'all' | 'beginner' | 'intermediate' | 'advanced';

export interface ClassDto {
  id: number;
  title: string | null;
  description: string | null;
  /** ISO, UTC */
  startsAt: string;
  durationMin: number;
  capacity: number;
  location: string | null;
  level: ClassLevel | null;
  /** Коврики и пропсы студии */
  matsProvided: boolean;
  status: ClassStatus;
  cancelReason: string | null;
  style: StyleDto;
  teacher: TeacherDto;
  bookedCount: number;
  /** capacity - bookedCount, не меньше 0 */
  freeSpots: number;
  isBookedByMe: boolean;
}

export interface AppConfigDto {
  studioName: string;
  studioTz: string;
  /** Нельзя отменить запись позже, чем за N минут до начала (0 — до самого начала). */
  cancelDeadlineMin: number;
}

export interface MyBookingDto {
  id: number;
  /** ISO */
  createdAt: string;
  class: ClassDto;
}

export interface MeDto {
  id: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
  photoUrl: string | null;
  isAdmin: boolean;
  canMessage: boolean;
  config: AppConfigDto;
  /** Активные предстоящие записи */
  bookings: MyBookingDto[];
  stats: PracticeStatsDto;
}

export interface PracticeStatsDto {
  /** Посещённые практики: активные записи на прошедшие (не отменённые) занятия */
  attended: number;
  /** Посещено за последние 30 дней */
  attendedLast30: number;
}

export interface AttendeeDto {
  bookingId: number;
  userId: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
  /** ISO */
  bookedAt: string;
}

/** Тело создания/изменения занятия (админ). */
export interface ClassInput {
  styleId: number;
  teacherId: number;
  title?: string | null;
  description?: string | null;
  /** 'YYYY-MM-DDTHH:mm' в часовом поясе студии */
  startsAtLocal: string;
  durationMin: number;
  capacity: number;
  location?: string | null;
  level?: ClassLevel | null;
  matsProvided?: boolean;
}

export interface DeleteClassResult {
  /** true — удалено физически (не было записей); false — переведено в «отменено» и записавшиеся уведомлены */
  deleted: boolean;
  notified: number;
}

export type AsanaLevel = 'beginner' | 'intermediate' | 'advanced';

export interface AsanaDto {
  id: number;
  nameEn: string;
  nameSanskrit: string;
  description: string;
  alignmentTips: string[];
  level: AsanaLevel | null;
  imageUrl: string | null;
  /** ISO */
  createdAt: string;
}

export interface CreateAsanaResult {
  asana: AsanaDto;
  /** Опубликовано ли в топике Asana Lab */
  posted: boolean;
  postError?: string;
}

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CLASS_FULL'
  | 'ALREADY_BOOKED'
  | 'NOT_BOOKED'
  | 'CLASS_CANCELLED'
  | 'CLASS_STARTED'
  | 'CANCEL_DEADLINE_PASSED'
  | 'PAYLOAD_TOO_LARGE'
  | 'INTERNAL';

export interface ApiErrorBody {
  code: ApiErrorCode;
  message: string;
}
