import type { Attendance, AttendeeDto, ClassDto, MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useAttendees, useClass, useClassWaitlist, useDeleteClass, useMarkAllAttended, useMarkAttendance, useMarkPaid, useMessageAttendees } from '../../api/hooks';
import { GalleryComposer } from './GalleryComposer';
import { useNav } from '../../app/nav';
import { Avatar } from '../../components/Avatar';
import { EmptyState } from '../../components/EmptyState';
import { SeatsBar } from '../../components/SeatsBar';
import { CameraIcon, ChatIcon, CheckIcon, CloseIcon, CopyIcon, PencilIcon, ShareIcon } from '../../components/ui/Icons';
import { inputCls } from '../../components/ui/Form';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { dayTitle, dayKey, eventWhen, relativeDay, timeOf, timeRange } from '../../lib/dates';
import { useT } from '../../i18n/core';
import { common } from '../../i18n/common';
import { studioMsgs } from './messages';
import { passMsgs } from '../passes/messages';
import { itemVariants } from '../../lib/motion';
import { classShareUrl, confirmDialog, haptic, openTelegramProfile, shareLink } from '../../lib/telegram';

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
  const markPaid = useMarkPaid(initial.id);
  const [composing, setComposing] = useState(false);
  const [sharingPhotos, setSharingPhotos] = useState(false);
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
  // Фото в Gallery: после начала и до 7 дней после окончания (как на сервере)
  const galleryOpen =
    canManage && !cancelled && Date.now() >= startMs && Date.now() <= startMs + cls.durationMin * 60_000 + 7 * 86_400_000;
  const present = q.data?.filter((a) => a.attendance === 'attended').length ?? 0;
  const noShows = q.data?.filter((a) => a.attendance === 'no_show').length ?? 0;
  const unmarked = n - present - noShows;
  // Оплата напрямую преподавателю: кто платит не абонементом
  const payable = cls.price !== 0 ? (q.data?.filter((a) => a.payment.kind === 'studio') ?? []) : [];
  const paidCount = payable.filter((a) => a.paidAt).length;
  const togglePaid = (a: AttendeeDto) => {
    haptic.tap();
    markPaid.mutate({ bookingId: a.bookingId, paid: !a.paidAt }, { onError: (e) => toast(e.message, 'error') });
  };
  const share = () => {
    haptic.tap();
    shareLink(classShareUrl(me.config.appLink, cls.id), t('shareText', { title: cls.title ?? cls.style.name, when: eventWhen(cls.startsAt, cls.durationMin, tz) }));
  };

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
            {cls.durationMin > 24 * 60 ? (
              eventWhen(cls.startsAt, cls.durationMin, tz)
            ) : (
              <>
                {dayTitle(dayKey(cls.startsAt, tz))} ·{' '}
                <span dir="ltr">
                  {timeRange(cls.startsAt, cls.durationMin, tz)}
                </span>
              </>
            )}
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
          <div className="rounded-[24px] bg-bg p-4 neu-in">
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
              className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-bold neu-sm"
            >
              <PencilIcon width={16} height={16} /> {t('edit')}
            </button>
            <button
              type="button"
              onClick={() => {
                haptic.tap();
                setConfirming((v) => !v);
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold ring-1 transition-colors ${confirming ? 'bg-clay text-white ring-clay' : 'bg-card text-clay ring-transparent neu-sm'}`}
            >
              <CloseIcon width={16} height={16} /> {cls.bookedCount > 0 ? t('cancelClass') : t('delete')}
            </button>
            <button
              type="button"
              onClick={() => {
                haptic.tap();
                open({ kind: 'class-form', initial: cls });
              }}
              className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-bold neu-sm"
            >
              <CopyIcon width={16} height={16} /> {t('duplicate')}
            </button>
            <button
              type="button"
              onClick={share}
              className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-bold neu-sm"
            >
              <ShareIcon width={16} height={16} /> {t('shareClass')}
            </button>
          </div>
        )}

        {!cancelled && canManage && n > 0 && (
          composing ? (
            <MessageComposer classId={cls.id} onDone={() => setComposing(false)} />
          ) : (
            <button
              type="button"
              onClick={() => {
                haptic.tap();
                setComposing(true);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-sage-soft py-3 text-sm font-bold text-sage-ink ring-1 ring-sage/30"
            >
              <ChatIcon width={17} height={17} /> {t('messageAll')}
            </button>
          )
        )}

        {galleryOpen &&
          (sharingPhotos ? (
            <GalleryComposer classId={cls.id} onDone={() => setSharingPhotos(false)} />
          ) : (
            <button
              type="button"
              onClick={() => {
                haptic.tap();
                setSharingPhotos(true);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-bold neu-sm"
            >
              <CameraIcon width={17} height={17} /> {t('sharePhotos')}
            </button>
          ))}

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
                  <div className="grid grid-cols-2 gap-1 rounded-2xl bg-card p-1 neu-in">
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
                className="shrink-0 rounded-full bg-sage-soft px-3 py-1.5 text-xs font-bold text-sage-ink ring-1 ring-sage/30 disabled:opacity-50"
              >
                {t('markAllPresent')}
              </button>
            )}
          </div>
          {attendanceOpen && n > 0 && unmarked > 0 && (
            <p className="mb-1 text-xs text-muted">{t('markHint')}</p>
          )}
          {canManage && payable.length > 0 && (
            <p className="mb-1 text-xs text-muted">
              <b className={paidCount === payable.length ? 'text-sage' : 'text-gold'}>{t('paidSummary', { paid: paidCount, total: payable.length })}</b>
              {paidCount < payable.length ? ' · ' + t('paidHint') : ''}
            </p>
          )}
          {q.data && <FeedbackSummary list={q.data} />}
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
                      ) : null}
                      {a.username && ' · '}
                      {t('bookedWhen', { when: relativeDay(a.bookedAt, tz) })} · {timeOf(a.bookedAt, tz)}
                    </p>
                    <HistoryBadges a={a} paidToggle={canManage && cls.price !== 0 && a.payment.kind === 'studio' ? () => togglePaid(a) : null} />
                    {a.feedback && <FeedbackNote f={a.feedback} />}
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

const MOOD: Record<'good' | 'ok' | 'bad', string> = { good: '🙂', ok: '😐', bad: '🙁' };

/** «Отзывы на следующий день: 🙂 4 · 😐 1 · 🙁 0» — только если кто-то ответил */
function FeedbackSummary({ list }: { list: AttendeeDto[] }) {
  const t = useT(studioMsgs);
  const moods = list.map((a) => a.feedback?.mood).filter((m): m is 'good' | 'ok' | 'bad' => !!m);
  if (!moods.length) return null;
  const count = (m: 'good' | 'ok' | 'bad') => moods.filter((x) => x === m).length;
  return (
    <p className="mb-1 text-xs text-muted">
      <b className="text-ink">{t('feedbackSummary')}:</b>{' '}
      <span className="tabular-nums">
        {MOOD.good} {count('good')} · {MOOD.ok} {count('ok')} · {MOOD.bad} {count('bad')}
      </span>
      {' · '}
      {t('feedbackPrivate')}
    </p>
  );
}

/** Оценка и комментарий ученика */
function FeedbackNote({ f }: { f: NonNullable<AttendeeDto['feedback']> }) {
  return (
    <div className="mt-1.5 flex items-start gap-1.5 text-[13px]">
      {f.mood && <span aria-hidden className="text-[16px] leading-6">{MOOD[f.mood]}</span>}
      {f.comment && (
        <p className="min-w-0 flex-1 whitespace-pre-line break-words rounded-xl bg-sage-soft px-2.5 py-1.5 italic text-ink">{f.comment}</p>
      )}
    </div>
  );
}

/** Небольшие пометки: записан из очереди, история за 90 дней. */
function HistoryBadges({ a, paidToggle }: { a: AttendeeDto; paidToggle: (() => void) | null }) {
  const t = useT(studioMsgs);
  const tp = useT(passMsgs);
  const items: { text: string; warn?: boolean }[] = [];
  // оплата: абонемент (сколько останется) или «оплата в студии»
  if (a.payment.kind === 'pass') {
    items.push({
      text: a.payment.left === null ? tp('badgePassUnlimited') : tp('badgePass', { left: tp('badgeLeft', { n: a.payment.left }) }),
    });
  } else if (a.payment.kind === 'studio' && !paidToggle) items.push({ text: tp('badgeStudio'), warn: true });
  if (a.confirmed && !a.attendance) items.push({ text: t('confirmed') });
  if (a.fromWaitlist) items.push({ text: t('fromWaitlist') });
  if (a.noShows90 > 0) items.push({ text: t('noShows90', { n: a.noShows90 }), warn: true });
  if (a.lateCancels90 > 0) items.push({ text: t('lateCancels90', { n: a.lateCancels90 }), warn: true });
  if (!items.length && !paidToggle) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {paidToggle && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          aria-pressed={!!a.paidAt}
          onClick={paidToggle}
          className={`flex min-h-8 items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-bold ring-1 transition-colors ${a.paidAt ? 'bg-sage text-on-sage ring-sage' : 'bg-gold/20 text-ink ring-gold/50'}`}
        >
          {a.paidAt ? <CheckIcon width={13} height={13} strokeWidth={3} /> : '₪'} {a.paidAt ? t('paid') : t('markPaid')}
        </motion.button>
      )}
      {items.map((it) => (
        <span
          key={it.text}
          title={t('last90Days')}
          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${it.warn ? 'bg-clay-soft text-clay' : 'bg-sage-soft text-sage-ink'}`}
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
      className={`flex size-9 items-center justify-center rounded-full ring-1 transition-colors ${active ? on : 'bg-card text-muted ring-transparent neu-sm'}`}
    >
      {children}
    </motion.button>
  );
}

/** Сообщение всем записавшимся: бот пишет каждому в личку с подписью преподавателя. */
function MessageComposer({ classId, onDone }: { classId: number; onDone: () => void }) {
  const t = useT(studioMsgs);
  const tc = useT(common);
  const toast = useToast();
  const send = useMessageAttendees(classId);
  const [text, setText] = useState('');
  const templates = [t('tplWater'), t('tplPlace'), t('tplSoon')];
  const submit = () => {
    const v = text.trim();
    if (!v) return;
    send.mutate(v, {
      onSuccess: (r) => {
        haptic.success();
        toast(t('messageSent', { n: r.sent }) + (r.skipped ? t('messageSkipped', { n: r.skipped }) : ''), 'success');
        onDone();
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="space-y-2.5 rounded-[24px] bg-sage-soft/60 p-4 ring-1 ring-sage/20">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold">{t('messageAll')}</span>
        <button type="button" onClick={onDone} aria-label={t('closeComposer')} className="text-muted">
          <CloseIcon width={18} height={18} />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {templates.map((tpl) => (
          <button
            key={tpl}
            type="button"
            onClick={() => {
              haptic.select();
              setText((cur) => (cur.trim() ? `${cur.trimEnd()}\n${tpl}` : tpl));
            }}
            className="rounded-full bg-card px-2.5 py-1 text-xs font-semibold neu-sm"
          >
            {tpl.trim()}
          </button>
        ))}
      </div>
      <textarea
        value={text}
        autoFocus
        rows={3}
        maxLength={1000}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('messagePlaceholder')}
        className={`${inputCls} resize-none`}
      />
      <p className="text-xs text-muted">{t('messageHint')}</p>
      <button
        type="button"
        disabled={!text.trim() || send.isPending}
        onClick={submit}
        className="w-full rounded-2xl bg-sage py-3 font-bold text-on-sage disabled:opacity-50"
      >
        {send.isPending ? tc('loading') : t('send')}
      </button>
    </motion.div>
  );
}
