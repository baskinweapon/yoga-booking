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
  /** Одна строка под именем */
  tagline: string | null;
}

/** Карточка учителя: био, опыт, языки, ближайшие занятия, подписка. */
export interface TeacherProfileDto extends TeacherDto {
  /** На каких языках ведёт (пусто — по занятиям) */
  languages: Lang[];
  /** Год начала преподавания */
  teachingSince: number | null;
  certifications: string[];
  /** Instagram без @ */
  instagram: string | null;
  /** Направления, которые ведёт (по занятиям за полгода и впереди) */
  styles: StyleDto[];
  /** Проведено занятий (прошедшие, не отменённые) */
  classesTaught: number;
  followers: number;
  isFollowing: boolean;
  /** Ближайшие занятия и мероприятия (до 30 дней) */
  upcoming: ClassDto[];
}

/** Профиль для редактирования в Teacher Studio (+ платёжная заметка, её видят только записавшиеся). */
export interface TeacherProfileEditDto extends Omit<TeacherProfileDto, 'styles' | 'classesTaught' | 'followers' | 'isFollowing' | 'upcoming'> {
  paymentNote: string | null;
  /** Сообщения бота о записях и отменах: только мероприятия / все занятия / никогда */
  notifyBookings: TeacherNotify;
  /** Вечерняя сводка на завтра */
  dailyDigest: boolean;
  /** Аккаунт Telegram привязан — иначе бот не может писать преподавателю */
  hasAccount: boolean;
}

export type TeacherNotify = 'events' | 'all' | 'off';

export interface TeacherProfileInput {
  name: string;
  tagline?: string | null;
  bio?: string | null;
  languages?: Lang[];
  teachingSince?: number | null;
  certifications?: string[];
  instagram?: string | null;
  paymentNote?: string | null;
  notifyBookings?: TeacherNotify;
  dailyDigest?: boolean;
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
  /** Под открытым небом (пляж, парк): у занятий есть прогноз погоды */
  outdoor: boolean;
  isActive: boolean;
}

export interface LocationInput {
  name: string;
  address?: string | null;
  mapsUrl?: string | null;
  notes?: string | null;
  outdoor?: boolean;
}

/** Прогноз на начало занятия под открытым небом (Open-Meteo) */
export interface ClassWeatherDto {
  /** °C */
  tempC: number;
  /** Ветер, км/ч */
  windKmh: number;
  /** Вероятность осадков, % */
  rainPct: number;
  /** Код погоды WMO (0 — ясно, 61 — дождь, 95 — гроза…) */
  code: number;
  /** Закат в день занятия, "HH:MM" по времени студии */
  sunset: string | null;
  /** Дождь, гроза или сильный ветер — стоит подумать о переносе */
  bad: boolean;
}

export type ClassStatus = 'scheduled' | 'cancelled';
/** class — обычное занятие; остальное — мероприятия со своей страницей */
export type ClassKind = 'class' | 'workshop' | 'retreat' | 'special';
export type ClassLevel = 'all' | 'beginner' | 'intermediate' | 'advanced';

/** Языки: интерфейса приложения и ведения занятий (список-значение — в db/schema.ts и frontend/src/i18n) */
export type Lang = 'en' | 'he' | 'ru';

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
  /** Цена в ₪: 0 — бесплатно, null — не указана */
  price: number | null;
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
  /** На каких языках ведётся занятие (минимум один) */
  languages: Lang[];
  /** Моя запись: pass — списано с абонемента, studio — оплата в студии; null — не записан */
  myPayment: Payment | null;
  kind: ClassKind;
  /** Обложка мероприятия */
  coverUrl: string | null;
  /** Предоплата в ₪ (null — не нужна) */
  deposit: number | null;
  /** Как оплатить преподавателю — только для записавшихся на платное занятие */
  payTo: string | null;
  /** Преподаватель отметил, что моя оплата получена */
  paidConfirmed: boolean;
  /** Прогноз для занятия под открытым небом (null — в зале, далеко или прогноза ещё нет) */
  weather: ClassWeatherDto | null;
  /** Только в списке Студии: сколько записавшихся ещё не оплатили преподавателю */
  unpaidCount?: number;
}

export type Payment = 'pass' | 'studio' | 'free';

export interface AppConfigDto {
  studioName: string;
  studioTz: string;
  /** Нельзя отменить запись позже, чем за N минут до начала (0 — до самого начала). */
  cancelDeadlineMin: number;
  /** Отмена позже, чем за N минут до начала, считается поздней (0 — не отмечается). */
  lateCancelMin: number;
  /** Ссылка на Mini App в Telegram (t.me/<bot>/<app>); к ней добавляется ?startapp=class_<id> */
  appLink: string;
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
  /** admin или админ группы студии: заявки «стать учителем», учителя, приглашения */
  canManageTeam: boolean;
  /** Карточка преподавателя, связанная с этим аккаунтом */
  teacherId: number | null;
  canMessage: boolean;
  /** Язык интерфейса (выбран в настройках, иначе по языку Telegram) */
  lang: Lang;
  config: AppConfigDto;
  /** Активные предстоящие записи */
  bookings: MyBookingDto[];
  stats: PracticeStatsDto;
  /** Внешность йога (null — по умолчанию) */
  yogiLook: YogiLook | null;
}

/** Внешность йога: id вариантов из каталога фронтенда (features/yogi/look.ts) */
export interface YogiLook {
  skin: string;
  hair: string;
  hairColor: string;
  top: string;
  topColor: string;
  bottom: string;
  bottomColor: string;
  accessory: string;
  mat: string;
  /** Лицо (необязательные: старые сохранённые образы их не содержат) */
  eyes?: string;
  /** Цвет глаз */
  eyeColor?: string;
  brows?: string;
  mouth?: string;
  /** Тип тела: female | male */
  body?: string;
  /** Растительность на лице */
  facial?: string;
  /** Украшение (браслеты, мала, чокер…) — отдельно от аксессуара на голове */
  jewelry?: string;
  /** Предмет у коврика (свечи, чаша, растение…) */
  decor?: string;
}

export interface PracticeStatsDto {
  /** Посещённые практики: активные записи на прошедшие (не отменённые) занятия */
  attended: number;
  /** Посещено за последние 30 дней */
  attendedLast30: number;
  /** Дни с законченной медитацией с йогом (идут в практику) */
  meditationDays: number;
  /** Минут медитации всего */
  meditationMinutes: number;
  /** Дней подряд с медитацией (по сегодня или по вчера) */
  meditationStreak: number;
  /** Лучшая серия дней */
  meditationBestStreak: number;
  /** Минуты медитации по дням за 7 дней, от старого к сегодня */
  meditationWeek: number[];
}

export interface MeditationStartDto {
  id: number;
  startedAt: string;
}

export interface MeditationFinishDto {
  /** Медитация впервые за день пошла в практику */
  counted: boolean;
  stats: PracticeStatsDto;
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
  /** Чем оплачено: абонемент (сколько осталось после этого занятия) или «оплата в студии» */
  payment: AttendeePayment;
  /** История ученика за 90 дней (по всем занятиям) — чтобы учитель видел надёжность */
  noShows90: number;
  lateCancels90: number;
  /** ISO: преподаватель отметил оплату напрямую ему (null — не отмечено) */
  paidAt: string | null;
  /** Отзыв ученика на следующий день (видит только преподаватель и админ) */
  feedback: { mood: 'good' | 'ok' | 'bad' | null; comment: string | null } | null;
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
  /** Цена в ₪ (0 — бесплатно, null — не указывать) */
  price?: number | null;
  /** Языки ведения занятия; по умолчанию ['en'] */
  languages?: Lang[];
  /** Вид: по умолчанию class */
  kind?: ClassKind;
  /** Предоплата в ₪ для мероприятия */
  deposit?: number | null;
  /** Копия: взять обложку этого мероприятия (дублирование) */
  copyCoverFrom?: number;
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

/** Заявка «стать учителем» */
export type TeacherApplicationStatus = 'pending' | 'approved' | 'rejected';

export interface TeacherApplicationInput {
  name: string;
  styles: string;
  languages: Lang[];
  about: string;
  experience?: string | null;
}

export interface TeacherApplicationDto {
  id: number;
  userId: number;
  name: string;
  /** Telegram-профиль заявителя */
  username: string | null;
  photoUrl: string | null;
  styles: string;
  languages: Lang[];
  about: string;
  experience: string | null;
  status: TeacherApplicationStatus;
  /** ISO */
  createdAt: string;
  decidedAt: string | null;
}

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

/* ---------- Memberships (абонементы, ручной учёт) ---------- */

export type MembershipKind = 'pack' | 'unlimited';
/** active — действует; upcoming — начнётся позже; used_up — занятия закончились; expired — срок вышел; void — аннулирован */
export type MembershipStatus = 'active' | 'upcoming' | 'used_up' | 'expired' | 'void';

export interface MembershipDto {
  id: number;
  kind: MembershipKind;
  /** Для pack — сколько занятий; unlimited — null */
  totalClasses: number | null;
  /** Списано занятий (активные записи, поздние отмены, неявки) */
  used: number;
  /** Осталось; unlimited — null */
  left: number | null;
  /** 'YYYY-MM-DD', время студии, включительно */
  startsOn: string;
  expiresOn: string;
  status: MembershipStatus;
  /** ISO */
  createdAt: string;
}

export interface StudentDto {
  id: number;
  firstName: string;
  lastName: string | null;
  username: string | null;
}

/** Для админа: + ученик и заметка (цена, способ оплаты) */
export interface StudioMembershipDto extends MembershipDto {
  student: StudentDto;
  note: string | null;
}

export interface MembershipInput {
  userId: number;
  kind: MembershipKind;
  totalClasses?: number | null;
  startsOn: string;
  expiresOn: string;
  note?: string | null;
}

export type AttendeePayment =
  | { kind: 'pass'; membershipId: number; left: number | null; expiresOn: string }
  | { kind: 'studio' }
  | { kind: 'free' };

/** Результат рассылки записавшимся */
export interface MessageAttendeesResult {
  sent: number;
  /** Не открыли личку с ботом — им не дошло */
  skipped: number;
}
