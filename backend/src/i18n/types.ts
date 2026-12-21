import type { ClassWeatherDto } from '@yoga/shared';
/**
 * Тексты бота (личные сообщения, кнопки, всплывающие подсказки).
 * en — исходник; ru и he обязаны реализовать тот же интерфейс, иначе tsc упадёт.
 * Все строки — HTML (parse_mode: 'HTML'); пользовательские данные экранируются ДО передачи сюда.
 */

/** Коды подсказок от services/reminderActions.ts → переводятся в bot.ts. */
export type ReminderToast =
  | 'confirmed'
  | 'kept'
  | 'booking-missing'
  | 'booking-inactive'
  | 'class-cancelled'
  | 'class-started'
  | 'not-booked'
  | 'cancel-deadline'
  | 'error';

export interface Messages {
  /** Кнопки (inline / web_app). */
  buttons: {
    openSchedule: string;
    openScheduleWelcome: string;
    viewMyBookings: string;
    manageBooking: string;
    manageBookings: string;
    findAnotherClass: string;
    findAClass: string;
    bookNow: string;
    openTeacherStudio: string;
    approve: string;
    reject: string;
    openApplications: string;
    /** Преподавателю: открыть занятие и список записавшихся */
    whoIsComing: string;
    openMyYogi: string;
    openTheApp: string;
    imComing: string;
    youreComing: string;
    cantMakeIt: string;
    yesRelease: string;
    keepSpot: string;
    addToCalendar: string;
    faqWhere: string;
    faqPrices: string;
    faqContact: string;
    groupChat: string;
    bookThisClass: string;
  };

  /** Блок занятия. */
  block: {
    duration: (min: number) => string;
    withTeacher: (teacherHtml: string) => string;
    /** 0 — бесплатно */
    price: (ils: number) => string;
  };

  /** Личные сообщения (notify.ts). block — уже готовый HTML блока занятия. */
  dm: {
    bookingConfirmed: (block: string, reminderMinutes: number) => string;
    bookingCancelled: (block: string) => string;
    reminder: (block: string, minutesLeft: number, withButtons: boolean) => string;
    classCancelled: (block: string, reasonHtml: string) => string;
    classRescheduled: (block: string) => string;
    /** Занятие переехало в другое место (например, в студию из-за погоды) */
    classMoved: (block: string) => string;
    waitlistBooked: (block: string) => string;
    spotOpen: (block: string) => string;
    /** Учитель, на которого подписан, поставил занятие / серию (seriesCount > 1) */
    followNewClass: (teacherHtml: string, block: string, seriesCount: number) => string;
    /** Учитель, на которого подписан, заменяет на занятии */
    followSubstitute: (teacherHtml: string, block: string) => string;
    /** Строка к подтверждению записи: как оплатить напрямую преподавателю */
    payTo: (noteHtml: string, deposit: number | null) => string;
    /** Преподавателю: новая запись / отмена / запись из очереди. counts — строка teacherCounts */
    teacherBooked: (studentHtml: string, block: string, counts: string) => string;
    teacherCancelled: (studentHtml: string, block: string, counts: string) => string;
    teacherFromWaitlist: (studentHtml: string, block: string, counts: string) => string;
    /** «Записано 5/12 · не оплатили 2» */
    teacherCounts: (booked: number, capacity: number, unpaid: number) => string;
    /** Вечерняя сводка: lines — «09:00 Hatha — 5/12 · …» */
    teacherDigest: (lines: string[], classes: number, people: number) => string;
    /** Сообщение преподавателя всем записавшимся */
    teacherMessage: (senderHtml: string, block: string, textHtml: string) => string;
    /** Преподаватель отметил, что оплата получена */
    paymentReceived: (teacherHtml: string, block: string) => string;
    teacherWelcome: (studioHtml: string) => string;
    /** Админам: новая заявка «стать учителем» (поля уже экранированы) */
    teacherApplication: (a: { name: string; profile: string; styles: string; languages: string; about: string; experience: string | null }) => string;
    /** Ученику: заявка получена */
    applicationReceived: (studioHtml: string) => string;
    /** Ученику: заявку отклонили */
    applicationRejected: (studioHtml: string) => string;
    /** Новый уровень йога; unlocked — что открылось (уже на языке получателя) */
    yogiLevelUp: (level: number, unlocked: string[], practices: number) => string;
    /** Награды по уровням (2–6) */
    yogiRewards: Record<number, string>;
  };

  /** Ответы бота в личке (bot.ts). */
  bot: {
    welcome: (studioHtml: string) => string;
    inviteAlready: (studioHtml: string) => string;
    inviteInvalid: string;
    inviteExpired: string;
    inviteUsed: string;
    schedule: string;
    myEmpty: string;
    myTitle: string;
    cancelledByStudio: string;
    fallback: string;
    /** «…и ещё N — в приложении», когда записей больше, чем показываем в /my */
    myMore: (n: number) => string;
    /** Быстрые ответы на частые вопросы (кнопки под fallback) */
    faqWhereTitle: string;
    faqWhereEmpty: string;
    faqPrices: (p: { classMin: number | null; classMax: number | null; eventMin: number | null; free: boolean }) => string;
    faqContact: (hasGroup: boolean) => string;
    /** Inline-режим: подсказка над списком и пустой результат */
    inlineSwitch: string;
    inlineEmpty: string;
    inlineInvite: string;
    inlineSpots: (free: number) => string;
  };

  /** Кнопки напоминания: всплывающие подсказки и итоговое сообщение. */
  reminder: {
    notYours: string;
    askRelease: string;
    askReleaseLate: (lateCancelMinutes: number) => string;
    released: (block: string) => string;
    releasedToast: string;
    toast: (code: ReminderToast, cancelDeadlineMinutes: number) => string;
  };

  /** Меню команд (setMyCommands). */
  /** Отзыв после занятия (вопрос на следующий день) */
  feedback: {
    /** block — карточка занятия; teacher — имя преподавателя (уже экранировано) */
    ask: (block: string, teacher: string) => string;
    optOut: string;
    thanks: (teacher: string) => string;
    thanksBad: (teacher: string) => string;
    toast: string;
    commentSaved: (teacher: string) => string;
    optedOut: string;
    gone: string;
    /** Преподавателю: student и className уже экранированы */
    teacherNote: (student: string, mood: string, className: string, comment: string) => string;
  };

  commands: {
    start: string;
    schedule: string;
    my: string;
  };

  /** Заявки «стать учителем»: кнопки в личке админов */
  application: {
    approvedBy: (name: string) => string;
    rejectedBy: (name: string) => string;
    already: (approved: boolean) => string;
    notAllowed: string;
  };

  /** Погода для занятий под открытым небом (напоминание) */
  weather: {
    line: (w: ClassWeatherDto) => string;
    bring: string;
    bad: string;
  };
}
