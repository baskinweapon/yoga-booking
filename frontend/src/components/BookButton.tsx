import { AnimatePresence, motion } from 'motion/react';
import { CheckIcon } from './ui/Icons';
import { spring } from '../lib/motion';
import { haptic } from '../lib/telegram';
import { common } from '../i18n/common';
import { isRtl, useI18n, useT } from '../i18n/core';
import { componentMsgs } from './messages';

interface Props {
  booked: boolean;
  full: boolean;
  disabled?: boolean;
  pending?: boolean;
  onBook: () => void;
  onRelease: () => void;
  /** Моё место в листе ожидания (null — не в очереди) */
  waitlistPosition?: number | null;
  /** Есть — на заполненном занятии вместо «Fully Booked» появляется «Join Waitlist» */
  onJoinWaitlist?: () => void;
  onLeaveWaitlist?: () => void;
  size?: 'md' | 'lg';
}

/**
 * «Book Spot» ⇄ «Booked ✓»: кнопка плавно меняет ширину (layout), цвет и текст.
 * На нажатие — HapticFeedback.impactOccurred('medium').
 */
export function BookButton({
  booked,
  full,
  disabled,
  pending,
  onBook,
  onRelease,
  waitlistPosition,
  onJoinWaitlist,
  onLeaveWaitlist,
  size = 'md',
}: Props) {
  const t = useT(componentMsgs);
  const tc = useT(common);
  const { lang } = useI18n();
  const waiting = !booked && !!waitlistPosition;
  const canWait = !booked && full && !waiting && !!onJoinWaitlist;
  const inactive = disabled || (!booked && full && !waiting && !canWait);
  const label = booked
    ? t('booked')
    : waiting
      ? t('waitlistPos', { n: waitlistPosition ?? 0 })
      : canWait
        ? t('joinWaitlist')
        : full
          ? tc('fullyBooked')
          : t('bookSpot');

  return (
    <motion.button
      type="button"
      layout
      transition={spring}
      whileTap={inactive ? undefined : { scale: 0.94 }}
      disabled={inactive}
      aria-pressed={booked || waiting}
      onClick={(e) => {
        e.stopPropagation();
        if (pending) return;
        haptic.medium();
        if (booked) onRelease();
        else if (waiting) onLeaveWaitlist?.();
        else if (canWait) onJoinWaitlist?.();
        else onBook();
      }}
      style={{ borderRadius: 999 }}
      className={[
        'relative flex shrink-0 items-center justify-center gap-1.5 overflow-hidden font-bold whitespace-nowrap transition-colors duration-300',
        size === 'lg' ? 'h-12 px-6 text-[15px]' : 'h-10 px-4 text-[13.5px]',
        booked
          ? 'bg-sage-soft text-sage ring-1 ring-sage/30'
          : waiting
            ? 'bg-clay-soft text-clay ring-1 ring-clay/30'
            : canWait && !disabled
              ? 'bg-card text-ink ring-1 ring-ink/25'
              : inactive
            ? 'bg-sand text-muted'
            : 'bg-ink text-bg shadow-soft',
      ].join(' ')}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={label}
          layout="position"
          initial={{ opacity: 0, y: 10, filter: 'blur(3px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -10, filter: 'blur(3px)' }}
          transition={{ duration: 0.22 }}
          className="flex items-center gap-1.5"
        >
          {label}
          {booked && (
            <motion.span
              initial={{ scale: 0, rotate: -45 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ ...spring, delay: 0.08 }}
              className="flex size-5 items-center justify-center rounded-full bg-sage text-on-sage"
            >
              <CheckIcon width={12} height={12} strokeWidth={3} />
            </motion.span>
          )}
        </motion.span>
      </AnimatePresence>
      {pending && (
        <motion.span
          className="absolute inset-x-0 bottom-0 h-0.5 bg-current opacity-40"
          initial={{ scaleX: 0, originX: isRtl(lang) ? 1 : 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.9, repeat: Infinity }}
        />
      )}
    </motion.button>
  );
}
