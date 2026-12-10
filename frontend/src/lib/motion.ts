import type { Transition, Variants } from 'motion/react';

/** Мягкие «дыхательные» пружины — без резких отскоков. */
export const spring: Transition = { type: 'spring', stiffness: 380, damping: 34, mass: 0.9 };
export const softSpring: Transition = { type: 'spring', stiffness: 220, damping: 28 };
/** Для раскрытия карточек (layout) */
export const layoutSpring: Transition = { type: 'spring', stiffness: 300, damping: 32, mass: 0.85 };
export const ease = [0.22, 1, 0.36, 1] as const;

export const screenVariants: Variants = {
  initial: { opacity: 0, y: 10, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.38, ease } },
  exit: { opacity: 0, y: -6, filter: 'blur(4px)', transition: { duration: 0.2, ease } },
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
