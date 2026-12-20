import type { Attendance, AttendeeDto, ClassDto, MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useAttendees, useClass, useClassWaitlist, useDeleteClass, useMarkAllAttended, useMarkAttendance } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { Avatar } from '../../components/Avatar';
import { EmptyState } from '../../components/EmptyState';
import { SeatsBar } from '../../components/SeatsBar';
import { CheckIcon, CloseIcon, PencilIcon } from '../../components/ui/Icons';
import { inputCls } from '../../components/ui/Form';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { dayTitle, dayKey, endTimeOf, relativeDay, timeOf } from '../../lib/dates';
import { useT } from '../../i18n/core';
import { common } from '../../i18n/common';
import { studioMsgs } from './messages';
import { passMsgs } from '../passes/messages';
import { itemVariants } from '../../lib/motion';
import { confirmDialog, haptic, openTelegramProfile } from '../../lib/telegram';

/** Записавшиеся на занятие (имя, @username) + управление: изменить, отменить/удалить. */
export function AttendeesSheet({ cls: initial, me, depth }: { cls: ClassDto; me: MeDto; depth: number }) {
  const tz = me.config.studioTz;
  const { back, open } = useNav();
  const toast = useToast();
  const t = useT(studioMsgs);
  const tc = useT(common);
  const cls = useClass(initial.id, initial).data ?? initial;
  const q = useAttendees(cls.id);
  const remove = useDeleteClass();
  const waitlist = useClassWaitlist(initial.id);
  const mark = useMarkAttendance(initial.id);
  const markAll = useMarkAllAttended(initial.id);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  /** Для серии: отменить и все следующие занятия */
  const [wholeSeries, setWholeSeries] = useState(false);

  const n = q.data?.length ?? 0;
  const cancelled = cls.status === 'cancelled';
  // учитель — только свои занятия, admin — любые
  const canManage = me.isAdmin || cls.isOwn;
  const color = cls.style.color ?? 'var(--app-sage)';

  // Посещаемость: с ATTENDANCE_OPENS_MIN до начала и до 14 дней после (как на сервере)
  const startMs = new Date(cls.startsAt).getTime();
  const attendanceOpen =
    canManage &&
    !cancelled &&
    Date.now() >= startMs - ATTENDANCE_OPENS_MIN * 60_000 &&
    Date.now() <= startMs + cls.durationMin * 60_000 + 14 * 86_400_000;
  const present = q.data?.filter((a) => a.attendance === 'attended').length ?? 0;
  const noShows = q.data?.filter((a) => a.attendance === 'no_show').length ?? 0;
  const unmarked = n - present - noShows;

  const setAttendance = (a: AttendeeDto, value: Attendance) => {
    haptic.tap();
    mark.mutate(
      { bookingId: a.bookingId, attendance: a.attendance === value ? null : value },
      { onError: (e) => toast(e.message, 'error') },
    );
  };

  const onDelete = async () => {
    const msg = wholeSeries
      ? t('confirmCancelSeries')
      : cls.bookedCount > 0
      ? t('confirmCancelBooked', { n: cls.bookedCount })
      : t('confirmRemove');
    if (!(await confirmDialog(msg))) return;
    remove.mutate(
      { id: cls.id, reason: reason.trim() || undefined, series: wholeSeries },
      {
        onSuccess: (r) => {
          haptic.success();
          toast(
            r.classes !== undefined
              ? t('classesCancelled', { n: r.classes }) + (r.notified ? t('notifiedSuffix', { n: r.notified }) : '')
              : r.deleted
                ? t('classRemoved')
                : t('classCancelled') + t('notifiedSuffix', { n: r.notified }),
            'success',
          );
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
            {dayTitle(dayKey(cls.startsAt, tz))} ·{' '}
            <span dir="ltr">
              {timeOf(cls.startsAt, tz)}–{endTimeOf(cls.startsAt, cls.durationMin, tz)}
            </span>
          </p>
          <h2 className="mt-1 font-display text-2xl font-medium">{cls.title ?? cls.style.name}</h2>
          <p className="mt-0.5 text-sm text-muted">
            {tc('withTeacher', { name: cls.teacher.name })}
            {cls.location ? ` · ${cls.location}` : ''}
            {cls.seriesId ? ` · ${t('repeatsWeekly')}` : ''}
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
              <span className="text-xs font-semibold text-muted">{tc('spotsLeft', { n: Math.max(0, cls.capacity - cls.bookedCount) })}</span>
            </div>
            <SeatsBar booked={cls.bookedCount} capacity={cls.capacity} color={color} thick />
          </div>
        )}

        {cancelled && (
          <p className="rounded-2xl bg-clay-soft p-3 text-sm text-clay">
            <b>{t('cancelledDot')}</b> {cls.cancelReason}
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
              <PencilIcon width={16} height={16} /> {t('edit')}
            </button>
            <button
              type="button"
              onClick={() => {
                haptic.tap();
                setConfirming((v) => !v);
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold ring-1 transition-colors ${confirming ? 'bg-clay text-white ring-clay' : 'bg-card text-clay ring-line'}`}
            >
              <CloseIcon width={16} height={16} /> {cls.bookedCount > 0 ? t('cancelClass') : t('delete')}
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
                {cls.seriesId && (
                  <div className="grid grid-cols-2 gap-1 rounded-2xl bg-card p-1 ring-1 ring-line">
                    {[
                      { v: false, label: t('onlyThisClass') },
                      { v: true, label: t('thisAndFollowing') },
                    ].map((o) => (
                      <button
                        key={o.label}
                        type="button"
                        aria-pressed={wholeSeries === o.v}
                        onClick={() => {
                          haptic.select();
                          setWholeSeries(o.v);
                        }}
                        className={`rounded-xl py-2 text-xs font-bold transition-colors ${wholeSeries === o.v ? 'bg-clay text-white' : 'text-ink/70'}`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-ink/80">
                  {wholeSeries
                    ? t('seriesCancelHelp')
                    : cls.bookedCount > 0
                    ? t('bookedCancelHelp')
                    : t('emptyCancelHelp')}
                </p>
                {(cls.bookedCount > 0 || wholeSeries) && (
                  <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={t('notePlaceholder')} className={inputCls} />
                )}
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => void onDelete()}
                  className="w-full rounded-2xl bg-clay py-3 font-bold text-white disabled:opacity-50"
                >
                  {wholeSeries ? t('cancelRestOfSeries') : cls.bookedCount > 0 ? t('cancelAndNotify') : t('deleteClass')}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <section>
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold tracking-widest text-muted uppercase">
              {t('attendees')} {q.data ? `· ${n}` : ''}
              {attendanceOpen && n > 0 && (present > 0 || noShows > 0) && (
                <span className="ms-1 tracking-normal normal-case">
                  — {t('presentCount', { n: present })}
                  {noShows > 0 ? `, ${t('noShowCount', { n: noShows })}` : ''}
                </span>
              )}
            </h3>
            {attendanceOpen && unmarked > 0 && (
              <button
                type="button"
                disabled={markAll.isPending}
                onClick={() => {
                  haptic.success();
                  markAll.mutate(undefined, { onError: (e) => toast(e.message, 'error') });
                }}
                className="shrink-0 rounded-full bg-sage-soft px-3 py-1.5 text-xs font-bold text-sage ring-1 ring-sage/30 disabled:opacity-50"
              >
                {t('markAllPresent')}
              </button>
            )}
          </div>
          {attendanceOpen && n > 0 && unmarked > 0 && (
            <p className="mb-1 text-xs text-muted">{t('markHint')}</p>
          )}
          {q.isPending ? (
            <p className="py-10 text-center text-sm text-muted">{tc('loading')}</p>
          ) : q.isError ? (
            <EmptyState title={tc('somethingWrong')} text={q.error.message} />
          ) : n === 0 ? (
            <EmptyState title={t('noOneYet')} text={t('noOneYetText')} />
          ) : (
            <motion.ul initial="initial" animate="animate" transition={{ staggerChildren: 0.04 }} className="divide-y divide-line">
              {q.data.map((a, i) => (
                <motion.li key={a.bookingId} variants={itemVariants} className="flex items-center gap-3 py-3">
                  <span className="w-5 text-end text-xs font-semibold text-muted tabular-nums">{i + 1}</span>
                  <Avatar name={`${a.firstName} ${a.lastName ?? ''}`} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {a.firstName} {a.lastName ?? ''}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {a.username ? (
                        <button
                          type="button"
                          onClick={() => {
                            haptic.tap();
                            openTelegramProfile(a.username!);
                          }}
                          className="font-semibold text-sage"
                        >
                          @{a.username}
                        </button>
                      ) : (
                        t('noUsername')
                      )}
                      {' · '}
                      {t('bookedWhen', { when: relativeDay(a.bookedAt, tz) })} · {timeOf(a.bookedAt, tz)}
                    </p>
                    <HistoryBadges a={a} />
                  </div>
                  {attendanceOpen && (
                    <div className="flex shrink-0 gap-1.5">
                      <MarkButton
                        label={t('present')}
                        active={a.attendance === 'attended'}
                        tone="sage"
                        onClick={() => setAttendance(a, 'attended')}
                      >
                        <CheckIcon width={16} height={16} strokeWidth={2.6} />
                      </MarkButton>
                      <MarkButton
                        label={t('noShow')}
                        active={a.attendance === 'no_show'}
                        tone="clay"
                        onClick={() => setAttendance(a, 'no_show')}
                      >
                        <CloseIcon width={15} height={15} strokeWidth={2.6} />
                      </MarkButton>
                    </div>
                  )}
                </motion.li>
              ))}
            </motion.ul>
          )}
        </section>

        {/* лист ожидания */}
        {!cancelled && (waitlist.data?.length ?? 0) > 0 && (
          <section>
            <h3 className="mb-1 text-[11px] font-bold tracking-widest text-muted uppercase">
              {t('waitlist')} · {waitlist.data!.length}
            </h3>
            <p className="mb-1 text-xs text-muted">
              {t('waitlistHelp')}
            </p>
            <ul className="divide-y divide-line">
              {waitlist.data!.map((w) => (
                <li key={w.userId} className="flex items-center gap-3 py-2.5">
                  <span className="flex size-6 items-center justify-center rounded-full bg-clay-soft text-[11px] font-bold text-clay tabular-nums">
                    {w.position}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {w.firstName} {w.lastName ?? ''}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {w.username ? `@${w.username} · ` : ''}
                      {t('joinedWhen', { when: relativeDay(w.joinedAt, tz) })} · {timeOf(w.joinedAt, tz)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Sheet>
  );
}

/** Совпадает с сервером (services/classes.ts) */
const ATTENDANCE_OPENS_MIN = 30;

/** Небольшие пометки: записан из очереди, история за 90 дней. */
function HistoryBadges({ a }: { a: AttendeeDto }) {
  const t = useT(studioMsgs);
  const tp = useT(passMsgs);
  const items: { text: string; warn?: boolean }[] = [];
  // оплата: абонемент (сколько останется) или «оплата в студии»
  if (a.payment.kind === 'pass') {
    items.push({
      text: a.payment.left === null ? tp('badgePassUnlimited') : tp('badgePass', { left: tp('badgeLeft', { n: a.payment.left }) }),
    });
  } else if (a.payment.kind === 'studio') items.push({ text: tp('badgeStudio'), warn: true });
  if (a.confirmed && !a.attendance) items.push({ text: t('confirmed') });
  if (a.fromWaitlist) items.push({ text: t('fromWaitlist') });
  if (a.noShows90 > 0) items.push({ text: t('noShows90', { n: a.noShows90 }), warn: true });
  if (a.lateCancels90 > 0) items.push({ text: t('lateCancels90', { n: a.lateCancels90 }), warn: true });
  if (!items.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {items.map((it) => (
        <span
          key={it.text}
          title={t('last90Days')}
          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${it.warn ? 'bg-clay-soft text-clay' : 'bg-sage-soft text-sage'}`}
        >
          {it.text}
        </span>
      ))}
    </div>
  );
}

function MarkButton({
  label,
  active,
  tone,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  tone: 'sage' | 'clay';
  onClick: () => void;
  children: React.ReactNode;
}) {
  const on = tone === 'sage' ? 'bg-sage text-on-sage ring-sage' : 'bg-clay text-white ring-clay';
  return (
    <motion.button
      type="button"
      aria-label={label}
      aria-pressed={active}
      whileTap={{ scale: 0.88 }}
      onClick={onClick}
      className={`flex size-9 items-center justify-center rounded-full ring-1 transition-colors ${active ? on : 'bg-card text-muted ring-line'}`}
    >
      {children}
    </motion.button>
  );
}
