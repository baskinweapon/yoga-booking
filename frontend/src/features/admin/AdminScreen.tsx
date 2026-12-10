import type { ClassDto, MeDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useMemo } from 'react';
import { useClasses } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { PlusIcon } from '../../components/ui/Icons';
import { addDays, dayKey, dayTitle, todayKey } from '../../lib/dates';
import { dayListVariants } from '../../lib/motion';
import { haptic } from '../../lib/telegram';
import { ClassCard } from '../schedule/ClassCard';

export function AdminScreen({ me }: { me: MeDto }) {
  const tz = me.config.studioTz;
  const today = todayKey(tz);
  const { open } = useNav();
  const q = useClasses(today);

  const { groups, stats } = useMemo(() => {
    const now = Date.now();
    const upcoming = (q.data ?? []).filter((c) => new Date(c.startsAt).getTime() + c.durationMin * 60_000 > now);
    const groups = new Map<string, ClassDto[]>();
    for (const c of upcoming) {
      const k = dayKey(c.startsAt, tz);
      groups.set(k, [...(groups.get(k) ?? []), c]);
    }
    const weekEnd = addDays(today, 7);
    const week = upcoming.filter((c) => c.status === 'scheduled' && dayKey(c.startsAt, tz) < weekEnd);
    const booked = week.reduce((s, c) => s + c.bookedCount, 0);
    const capacity = week.reduce((s, c) => s + c.capacity, 0);
    return { groups, stats: { classes: week.length, booked, fill: capacity ? Math.round((booked / capacity) * 100) : 0 } };
  }, [q.data, tz, today]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="занятий за 7 дней" value={stats.classes} />
        <Stat label="записей" value={stats.booked} />
        <Stat label="заполненность" value={`${stats.fill}%`} />
      </div>

      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        onClick={() => {
          haptic.tap();
          open({ kind: 'form' });
        }}
        className="flex w-full items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-sage/50 bg-sage-soft/60 py-4 text-[15px] font-bold text-sage"
      >
        <PlusIcon /> Новое занятие
      </motion.button>

      {q.isPending ? (
        <div className="space-y-3">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : groups.size === 0 ? (
        <EmptyState title="Расписание пустое" text="Добавьте первое занятие — оно сразу появится у учеников." />
      ) : (
        [...groups.entries()].map(([day, list]) => (
          <section key={day}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-xl font-medium">{dayTitle(day)}</h2>
              <button
                type="button"
                onClick={() => {
                  haptic.tap();
                  open({ kind: 'form', day });
                }}
                className="flex size-8 items-center justify-center rounded-full bg-card text-sage ring-1 ring-line"
                aria-label="Добавить занятие в этот день"
              >
                <PlusIcon width={16} height={16} />
              </button>
            </div>
            <motion.div variants={dayListVariants} custom={1} initial="initial" animate="animate" className="space-y-3">
              {list.map((c) => (
                <ClassCard key={c.id} cls={c} tz={tz} adminView onOpen={(cls) => open({ kind: 'class', id: cls.id, initial: cls })} />
              ))}
            </motion.div>
          </section>
        ))
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-3xl bg-card p-3.5 shadow-soft ring-1 ring-line/60">
      <span className="block font-display text-2xl leading-none font-medium tabular-nums">{value}</span>
      <span className="mt-1.5 block text-[11px] leading-tight font-semibold text-muted">{label}</span>
    </div>
  );
}
