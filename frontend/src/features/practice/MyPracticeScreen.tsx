import type { MeDto } from '@yoga/shared';
import { animate, AnimatePresence, LayoutGroup, motion, useMotionValue, useTransform } from 'motion/react';
import { useEffect, useState } from 'react';
import { useMyBookings, useMyWaitlist } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { useBookingActions } from '../../hooks/useBookingActions';
import { count } from '../../lib/dates';
import { listVariants } from '../../lib/motion';
import { haptic } from '../../lib/telegram';
import { ClassCard } from '../schedule/ClassCard';

export function MyPracticeScreen({ me }: { me: MeDto }) {
  const q = useMyBookings();
  const { setTab } = useNav();
  const actions = useBookingActions(me);
  const [expanded, setExpanded] = useState<number | null>(null);
  const waitlist = useMyWaitlist().data ?? [];

  const bookings = q.data ?? me.bookings;
  const upcoming = bookings.filter((b) => b.class.status === 'scheduled').length;

  return (
    <div className="space-y-6">
      {/* счётчики практики */}
      <div className="grid grid-cols-3 gap-2.5">
        <Stat value={me.stats.attended} label={me.stats.attended === 1 ? 'practice' : 'practices'} accent />
        <Stat value={me.stats.attendedLast30} label="last 30 days" />
        <Stat value={upcoming} label="upcoming" />
      </div>

      {me.stats.attended > 0 && (
        <p className="-mt-2 text-sm text-muted">{milestone(me.stats.attended)}</p>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-display text-[22px] font-medium">Upcoming</h2>
          {bookings.length > 0 && <span className="text-xs font-semibold text-muted">{count(bookings.length, 'class', 'classes')}</span>}
        </div>

        {q.isPending && !me.bookings.length ? (
          <div className="space-y-3">
            <CardSkeleton />
          </div>
        ) : q.isError ? (
          <EmptyState title="Couldn't load your classes" text={q.error.message} />
        ) : bookings.length === 0 ? (
          <EmptyState
            title="Nothing booked yet"
            text="Your next class is just a tap away. Find one that feels right for you."
            action={
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => {
                  haptic.tap();
                  setTab('schedule');
                }}
                className="rounded-full bg-ink px-6 py-3 text-sm font-bold text-bg shadow-soft"
              >
                Find a Class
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
            <h2 className="font-display text-[22px] font-medium">On the Waitlist</h2>
            <p className="mt-0.5 text-xs text-muted">We'll message you the moment a spot opens up.</p>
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
    </div>
  );
}

function milestone(n: number): string {
  if (n >= 100) return '100+ practices. Truly devoted — thank you for sharing your practice with us 🙏';
  if (n >= 50) return 'Fifty times on the mat. Your consistency is inspiring 🌿';
  if (n >= 20) return 'Twenty practices in — this is becoming a beautiful habit.';
  if (n >= 10) return 'Ten practices! Your body is thanking you.';
  if (n >= 3) return 'You keep showing up. That is the practice.';
  return 'Every journey begins with a single breath. Welcome 🤍';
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
    <div className={`rounded-[24px] p-4 shadow-soft ring-1 ${accent ? 'bg-ink text-bg ring-ink' : 'bg-card ring-line/60'}`}>
      <motion.span className="block font-display text-[30px] leading-none font-medium tabular-nums">{rounded}</motion.span>
      <span className={`mt-2 block text-[11px] leading-tight font-semibold ${accent ? 'text-bg/70' : 'text-muted'}`}>{label}</span>
    </div>
  );
}
