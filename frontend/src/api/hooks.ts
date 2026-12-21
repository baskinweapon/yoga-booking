import type {
  AsanaDto,
  Attendance,
  AttendeeDto,
  CreateAsanaResult,
  ClassDto,
  ClassInput,
  DeleteClassResult,
  InviteDto,
  MembershipDto,
  MembershipInput,
  StudentDto,
  StudioMembershipDto,
  Lang,
  LocationDto,
  LocationInput,
  MeDto,
  MessageAttendeesResult,
  MeditationFinishDto,
  MeditationStartDto,
  MyBookingDto,
  SaveClassResult,
  StyleDto,
  TeacherDto,
  TeacherProfileDto,
  TeacherProfileEditDto,
  TeacherProfileInput,
  TeamMemberDto,
  WaitlistEntryDto,
  YogiLook,
  TeacherApplicationDto, TeacherApplicationInput } from '@yoga/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from './client';

export const SCHEDULE_DAYS = 14;

export const qk = {
  me: ['me'] as const,
  styles: ['styles'] as const,
  teachers: ['teachers'] as const,
  classes: (from: string) => ['classes', from] as const,
  /** Под ключом classes — записи/отмены обновляют и его (patchClass) */
  events: ['classes', 'events'] as const,
  teacher: (id: number) => ['teacher', id] as const,
  teacherEdit: (id: number) => ['teacher-edit', id] as const,
  cls: (id: number) => ['class', id] as const,
  my: ['my-bookings'] as const,
  attendees: (id: number) => ['attendees', id] as const,
  waitlist: (id: number) => ['waitlist', id] as const,
  myWaitlist: ['my-waitlist'] as const,
  asanas: ['asanas'] as const,
  studio: (scope: StudioScope) => ['classes', 'studio', scope] as const,
  locations: ['locations'] as const,
  team: ['team'] as const,
  invites: ['invites'] as const,
  applications: ['applications'] as const,
  myApplication: ['my-application'] as const,
  /** Под ключом my-bookings: любое обновление записей обновляет и остаток абонемента */
  myPasses: ['my-bookings', 'passes'] as const,
  passes: (all: boolean) => ['passes', all] as const,
  students: (q: string) => ['students', q] as const,
};

export type StudioScope = 'mine' | 'all';

/* ---------------- queries ---------------- */

export const useMe = () =>
  useQuery({ queryKey: qk.me, queryFn: () => api<MeDto>('GET', '/me'), staleTime: Infinity, retry: 1 });

/** Язык интерфейса: меняется сразу, на сервере сохраняется для следующих входов и сообщений бота. */
export function useSetLanguage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (lang: Lang) => api<{ lang: Lang }>('PATCH', '/me/settings', { lang }),
    onSuccess: ({ lang }) => {
      qc.setQueryData<MeDto>(qk.me, (me) => (me ? { ...me, lang } : me));
      // названия и даты в кэше не зависят от языка, но сообщения сервера — да
      void qc.invalidateQueries({ queryKey: ['classes'] });
    },
  });
}

/** Внешность йога: сохраняется в профиле, кэш /me обновляется сразу */
export function useSaveYogiLook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (look: YogiLook) => api<YogiLook>('PATCH', '/me/yogi', look),
    onSuccess: (yogiLook) => qc.setQueryData<MeDto>(qk.me, (me) => (me ? { ...me, yogiLook } : me)),
  });
}

/** Медитация с йогом: старт на сервере (время отсчитывает сервер), конец — засчитать практику */
export const startMeditation = (track: string, plannedSec: number) =>
  api<MeditationStartDto>('POST', '/me/meditations', { track, plannedSec });

export function useFinishMeditation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<MeditationFinishDto>('POST', `/me/meditations/${id}/finish`),
    onSuccess: ({ stats }) => qc.setQueryData<MeDto>(qk.me, (me) => (me ? { ...me, stats } : me)),
  });
}

export const useStyles = () =>
  useQuery({ queryKey: qk.styles, queryFn: () => api<StyleDto[]>('GET', '/styles'), staleTime: 10 * 60_000 });

export const useTeachers = () =>
  useQuery({ queryKey: qk.teachers, queryFn: () => api<TeacherDto[]>('GET', '/teachers'), staleTime: 10 * 60_000 });

/** Карточка учителя: био, опыт, ближайшие занятия, подписка. */
export const useTeacherProfile = (id: number) =>
  useQuery({ queryKey: qk.teacher(id), queryFn: () => api<TeacherProfileDto>('GET', `/teachers/${id}`), refetchInterval: 30_000 });

/** «Следить за учителем» — оптимистично. */
export function useFollowTeacher(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (follow: boolean) => api<TeacherProfileDto>(follow ? 'POST' : 'DELETE', `/teachers/${id}/follow`),
    onMutate: async (follow) => {
      await qc.cancelQueries({ queryKey: qk.teacher(id) });
      const prev = qc.getQueryData<TeacherProfileDto>(qk.teacher(id));
      if (prev && prev.isFollowing !== follow) {
        qc.setQueryData<TeacherProfileDto>(qk.teacher(id), { ...prev, isFollowing: follow, followers: prev.followers + (follow ? 1 : -1) });
      }
      return prev;
    },
    onError: (_e, _f, prev) => prev && qc.setQueryData(qk.teacher(id), prev),
    onSuccess: (dto) => qc.setQueryData(qk.teacher(id), dto),
  });
}

/** Мероприятия: воркшопы, ретриты, особые практики. */
export const useEvents = () =>
  useQuery({ queryKey: qk.events, queryFn: () => api<ClassDto[]>('GET', '/events'), refetchInterval: 60_000, placeholderData: (prev) => prev });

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
  useQuery({ queryKey: qk.attendees(id), queryFn: () => api<AttendeeDto[]>('GET', `/studio/classes/${id}/attendees`) });

export const useClassWaitlist = (id: number) =>
  useQuery({ queryKey: qk.waitlist(id), queryFn: () => api<WaitlistEntryDto[]>('GET', `/studio/classes/${id}/waitlist`) });

/** Занятия, где я в листе ожидания. */
export const useMyWaitlist = () =>
  useQuery({ queryKey: qk.myWaitlist, queryFn: () => api<ClassDto[]>('GET', '/me/waitlist'), refetchInterval: 30_000 });

/* ---------------- cache helpers ---------------- */

/** Обновить занятие во всех кэшах сразу: списки расписания, карточка, «Мои записи». */
function patchClass(qc: QueryClient, id: number, patch: (c: ClassDto) => ClassDto) {
  qc.setQueriesData<ClassDto[]>({ queryKey: ['classes'] }, (list) => list?.map((c) => (c.id === id ? patch(c) : c)));
  qc.setQueryData<ClassDto>(qk.cls(id), (c) => (c ? patch(c) : c));
  qc.setQueryData<MyBookingDto[]>(qk.my, (list) => list?.map((b) => (b.class.id === id ? { ...b, class: patch(b.class) } : b)));
  qc.setQueriesData<TeacherProfileDto>({ queryKey: ['teacher'] }, (p) =>
    p?.upcoming ? { ...p, upcoming: p.upcoming.map((c) => (c.id === id ? patch(c) : c)) } : p,
  );
}

function snapshot(qc: QueryClient) {
  return {
    classes: qc.getQueriesData<ClassDto[]>({ queryKey: ['classes'] }),
    cls: qc.getQueriesData<ClassDto>({ queryKey: ['class'] }),
    my: qc.getQueryData<MyBookingDto[]>(qk.my),
    teacher: qc.getQueriesData<TeacherProfileDto>({ queryKey: ['teacher'] }),
  };
}

function restore(qc: QueryClient, snap: ReturnType<typeof snapshot>) {
  snap.classes.forEach(([key, data]) => qc.setQueryData(key, data));
  snap.cls.forEach(([key, data]) => qc.setQueryData(key, data));
  qc.setQueryData(qk.my, snap.my);
  snap.teacher.forEach(([key, data]) => qc.setQueryData(key, data));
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
      void qc.invalidateQueries({ queryKey: ['teacher'] });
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
      void qc.invalidateQueries({ queryKey: ['teacher'] });
      void qc.invalidateQueries({ queryKey: qk.my });
    },
  });
}

/* ---------------- лист ожидания ---------------- */

function useWaitlistMutation(method: 'POST' | 'DELETE') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<ClassDto>(method, `/classes/${id}/waitlist`),
    onSuccess: (dto) => patchClass(qc, dto.id, () => dto),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: ['teacher'] });
      void qc.invalidateQueries({ queryKey: qk.myWaitlist });
    },
  });
}

export const useJoinWaitlist = () => useWaitlistMutation('POST');
export const useLeaveWaitlist = () => useWaitlistMutation('DELETE');

/* ---------------- посещаемость (Teacher Studio) ---------------- */

export function useMarkAttendance(classId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { bookingId: number; attendance: Attendance | null }) =>
      api<AttendeeDto[]>('POST', `/studio/classes/${classId}/attendance`, body),
    // Мгновенно в списке, сервер подтверждает
    onMutate: (body) => {
      const prev = qc.getQueryData<AttendeeDto[]>(qk.attendees(classId));
      qc.setQueryData<AttendeeDto[]>(qk.attendees(classId), (list) =>
        list?.map((a) => (a.bookingId === body.bookingId ? { ...a, attendance: body.attendance } : a)),
      );
      return prev;
    },
    onError: (_e, _b, prev) => prev && qc.setQueryData(qk.attendees(classId), prev),
    onSuccess: (list) => qc.setQueryData(qk.attendees(classId), list),
  });
}

export function useMarkAllAttended(classId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<AttendeeDto[]>('POST', `/studio/classes/${classId}/attendance/all`),
    onSuccess: (list) => qc.setQueryData(qk.attendees(classId), list),
  });
}

/** Оплата напрямую преподавателю: отметить «получено» (мгновенно в списке). */
export function useMarkPaid(classId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { bookingId: number; paid: boolean }) =>
      api<AttendeeDto[]>('POST', `/studio/classes/${classId}/paid`, body),
    onMutate: (body) => {
      const prev = qc.getQueryData<AttendeeDto[]>(qk.attendees(classId));
      qc.setQueryData<AttendeeDto[]>(qk.attendees(classId), (list) =>
        list?.map((a) => (a.bookingId === body.bookingId ? { ...a, paidAt: body.paid ? new Date().toISOString() : null } : a)),
      );
      return prev;
    },
    onError: (_e, _b, prev) => prev && qc.setQueryData(qk.attendees(classId), prev),
    onSuccess: (list) => {
      qc.setQueryData(qk.attendees(classId), list);
      // бейдж «не оплатили» в списке Студии
      void qc.invalidateQueries({ queryKey: ['classes', 'studio'] });
    },
  });
}

/** Сообщение всем записавшимся (бот пишет в личку). */
export function useMessageAttendees(classId: number) {
  return useMutation({
    mutationFn: (text: string) => api<MessageAttendeesResult>('POST', `/studio/classes/${classId}/message`, { text }),
  });
}

/** Фото с занятия → альбом в тему Gallery группы */
export function useShareGallery(classId: number) {
  return useMutation({
    mutationFn: ({ photos, note }: { photos: Blob[]; note: string }) => {
      const fd = new FormData();
      if (note.trim()) fd.set('note', note.trim());
      photos.forEach((p, i) => fd.append('photos', p, `photo-${i + 1}.jpg`));
      return api<{ posted: number }>('POST', `/studio/classes/${classId}/gallery`, fd);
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

/* ---------------- Teacher Studio ---------------- */

/** Мои предстоящие занятия (scope=all — все занятия студии, для admin). */
export const useStudioClasses = (scope: StudioScope) =>
  useQuery({
    queryKey: qk.studio(scope),
    queryFn: () => api<ClassDto[]>('GET', `/studio/classes?scope=${scope}`),
    refetchInterval: 30_000,
    placeholderData: (prev) => prev,
  });

export const useLocations = () =>
  useQuery({ queryKey: qk.locations, queryFn: () => api<LocationDto[]>('GET', '/studio/locations'), staleTime: 5 * 60_000 });

export function useCreateLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LocationInput) => api<LocationDto>('POST', '/studio/locations', input),
    onSuccess: (loc) => {
      qc.setQueryData<LocationDto[]>(qk.locations, (list) =>
        list ? [...list, loc].sort((a, b) => a.name.localeCompare(b.name)) : [loc],
      );
    },
  });
}

/** Правка места (сейчас — флаг «под открытым небом»): обновляем список и занятия, у них появится погода. */
export function useUpdateLocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: LocationInput }) => api<LocationDto>('PATCH', `/studio/locations/${id}`, input),
    onSuccess: (loc) => {
      qc.setQueryData<LocationDto[]>(qk.locations, (list) => list?.map((l) => (l.id === loc.id ? loc : l)));
      void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey) !== JSON.stringify(qk.locations) });
    },
  });
}

export function useSaveClass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: ClassInput }) =>
      id
        ? api<SaveClassResult>('PATCH', `/studio/classes/${id}`, input)
        : api<SaveClassResult>('POST', '/studio/classes', input),
    onSuccess: (res) => {
      qc.setQueryData(qk.cls(res.class.id), res.class);
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: qk.my });
      void qc.invalidateQueries({ queryKey: qk.team });
    },
  });
}

/** Cancel Class: записавшимся бот пишет в личку. Без записей занятие просто удаляется. */
export function useDeleteClass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason, series }: { id: number; reason?: string; series?: boolean }) =>
      api<DeleteClassResult>('DELETE', `/studio/classes/${id}`, reason || series ? { reason, series } : undefined),
    onSuccess: (_r, { id }) => {
      qc.removeQueries({ queryKey: qk.cls(id) });
      void qc.invalidateQueries({ queryKey: ['classes'] });
      void qc.invalidateQueries({ queryKey: qk.my });
      void qc.invalidateQueries({ queryKey: qk.team });
    },
  });
}

/* ---------------- профиль преподавателя (Teacher Studio) ---------------- */

export const useTeacherEdit = (id: number | null) =>
  useQuery({
    queryKey: qk.teacherEdit(id ?? 0),
    queryFn: () => api<TeacherProfileEditDto>('GET', `/studio/teachers/${id}/profile`),
    enabled: id !== null,
  });

function onTeacherSaved(qc: QueryClient, dto: TeacherProfileEditDto) {
  qc.setQueryData(qk.teacherEdit(dto.id), dto);
  void qc.invalidateQueries({ queryKey: qk.teacher(dto.id) });
  void qc.invalidateQueries({ queryKey: qk.teachers });
  void qc.invalidateQueries({ queryKey: ['classes'] });
}

export function useSaveTeacherProfile(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TeacherProfileInput) => api<TeacherProfileEditDto>('PATCH', `/studio/teachers/${id}/profile`, input),
    onSuccess: (dto) => onTeacherSaved(qc, dto),
  });
}

export function useUploadTeacherPhoto(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (photo: Blob) => {
      const fd = new FormData();
      fd.set('photo', photo, 'teacher.jpg');
      return api<TeacherProfileEditDto>('POST', `/studio/teachers/${id}/photo`, fd);
    },
    onSuccess: (dto) => onTeacherSaved(qc, dto),
  });
}

/** Обложка мероприятия: файл — загрузить, null — убрать. */
export function useEventCover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, photo }: { id: number; photo: Blob | null }) => {
      if (!photo) return api<ClassDto>('DELETE', `/studio/classes/${id}/cover`);
      const fd = new FormData();
      fd.set('photo', photo, 'cover.jpg');
      return api<ClassDto>('POST', `/studio/classes/${id}/cover`, fd);
    },
    onSuccess: (dto) => {
      qc.setQueryData(qk.cls(dto.id), dto);
      void qc.invalidateQueries({ queryKey: ['classes'] });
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

/** multipart/form-data → POST /studio/asanas: каталог + пост в Asana Lab от имени преподавателя. */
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
      return api<CreateAsanaResult>('POST', '/studio/asanas', fd);
    },
    onSuccess: (res) => {
      qc.setQueryData<AsanaDto[]>(qk.asanas, (list) => (list ? [res.asana, ...list] : list));
      void qc.invalidateQueries({ queryKey: qk.asanas });
    },
  });
}

/* ---------------- Team (admin) ---------------- */

export const useTeam = (enabled: boolean) =>
  useQuery({ queryKey: qk.team, queryFn: () => api<TeamMemberDto[]>('GET', '/admin/team'), enabled });

/** Заявки «стать учителем» на рассмотрении (админы студии и админы группы) */
export const useApplications = (enabled: boolean) =>
  useQuery({ queryKey: qk.applications, queryFn: () => api<TeacherApplicationDto[]>('GET', '/admin/applications'), enabled });

export function useDecideApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, approve }: { id: number; approve: boolean }) =>
      api<TeacherApplicationDto>('POST', `/admin/applications/${id}/decision`, { approve }),
    onSuccess: (a) => {
      qc.setQueryData<TeacherApplicationDto[]>(qk.applications, (list) => list?.filter((x) => x.id !== a.id));
      if (a.status === 'approved') {
        void qc.invalidateQueries({ queryKey: qk.team });
        void qc.invalidateQueries({ queryKey: qk.teachers });
      }
    },
  });
}

/** Моя заявка «стать учителем» (null — не подавал) */
export const useMyApplication = (enabled: boolean) =>
  useQuery({ queryKey: qk.myApplication, queryFn: () => api<TeacherApplicationDto | null>('GET', '/me/teacher-application'), enabled });

export function useSubmitApplication() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TeacherApplicationInput) => api<TeacherApplicationDto>('POST', '/me/teacher-application', input),
    onSuccess: (a) => qc.setQueryData(qk.myApplication, a),
  });
}

export const useInvites = (enabled: boolean) =>
  useQuery({ queryKey: qk.invites, queryFn: () => api<InviteDto[]>('GET', '/admin/invites'), enabled });

export function useGrantTeacher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (username: string) => api<TeamMemberDto>('POST', '/admin/team', { username }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.team });
      void qc.invalidateQueries({ queryKey: qk.teachers });
    },
  });
}

export function useRevokeTeacher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) => api<{ revoked: boolean }>('DELETE', `/admin/team/${userId}`),
    onMutate: (userId) => qc.setQueryData<TeamMemberDto[]>(qk.team, (l) => l?.filter((m) => m.userId !== userId)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.team });
      void qc.invalidateQueries({ queryKey: qk.teachers });
    },
  });
}

export function useCreateInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<InviteDto>('POST', '/admin/invites'),
    onSuccess: (inv) => qc.setQueryData<InviteDto[]>(qk.invites, (l) => [inv, ...(l ?? [])]),
  });
}

export function useRevokeInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api<{ revoked: boolean }>('DELETE', `/admin/invites/${token}`),
    onMutate: (token) => qc.setQueryData<InviteDto[]>(qk.invites, (l) => l?.filter((i) => i.token !== token)),
  });
}

/* ---------------- абонементы ---------------- */

export const useMyPasses = () =>
  useQuery({ queryKey: qk.myPasses, queryFn: () => api<MembershipDto[]>('GET', '/me/memberships') });

export const useStudioPasses = (all: boolean) =>
  useQuery({ queryKey: qk.passes(all), queryFn: () => api<StudioMembershipDto[]>('GET', `/admin/memberships${all ? '?all=true' : ''}`) });

export const useStudents = (q: string, enabled = true) =>
  useQuery({
    queryKey: qk.students(q),
    queryFn: () => api<StudentDto[]>('GET', `/admin/students?q=${encodeURIComponent(q)}`),
    enabled,
    staleTime: 30_000,
  });

function invalidatePasses(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['passes'] });
  void qc.invalidateQueries({ queryKey: ['attendees'] });
  void qc.invalidateQueries({ queryKey: qk.my });
  void qc.invalidateQueries({ queryKey: ['classes'] });
}

export function useCreatePass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MembershipInput) =>
      api<{ membership: StudioMembershipDto; appliedToBookings: number }>('POST', '/admin/memberships', input),
    onSuccess: () => invalidatePasses(qc),
  });
}

export function useVoidPass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<StudioMembershipDto>('DELETE', `/admin/memberships/${id}`),
    onSuccess: () => invalidatePasses(qc),
  });
}
