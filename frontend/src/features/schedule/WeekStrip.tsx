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
    <div ref={scroller} role="tablist" aria-label={t('chooseDay')} className="fade-x -mx-4 -my-3 flex gap-2.5 overflow-x-auto px-4 py-3">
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
            className={`relative flex h-[72px] w-14 shrink-0 flex-col items-center justify-center rounded-[20px] bg-bg px-1.5 ${active ? '' : 'neu-sm'}`}
          >
            {active && (
              <motion.span
                layoutId="day-indicator"
                transition={spring}
                className="neu-in absolute inset-0 rounded-[20px] bg-sage-soft ring-1 ring-sage/45 ring-inset"
              />
            )}
            <span
              className={[
                // «Сегодня»/«Today» длиннее дня недели — мельче и почти без разрядки, чтобы по краям оставался отступ
                day === today && tc('today').length > 3
                  ? 'relative max-w-full text-[8.5px] font-bold tracking-[0.02em] uppercase transition-colors'
                  : 'relative text-[10.5px] font-bold tracking-wider uppercase transition-colors',
                weekend ? 'text-clay' : active ? 'text-ink' : 'text-muted',
              ].join(' ')}
            >
              {day === today ? tc('today') : weekdayShort(day)}
            </span>
            <span
              className={`relative mt-1 font-display text-[22px] leading-none font-normal tabular-nums transition-colors ${active || busy.has(day) ? 'text-ink' : 'text-muted/75'}`}
            >
              {dayNumber(day)}
            </span>
            <span className="relative mt-1.5 flex h-1.5 items-center">
              {booked.has(day) ? (
                <motion.span layout className={`size-1.5 rounded-full bg-sage`} />
              ) : busy.has(day) ? (
                <span className={`size-1 rounded-full bg-muted/45`} />
              ) : null}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
