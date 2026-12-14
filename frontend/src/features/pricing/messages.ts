/** Цена занятия: форма учителя и карточка. */
import { defineMessages } from '../../i18n/core';

export const priceMsgs = defineMessages({
  en: {
    price: 'Price',
    paid: 'Paid',
    free: 'Free',
    freeClass: 'Free class',
    freeHint: 'Everyone is welcome — passes are not used for free classes.',
    enterPrice: 'Enter the price in shekels',
    perClass: 'per class',
  },
  ru: {
    price: 'Цена',
    paid: 'Платное',
    free: 'Бесплатно',
    freeClass: 'Бесплатное занятие',
    freeHint: 'Приходят все желающие — абонемент за бесплатные занятия не списывается.',
    enterPrice: 'Укажите цену в шекелях',
    perClass: 'за занятие',
  },
  he: {
    price: 'מחיר',
    paid: 'בתשלום',
    free: 'חינם',
    freeClass: 'שיעור חינם',
    freeHint: 'כולם מוזמנים — שיעורי חינם לא יורדים מהכרטיסייה.',
    enterPrice: 'הזינו מחיר בשקלים',
    perClass: 'לשיעור',
  },
});
