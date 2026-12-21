import type { ClassDto, MeDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useClass } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { LevelBadge } from '../../components/Avatar';
import { BookButton } from '../../components/BookButton';
import { langNames } from '../../components/LangTags';
import { SeatsBar } from '../../components/SeatsBar';
import { ClockIcon, MatIcon, ShareIcon, UsersIcon } from '../../components/ui/Icons';
import { Sheet } from '../../components/ui/Sheet';
import { useBookingActions } from '../../hooks/useBookingActions';
import { useT } from '../../i18n/core';
import { eventDays, eventWhen } from '../../lib/dates';
import { ease } from '../../lib/motion';
import { classShareUrl, haptic, shareLink } from '../../lib/telegram';
import { KindBadge, MyBookingExtras, PayToTeacher, PlaceCard, TeacherRow } from '../schedule/ClassCard';
import { scheduleMsgs } from '../schedule/messages';
import { WeatherCard } from '../schedule/Weather';
import { EventCover } from './EventCover';
import { eventMsgs } from './messages';

/** Страница мероприятия: обложка, когда и где, описание, учитель, цена и предоплата, запись. */
export function EventSheet({ initial, me, depth, isTop }: { initial: ClassDto; me: MeDto; depth: number; isTop: boolean }) {
  const { back, open } = useNav();
  const q = useClass(initial.id, initial);
  const cls = q.data ?? initial;
  const t = useT(eventMsgs);
  const ts = useT(scheduleMsgs);
  const tz = me.config.studioTz;
  const actions = useBookingActions(me);

  const left = Math.max(0, cls.capacity - cls.bookedCount);
  const started = new Date(cls.startsAt).getTime() <= Date.now();
  const cancelled = cls.status === 'cancelled';
  const days = eventDays(cls.startsAt, cls.durationMin, tz);
  const description = cls.description ?? cls.style.description;

  return (
    <Sheet
      onClose={back}
      depth={depth}
      footer={
        isTop && (!started || cls.isBookedByMe) && (!cancelled || cls.isBookedByMe) ? (
          <div className="flex items-center gap-4 border-t border-line/60 bg-card px-5 pt-3 pb-[max(env(safe-area-inset-bottom),14px)]">
            <div className="min-w-0 flex-1">
              {cls.price ? (
                <p dir="ltr" className="text-start font-display text-[22px] leading-none font-medium tabular-nums">
                  ₪{cls.price}
                </p>
              ) : null}
              <p className={`mt-1 text-[12px] font-semibold ${left <= 3 ? 'text-clay' : 'text-muted'}`}>
                {left <= 0 ? (cls.waitlistCount ? t('waiting', { n: cls.waitlistCount }) : t('full')) : t('spotsLeft', { n: left })}
              </p>
            </div>
            <BookButton
              size="lg"
              booked={cls.isBookedByMe}
              full={left <= 0}
              disabled={(started || cancelled) && !cls.isBookedByMe}
              pending={actions.isPending(cls.id)}
              onBook={() => actions.onBook(cls)}
              onRelease={() => void actions.onRelease(cls)}
              waitlistPosition={cls.myWaitlistPosition}
              onJoinWaitlist={() => actions.onJoinWaitlist(cls)}
              onLeaveWaitlist={() => void actions.onLeaveWaitlist(cls)}
            />
          </div>
        ) : undefined
      }
    >
      <div className="space-y-5 pb-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4, ease }}
          className="relative overflow-hidden rounded-[24px] shadow-soft"
        >
          <EventCover cls={cls} className="aspect-[16/10] w-full" />
          <div className="absolute end-3 top-3 flex gap-2">
            {(cls.isOwn || me.isAdmin) && (
              <button
                type="button"
                onClick={() => {
                  haptic.tap();
                  open({ kind: 'attendees', cls });
                }}
                className="flex h-9 items-center gap-1.5 rounded-full bg-black/45 px-3 text-xs font-bold text-white backdrop-blur-md"
              >
                <UsersIcon width={15} height={15} /> {t('manage')}
              </button>
            )}
            {!cancelled && (
              <button
                type="button"
                aria-label={t('share')}
                onClick={() => {
                  haptic.tap();
                  shareLink(classShareUrl(me.config.appLink, cls.id), t('shareText', { title: cls.title ?? cls.style.name, when: eventWhen(cls.startsAt, cls.durationMin, tz) }));
                }}
                className="flex size-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md"
              >
                <ShareIcon width={17} height={17} />
              </button>
            )}
          </div>
        </motion.div>

        <div>
          {cls.kind !== 'class' && <KindBadge kind={cls.kind} />}
          <h2 className="mt-1 font-display text-[28px] leading-tight font-medium">{cls.title ?? cls.style.name}</h2>
          <p className="mt-1 text-[15px] font-semibold text-ink/80">{eventWhen(cls.startsAt, cls.durationMin, tz)}</p>
          {cancelled && (
            <p className="mt-2 inline-block rounded-full bg-clay-soft px-2.5 py-1 text-xs font-bold text-clay">
              {cls.cancelReason ? ts('cancelledWithReason', { reason: cls.cancelReason }) : ts('cancelledByStudio')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {days > 1 && (
            <Pill>
              <ClockIcon width={14} height={14} /> {t('days', { n: days })}
            </Pill>
          )}
          {cls.level && (
            <Pill>
              <LevelBadge level={cls.level} />
            </Pill>
          )}
          <Pill>{langNames(cls.languages)}</Pill>
          <Pill>
            <MatIcon width={14} height={14} />
            {cls.matsProvided ? ts('matsProvided') : ts('bringMat')}
          </Pill>
        </div>

        {!cancelled && !started && left > 0 && <SeatsBar booked={cls.bookedCount} capacity={cls.capacity} color={cls.style.color ?? 'var(--app-sage)'} />}

        {description && (
          <section>
            <h3 className="mb-2 text-[11px] font-bold tracking-widest text-muted uppercase">{t('about')}</h3>
            <p className="text-[15px] leading-relaxed whitespace-pre-line text-ink/85">{description}</p>
          </section>
        )}

        {cls.weather && cls.status === 'scheduled' && <WeatherCard w={cls.weather} own={cls.isOwn} />}
        {cls.place && <PlaceCard place={cls.place} />}

        <TeacherRow
          cls={cls}
          onOpen={() => {
            haptic.tap();
            open({ kind: 'teacher', teacherId: cls.teacher.id });
          }}
        />

        {(cls.price || cls.deposit) && !cls.isBookedByMe ? (
          <div className="space-y-1.5 rounded-2xl bg-gold/10 p-3.5 ring-1 ring-gold/25">
            {cls.deposit ? <p className="text-[14px] font-semibold">{ts('depositHolds', { n: cls.deposit })}</p> : null}
            <PayToTeacher cls={cls} booked={false} />
          </div>
        ) : null}

        {cls.isBookedByMe && !cancelled && !started && <MyBookingExtras cls={cls} />}
      </div>
    </Sheet>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-bg px-3 py-1.5 text-xs font-semibold text-ink/75 neu-in-sm">
      {children}
    </span>
  );
}
