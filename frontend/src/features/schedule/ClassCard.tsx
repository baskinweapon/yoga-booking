import type { ClassDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { SeatsBar } from '../../components/SeatsBar';
import { CheckIcon } from '../../components/ui/Icons';
import { endTimeOf, relativeDay, seatsLeftLabel, timeOf } from '../../lib/dates';
import { cardVariants, spring } from '../../lib/motion';
import { haptic } from '../../lib/telegram';

interface Props {
  cls: ClassDto;
  tz: string;
  onOpen: (c: ClassDto) => void;
  /** Показывать дату (для «Моих записей») */
  showDay?: boolean;
  /** Админ видит «записано X из Y» */
  adminView?: boolean;
}

export function ClassCard({ cls, tz, onOpen, showDay, adminView }: Props) {
  const color = cls.style.color ?? 'var(--app-sage)';
  const left = cls.capacity - cls.bookedCount;
  const started = new Date(cls.startsAt).getTime() <= Date.now();
  const cancelled = cls.status === 'cancelled';
  const muted = started || cancelled;

  return (
    <motion.button
      type="button"
      layout
      variants={cardVariants}
      whileTap={{ scale: 0.985 }}
      onClick={() => {
        haptic.tap();
        onOpen(cls);
      }}
      className={[
        'relative flex w-full gap-4 overflow-hidden rounded-3xl bg-card p-4 text-left shadow-soft ring-1 ring-line/60',
        muted ? 'opacity-60' : '',
      ].join(' ')}
    >
      {/* время */}
      <div className="flex w-14 shrink-0 flex-col pt-0.5">
        {showDay && <span className="mb-0.5 text-[11px] font-bold tracking-wide text-muted uppercase">{relativeDay(cls.startsAt, tz)}</span>}
        <span className={`font-display text-[22px] leading-none font-medium tabular-nums ${cancelled ? 'line-through' : ''}`}>
          {timeOf(cls.startsAt, tz)}
        </span>
        <span className="mt-1 text-xs text-muted tabular-nums">to {endTimeOf(cls.startsAt, cls.durationMin, tz)}</span>
      </div>

      {/* цветная «нить» направления */}
      <span className="w-[3px] shrink-0 rounded-full" style={{ backgroundColor: color }} />

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="truncate text-[15.5px] leading-snug font-bold">{cls.title ?? cls.style.name}</h3>
          <AnimatePresence initial={false}>
            {cls.isBookedByMe && !cancelled && (
              <motion.span
                key="booked"
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1, transition: spring }}
                exit={{ scale: 0.4, opacity: 0 }}
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-sage text-white"
                aria-label="You're booked"
              >
                <CheckIcon width={14} height={14} strokeWidth={2.6} />
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <p className="mt-0.5 truncate text-[13px] text-muted">
          {cls.teacher.name}
          {cls.title ? ` · ${cls.style.name}` : ''}
        </p>

        <div className="mt-3">
          {cancelled ? (
            <span className="rounded-full bg-clay-soft px-2.5 py-1 text-xs font-bold text-clay">Cancelled by studio</span>
          ) : started ? (
            <span className="text-xs font-semibold text-muted">In progress</span>
          ) : (
            <>
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                <span className={left <= 0 ? 'text-clay' : left <= 3 ? 'text-clay' : 'text-muted'}>
                  {adminView ? `${cls.bookedCount} of ${cls.capacity} booked` : seatsLeftLabel(left)}
                </span>
                {cls.isBookedByMe && <span className="text-sage">You're booked</span>}
              </div>
              <SeatsBar booked={cls.bookedCount} capacity={cls.capacity} color={left <= 0 ? 'var(--app-clay)' : color} />
            </>
          )}
        </div>
      </div>
    </motion.button>
  );
}
