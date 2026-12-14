import type { ClassDto, MeDto } from '@yoga/shared';
import { useBook, useCancelBooking, useGrantWriteAccess, useJoinWaitlist, useLeaveWaitlist } from '../api/hooks';
import { useToast } from '../components/ui/Toast';
import { confirmDialog, haptic, requestWriteAccess } from '../lib/telegram';
import { translate } from '../i18n/core';
import { bookingMsgs } from './messages';

/**
 * Запись / отмена в один тап с оптимистичным обновлением, тостами и хаптиком.
 * После первой записи просим разрешение писать в личку — иначе бот не пришлёт
 * подтверждение и напоминание.
 */
export function useBookingActions(me: MeDto) {
  const toast = useToast();
  const book = useBook();
  const cancel = useCancelBooking();
  const grant = useGrantWriteAccess();
  const join = useJoinWaitlist();
  const leave = useLeaveWaitlist();

  /** Без разрешения писать в личку бот не сообщит ни о записи, ни об освободившемся месте. */
  const askWriteAccess = async () => {
    if (me.canMessage) return;
    const granted = await requestWriteAccess();
    if (granted) grant.mutate();
  };

  const onBook = (cls: ClassDto) =>
    book.mutate(cls.id, {
      onSuccess: async () => {
        haptic.success();
        toast(translate(bookingMsgs, 'bookedToast'), 'success');
        await askWriteAccess();
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });

  const onRelease = async (cls: ClassDto) => {
    const deadlineMs = new Date(cls.startsAt).getTime() - me.config.cancelDeadlineMin * 60_000;
    if (cls.status === 'scheduled' && Date.now() > deadlineMs) {
      haptic.warning();
      toast(translate(bookingMsgs, 'tooLateToCancel'), 'error');
      return;
    }
    haptic.warning();
    const lateMs = new Date(cls.startsAt).getTime() - me.config.lateCancelMin * 60_000;
    const late = cls.status === 'scheduled' && me.config.lateCancelMin > 0 && Date.now() > lateMs;
    const question = late
      ? translate(bookingMsgs, 'lateCancelConfirm', { time: hoursLabel(me.config.lateCancelMin) })
      : translate(bookingMsgs, 'releaseConfirm');
    if (!(await confirmDialog(question))) return;
    cancel.mutate(cls.id, {
      onSuccess: () => {
        haptic.soft();
        toast(translate(bookingMsgs, 'released'));
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };

  const onJoinWaitlist = (cls: ClassDto) =>
    join.mutate(cls.id, {
      onSuccess: async (dto) => {
        haptic.success();
        toast(translate(bookingMsgs, 'waitlistJoined', { n: dto.myWaitlistPosition ?? 1 }), 'success');
        await askWriteAccess();
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });

  const onLeaveWaitlist = async (cls: ClassDto) => {
    haptic.warning();
    if (!(await confirmDialog(translate(bookingMsgs, 'leaveWaitlistConfirm')))) return;
    leave.mutate(cls.id, {
      onSuccess: () => {
        haptic.soft();
        toast(translate(bookingMsgs, 'leftWaitlist'));
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };

  const busy = (m: { isPending: boolean; variables?: number }, id: number) => m.isPending && m.variables === id;

  return {
    onBook,
    onRelease,
    onJoinWaitlist,
    onLeaveWaitlist,
    isPending: (id: number) => busy(book, id) || busy(cancel, id) || busy(join, id) || busy(leave, id),
  };
}

/** 180 → «3 hours», 90 → «90 minutes» (форма — для подстановки после «less than»). */
function hoursLabel(min: number): string {
  if (min % 60 === 0) return min === 60 ? translate(bookingMsgs, 'anHour') : translate(bookingMsgs, 'hours', { n: min / 60 });
  return translate(bookingMsgs, 'minutes', { n: min });
}
