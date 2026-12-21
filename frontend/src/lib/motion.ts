import type { Transition, Variants } from 'motion/react';

/** Мягкие «дыхательные» пружины — без резких отскоков. */
export const spring: Transition = { type: 'spring', stiffness: 380, damping: 34, mass: 0.9 };
export const softSpring: Transition = { type: 'spring', stiffness: 220, damping: 28 };
/** Для раскрытия карточек (layout) */
export const layoutSpring: Transition = { type: 'spring', stiffness: 300, damping: 32, mass: 0.85 };
export const ease = [0.22, 1, 0.36, 1] as const;

/** Смена вкладки: короткий уход и мягкое появление. Без filter: blur — во WebView Telegram он перерисовывает
 * весь экран и даёт вспышку; и без полного затухания в 0, чтобы между экранами не мелькал пустой фон. */
export const screenVariants: Variants = {
  initial: { opacity: 0.35, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.24, ease } },
  exit: { opacity: 0.35, y: -4, transition: { duration: 0.1, ease } },
};

/** Контейнер списка: дети появляются по очереди (staggerChildren). custom = направление (1 / -1). */
export const listVariants: Variants = {
  initial: (dir: number = 1) => ({ opacity: 0, x: dir * 24 }),
  animate: { opacity: 1, x: 0, transition: { duration: 0.3, ease, staggerChildren: 0.06, delayChildren: 0.04 } },
  exit: (dir: number = 1) => ({ opacity: 0, x: dir * -24, transition: { duration: 0.18, ease } }),
};

/** Элемент списка */
export const itemVariants: Variants = {
  initial: { opacity: 0, y: 16, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: softSpring },
};

/** Сетка галереи */
export const gridVariants: Variants = {
  initial: {},
  animate: { transition: { staggerChildren: 0.05, delayChildren: 0.05 } },
};
