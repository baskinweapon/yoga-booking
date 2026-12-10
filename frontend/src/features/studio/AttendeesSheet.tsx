import type { ClassDto, MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useAttendees, useClass, useDeleteClass } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { Avatar } from '../../components/Avatar';
import { EmptyState } from '../../components/EmptyState';
import { SeatsBar } from '../../components/SeatsBar';
import { CloseIcon, PencilIcon } from '../../components/ui/Icons';
import { inputCls } from '../../components/ui/Form';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { count, dayTitle, dayKey, endTimeOf, relativeDay, timeOf } from '../../lib/dates';
import { itemVariants } from '../../lib/motion';
import { confirmDialog, haptic, openTelegramProfile } from '../../lib/telegram';

/** Записавшиеся на занятие (имя, @username) + управление: изменить, отменить/удалить. */
export function AttendeesSheet({ cls: initial, me, depth }: { cls: ClassDto; me: MeDto; depth: number }) {
  const tz = me.config.studioTz;
  const { back, open } = useNav();
  const toast = useToast();
  const cls = useClass(initial.id, initial).data ?? initial;
  const q = useAttendees(cls.id);
  const remove = useDeleteClass();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');

  const n = q.data?.length ?? 0;
  const cancelled = cls.status === 'cancelled';
  // учитель — только свои занятия, admin — любые
  const canManage = me.isAdmin || cls.isOwn;
  const color = cls.style.color ?? 'var(--app-sage)';

  const onDelete = async () => {
    const msg = cls.bookedCount > 0
      ? `Cancel this class? ${count(cls.bookedCount, 'person', 'people')} will be notified.`
      : 'Remove this class from the schedule?';
    if (!(await confirmDialog(msg))) return;
    remove.mutate(
      { id: cls.id, reason: reason.trim() || undefined },
      {
        onSuccess: (r) => {
          haptic.success();
          toast(r.deleted ? 'Class removed' : `Class cancelled · ${count(r.notified, 'person', 'people')} notified`, 'success');
          back();
        },
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  return (
    <Sheet
      onClose={back}
      depth={depth}
      header={
        <div className="pb-4">
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">
            {dayTitle(dayKey(cls.startsAt, tz))} · {timeOf(cls.startsAt, tz)}–{endTimeOf(cls.startsAt, cls.durationMin, tz)}
          </p>
          <h2 className="mt-1 font-display text-2xl font-medium">{cls.title ?? cls.style.name}</h2>
          <p className="mt-0.5 text-sm text-muted">
            with {cls.teacher.name}
            {cls.location ? ` · ${cls.location}` : ''}
          </p>
        </div>
      }
    >
      <div className="space-y-5 pb-6">
        {!cancelled && (
          <div className="rounded-[24px] bg-bg p-4 ring-1 ring-line/70">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="font-display text-3xl font-medium tabular-nums">
                {cls.bookedCount}
                <span className="text-lg text-muted">/{cls.capacity}</span>
              </span>
              <span className="text-xs font-semibold text-muted">{Math.max(0, cls.capacity - cls.bookedCount)} spots left</span>
            </div>
            <SeatsBar booked={cls.bookedCount} capacity={cls.capacity} color={color} thick />
          </div>
        )}

        {cancelled && (
          <p className="rounded-2xl bg-clay-soft p-3 text-sm text-clay">
            <b>Cancelled.</b> {cls.cancelReason}
          </p>
        )}

        {/* управление */}
        {!cancelled && canManage && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                haptic.tap();
                open({ kind: 'class-form', classId: cls.id, initial: cls });
              }}
              className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-bold ring-1 ring-line"
            >
              <PencilIcon width={16} height={16} /> Edit
            </button>
            <button
              type="button"
              onClick={() => {
                haptic.tap();
                setConfirming((v) => !v);
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold ring-1 transition-colors ${confirming ? 'bg-clay text-white ring-clay' : 'bg-card text-clay ring-line'}`}
            >
              <CloseIcon width={16} height={16} /> {cls.bookedCount > 0 ? 'Cancel Class' : 'Delete'}
            </button>
          </div>
        )}

        <AnimatePresence initial={false}>
          {confirming && !cancelled && canManage && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="space-y-2 rounded-[24px] bg-clay-soft/60 p-4 text-sm">
                <p className="text-ink/80">
                  {cls.bookedCount > 0
                    ? 'This class has bookings, so it will be cancelled (not deleted) and everyone booked will get a message from the bot.'
                    : 'No one is booked yet — the class will be removed from the schedule.'}
                </p>
                {cls.bookedCount > 0 && (
                  <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="A note for students (optional)" className={inputCls} />
                )}
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => void onDelete()}
                  className="w-full rounded-2xl bg-clay py-3 font-bold text-white disabled:opacity-50"
                >
                  {cls.bookedCount > 0 ? 'Cancel & notify students' : 'Delete class'}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <section>
          <h3 className="mb-1 text-[11px] font-bold tracking-widest text-muted uppercase">
            Attendees {q.data ? `· ${n}` : ''}
          </h3>
          {q.isPending ? (
            <p className="py-10 text-center text-sm text-muted">Loading…</p>
          ) : q.isError ? (
            <EmptyState title="Something went wrong" text={q.error.message} />
          ) : n === 0 ? (
            <EmptyState title="No one yet" text="As soon as someone books, they'll appear here." />
          ) : (
            <motion.ul initial="initial" animate="animate" transition={{ staggerChildren: 0.04 }} className="divide-y divide-line">
              {q.data.map((a, i) => (
                <motion.li key={a.bookingId} variants={itemVariants} className="flex items-center gap-3 py-3">
                  <span className="w-5 text-right text-xs font-semibold text-muted tabular-nums">{i + 1}</span>
                  <Avatar name={`${a.firstName} ${a.lastName ?? ''}`} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {a.firstName} {a.lastName ?? ''}
                    </p>
                    <p className="text-xs text-muted">
                      booked {relativeDay(a.bookedAt, tz)} · {timeOf(a.bookedAt, tz)}
                    </p>
                  </div>
                  {a.username ? (
                    <button
                      type="button"
                      onClick={() => {
                        haptic.tap();
                        openTelegramProfile(a.username!);
                      }}
                      className="max-w-[40%] truncate rounded-full bg-bg px-3 py-1.5 text-xs font-semibold text-sage ring-1 ring-line"
                    >
                      @{a.username}
                    </button>
                  ) : (
                    <span className="text-xs text-muted/70">no username</span>
                  )}
                </motion.li>
              ))}
            </motion.ul>
          )}
        </section>
      </div>
    </Sheet>
  );
}
