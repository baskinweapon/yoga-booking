import { motion } from 'motion/react';
import { useAttendees } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { EmptyState } from '../../components/EmptyState';
import { Sheet } from '../../components/ui/Sheet';
import { pluralRu, relativeDay, timeOf } from '../../lib/dates';
import { cardVariants } from '../../lib/motion';
import { haptic, openTelegramProfile } from '../../lib/telegram';

export function AttendeesSheet({ id, title, tz, depth }: { id: number; title: string; tz: string; depth: number }) {
  const { back } = useNav();
  const q = useAttendees(id);
  const n = q.data?.length ?? 0;

  return (
    <Sheet
      onClose={back}
      depth={depth}
      header={
        <div className="pb-4">
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">Записавшиеся</p>
          <h2 className="mt-1 font-display text-2xl font-medium">{title}</h2>
          {q.data && <p className="mt-0.5 text-sm text-muted">{n} {pluralRu(n, 'человек', 'человека', 'человек')}</p>}
        </div>
      }
    >
      {q.isPending ? (
        <p className="py-10 text-center text-sm text-muted">Загрузка…</p>
      ) : q.isError ? (
        <EmptyState title="Ошибка" text={q.error.message} />
      ) : n === 0 ? (
        <EmptyState title="Пока никого" text="Как только кто-то запишется, он появится здесь." />
      ) : (
        <motion.ul initial="initial" animate="animate" transition={{ staggerChildren: 0.04 }} className="divide-y divide-line pb-4">
          {q.data.map((a, i) => (
            <motion.li key={a.bookingId} variants={cardVariants} className="flex items-center gap-3 py-3">
              <span className="w-5 text-right text-xs font-semibold text-muted tabular-nums">{i + 1}</span>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sage-soft font-bold text-sage">
                {a.firstName[0]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">
                  {a.firstName} {a.lastName ?? ''}
                </p>
                <p className="text-xs text-muted">
                  записан(а) {relativeDay(a.bookedAt, tz).toLowerCase()} в {timeOf(a.bookedAt, tz)}
                </p>
              </div>
              {a.username && (
                <button
                  type="button"
                  onClick={() => {
                    haptic.tap();
                    openTelegramProfile(a.username!);
                  }}
                  className="rounded-full bg-bg px-3 py-1.5 text-xs font-semibold text-sage ring-1 ring-line"
                >
                  @{a.username}
                </button>
              )}
            </motion.li>
          ))}
        </motion.ul>
      )}
    </Sheet>
  );
}
