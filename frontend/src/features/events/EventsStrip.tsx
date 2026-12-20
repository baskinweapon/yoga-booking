import type { MeDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useEvents } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { CheckIcon } from '../../components/ui/Icons';
import { useT } from '../../i18n/core';
import { eventWhen } from '../../lib/dates';
import { haptic } from '../../lib/telegram';
import { KindBadge } from '../schedule/ClassCard';
import { EventCover } from './EventCover';
import { eventMsgs } from './messages';

/** Лента мероприятий над расписанием: воркшопы, ретриты, особые практики. Нет мероприятий — ленты нет. */
export function EventsStrip({ me }: { me: MeDto }) {
  const t = useT(eventMsgs);
  const { open } = useNav();
  const events = useEvents();
  const list = events.data ?? [];
  if (!list.length) return null;
  const tz = me.config.studioTz;

  return (
    <section>
      <h2 className="mb-3 px-1 font-display text-[22px] leading-tight font-normal">{t('title')}</h2>
      <div className="fade-x -mx-4 -my-3 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 py-4">
        {list.map((e) => {
          const left = Math.max(0, e.capacity - e.bookedCount);
          return (
            <motion.button
              key={e.id}
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => {
                haptic.tap();
                open({ kind: 'event', cls: e });
              }}
              className={`${list.length === 1 ? "w-full" : "w-[264px]"} shrink-0 snap-start overflow-hidden rounded-[22px] bg-card text-start shadow-soft ring-1 ${e.isBookedByMe ? 'ring-sage/50' : 'ring-transparent'}`}
            >
              <EventCover cls={e} className="aspect-[16/9] w-full" />
              <div className="space-y-1 p-3.5 pt-2">
                <div className="flex items-center justify-between gap-2">
                  {e.kind !== 'class' && <KindBadge kind={e.kind} />}
                  {e.isBookedByMe && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-sage">
                      <CheckIcon width={12} height={12} />
                    </span>
                  )}
                </div>
                <h3 className="line-clamp-2 text-[15.5px] leading-snug font-bold">{e.title ?? e.style.name}</h3>
                <p className="text-[12.5px] text-muted">{eventWhen(e.startsAt, e.durationMin, tz)}</p>
                <div className="flex items-center justify-between pt-1 text-[12.5px] font-semibold">
                  <span dir="ltr" className="tabular-nums">
                    {e.price ? `₪${e.price}` : ''}
                  </span>
                  <span className={left <= 3 ? 'text-clay' : 'text-muted'}>{left <= 0 ? t('full') : t('spotsLeft', { n: left })}</span>
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>
    </section>
  );
}
