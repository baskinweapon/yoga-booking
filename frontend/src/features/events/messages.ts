/** Мероприятия: воркшопы, ретриты, особые практики. */
import { defineMessages } from '../../i18n/core';

export const eventMsgs = defineMessages({
  en: {
    title: 'Events & retreats',
    see: 'Details',
    about: 'About this event',
    price: 'Price',
    deposit: 'Deposit',
    spotsLeft: { one: '{n} spot left', other: '{n} spots left' },
    full: 'Fully booked',
    waiting: '{n} on the waitlist',
    days: { one: '{n} day', other: '{n} days' },
  },
  ru: {
    title: 'Мероприятия и ретриты',
    see: 'Подробнее',
    about: 'О мероприятии',
    price: 'Стоимость',
    deposit: 'Предоплата',
    spotsLeft: { one: 'осталось {n} место', few: 'осталось {n} места', many: 'осталось {n} мест', other: 'осталось {n} места' },
    full: 'Мест нет',
    waiting: 'в очереди: {n}',
    days: { one: '{n} день', few: '{n} дня', many: '{n} дней', other: '{n} дня' },
  },
  he: {
    title: 'אירועים וריטריטים',
    see: 'פרטים',
    about: 'על האירוע',
    price: 'מחיר',
    deposit: 'מקדמה',
    spotsLeft: { one: 'נשאר מקום אחד', other: 'נשארו {n} מקומות' },
    full: 'אין מקומות',
    waiting: '{n} ברשימת המתנה',
    days: { one: 'יום אחד', other: '{n} ימים' },
  },
});
