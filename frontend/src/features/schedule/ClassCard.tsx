import type { ClassDto, LocationDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { Avatar, LevelBadge } from '../../components/Avatar';
import { BookButton } from '../../components/BookButton';
import { SeatsBar } from '../../components/SeatsBar';
import { ChevronIcon, ClockIcon, MatIcon, PinIcon } from '../../components/ui/Icons';
import { endTimeOf, relativeDay, seatsLeftLabel, timeOf } from '../../lib/dates';
import { ease, itemVariants, layoutSpring } from '../../lib/motion';
import { haptic, mapsHref, openExternal } from '../../lib/telegram';

interface Props {
  cls: ClassDto;
  tz: string;
  expanded: boolean;
  onToggle: () => void;
  onBook: () => void;
  onRelease: () => void;
  onJoinWaitlist?: () => void;
  onLeaveWaitlist?: () => void;
  pending: boolean;
  /** Показывать день («Today», «Tue 16 Dec») — для My Practice */
  showDay?: boolean;
}

/**
 * Карточка занятия. Тап — плавно раскрывает детали (layout + AnimatePresence):
 * описание практики, уровень, зал и коврики, преподаватель.
 */
export function ClassCard({
  cls,
  tz,
  expanded,
  onToggle,
  onBook,
  onRelease,
  onJoinWaitlist,
  onLeaveWaitlist,
  pending,
  showDay,
}: Props) {
  const color = cls.style.color ?? 'var(--app-sage)';
  const left = Math.max(0, cls.capacity - cls.bookedCount);
  const started = new Date(cls.startsAt).getTime() <= Date.now();
  const cancelled = cls.status === 'cancelled';
  const description = cls.description ?? cls.style.description;

  return (
    <motion.article
      layout
      variants={itemVariants}
      transition={layoutSpring}
      style={{ borderRadius: 24 }}
      className={[
        'relative overflow-hidden bg-card shadow-soft ring-1 ring-line/60',
        started && !cancelled ? 'opacity-60' : '',
      ].join(' ')}
    >
      <motion.button
        layout="position"
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          haptic.tap();
          onToggle();
        }}
        className="flex w-full gap-4 p-4 pb-3 text-left"
      >
        <div className="flex w-[58px] shrink-0 flex-col pt-0.5">
          {showDay && (
            <span className="mb-1 text-[10.5px] font-bold tracking-wide text-clay uppercase">{relativeDay(cls.startsAt, tz)}</span>
          )}
          <span className={`font-display text-[23px] leading-none font-medium tabular-nums ${cancelled ? 'line-through opacity-60' : ''}`}>
            {timeOf(cls.startsAt, tz)}
          </span>
          <span className="mt-1.5 text-[11.5px] text-muted tabular-nums">{cls.durationMin} min</span>
        </div>

        {/* цветная «нить» направления */}
        <span className="w-[3px] shrink-0 rounded-full" style={{ backgroundColor: color }} />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-[16px] leading-snug font-bold">{cls.title ?? cls.style.name}</h3>
              <p className="mt-0.5 truncate text-[13px] text-muted">
                with {cls.teacher.name}
                {cls.title ? ` · ${cls.style.name}` : ''}
              </p>
            </div>
            <motion.span
              animate={{ rotate: expanded ? 180 : 0 }}
              transition={layoutSpring}
              className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-bg text-muted ring-1 ring-line"
            >
              <ChevronIcon width={16} height={16} />
            </motion.span>
          </div>
        </div>
      </motion.button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="details"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1, transition: { height: layoutSpring, opacity: { duration: 0.25, delay: 0.05 } } }}
            exit={{ height: 0, opacity: 0, transition: { height: { duration: 0.28, ease }, opacity: { duration: 0.12 } } }}
            className="overflow-hidden"
          >
            <div className="space-y-4 px-4 pb-2">
              {description && <p className="text-[14px] leading-relaxed text-ink/80">{description}</p>}

              <div className="flex flex-wrap gap-2">
                {cls.level && (
                  <Pill>
                    <LevelBadge level={cls.level} />
                  </Pill>
                )}
                <Pill>
                  <ClockIcon width={14} height={14} />
                  {timeOf(cls.startsAt, tz)}–{endTimeOf(cls.startsAt, cls.durationMin, tz)}
                </Pill>
                {cls.location && !cls.place && (
                  <Pill>
                    <PinIcon width={14} height={14} />
                    {cls.location}
                  </Pill>
                )}
                <Pill>
                  <MatIcon width={14} height={14} />
                  {cls.matsProvided ? 'Mats & props provided' : 'Bring your own mat'}
                </Pill>
              </div>

              {cls.place && <PlaceCard place={cls.place} />}

              <div className="flex items-center gap-3 rounded-2xl bg-bg/70 p-3 ring-1 ring-line/60">
                <Avatar name={cls.teacher.name} src={cls.teacher.photoUrl} size={44} />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold tracking-widest text-muted uppercase">Your teacher</p>
                  <p className="truncate font-semibold">{cls.teacher.name}</p>
                  {cls.teacher.bio && <p className="truncate text-xs text-muted">{cls.teacher.bio}</p>}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* места + кнопка */}
      <motion.div layout="position" className="flex items-end gap-4 px-4 pt-1 pb-4">
        <div className="min-w-0 flex-1">
          {cancelled ? (
            <span className="inline-block rounded-full bg-clay-soft px-2.5 py-1 text-xs font-bold text-clay">
              Cancelled by studio{cls.cancelReason ? ` · ${cls.cancelReason}` : ''}
            </span>
          ) : started ? (
            <span className="text-xs font-semibold text-muted">In progress</span>
          ) : (
            <>
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                <motion.span
                  key={left}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={left <= 3 ? 'text-clay' : 'text-muted'}
                >
                  {left <= 0 && cls.waitlistCount > 0 ? `Full · ${cls.waitlistCount} waiting` : seatsLeftLabel(left)}
                </motion.span>
                <span className="text-muted/80 tabular-nums">
                  {cls.bookedCount}/{cls.capacity}
                </span>
              </div>
              <SeatsBar booked={cls.bookedCount} capacity={cls.capacity} color={left <= 0 ? 'var(--app-clay)' : color} />
            </>
          )}
        </div>
        {(!started || cls.isBookedByMe) && (!cancelled || cls.isBookedByMe) && (
          <BookButton
            booked={cls.isBookedByMe}
            full={left <= 0}
            disabled={(started || cancelled) && !cls.isBookedByMe}
            pending={pending}
            onBook={onBook}
            onRelease={onRelease}
            waitlistPosition={cls.myWaitlistPosition}
            onJoinWaitlist={onJoinWaitlist}
            onLeaveWaitlist={onLeaveWaitlist}
          />
        )}
      </motion.div>
    </motion.article>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-bg px-3 py-1.5 text-xs font-semibold text-ink/75 ring-1 ring-line/70">
      {children}
    </span>
  );
}

/** Где проходит занятие + кнопка Google Maps (WebApp.openLink — открывается в браузере/приложении карт). */
function PlaceCard({ place }: { place: LocationDto }) {
  return (
    <div className="space-y-2.5 rounded-2xl bg-bg/70 p-3 ring-1 ring-line/60">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-clay-soft text-clay">
          <PinIcon width={18} height={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">Location</p>
          <p className="truncate font-semibold">{place.name}</p>
          {place.address && <p className="truncate text-xs text-muted">{place.address}</p>}
        </div>
      </div>
      {place.notes && <p className="px-1 text-[13px] leading-snug text-ink/75 italic">{place.notes}</p>}
      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        onClick={(e) => {
          e.stopPropagation();
          haptic.tap();
          openExternal(mapsHref(place));
        }}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-ink py-2.5 text-[13px] font-bold text-bg shadow-soft"
      >
        <PinIcon width={15} height={15} /> Open in Google Maps
      </motion.button>
    </div>
  );
}
