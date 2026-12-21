import type { ClassDto, LocationDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { Avatar, LevelBadge } from '../../components/Avatar';
import { BookButton } from '../../components/BookButton';
import { SeatsBar } from '../../components/SeatsBar';
import { LangTags, langNames } from '../../components/LangTags';
import { ChevronIcon, ClockIcon, MatIcon, PinIcon, SparkleIcon } from '../../components/ui/Icons';
import { durationShort, endTimeOf, eventWhen, relativeDay, seatsLeftLabel, timeOf } from '../../lib/dates';
import { ease, itemVariants, layoutSpring } from '../../lib/motion';
import { haptic, mapsHref, openExternal } from '../../lib/telegram';
import { common } from '../../i18n/common';
import { useT } from '../../i18n/core';
import { scheduleMsgs } from './messages';
import { WeatherCard, WeatherChip } from './Weather';
import { passMsgs } from '../passes/messages';
import { FreeBadge, PriceLabel } from '../pricing/PriceTag';
import { addToGoogle, downloadIcs } from '../../lib/calendar';
import { useNav } from '../../app/nav';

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
  /** Внутри карточки учителя — без перехода на неё же */
  hideTeacherLink?: boolean;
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
  hideTeacherLink,
}: Props) {
  const { open } = useNav();
  const t = useT(scheduleMsgs);
  const tc = useT(common);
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
        'relative overflow-hidden bg-card shadow-soft ring-1',
        cls.price === 0 && !cancelled ? 'free-card ring-sage/35' : 'ring-transparent',
        started && !cancelled ? 'opacity-60' : '',
      ].join(' ')}
    >
      <motion.button
        layout="position"
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          haptic.tap();
          // у мероприятия своя страница
          if (cls.kind !== 'class') open({ kind: 'event', cls });
          else onToggle();
        }}
        className="flex w-full gap-3 p-4 pb-3 text-start min-[380px]:gap-4"
      >
        <div className="flex min-w-[58px] shrink-0 flex-col pt-0.5">
          {showDay && (
            <span className="mb-1 text-[10.5px] font-bold tracking-wide text-clay uppercase">{relativeDay(cls.startsAt, tz)}</span>
          )}
          <span className={`font-display text-[23px] leading-none font-medium tabular-nums ${cancelled ? 'line-through opacity-60' : ''}`}>
            {timeOf(cls.startsAt, tz)}
          </span>
          <span className="mt-1.5 text-[11.5px] text-muted tabular-nums">
            {cls.durationMin < 120 ? tc('minutes', { n: cls.durationMin }) : durationShort(cls.durationMin)}
          </span>
          {cls.price ? <PriceLabel price={cls.price} /> : null}
        </div>

        {/* цветная «нить» направления */}
        <span className="w-[3px] shrink-0 rounded-full" style={{ backgroundColor: color }} />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex min-w-0 items-start gap-1.5">
                <h3 className="line-clamp-2 text-[16px] leading-snug font-bold break-words">{cls.title ?? cls.style.name}</h3>
                <LangTags langs={cls.languages} />
              </div>
              <p className="mt-0.5 truncate text-[13px] text-muted">
                {tc('withTeacher', { name: cls.teacher.name })}
                {cls.title ? ` · ${cls.style.name}` : ''}
              </p>
              {cls.kind !== 'class' && <KindBadge kind={cls.kind} />}
              {cls.price === 0 && !cancelled && <FreeBadge />}
              {cls.weather && !cancelled && !expanded && (
                <div>
                  <WeatherChip w={cls.weather} />
                </div>
              )}
            </div>
            <motion.span
              animate={{ rotate: expanded ? 180 : 0 }}
              transition={layoutSpring}
              className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-bg text-muted neu-sm"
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
                  <span dir="ltr" className="tabular-nums">
                    {cls.durationMin >= 1440 ? eventWhen(cls.startsAt, cls.durationMin, tz) : `${timeOf(cls.startsAt, tz)}–${endTimeOf(cls.startsAt, cls.durationMin, tz)}`}
                  </span>
                </Pill>
                {cls.location && !cls.place && (
                  <Pill>
                    <PinIcon width={14} height={14} />
                    {cls.location}
                  </Pill>
                )}
                <Pill>
                  <GlobeIcon />
                  {langNames(cls.languages)}
                </Pill>
                <Pill>
                  <MatIcon width={14} height={14} />
                  {cls.matsProvided ? t('matsProvided') : t('bringMat')}
                </Pill>
              </div>

              {cls.weather && !cancelled && <WeatherCard w={cls.weather} own={cls.isOwn} />}

              {cls.place && <PlaceCard place={cls.place} />}

              {cls.isBookedByMe && !cancelled && !started && <MyBookingExtras cls={cls} />}

              {!hideTeacherLink && (
                <TeacherRow
                  cls={cls}
                  onOpen={() => {
                    haptic.tap();
                    open({ kind: 'teacher', teacherId: cls.teacher.id });
                  }}
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* места + кнопка */}
      <motion.div layout="position" className="flex items-end gap-4 px-4 pt-1 pb-4">
        <div className="min-w-0 flex-1">
          {cancelled ? (
            <span className="inline-block rounded-full bg-clay-soft px-2.5 py-1 text-xs font-bold text-clay">
              {cls.cancelReason ? t('cancelledWithReason', { reason: cls.cancelReason }) : t('cancelledByStudio')}
            </span>
          ) : started ? (
            <span className="text-xs font-semibold text-muted">{t('inProgress')}</span>
          ) : (
            <>
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                <motion.span
                  key={left}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`leading-tight ${left <= 3 ? 'text-clay' : 'text-muted'}`}
                >
                  {left <= 0 && cls.waitlistCount > 0 ? t('fullWaiting', { n: cls.waitlistCount }) : seatsLeftLabel(left)}
                </motion.span>
                <span dir="ltr" className="text-muted/80 tabular-nums">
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

/** Преподаватель занятия — тап открывает его карточку. */
export function TeacherRow({ cls, onOpen }: { cls: ClassDto; onOpen: () => void }) {
  const t = useT(scheduleMsgs);
  const line = cls.teacher.tagline ?? cls.teacher.bio;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="flex w-full items-center gap-3 rounded-2xl bg-bg p-3 text-start neu-sm transition-colors active:bg-bg"
    >
      <Avatar name={cls.teacher.name} src={cls.teacher.photoUrl} size={44} />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold tracking-widest text-muted uppercase">{t('yourTeacher')}</p>
        <p className="truncate font-semibold">{cls.teacher.name}</p>
        {line && <p className="truncate text-xs text-muted">{line}</p>}
      </div>
      <ChevronIcon width={16} height={16} className="shrink-0 -rotate-90 text-muted rtl:rotate-90" />
    </button>
  );
}

/** «Воркшоп» / «Ретрит» / «Особая практика» */
export function KindBadge({ kind }: { kind: Exclude<ClassDto['kind'], 'class'> }) {
  const t = useT(scheduleMsgs);
  return (
    <span className="mt-1 me-1.5 inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 text-[10.5px] font-bold tracking-wider text-gold uppercase">
      <SparkleIcon width={11} height={11} />
      {t(`kind_${kind}`)}
    </span>
  );
}

/** Оплата напрямую преподавателю: реквизиты (только записавшимся) или подсказка. */
export function PayToTeacher({ cls, booked }: { cls: ClassDto; booked: boolean }) {
  const t = useT(scheduleMsgs);
  if (cls.price === 0 || cls.myPayment === 'pass') return null;
  if (booked && cls.paidConfirmed) {
    return (
      <p className="inline-flex items-center gap-1.5 rounded-full bg-sage-soft px-3 py-1 text-[12px] font-semibold text-sage-ink">✓ {t('paidToTeacher')}</p>
    );
  }
  if (!booked) {
    if (cls.price === null && !cls.deposit) return null;
    return <p className="text-[12.5px] leading-snug text-muted">{t('payAfterBooking')}</p>;
  }
  return (
    <div className="rounded-2xl bg-gold/10 p-3 ring-1 ring-gold/25">
      <p className="text-[11px] font-bold tracking-widest text-gold uppercase">
        {cls.payTo ? t('payTeacherTo', { name: cls.teacher.name.split(/\s+/)[0] ?? cls.teacher.name }) : t('payTeacher')}
      </p>
      {cls.deposit ? <p className="mt-1 text-[13px] font-semibold">{t('depositHolds', { n: cls.deposit })}</p> : null}
      {cls.payTo && <p className="mt-1 text-[14px] leading-snug whitespace-pre-line select-text">{cls.payTo}</p>}
    </div>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-bg px-3 py-1.5 text-xs font-semibold text-ink/75 neu-in-sm">
      {children}
    </span>
  );
}

/** Где проходит занятие + кнопка Google Maps (WebApp.openLink — открывается в браузере/приложении карт). */
export function PlaceCard({ place }: { place: LocationDto }) {
  const t = useT(scheduleMsgs);
  return (
    <div className="space-y-2.5 rounded-2xl bg-bg p-3 neu-in">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-clay-soft text-clay">
          <PinIcon width={18} height={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">{t('location')}</p>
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
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-sage py-2.5 text-[13px] font-bold text-on-sage neu-sm"
      >
        <PinIcon width={15} height={15} /> {t('openMaps')}
      </motion.button>
    </div>
  );
}

function GlobeIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}

/** Для своей записи: чем оплачено и «Добавить в календарь». */
export function MyBookingExtras({ cls }: { cls: ClassDto }) {
  const t = useT(passMsgs);
  const btn = 'flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-bg px-3 py-2.5 text-[12.5px] font-bold text-ink/80 neu-sm';
  return (
    <div className="space-y-2.5">
      {cls.myPayment === 'pass' && (
        <p className="inline-flex items-center gap-1.5 rounded-full bg-sage-soft px-3 py-1 text-[12px] font-semibold text-sage-ink">✓ {t('paidWithPass')}</p>
      )}
      {cls.myPayment === 'studio' && <PayToTeacher cls={cls} booked />}
      <div>
        <p className="mb-1.5 text-[11px] font-bold tracking-widest text-muted uppercase">{t('addToCalendar')}</p>
        <div className="flex gap-2">
          <button
            type="button"
            className={btn}
            onClick={(e) => {
              e.stopPropagation();
              haptic.tap();
              downloadIcs(cls);
            }}
          >
            <CalendarPlusIcon /> {t('calendarFile')}
          </button>
          <button
            type="button"
            className={btn}
            onClick={(e) => {
              e.stopPropagation();
              haptic.tap();
              addToGoogle(cls);
            }}
          >
            <CalendarPlusIcon /> {t('googleCalendar')}
          </button>
        </div>
      </div>
    </div>
  );
}

function CalendarPlusIcon() {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17M12 13v5M9.5 15.5h5" />
    </svg>
  );
}
