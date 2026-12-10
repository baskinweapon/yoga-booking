import type {
  AsanaDto,
  AttendeeDto,
  CreateAsanaResult,
  ClassDto,
  ClassInput,
  DeleteClassResult,
  MeDto,
  MyBookingDto,
  StyleDto,
  TeacherDto,
} from '@yoga/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';

export const SCHEDULE_DAYS = 14;

export const qk = {
  me: ['me'] as const,
  styles: ['styles'] as const,
  teachers: ['teachers'] as const,
  classes: (from: string) => ['classes', from] as const,
  cls: (id: number) => ['class', id] as const,
  my: ['my-bookings'] as const,
  attendees: (id: number) => ['attendees', id] as const,
  asanas: ['asanas'] as const,
};

/* ---------------- queries ---------------- */

export const useMe = () =>
  useQuery({ queryKey: qk.me, queryFn: () => api<MeDto>('GET', '/me'), staleTime: Infinity, retry: 1 });

export const useStyles = () =>
  useQuery({ queryKey: qk.styles, queryFn: () => api<StyleDto[]>('GET', '/styles'), staleTime: 10 * 60_000 });

export const useTeachers = () =>
  useQuery({ queryKey: qk.teachers, queryFn: () => api<TeacherDto[]>('GET', '/teachers'), staleTime: 10 * 60_000 });

/** Расписание на 14 дней одним запросом; фильтры применяются на клиенте — переключение мгновенное. */
export const useClasses = (from: string | undefined) =>
  useQuery({
    queryKey: qk.classes(from ?? ''),
    queryFn: () => api<ClassDto[]>('GET', `/classes?from=${from}&days=${SCHEDULE_DAYS}`),
    enabled: !!from,
    refetchInterval: 15_000, // «живые» свободные места
    placeholderData: (prev) => prev,
  });

export const useClass = (id: number, initial?: ClassDto) =>
  useQuery({
    queryKey: qk.cls(id),
    queryFn: () => api<ClassDto>('GET', `/classes/${id}`),
    initialData: initial,
    refetchInterval: 10_000,
  });

export const useMyBookings = () =>
  useQuery({ queryKey: qk.my, queryFn: () => api<MyBookingDto[]>('GET', '/me/bookings'), refetchInterval: 30_000 });

export const useAsanas = () =>
  useQuery({ queryKey: qk.asanas, queryFn: () => api<AsanaDto[]>('GET', '/asanas'), staleTime: 60_000 });

export const useAttendees = (id: number) =>
  useQuery({ queryKey: qk.attendees(id), queryFn: () => api<AttendeeDto[]>('GET', `/admin/classes/${id}/attendees`) });

/* ---------------- cache helpers ---------------- */

/** Обновить занятие во всех кэшах сразу: списки расписания, карточка, «Мои записи». */
function patchClass(qc: QueryClient, id: number, patch: (c: ClassDto) => ClassDto) {
  qc.setQueriesData<ClassDto[]>({ queryKey: ['classes'] }, (list) => list?.map((c) => (c.id === id ? patch(c) : c)));
  qc.setQueryData<ClassDto>(qk.cls(id), (c) => (c ? patch(c) : c));
  qc.setQueryData<MyBookingDto[]>(qk.my, (list) => list?.map((b) => (b.class.id === id ? { ...b, class: patch(b.class) } : b)));
}

function snapshot(qc: QueryClient) {
  return {
    classes: qc.getQueriesData<ClassDto[]>({ queryKey: ['classes'] }),
    cls: qc.getQueriesData<ClassDto>({ queryKey: ['class'] }),
    my: qc.getQueryData<MyBookingDto[]>(qk.my),
  };
}

function restore(qc: QueryClient, snap: ReturnType<typeof snapshot>) {
  snap.classes.forEach(([key, data]) => qc.setQueryData(key, data));
  snap.cls.forEach(([key, data]) => qc.setQueryData(key, data));
  qc.setQueryData(qk.my, snap.my);
}

/* ---------------- booking mutations (оптимистичные) ---------------- */

export function useBook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<ClassDto>('POST', `/classes/${id}/book`),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ['classes'] });
      await qc.cancelQueries({ queryKey: qk.cls(id) });
      const snap = snapshot(qc);
      patchClass(qc, id, (c) => ({ ...c, isBookedByMe: true, bookedCount: c.bookedCount + 1 }));
      return snap;
    },
    onError: (_e, _id, snap) => snap && restore(qc, snap),
    onSuccess: (dto) => patchClass(qc, dto.id, () => dto),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: qk.my });
      void qc.invalidateQueries({ queryKey: qk.me });
    },
  });
}

export function useCancelBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<ClassDto>('DELETE', `/classes/${id}/book`),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ['classes'] });
      await qc.cancelQueries({ queryKey: qk.cls(id) });
      const snap = snapshot(qc);
      patchClass(qc, id, (c) => ({ ...c, isBookedByMe: false, bookedCount: Math.max(0, c.bookedCount - 1) }));
      return snap;
    },
    onError: (_e, _id, snap) => snap && restore(qc, snap),
    onSuccess: (dto) => {
      patchClass(qc, dto.id, () => dto);
      qc.setQueryData<MyBookingDto[]>(qk.my, (list) => list?.filter((b) => b.class.id !== dto.id));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: qk.my });
    },
  });
}

export function useGrantWriteAccess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ canMessage: boolean }>('POST', '/me/write-access'),
    onSuccess: () => qc.setQueryData<MeDto>(qk.me, (me) => (me ? { ...me, canMessage: true } : me)),
  });
}

/* ---------------- admin ---------------- */

export function useSaveClass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: ClassInput }) =>
      id ? api<ClassDto>('PATCH', `/admin/classes/${id}`, input) : api<ClassDto>('POST', '/admin/classes', input),
    onSuccess: (dto) => {
      qc.setQueryData(qk.cls(dto.id), dto);
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: qk.my });
    },
  });
}

export interface AsanaForm {
  nameEn: string;
  nameSanskrit: string;
  description: string;
  alignmentTips: string[];
  level: AsanaDto['level'];
  photo: Blob | null;
  publish: boolean;
}

/** multipart/form-data → POST /admin/asanas: сохраняет в каталог и сразу постит в Asana Lab. */
export function useCreateAsana() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (f: AsanaForm) => {
      const fd = new FormData();
      fd.set('nameEn', f.nameEn);
      fd.set('nameSanskrit', f.nameSanskrit);
      fd.set('description', f.description);
      fd.set('alignmentTips', JSON.stringify(f.alignmentTips));
      if (f.level) fd.set('level', f.level);
      fd.set('publish', String(f.publish));
      // файл — последним: сервер читает поля потоком
      if (f.photo) fd.set('photo', f.photo, 'asana.jpg');
      return api<CreateAsanaResult>('POST', '/admin/asanas', fd);
    },
    onSuccess: (res) => {
      qc.setQueryData<AsanaDto[]>(qk.asanas, (list) => (list ? [res.asana, ...list] : list));
      void qc.invalidateQueries({ queryKey: qk.asanas });
    },
  });
}

export function useDeleteClass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: number; reason?: string }) =>
      api<DeleteClassResult>('DELETE', `/admin/classes/${id}`, reason ? { reason } : undefined),
    onSuccess: (_r, { id }) => {
      qc.removeQueries({ queryKey: qk.cls(id) });
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: qk.my });
    },
  });
}
