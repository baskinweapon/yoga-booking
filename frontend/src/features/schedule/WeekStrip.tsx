import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { dayNumber, weekdayShort } from '../../lib/dates';
import { spring } from '../../lib/motion';
import { haptic } from '../../lib/telegram';
import { common } from '../../i18n/common';
import { useT } from '../../i18n/core';
import { scheduleMsgs } from './messages';

interface Props {
  days: string[];
  selected: string;
  onSelect: (day: string) => void;
  /** дни, в которых есть занятия (с учётом фильтра) */
  busy: Set<string>;
  /** дни, где пользователь записан */
  booked: Set<string>;
  today: string;
}

/**
 * Горизонтальный календарь. Индикатор выбранного дня — один элемент с layoutId,
 * поэтому он «перетекает» между днями, а не перерисовывается.
 */
export function WeekStrip({ days, selected, onSelect, busy, booked, today }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const t = useT(scheduleMsgs);
  const tc = useT(common);

  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-day="${selected}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [selected]);

  return (
    <div ref={scroller} role="tablist" aria-label={t('chooseDay')} className="no-scrollbar -mx-5 flex gap-1 overflow-x-auto px-5 py-1">
      {days.map((day) => {
        const active = day === selected;
        // Израиль: выходные — пятница и суббота (Шаббат)
        const weekend = [5, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
        return (
          <motion.button
            key={day}
            data-day={day}
            type="button"
            role="tab"
            aria-selected={active}
            whileTap={{ scale: 0.9 }}
            onClick={() => {
              if (day !== selected) haptic.select();
              onSelect(day);
            }}
            className="relative flex h-[74px] w-[52px] shrink-0 flex-col items-center justify-center rounded-[20px]"
          >
            {active && (
              <motion.span
                layoutId="day-indicator"
                transition={spring}
                className="absolute inset-0 rounded-[20px] bg-ink shadow-float"
              />
            )}
            <span
              className={[
                // «Сегодня» длиннее «Today» — мельче и без разрядки, чтобы влезло в ячейку
                day === today && tc('today').length > 5
                  ? 'relative text-[9px] font-bold tracking-normal uppercase transition-colors'
                  : 'relative text-[10.5px] font-bold tracking-wider uppercase transition-colors',
                active ? 'text-bg/65' : weekend ? 'text-clay' : 'text-muted',
              ].join(' ')}
            >
              {day === today ? tc('today') : weekdayShort(day)}
            </span>
            <span
              className={`relative mt-1 font-display text-[22px] leading-none font-medium tabular-nums transition-colors ${active ? 'text-bg' : busy.has(day) ? 'text-ink' : 'text-muted/75'}`}
            >
              {dayNumber(day)}
            </span>
            <span className="relative mt-1.5 flex h-1.5 items-center">
              {booked.has(day) ? (
                <motion.span layout className={`size-1.5 rounded-full ${active ? 'bg-clay' : 'bg-sage'}`} />
              ) : busy.has(day) ? (
                <span className={`size-1 rounded-full ${active ? 'bg-bg/40' : 'bg-muted/35'}`} />
              ) : null}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
