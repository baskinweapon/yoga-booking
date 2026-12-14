/** Тосты и подтверждения записи / отмены (useBookingActions). */
import { defineMessages } from '../i18n/core';

export const bookingMsgs = defineMessages({
  en: {
    bookedToast: "You're booked in ✨",
    tooLateToCancel: "It's too late to cancel this one",
    // {time} — anHour / hours / minutes ниже
    lateCancelConfirm: 'Class starts in less than {time}, so this counts as a late cancellation. Release your spot anyway?',
    releaseConfirm: 'Release your spot in this class?',
    released: 'Your spot has been released',
    waitlistJoined: "You're #{n} on the waitlist — we'll message you if a spot opens",
    leaveWaitlistConfirm: 'Leave the waitlist for this class?',
    leftWaitlist: 'You left the waitlist',
    anHour: 'an hour',
    hours: { one: '{n} hour', other: '{n} hours' },
    minutes: { one: '{n} minute', other: '{n} minutes' },
  },
  ru: {
    bookedToast: 'Вы записаны ✨',
    tooLateToCancel: 'Отменить запись уже слишком поздно',
    // после «меньше» — родительный падеж
    lateCancelConfirm: 'До начала занятия меньше {time} — это будет поздняя отмена. Всё равно освободить место?',
    releaseConfirm: 'Отменить запись на это занятие?',
    released: 'Запись отменена, место освобождено',
    waitlistJoined: 'Вы №{n} в листе ожидания — напишем, как только освободится место',
    leaveWaitlistConfirm: 'Выйти из листа ожидания на это занятие?',
    leftWaitlist: 'Вы вышли из листа ожидания',
    anHour: 'часа',
    hours: { one: '{n} часа', few: '{n} часов', many: '{n} часов', other: '{n} часа' },
    minutes: { one: '{n} минуты', few: '{n} минут', many: '{n} минут', other: '{n} минуты' },
  },
  he: {
    bookedToast: 'המקום שלך שמור ✨',
    tooLateToCancel: 'כבר מאוחר מדי לבטל',
    // «מ» צמודה: פחות משעה / פחות משעתיים / פחות מ־3 שעות
    lateCancelConfirm: 'עד תחילת השיעור נשארו פחות מ{time}, ולכן זה ייחשב ביטול מאוחר. לבטל את ההרשמה בכל זאת?',
    releaseConfirm: 'לבטל את ההרשמה לשיעור?',
    released: 'ההרשמה בוטלה',
    waitlistJoined: 'נכנסת לרשימת ההמתנה (מקום {n}) — נשלח הודעה אם יתפנה מקום',
    leaveWaitlistConfirm: 'לצאת מרשימת ההמתנה לשיעור הזה?',
    leftWaitlist: 'יצאת מרשימת ההמתנה',
    anHour: 'שעה',
    hours: { one: 'שעה', two: 'שעתיים', other: '־{n} שעות' },
    minutes: { one: 'דקה', two: '־{n} דקות', other: '־{n} דקות' },
  },
});
