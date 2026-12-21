import type { YogiLook } from '@yoga/shared';
import { relations, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const USER_ROLES = ['student', 'teacher', 'admin'] as const;
/** Как LANGS в @yoga/shared (drizzle-kit читает схему без workspace-пакетов) */
export const LANGS = ['en', 'he', 'ru'] as const;
export type Lang = (typeof LANGS)[number];
/** Вид занятия: обычное или мероприятие (воркшоп, ретрит, особая практика) */
export const CLASS_KINDS = ['class', 'workshop', 'retreat', 'special'] as const;

/** Все даты храним как UTC epoch-ms (integer). Отображение — в STUDIO_TZ. */
const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date());

const updatedAt = () =>
  integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date());

/* ------------------------------------------------------------------ */
/* users — пользователи Telegram (upsert при каждом запросе из initData) */
/* ------------------------------------------------------------------ */
export const users = sqliteTable('users', {
  /** Telegram user id (до 52 бит — безопасно для JS number). */
  id: integer('id').primaryKey(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name'),
  username: text('username'),
  languageCode: text('language_code'),
  /** Язык интерфейса, выбранный в приложении (null — по languageCode из Telegram) */
  uiLang: text('ui_lang', { enum: LANGS }),
  photoUrl: text('photo_url'),
  /** Внешность йога (JSON YogiLook; null — по умолчанию) */
  yogiLook: text('yogi_look', { mode: 'json' }).$type<YogiLook>(),
  /** Уровень йога, о котором уже написали. null — старые пользователи до первой проверки (запоминаем без сообщения) */
  yogiLevelNotified: integer('yogi_level_notified').$defaultFn(() => 1),
  /** Может ли бот писать в личку: /start или WebApp.requestWriteAccess(). Сбрасываем при 403. */
  canMessage: integer('can_message', { mode: 'boolean' }).notNull().default(false),
  /** student — ученик; teacher — ведёт свои занятия; admin — всё (выдаётся только через ADMIN_IDS). */
  role: text('role', { enum: USER_ROLES }).notNull().default('student'),
  /** Не спрашивать отзыв после занятий (кнопка в сообщении или настройка в приложении) */
  feedbackOptOut: integer('feedback_opt_out', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ------------------------------------------------------------------ */
/* invites — одноразовые ссылки t.me/<bot>?start=invite_<token>        */
/* ------------------------------------------------------------------ */
export const invites = sqliteTable('invites', {
  token: text('token').primaryKey(),
  role: text('role', { enum: ['teacher'] }).notNull().default('teacher'),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  usedBy: integer('used_by').references(() => users.id, { onDelete: 'set null' }),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }),
});

/* ------------------------------------------------------------------ */
/* teacher_applications — заявки «стать учителем» от учеников          */
/* ------------------------------------------------------------------ */
export const teacherApplications = sqliteTable(
  'teacher_applications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Имя для карточки учителя */
    name: text('name').notNull(),
    /** Какие стили ведёт: «Хатха, инь» */
    styles: text('styles').notNull(),
    languages: text('languages', { mode: 'json' }).$type<Lang[]>().notNull().default(sql`'[]'`),
    /** О себе — станет био в карточке */
    about: text('about').notNull(),
    /** Опыт и сертификаты: «RYT-200, преподаю 5 лет» */
    experience: text('experience'),
    status: text('status', { enum: ['pending', 'approved', 'rejected'] }).notNull().default('pending'),
    createdAt: createdAt(),
    decidedAt: integer('decided_at', { mode: 'timestamp_ms' }),
    decidedBy: integer('decided_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [index('teacher_applications_status_idx').on(t.status), index('teacher_applications_user_idx').on(t.userId)],
);
export type TeacherApplication = typeof teacherApplications.$inferSelect;

/* ------------------------------------------------------------------ */
/* locations — где проходит занятие: студия, пляж, парк                */
/* ------------------------------------------------------------------ */
export const locations = sqliteTable('locations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(), // 'Gordon Beach'
  address: text('address'),
  mapsUrl: text('maps_url'),
  /** 'Meet near Lifeguard Tower #4, bring your own mat' */
  notes: text('notes'),
  /** Под открытым небом (пляж, парк): показываем прогноз погоды и закат */
  outdoor: integer('outdoor', { mode: 'boolean' }).notNull().default(false),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Справочники: направления и преподаватели (для фильтров и админ-формы) */
/* ------------------------------------------------------------------ */
export const styles = sqliteTable('styles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(), // 'hatha', 'vinyasa', 'yin'
  name: text('name').notNull(), // 'Хатха'
  description: text('description'),
  /** Акцентный цвет чипа в UI, например '#8A9A5B'. */
  color: text('color'),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
});

export const TEACHER_NOTIFY = ['events', 'all', 'off'] as const;

export const teachers = sqliteTable('teachers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  /** Полное био (несколько абзацев) */
  bio: text('bio'),
  photoUrl: text('photo_url'),
  /** Одна строка под именем: «Hatha & Yin · 8 years of teaching» */
  tagline: text('tagline'),
  /** На каких языках ведёт (JSON-массив) */
  languages: text('languages', { mode: 'json' }).$type<Lang[]>().notNull().default(sql`'[]'`),
  /** Год начала преподавания (опыт считаем от него) */
  teachingSince: integer('teaching_since'),
  /** Сертификаты: JSON-массив строк («RYT-500, Yoga Alliance») */
  certifications: text('certifications', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  /** Instagram без @ */
  instagram: text('instagram'),
  /** Как платить напрямую преподавателю (Bit / PayBox / наличные) — видят только записавшиеся */
  paymentNote: text('payment_note'),
  /** Необязательная связь с аккаунтом Telegram преподавателя. */
  telegramId: integer('telegram_id').references(() => users.id, { onDelete: 'set null' }),
  /** Писать преподавателю о каждой записи / отмене: только мероприятия, все занятия или никогда */
  notifyBookings: text('notify_bookings', { enum: TEACHER_NOTIFY }).notNull().default('events'),
  /** Вечерняя сводка на завтра (DIGEST_HOUR по времени студии) */
  dailyDigest: integer('daily_digest', { mode: 'boolean' }).notNull().default(true),
  /** Локальная дата последней сводки — чтобы не слать дважды */
  digestSentOn: text('digest_sent_on'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
}, (t) => [uniqueIndex('teachers_telegram_id_unique').on(t.telegramId)]);

/* ------------------------------------------------------------------ */
/* classes — конкретные занятия в расписании                           */
/* ------------------------------------------------------------------ */
export const classes = sqliteTable(
  'classes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    styleId: integer('style_id')
      .notNull()
      .references(() => styles.id, { onDelete: 'restrict' }),
    teacherId: integer('teacher_id')
      .notNull()
      .references(() => teachers.id, { onDelete: 'restrict' }),
    /** Необязательный заголовок поверх названия направления: «Йога для спины». */
    title: text('title'),
    description: text('description'),
    startsAt: integer('starts_at', { mode: 'timestamp_ms' }).notNull(),
    durationMin: integer('duration_min').notNull().default(60),
    capacity: integer('capacity').notNull(),
    /** Локация из справочника (пляж, парк, студия) */
    locationId: integer('location_id').references(() => locations.id, { onDelete: 'set null' }),
    /** Устаревшее свободное поле «зал / адрес» — показывается, если locationId не задан */
    location: text('location'),
    /** Уровень: all / beginner / intermediate / advanced (null — не указан) */
    level: text('level', { enum: ['all', 'beginner', 'intermediate', 'advanced'] }),
    /** Студия даёт коврики и пропсы */
    matsProvided: integer('mats_provided', { mode: 'boolean' }).notNull().default(true),
    /** Цена в ₪ (целые шекели): 0 — бесплатно (абонемент не списывается), null — не указана */
    price: integer('price'),
    status: text('status', { enum: ['scheduled', 'cancelled'] })
      .notNull()
      .default('scheduled'),
    cancelReason: text('cancel_reason'),
    /** Серия повторяющихся занятий (одна форма «повторять по вторникам и четвергам») */
    seriesId: text('series_id'),
    /** Языки ведения занятия, JSON-массив кодов ('en' | 'he' | 'ru') */
    languages: text('languages', { mode: 'json' }).$type<Lang[]>().notNull().default(sql`'["en"]'`),
    /** class — обычное занятие; workshop / retreat / special — мероприятие со своей страницей */
    kind: text('kind', { enum: CLASS_KINDS }).notNull().default('class'),
    /** Обложка мероприятия (файл в uploads) */
    coverUrl: text('cover_url'),
    /** Предоплата в ₪, чтобы закрепить место (null — не нужна) */
    deposit: integer('deposit'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('classes_starts_at_idx').on(t.startsAt),
    index('classes_style_starts_idx').on(t.styleId, t.startsAt),
    index('classes_teacher_starts_idx').on(t.teacherId, t.startsAt),
    index('classes_created_by_idx').on(t.createdBy),
    index('classes_series_starts_idx').on(t.seriesId, t.startsAt),
    index('classes_kind_starts_idx').on(t.kind, t.startsAt),
    check('classes_capacity_positive', sql`${t.capacity} > 0`),
    check('classes_duration_positive', sql`${t.durationMin} > 0`),
  ],
);

/* ------------------------------------------------------------------ */
/* bookings — записи. Отмена = status 'cancelled' (история сохраняется) */
/* ------------------------------------------------------------------ */
export const bookings = sqliteTable(
  'bookings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    classId: integer('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['active', 'cancelled'] })
      .notNull()
      .default('active'),
    createdAt: createdAt(),
    cancelledAt: integer('cancelled_at', { mode: 'timestamp_ms' }),
    /** Кто отменил: сам пользователь, админ или система (отмена занятия). */
    cancelledBy: text('cancelled_by', { enum: ['user', 'admin', 'system'] }),
    confirmationSentAt: integer('confirmation_sent_at', { mode: 'timestamp_ms' }),
    reminderSentAt: integer('reminder_sent_at', { mode: 'timestamp_ms' }),
    /** Ученик нажал «I'm coming» в напоминании */
    confirmedAt: integer('confirmed_at', { mode: 'timestamp_ms' }),
    /** Отмена позже LATE_CANCEL_MINUTES до начала (разрешена, но отмечается). */
    lateCancel: integer('late_cancel', { mode: 'boolean' }).notNull().default(false),
    /** Отметка преподавателя: пришёл / не пришёл (null — не отмечено). */
    attendance: text('attendance', { enum: ['attended', 'no_show'] }),
    attendanceMarkedAt: integer('attendance_marked_at', { mode: 'timestamp_ms' }),
    attendanceMarkedBy: integer('attendance_marked_by').references(() => users.id, { onDelete: 'set null' }),
    /** Запись создана автоматически из листа ожидания. */
    fromWaitlist: integer('from_waitlist', { mode: 'boolean' }).notNull().default(false),
    /** Абонемент, с которого списано занятие (null — оплата в студии). Возврат — вычисляемый, см. services/memberships.ts */
    membershipId: integer('membership_id').references(() => memberships.id, { onDelete: 'set null' }),
    /** Преподаватель отметил, что ученик заплатил ему напрямую (пока нет платёжной системы). */
    paidAt: integer('paid_at', { mode: 'timestamp_ms' }),
    paidMarkedBy: integer('paid_marked_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    // Одна активная запись на пользователя и занятие; после отмены можно записаться снова.
    uniqueIndex('bookings_one_active_per_user_class')
      .on(t.userId, t.classId)
      .where(sql`status = 'active'`),
    index('bookings_class_status_idx').on(t.classId, t.status),
    index('bookings_user_status_idx').on(t.userId, t.status),
  ],
);

/* ------------------------------------------------------------------ */
/* memberships — абонементы с ручным учётом (оплата вне приложения)    */
/* ------------------------------------------------------------------ */
export const MEMBERSHIP_KINDS = ['pack', 'unlimited'] as const;

export const memberships = sqliteTable(
  'memberships',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** pack — N занятий; unlimited — без ограничения по числу */
    kind: text('kind', { enum: MEMBERSHIP_KINDS }).notNull(),
    /** Для pack — сколько занятий; для unlimited — null */
    totalClasses: integer('total_classes'),
    /** Действует с / по (включительно), календарные дни студии 'YYYY-MM-DD' */
    startsOn: text('starts_on').notNull(),
    expiresOn: text('expires_on').notNull(),
    /** Заметка админа: цена, способ оплаты */
    note: text('note'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    /** Аннулирован админом (ошибка, возврат денег) */
    voidedAt: integer('voided_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('memberships_user_idx').on(t.userId, t.expiresOn),
    check('memberships_pack_total', sql`(kind = 'pack' and total_classes > 0) or (kind = 'unlimited' and total_classes is null)`),
  ],
);

/* ------------------------------------------------------------------ */
/* waitlist — очередь на заполненное занятие                           */
/* ------------------------------------------------------------------ */
export const WAITLIST_STATUSES = ['waiting', 'booked', 'left', 'expired'] as const;

export const waitlist = sqliteTable(
  'waitlist',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    classId: integer('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    /** waiting — в очереди; booked — записан из очереди; left — вышел сам; expired — занятие отменено/прошло */
    status: text('status', { enum: WAITLIST_STATUSES }).notNull().default('waiting'),
    createdAt: createdAt(),
    resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
    /** Когда отправили «место освободилось» (режим «кто первый» перед самым занятием). */
    notifiedAt: integer('notified_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('waitlist_one_waiting_per_user_class')
      .on(t.userId, t.classId)
      .where(sql`status = 'waiting'`),
    index('waitlist_class_status_idx').on(t.classId, t.status, t.createdAt),
  ],
);

/* ------------------------------------------------------------------ */
/* asanas — «Asana Lab»: разборы поз для вкладки обучения              */
/* ------------------------------------------------------------------ */
export const asanas = sqliteTable(
  'asanas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    nameEn: text('name_en').notNull(), // 'Downward-Facing Dog'
    nameSanskrit: text('name_sanskrit').notNull(), // 'Adho Mukha Svanasana'
    description: text('description').notNull(),
    /** Советы по выстраиванию — по одному на строку */
    alignmentTips: text('alignment_tips').notNull().default(''),
    level: text('level', { enum: ['beginner', 'intermediate', 'advanced'] }),
    /** Имя файла в UPLOADS_DIR */
    imageFile: text('image_file'),
    /** id сообщения в топике Asana Lab (если опубликовано) */
    postMessageId: integer('post_message_id'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('asanas_created_idx').on(t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* scheduled_posts — журнал автопубликаций (анонс недели и т.п.),      */
/* чтобы после рестарта не отправить один и тот же пост дважды         */
/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* class_feedback — отзыв после занятия (видит только преподаватель)    */
/* ------------------------------------------------------------------ */
export const FEEDBACK_MOODS = ['good', 'ok', 'bad'] as const;
export type FeedbackMood = (typeof FEEDBACK_MOODS)[number];

export const classFeedback = sqliteTable(
  'class_feedback',
  {
    /** Один вопрос на запись */
    bookingId: integer('booking_id')
      .primaryKey()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    classId: integer('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    askedAt: integer('asked_at', { mode: 'timestamp_ms' }).notNull(),
    /** Сообщение с вопросом — чтобы принять комментарий ответом на него */
    messageId: integer('message_id'),
    mood: text('mood', { enum: FEEDBACK_MOODS }),
    comment: text('comment'),
    answeredAt: integer('answered_at', { mode: 'timestamp_ms' }),
    /** До этого момента следующее текстовое сообщение ученика — комментарий к отзыву */
    commentOpenUntil: integer('comment_open_until', { mode: 'timestamp_ms' }),
  },
  (t) => [index('class_feedback_class_idx').on(t.classId), index('class_feedback_user_idx').on(t.userId)],
);

export const scheduledPosts = sqliteTable('scheduled_posts', {
  /** например 'weekly-announcement:2026-12-13' (воскресенье недели) */
  key: text('key').primaryKey(),
  sentAt: integer('sent_at', { mode: 'timestamp_ms' }).notNull(),
  messageId: integer('message_id'),
});

/* ------------------------------------------------------------------ */
/* Relations (для db.query.*.findMany({ with: ... }))                  */
/* ------------------------------------------------------------------ */
export const usersRelations = relations(users, ({ many }) => ({
  bookings: many(bookings),
}));

export const stylesRelations = relations(styles, ({ many }) => ({
  classes: many(classes),
}));

export const teachersRelations = relations(teachers, ({ many, one }) => ({
  classes: many(classes),
  user: one(users, { fields: [teachers.telegramId], references: [users.id] }),
}));

export const classesRelations = relations(classes, ({ one, many }) => ({
  style: one(styles, { fields: [classes.styleId], references: [styles.id] }),
  teacher: one(teachers, { fields: [classes.teacherId], references: [teachers.id] }),
  place: one(locations, { fields: [classes.locationId], references: [locations.id] }),
  bookings: many(bookings),
}));

export const bookingsRelations = relations(bookings, ({ one }) => ({
  user: one(users, { fields: [bookings.userId], references: [users.id] }),
  class: one(classes, { fields: [bookings.classId], references: [classes.id] }),
}));

/* ------------------------------------------------------------------ */
/* Типы                                                                */
/* ------------------------------------------------------------------ */
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Style = typeof styles.$inferSelect;
export type Teacher = typeof teachers.$inferSelect;
export type YogaClass = typeof classes.$inferSelect;
export type NewYogaClass = typeof classes.$inferInsert;
export type Booking = typeof bookings.$inferSelect;
export type NewBooking = typeof bookings.$inferInsert;
export type Asana = typeof asanas.$inferSelect;
export type WaitlistEntry = typeof waitlist.$inferSelect;
export type Location = typeof locations.$inferSelect;
export type Invite = typeof invites.$inferSelect;
export type UserRole = (typeof USER_ROLES)[number];
export type NewAsana = typeof asanas.$inferInsert;

export type Membership = typeof memberships.$inferSelect;

/* ------------------------------------------------------------------ */
/* Медитации с йогом                                                   */
/* ------------------------------------------------------------------ */
/** Сессия медитации: начинается в приложении, засчитывается, если досидели до конца. */
export const meditations = sqliteTable(
  'meditations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Музыка (id из каталога приложения) */
    track: text('track').notNull(),
    plannedSec: integer('planned_sec').notNull(),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
    finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
    /** День студии (YYYY-MM-DD) окончания — в практику идёт одна медитация в день */
    day: text('day'),
  },
  (t) => [index('meditations_user_day_idx').on(t.userId, t.day)],
);
export type Meditation = typeof meditations.$inferSelect;

/* ------------------------------------------------------------------ */
/* teacher_follows — «следить за учителем»: бот пишет о новых занятиях  */
/* ------------------------------------------------------------------ */
export const teacherFollows = sqliteTable(
  'teacher_follows',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    teacherId: integer('teacher_id')
      .notNull()
      .references(() => teachers.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('teacher_follows_user_teacher').on(t.userId, t.teacherId), index('teacher_follows_teacher_idx').on(t.teacherId)],
);
