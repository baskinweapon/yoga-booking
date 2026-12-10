import type { MeDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useMyBookings } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { count } from '../../lib/dates';
import { dayListVariants } from '../../lib/motion';
import { haptic } from '../../lib/telegram';
import { ClassCard } from '../schedule/ClassCard';

export function MyBookingsScreen({ me }: { me: MeDto }) {
  const { open, setTab } = useNav();
  const q = useMyBookings();
  const tz = me.config.studioTz;

  if (q.isPending) {
    return (
      <div className="space-y-3">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }
  if (q.isError) return <EmptyState title="Couldn't load your classes" text={q.error.message} />;

  const items = q.data;
  if (items.length === 0) {
    return (
      <EmptyState
        title="Nothing booked yet"
        text="The classes you book will appear here. Find one that feels right for you."
        action={
          <motion.button
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              haptic.tap();
              setTab('schedule');
            }}
            className="rounded-full bg-sage px-5 py-3 text-sm font-bold text-white shadow-soft"
          >
            Find a Class
          </motion.button>
        }
      />
    );
  }

  const active = items.filter((b) => b.class.status === 'scheduled').length;

  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-display text-[22px] font-medium">Upcoming</h2>
        <span className="text-xs font-semibold text-muted">
          {count(active, 'class', 'classes')}
        </span>
      </div>
      <motion.div variants={dayListVariants} custom={1} initial="initial" animate="animate" className="space-y-3">
        {items.map((b) => (
          <ClassCard key={b.id} cls={b.class} tz={tz} showDay onOpen={(cls) => open({ kind: 'class', id: cls.id, initial: cls })} />
        ))}
      </motion.div>
    </div>
  );
}
