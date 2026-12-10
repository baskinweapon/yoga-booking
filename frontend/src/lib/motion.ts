import type { Transition, Variants } from 'motion/react';

/** Мягкие «дыхательные» пружины — без резких отскоков. */
export const spring: Transition = { type: 'spring', stiffness: 380, damping: 34, mass: 0.9 };
export const softSpring: Transition = { type: 'spring', stiffness: 220, damping: 28 };
export const ease = [0.22, 1, 0.36, 1] as const;

export const screenVariants: Variants = {
  initial: { opacity: 0, y: 10, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.38, ease } },
  exit: { opacity: 0, y: -6, filter: 'blur(4px)', transition: { duration: 0.2, ease } },
};

/** Список дня: въезжает со стороны выбранного дня. custom = направление (1 / -1). */
export const dayListVariants: Variants = {
  initial: (dir: number) => ({ opacity: 0, x: dir * 28 }),
  animate: { opacity: 1, x: 0, transition: { duration: 0.32, ease, staggerChildren: 0.045, delayChildren: 0.03 } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -28, transition: { duration: 0.18, ease } }),
};

export const cardVariants: Variants = {
  initial: { opacity: 0, y: 14, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: softSpring },
};
