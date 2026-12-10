import type { ClassDto, MeDto } from '@yoga/shared';
import { useBook, useCancelBooking, useGrantWriteAccess } from '../api/hooks';
import { useToast } from '../components/ui/Toast';
import { confirmDialog, haptic, requestWriteAccess } from '../lib/telegram';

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

  const onBook = (cls: ClassDto) =>
    book.mutate(cls.id, {
      onSuccess: async () => {
        haptic.success();
        toast("You're booked in ✨", 'success');
        if (!me.canMessage) {
          const granted = await requestWriteAccess();
          if (granted) grant.mutate();
        }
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
      toast("It's too late to cancel this one", 'error');
      return;
    }
    haptic.warning();
    if (!(await confirmDialog('Release your spot in this class?'))) return;
    cancel.mutate(cls.id, {
      onSuccess: () => {
        haptic.soft();
        toast('Your spot has been released');
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };

  return {
    onBook,
    onRelease,
    isPending: (id: number) =>
      (book.isPending && book.variables === id) || (cancel.isPending && cancel.variables === id),
  };
}
