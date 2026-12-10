import type { ClassDto, MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useBook, useCancelBooking, useClass, useDeleteClass, useGrantWriteAccess } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { SeatsBar } from '../../components/SeatsBar';
import { CalendarIcon, CheckIcon, PinIcon, UsersIcon } from '../../components/ui/Icons';
import { PrimaryAction } from '../../components/ui/PrimaryAction';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { dayKey, dayTitle, endTimeOf, pluralRu, timeOf } from '../../lib/dates';
import { softSpring, spring } from '../../lib/motion';
import { confirmDialog, haptic, requestWriteAccess } from '../../lib/telegram';

interface Props {
  id: number;
  initial?: ClassDto;
  me: MeDto;
  depth: number;
  isTop: boolean;
}

export function ClassSheet({ id, initial, me, depth, isTop }: Props) {
  const { back, open } = useNav();
  const toast = useToast();
  const { data: cls, isError } = useClass(id, initial);
  const book = useBook();
  const cancel = useCancelBooking();
  const grant = useGrantWriteAccess();
  const remove = useDeleteClass();
  const [deleteMode, setDeleteMode] = useState(false);
  const [reason, setReason] = useState('');

  if (!cls) {
    return (
      <Sheet onClose={back} depth={depth}>
        <div className="py-16 text-center text-sm text-muted">{isError ? 'Занятие не найдено' : 'Загрузка…'}</div>
      </Sheet>
    );
  }

  const tz = me.config.studioTz;
  const color = cls.style.color ?? 'var(--app-sage)';
  const left = Math.max(0, cls.capacity - cls.bookedCount);
  const startsMs = new Date(cls.startsAt).getTime();
  const started = startsMs <= Date.now();
  const cancelled = cls.status === 'cancelled';
  const deadlineMs = startsMs - me.config.cancelDeadlineMin * 60_000;
  const cancelLocked = cls.isBookedByMe && !cancelled && Date.now() > deadlineMs;

  const onBook = () => {
    book.mutate(cls.id, {
      onSuccess: async () => {
        haptic.success();
        toast('Вы записаны ✨', 'success');
        if (!me.canMessage) {
          // Без разрешения бот не сможет прислать подтверждение и напоминание.
          const granted = await requestWriteAccess();
          if (granted) grant.mutate();
        }
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };

  const onCancel = async () => {
    haptic.warning();
    if (!(await confirmDialog('Отменить запись на это занятие?'))) return;
    cancel.mutate(cls.id, {
      onSuccess: () => {
        haptic.soft();
        toast('Запись отменена');
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };

  const onDelete = async () => {
    const msg = cls.bookedCount > 0
      ? `Отменить занятие? ${cls.bookedCount} ${pluralRu(cls.bookedCount, 'человек получит', 'человека получат', 'человек получат')} уведомление.`
      : 'Удалить занятие из расписания?';
    if (!(await confirmDialog(msg))) return;
    remove.mutate(
      { id: cls.id, reason: reason.trim() || undefined },
      {
        onSuccess: (r) => {
          haptic.success();
          toast(r.deleted ? 'Занятие удалено' : `Занятие отменено, уведомлено: ${r.notified}`, 'success');
          back();
        },
        onError: (e) => toast(e.message, 'error'),
      },
    );
  };

  // Главная кнопка: одна на экран, зависит от состояния
  let action: Parameters<typeof PrimaryAction>[0] = { text: '', onClick: () => {}, visible: false };
  if (deleteMode) {
    action = { text: cls.bookedCount > 0 ? 'Отменить занятие' : 'Удалить занятие', onClick: onDelete, tone: 'danger', loading: remove.isPending };
  } else if (cancelled || started) {
    action = cls.isBookedByMe && cancelled
      ? { text: 'Убрать из моих записей', onClick: onCancel, tone: 'danger', loading: cancel.isPending }
      : { text: '', onClick: () => {}, visible: false };
  } else if (cls.isBookedByMe) {
    action = { text: cancelLocked ? 'Отмена уже недоступна' : 'Отменить запись', onClick: onCancel, tone: 'danger', disabled: cancelLocked, loading: cancel.isPending };
  } else if (left === 0) {
    action = { text: 'Мест нет', onClick: () => {}, disabled: true };
  } else {
    action = { text: 'Записаться', onClick: onBook, loading: book.isPending };
  }

  const header = (
    <div className="pb-4">
      <div className="flex items-center gap-2">
        <span className="rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide text-white uppercase" style={{ backgroundColor: color }}>
          {cls.style.name}
        </span>
        {cancelled && <span className="rounded-full bg-clay-soft px-2.5 py-1 text-[11px] font-bold text-clay uppercase">Отменено</span>}
      </div>
      <h2 className="mt-3 font-display text-[28px] leading-tight font-medium">{cls.title ?? cls.style.name}</h2>
    </div>
  );

  return (
    <Sheet onClose={back} depth={depth} header={header} footer={isTop ? <PrimaryAction {...action} /> : undefined}>
      <div className="space-y-5 pb-4">
        {/* дата, преподаватель, место */}
        <div className="space-y-3 rounded-3xl bg-bg/70 p-4">
          <Row icon={<CalendarIcon />}>
            <span className="font-semibold">{dayTitle(dayKey(cls.startsAt, tz))}</span>
            <span className="text-muted"> · {timeOf(cls.startsAt, tz)}–{endTimeOf(cls.startsAt, cls.durationMin, tz)}</span>
          </Row>
          <Row icon={<span className="flex size-5 items-center justify-center rounded-full bg-sage-soft text-[11px] font-bold text-sage">{cls.teacher.name[0]}</span>}>
            <span className="font-semibold">{cls.teacher.name}</span>
            {cls.teacher.bio && <span className="block text-[13px] text-muted">{cls.teacher.bio}</span>}
          </Row>
          {cls.location && (
            <Row icon={<PinIcon />}>
              <span>{cls.location}</span>
            </Row>
          )}
        </div>

        {/* статус записи / места */}
        <AnimatePresence mode="popLayout" initial={false}>
          {cancelled ? (
            <motion.div key="cancelled" layout className="rounded-3xl bg-clay-soft p-4 text-sm text-clay">
              <b>Студия отменила занятие.</b>
              {cls.cancelReason && <span className="block mt-1">Причина: {cls.cancelReason}</span>}
            </motion.div>
          ) : cls.isBookedByMe ? (
            <motion.div
              key="booked"
              layout
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1, transition: softSpring }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="flex items-center gap-3 rounded-3xl bg-sage-soft p-4"
            >
              <motion.span
                initial={{ scale: 0, rotate: -30 }}
                animate={{ scale: 1, rotate: 0, transition: { ...spring, delay: 0.05 } }}
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sage text-white"
              >
                <CheckIcon width={20} height={20} strokeWidth={2.4} />
              </motion.span>
              <div className="text-sm">
                <b className="block text-ink">Вы записаны</b>
                <span className="text-muted">
                  {me.canMessage ? 'Пришлём напоминание за 2 часа до начала' : 'Разрешите боту писать вам, чтобы получить напоминание'}
                </span>
                {me.config.cancelDeadlineMin > 0 && !cancelLocked && (
                  <span className="block text-muted">Отменить можно до {timeOf(new Date(deadlineMs).toISOString(), tz)}</span>
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div key="seats" layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="rounded-3xl bg-bg/70 p-4">
              <div className="mb-3 flex items-end justify-between">
                <div>
                  <motion.span key={left} initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className={`block font-display text-4xl leading-none font-medium tabular-nums ${left === 0 ? 'text-clay' : ''}`}>
                    {left}
                  </motion.span>
                  <span className="text-sm text-muted">
                    {left === 0 ? 'свободных мест нет' : `${pluralRu(left, 'свободное место', 'свободных места', 'свободных мест')} из ${cls.capacity}`}
                  </span>
                </div>
                {started && <span className="text-sm font-semibold text-muted">Уже началось</span>}
              </div>
              <SeatsBar booked={cls.bookedCount} capacity={cls.capacity} color={left === 0 ? 'var(--app-clay)' : color} thick />
            </motion.div>
          )}
        </AnimatePresence>

        {(cls.description ?? cls.style.description) && (
          <p className="text-[15px] leading-relaxed text-ink/85">{cls.description ?? cls.style.description}</p>
        )}

        {me.isAdmin && (
          <div className="space-y-3 border-t border-line pt-5">
            <p className="text-[11px] font-bold tracking-widest text-muted uppercase">Управление</p>
            <div className="grid grid-cols-3 gap-2">
              <AdminButton onClick={() => open({ kind: 'attendees', id: cls.id, title: cls.title ?? cls.style.name })}>
                <UsersIcon />
                <span>Записаны · {cls.bookedCount}</span>
              </AdminButton>
              <AdminButton disabled={cancelled} onClick={() => open({ kind: 'form', classId: cls.id, initial: cls })}>
                <span className="text-lg leading-none">✎</span>
                <span>Изменить</span>
              </AdminButton>
              <AdminButton active={deleteMode} danger onClick={() => { haptic.tap(); setDeleteMode((v) => !v); }}>
                <span className="text-lg leading-none">✕</span>
                <span>{cls.bookedCount > 0 ? 'Отменить' : 'Удалить'}</span>
              </AdminButton>
            </div>
            <AnimatePresence initial={false}>
              {deleteMode && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={softSpring}
                  className="overflow-hidden"
                >
                  <div className="space-y-2 rounded-3xl bg-clay-soft/60 p-4 text-sm">
                    <p className="text-ink/80">
                      {cls.bookedCount > 0
                        ? 'На занятие есть записи — оно будет отменено (не удалено), а записавшиеся получат сообщение от бота.'
                        : 'Записей нет — занятие будет удалено из расписания.'}
                    </p>
                    {cls.bookedCount > 0 && (
                      <input
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={300}
                        placeholder="Причина (необязательно)"
                        className="w-full rounded-2xl bg-card px-4 py-3 ring-1 ring-line outline-none focus:ring-2 focus:ring-clay"
                      />
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function Row({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 text-[15px]">
      <span className="mt-0.5 shrink-0 text-muted">{icon}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function AdminButton({
  children,
  onClick,
  danger,
  active,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.95 }}
      disabled={disabled}
      onClick={onClick}
      className={[
        'flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-xs font-semibold ring-1 transition-colors disabled:opacity-40',
        active ? 'bg-clay text-white ring-clay' : danger ? 'bg-card text-clay ring-line' : 'bg-card text-ink ring-line',
      ].join(' ')}
    >
      {children}
    </motion.button>
  );
}
