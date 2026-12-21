import type { MeDto } from '@yoga/shared';
import { animate, AnimatePresence, LayoutGroup, motion, useMotionValue, useTransform } from 'motion/react';
import { useEffect, useState } from 'react';
import { useMyBookings, useMyPasses, useMyWaitlist } from '../../api/hooks';
import { PassCard } from '../passes/PassCard';
import { PASSES_ENABLED } from '../passes/flags';
import { passMsgs } from '../passes/messages';
import { useNav } from '../../app/nav';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { useBookingActions } from '../../hooks/useBookingActions';
import { listVariants } from '../../lib/motion';
import { common } from '../../i18n/common';
import { useT } from '../../i18n/core';
import { haptic } from '../../lib/telegram';
import { ClassCard } from '../schedule/ClassCard';
import { BecomeTeacherCard } from './BecomeTeacher';
import { MeditationStats } from './MeditationStats';
import { practiceMsgs } from './messages';

type PracticeKey = keyof typeof practiceMsgs.en;

export function MyPracticeScreen({ me }: { me: MeDto }) {
  const q = useMyBookings();
  const { setTab } = useNav();
  const actions = useBookingActions(me);
  const [expanded, setExpanded] = useState<number | null>(null);
  const waitlist = useMyWaitlist().data ?? [];
  const passes = useMyPasses().data ?? [];
  const tp = useT(passMsgs);
  const t = useT(practiceMsgs);
  const tc = useT(common);

  const bookings = q.data ?? me.bookings;
  const upcoming = bookings.filter((b) => b.class.status === 'scheduled').length;

  return (
    <div className="flex flex-col gap-5">
      {/* счётчики практики */}
      <div className="grid grid-cols-3 gap-2.5">
        <Stat value={me.stats.attended} label={t('statPractices', { n: me.stats.attended })} accent />
        <Stat value={me.stats.attendedLast30} label={t('statLast30')} />
        <Stat value={upcoming} label={t('statUpcoming')} />
      </div>

      {me.stats.attended > 0 && (
        <p className="-mt-2 text-sm text-muted">{t(milestone(me.stats.attended))}</p>
      )}

      <MeditationStats stats={me.stats} tz={me.config.studioTz} />

      {PASSES_ENABLED && passes.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-[22px] font-medium">{tp('myPasses')}</h2>
          <div className="space-y-2.5">
            {passes.map((p) => (
              <PassCard key={p.id} pass={p} />
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-display text-[22px] font-medium">{t('upcomingTitle')}</h2>
          {bookings.length > 0 && <span className="text-xs font-semibold text-muted">{tc('classes', { n: bookings.length })}</span>}
        </div>

        {q.isPending && !me.bookings.length ? (
          <div className="space-y-3">
            <CardSkeleton />
          </div>
        ) : q.isError ? (
          <EmptyState title={t('loadError')} text={q.error.message} />
        ) : bookings.length === 0 ? (
          <EmptyState
            title={t('emptyTitle')}
            text={t('emptyText')}
            action={
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => {
                  haptic.tap();
                  setTab('schedule');
                }}
                className="rounded-full bg-sage px-6 py-3 text-sm font-bold text-on-sage neu-sm"
              >
                {t('findClass')}
              </motion.button>
            }
          />
        ) : (
          <motion.div variants={listVariants} custom={1} initial="initial" animate="animate" className="space-y-3">
            <LayoutGroup id="practice">
              <AnimatePresence initial={false}>
                {bookings.map((b) => (
                  <motion.div key={b.id} layout exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}>
                    <ClassCard
                      cls={b.class}
                      tz={me.config.studioTz}
                      showDay
                      expanded={expanded === b.class.id}
                      onToggle={() => setExpanded((e) => (e === b.class.id ? null : b.class.id))}
                      onBook={() => actions.onBook(b.class)}
                      onRelease={() => void actions.onRelease(b.class)}
                      pending={actions.isPending(b.class.id)}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </LayoutGroup>
          </motion.div>
        )}
      </section>

      {waitlist.length > 0 && (
        <section>
          <div className="mb-3">
            <h2 className="font-display text-[22px] font-medium">{t('waitlistTitle')}</h2>
            <p className="mt-0.5 text-xs text-muted">{t('waitlistText')}</p>
          </div>
          <LayoutGroup id="practice-waitlist">
            <div className="space-y-3">
              <AnimatePresence initial={false}>
                {waitlist.map((c) => (
                  <motion.div key={c.id} layout exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}>
                    <ClassCard
                      cls={c}
                      tz={me.config.studioTz}
                      showDay
                      expanded={expanded === c.id}
                      onToggle={() => setExpanded((e) => (e === c.id ? null : c.id))}
                      onBook={() => actions.onBook(c)}
                      onRelease={() => void actions.onRelease(c)}
                      onJoinWaitlist={() => actions.onJoinWaitlist(c)}
                      onLeaveWaitlist={() => void actions.onLeaveWaitlist(c)}
                      pending={actions.isPending(c.id)}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </LayoutGroup>
        </section>
      )}

      <BecomeTeacherCard me={me} />
    </div>
  );
}

function milestone(n: number): PracticeKey {
  if (n >= 100) return 'milestone100';
  if (n >= 50) return 'milestone50';
  if (n >= 20) return 'milestone20';
  if (n >= 10) return 'milestone10';
  if (n >= 3) return 'milestone3';
  return 'milestone1';
}

/** Число «досчитывается» до значения при появлении экрана. */
function Stat({ value, label, accent }: { value: number; label: string; accent?: boolean }) {
  const mv = useMotionValue(0);
  const rounded = useTransform(mv, (v) => Math.round(v).toString());
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.9, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [mv, value]);

  return (
    <div className={`rounded-[24px] p-4 shadow-soft ring-1 ${accent ? 'bg-sage text-on-sage ring-sage' : 'bg-card ring-transparent'}`}>
      <motion.span className="block font-display text-[30px] leading-none font-medium tabular-nums">{rounded}</motion.span>
      <span className={`mt-2 block text-[11px] leading-tight font-semibold ${accent ? 'text-bg/70' : 'text-muted'}`}>{label}</span>
    </div>
  );
}
