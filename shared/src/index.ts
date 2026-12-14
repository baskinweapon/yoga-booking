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

export type UserRole = 'student' | 'teacher' | 'admin';

/** Место занятия: студия, пляж, парк. */
export interface LocationDto {
  id: number;
  name: string;
  address: string | null;
  /** Ссылка на Google Maps (если не задана — фронт строит поиск по адресу) */
  mapsUrl: string | null;
  /** «Meet near Lifeguard Tower #4, bring your own mat» */
  notes: string | null;
  isActive: boolean;
}

export interface LocationInput {
  name: string;
  address?: string | null;
  mapsUrl?: string | null;
  notes?: string | null;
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
  /** Название места (локация из справочника или устаревшее текстовое поле) */
  location: string | null;
  /** Локация из справочника — с адресом, заметками и ссылкой на карту */
  place: LocationDto | null;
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
  /** Занятие создано текущим пользователем или он его ведёт (учитель может управлять только такими) */
  isOwn: boolean;
  /** Сколько человек в листе ожидания */
  waitlistCount: number;
  /** Моё место в листе ожидания (1 — следующий), null — не в очереди */
  myWaitlistPosition: number | null;
  /** Занятие из серии повторяющихся */
  seriesId: string | null;
}

export interface AppConfigDto {
  studioName: string;
  studioTz: string;
  /** Нельзя отменить запись позже, чем за N минут до начала (0 — до самого начала). */
  cancelDeadlineMin: number;
  /** Отмена позже, чем за N минут до начала, считается поздней (0 — не отмечается). */
  lateCancelMin: number;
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
  role: UserRole;
  isAdmin: boolean;
  /** teacher или admin — видит Teacher Studio */
  isStaff: boolean;
  /** Карточка преподавателя, связанная с этим аккаунтом */
  teacherId: number | null;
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
  /** Отметка преподавателя */
  attendance: Attendance | null;
  /** Записан автоматически из листа ожидания */
  fromWaitlist: boolean;
  /** Нажал «I'm coming» в напоминании бота */
  confirmed: boolean;
  /** История ученика за 90 дней (по всем занятиям) — чтобы учитель видел надёжность */
  noShows90: number;
  lateCancels90: number;
}

export type Attendance = 'attended' | 'no_show';

export interface WaitlistEntryDto {
  userId: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
  /** 1 — следующий в очереди */
  position: number;
  /** ISO */
  joinedAt: string;
}

/** Тело отметки посещаемости (null — снять отметку). */
export interface AttendanceInput {
  bookingId: number;
  attendance: Attendance | null;
}

/** Тело создания/изменения занятия (Teacher Studio). */
export interface ClassInput {
  styleId: number;
  /** Обязателен для admin; учителю подставляется его собственная карточка */
  teacherId?: number | null;
  locationId?: number | null;
  title?: string | null;
  description?: string | null;
  /** 'YYYY-MM-DDTHH:mm' в часовом поясе студии */
  startsAtLocal: string;
  durationMin: number;
  capacity: number;
  location?: string | null;
  level?: ClassLevel | null;
  matsProvided?: boolean;
  /** Сразу опубликовать анонс нового занятия в топик анонсов */
  announce?: boolean;
  /** Только при создании: повторять по дням недели (0 = вс … 6 = сб) до даты включительно */
  repeat?: RepeatInput | null;
}

export interface RepeatInput {
  weekdays: number[];
  /** 'YYYY-MM-DD', время студии */
  until: string;
}

export interface SaveClassResult {
  class: ClassDto;
  /** null — анонс не запрашивали */
  announced: boolean | null;
  announceError?: string;
  /** Создана серия: сколько занятий (class — первое из них) */
  seriesCount?: number;
}

/* ---------- Team & invites (admin) ---------- */

export interface TeamMemberDto {
  userId: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
  photoUrl: string | null;
  role: UserRole;
  teacherId: number | null;
  /** Предстоящие занятия этого преподавателя */
  upcomingClasses: number;
  /** Админ из ADMIN_IDS — роль нельзя снять из приложения */
  locked: boolean;
}

export interface InviteDto {
  token: string;
  /** https://t.me/<bot>?start=invite_<token> */
  link: string;
  /** ISO */
  createdAt: string;
  /** ISO */
  expiresAt: string;
}

export interface DeleteClassResult {
  /** true — удалено физически (не было записей); false — переведено в «отменено» и записавшиеся уведомлены */
  deleted: boolean;
  notified: number;
  /** Отмена серии: сколько занятий затронуто (удалено + отменено) */
  classes?: number;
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
  | 'SPOTS_AVAILABLE'
  | 'NOT_ON_WAITLIST'
  | 'PAYLOAD_TOO_LARGE'
  | 'CONFLICT'
  | 'INTERNAL';

export interface ApiErrorBody {
  code: ApiErrorCode;
  message: string;
}
