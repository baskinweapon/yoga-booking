import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { dayNumber, weekdayShort } from '../../lib/dates';
import { spring } from '../../lib/motion';
import { haptic } from '../../lib/telegram';

interface Props {
  days: string[];
  selected: string;
  onSelect: (day: string) => void;
  /** дни, в которых есть занятия (с учётом фильтров) */
  busy: Set<string>;
  /** дни, где пользователь записан */
  booked: Set<string>;
  today: string;
}

export function WeekStrip({ days, selected, onSelect, busy, booked, today }: Props) {
  const scroller = useRef<HTMLDivElement>(null);

  // держим выбранный день в зоне видимости
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-day="${selected}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [selected]);

  return (
    <div ref={scroller} className="no-scrollbar -mx-5 flex gap-1.5 overflow-x-auto px-5 py-1">
      {days.map((day) => {
        const active = day === selected;
        // Израиль: выходные — пятница и суббота (Шаббат)
        const weekend = [5, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
        return (
          <motion.button
            key={day}
            data-day={day}
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => {
              if (day !== selected) haptic.select();
              onSelect(day);
            }}
            className="relative flex h-[68px] w-[50px] shrink-0 flex-col items-center justify-center rounded-2xl"
          >
            {active && (
              <motion.span layoutId="day-pill" transition={spring} className="absolute inset-0 rounded-2xl bg-ink shadow-soft" />
            )}
            <span
              className={[
                'relative text-[11px] font-bold uppercase tracking-wide',
                active ? 'text-bg/70' : weekend ? 'text-clay' : 'text-muted',
              ].join(' ')}
            >
              {day === today ? 'Today' : weekdayShort(day)}
            </span>
            <span className={`relative mt-0.5 font-display text-[21px] leading-none font-medium tabular-nums ${active ? 'text-bg' : busy.has(day) ? 'text-ink' : 'text-muted/60'}`}>
              {dayNumber(day)}
            </span>
            <span className="relative mt-1.5 flex h-1.5 gap-0.5">
              {booked.has(day) ? (
                <span className={`size-1.5 rounded-full ${active ? 'bg-bg' : 'bg-sage'}`} />
              ) : busy.has(day) ? (
                <span className={`size-1 rounded-full ${active ? 'bg-bg/50' : 'bg-muted/40'}`} />
              ) : null}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
