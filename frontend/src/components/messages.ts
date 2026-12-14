/** Общие компоненты: кнопка записи, уровни. */
import { defineMessages } from '../i18n/core';

export const componentMsgs = defineMessages({
  en: {
    level_all: 'All levels',
    level_beginner: 'Beginner',
    level_intermediate: 'Intermediate',
    level_advanced: 'Advanced',
    bookSpot: 'Book Spot',
    booked: 'Booked',
    joinWaitlist: 'Join Waitlist',
    waitlistPos: 'Waitlist #{n}',
  },
  ru: {
    level_all: 'Все уровни',
    level_beginner: 'Начальный',
    level_intermediate: 'Средний',
    level_advanced: 'Продвинутый',
    bookSpot: 'Записаться',
    booked: 'Вы записаны',
    joinWaitlist: 'В лист ожидания',
    waitlistPos: 'В очереди №{n}',
  },
  he: {
    level_all: 'כל הרמות',
    level_beginner: 'מתחילים',
    level_intermediate: 'ביניים',
    level_advanced: 'מתקדמים',
    bookSpot: 'הירשמו',
    booked: 'נרשמת',
    joinWaitlist: 'לרשימת המתנה',
    waitlistPos: 'בהמתנה #{n}',
  },
});
