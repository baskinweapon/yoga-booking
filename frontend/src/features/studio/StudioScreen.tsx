import type { ClassDto, MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { useAsanas, useStudioClasses, type StudioScope } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { SeatsBar } from '../../components/SeatsBar';
import { Segmented } from '../../components/ui/Form';
import { CameraIcon, PinIcon, PlusIcon, SparkleIcon, UsersIcon } from '../../components/ui/Icons';
import { addDays, dayKey, dayTitle, timeOf, todayKey } from '../../lib/dates';
import { itemVariants, listVariants } from '../../lib/motion';
import { haptic } from '../../lib/telegram';
import { useT } from '../../i18n/core';
import { common } from '../../i18n/common';
import { studioMsgs } from './messages';
import { TeamPanel } from './TeamPanel';
import { PassesPanel } from '../passes/PassesPanel';
import { passMsgs } from '../passes/messages';
import { PASSES_ENABLED } from '../passes/flags';
import { Avatar } from '../../components/Avatar';
import { ChevronIcon } from '../../components/ui/Icons';
import { useApplications, useTeacherEdit } from '../../api/hooks';

type View = StudioScope | 'team' | 'passes';

/**
 * Teacher Studio: «Create Class», «Publish to Asana Lab» и мои предстоящие занятия.
 * Admin дополнительно видит все занятия студии и абонементы; вкладку Team (заявки, учителя,
 * приглашения) — admin и админы Telegram-группы студии. Админ группы, который сам не учитель,
 * видит только Team.
 */
export function StudioScreen({ me }: { me: MeDto }) {
  if (!me.isStaff) return <TeamOnlyStudio />;
  return <TeacherStudio me={me} />;
}

/** Админ группы без роли учителя: только команда и заявки. */
function TeamOnlyStudio() {
  const t = useT(studioMsgs);
  return (
    <div className="flex flex-col gap-5">
      <p className="px-1 text-[13px] leading-snug text-muted">{t('teamOnlyHint')}</p>
      <TeamPanel />
    </div>
  );
}

function TeacherStudio({ me }: { me: MeDto }) {
  const { open } = useNav();
  // admin без собственной карточки преподавателя сразу видит все занятия студии
  const [view, setView] = useState<View>(me.isAdmin && !me.teacherId ? 'all' : 'mine');
  const asanas = useAsanas();
  const t = useT(studioMsgs);
  const tp = useT(passMsgs);

  const pending = useApplications(me.canManageTeam).data?.length ?? 0;
  const views: { value: View; label: string }[] = [
    { value: 'mine', label: t('viewMine') },
    ...(me.isAdmin ? [{ value: 'all' as View, label: t('viewAll') }] : []),
    ...(me.isAdmin && PASSES_ENABLED ? [{ value: 'passes' as View, label: tp('viewPasses') }] : []),
    ...(me.canManageTeam ? [{ value: 'team' as View, label: pending ? `${t('viewTeam')} · ${pending}` : t('viewTeam') }] : []),
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3">
        <ActionTile icon={<PlusIcon />} title={t('createClass')} sub={t('createClassSub')} onClick={() => open({ kind: 'class-form' })} />
        <ActionTile
          icon={<SparkleIcon />}
          title={t('newEvent')}
          sub={t('newEventSub')}
          tone="clay"
          onClick={() => open({ kind: 'class-form', preset: 'workshop' })}
        />
      </div>

      <RowButton
        icon={<CameraIcon width={20} height={20} />}
        title={t('publishAsana')}
        sub={asanas.data ? t('posesInCatalog', { n: asanas.data.length }) : t('photoTechnique')}
        onClick={() => open({ kind: 'asana-form' })}
      />

      {me.teacherId !== null && <MyProfileRow teacherId={me.teacherId} />}

      {views.length > 1 && <Segmented group="studio-view" options={views} value={view} onChange={setView} />}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={view}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
        >
          {view === 'team' ? (
            <TeamPanel />
          ) : view === 'passes' ? (
            <PassesPanel tz={me.config.studioTz} />
          ) : (
            <ClassesView me={me} scope={view} />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** Вход в свой профиль преподавателя: фото, био, языки и как ученикам оплатить. */
function MyProfileRow({ teacherId }: { teacherId: number }) {
  const { open } = useNav();
  const t = useT(studioMsgs);
  const q = useTeacherEdit(teacherId);
  const p = q.data;
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.98 }}
      onClick={() => {
        haptic.tap();
        open({ kind: 'teacher-edit', teacherId });
      }}
      className="flex w-full items-center gap-3 rounded-[22px] bg-card p-3.5 text-start shadow-soft"
    >
      <Avatar name={p?.name ?? '·'} src={p?.photoUrl} size={48} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{t('myProfile')}</span>
        <span className="block truncate text-xs text-muted">{p?.tagline ?? t('myProfileHint')}</span>
      </span>
      {p && !p.paymentNote && <span className="size-2.5 shrink-0 rounded-full bg-gold" aria-hidden />}
      <ChevronIcon width={16} height={16} className="shrink-0 -rotate-90 text-muted rtl:rotate-90" />
    </motion.button>
  );
}

function ClassesView({ me, scope }: { me: MeDto; scope: StudioScope }) {
  const tz = me.config.studioTz;
  const today = todayKey(tz);
  const { open } = useNav();
  const q = useStudioClasses(scope);
  const t = useT(studioMsgs);

  const { groups, stats } = useMemo(() => {
    const groups = new Map<string, ClassDto[]>();
    for (const c of q.data ?? []) {
      const k = dayKey(c.startsAt, tz);
      groups.set(k, [...(groups.get(k) ?? []), c]);
    }
    const weekEnd = addDays(today, 7);
    const week = (q.data ?? []).filter((c) => c.status === 'scheduled' && dayKey(c.startsAt, tz) < weekEnd);
    const booked = week.reduce((s, c) => s + c.bookedCount, 0);
    const capacity = week.reduce((s, c) => s + c.capacity, 0);
    return { groups, stats: { classes: week.length, booked, fill: capacity ? Math.round((booked / capacity) * 100) : 0 } };
  }, [q.data, tz, today]);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-2">
        <Stat label={t('statClasses')} value={stats.classes} />
        <Stat label={t('statBooked')} value={stats.booked} />
        <Stat label={t('statOccupancy')} value={`${stats.fill}%`} />
      </div>

      <h2 className="-mb-2 font-display text-[22px] font-medium">{scope === 'mine' ? t('myUpcoming') : t('allUpcoming')}</h2>

      {q.isPending ? (
        <div className="space-y-3">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : q.isError ? (
        <EmptyState title={t('loadClassesError')} text={q.error.message} />
      ) : groups.size === 0 ? (
        <EmptyState
          title={scope === 'mine' ? t('noClassesYet') : t('scheduleEmpty')}
          text={t('createFirstHint')}
        />
      ) : (
        [...groups.entries()].map(([day, list]) => (
          <section key={day}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-lg font-medium">{dayTitle(day)}</h3>
              <button
                type="button"
                onClick={() => {
                  haptic.tap();
                  open({ kind: 'class-form', day });
                }}
                className="flex size-8 items-center justify-center rounded-full bg-card text-sage neu-sm"
                aria-label={t('addClassOnDay')}
              >
                <PlusIcon width={16} height={16} />
              </button>
            </div>
            <motion.div variants={listVariants} custom={1} initial="initial" animate="animate" className="space-y-2.5">
              {list.map((c) => (
                <StudioClassRow
                  key={c.id}
                  cls={c}
                  tz={tz}
                  showTeacher={scope === 'all' || !c.isOwn}
                  onOpen={() => open({ kind: 'attendees', cls: c })}
                />
              ))}
            </motion.div>
          </section>
        ))
      )}
    </div>
  );
}

function StudioClassRow({ cls, tz, showTeacher, onOpen }: { cls: ClassDto; tz: string; showTeacher: boolean; onOpen: () => void }) {
  const t = useT(studioMsgs);
  const tc = useT(common);
  const cancelled = cls.status === 'cancelled';
  const color = cls.style.color ?? 'var(--app-sage)';
  const sub = [showTeacher ? cls.teacher.name : null, cls.location].filter(Boolean).join(' · ');
  return (
    <motion.button
      type="button"
      variants={itemVariants}
      whileTap={{ scale: 0.98 }}
      onClick={() => {
        haptic.tap();
        onOpen();
      }}
      className={`flex w-full items-center gap-3.5 rounded-[24px] bg-card p-3.5 text-start shadow-soft ${cancelled ? 'opacity-60' : ''}`}
    >
      <span className={`w-12 shrink-0 font-display text-lg font-medium tabular-nums ${cancelled ? 'line-through' : ''}`}>
        {timeOf(cls.startsAt, tz)}
      </span>
      <span className="h-10 w-[3px] shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14.5px] font-bold">{cls.title ?? cls.style.name}</p>
        <p className="flex items-center gap-1 truncate text-xs text-muted">
          {cancelled ? (
            t('cancelled')
          ) : (
            <>
              {cls.location && <PinIcon width={12} height={12} className="shrink-0" />}
              <span className="truncate">{sub || tc('minutes', { n: cls.durationMin })}</span>
            </>
          )}
        </p>
        {!cancelled && (
          <div className="mt-2">
            <SeatsBar booked={cls.bookedCount} capacity={cls.capacity} color={color} />
          </div>
        )}
      </div>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="flex items-center gap-1 rounded-full bg-bg px-2.5 py-1.5 text-xs font-bold text-ink/80 neu-in-sm tabular-nums">
          <UsersIcon width={14} height={14} />
          {cls.bookedCount}/{cls.capacity}
        </span>
        {!cancelled && (cls.unpaidCount ?? 0) > 0 && (
          <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[10.5px] font-bold text-ink ring-1 ring-gold/50 tabular-nums">
            {t('unpaidBadge', { n: cls.unpaidCount! })}
          </span>
        )}
      </span>
    </motion.button>
  );
}

function ActionTile({
  icon,
  title,
  sub,
  onClick,
  tone = 'sage',
}: {
  icon: ReactNode;
  title: string;
  sub: string;
  onClick: () => void;
  tone?: 'sage' | 'clay';
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.96 }}
      onClick={() => {
        haptic.tap();
        onClick();
      }}
      className={`flex flex-col items-start gap-3 rounded-[24px] p-4 text-start shadow-soft ${tone === 'clay' ? 'bg-[#a95f3f] text-white' : 'bg-sage text-on-sage'}`}
    >
      <span className="flex size-10 items-center justify-center rounded-full bg-white/15">{icon}</span>
      <span>
        <span className="block text-[15px] leading-tight font-bold">{title}</span>
        <span className="mt-1 block text-xs opacity-85">{sub}</span>
      </span>
    </motion.button>
  );
}

/** Строка-действие (Asana Lab) — компактнее больших плиток. */
function RowButton({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.98 }}
      onClick={() => {
        haptic.tap();
        onClick();
      }}
      className="flex w-full items-center gap-3 rounded-[22px] bg-card p-3.5 text-start shadow-soft"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#a95f3f]/12 text-[#a95f3f]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block truncate text-xs text-muted">{sub}</span>
      </span>
      <ChevronIcon width={16} height={16} className="shrink-0 -rotate-90 text-muted rtl:rotate-90" />
    </motion.button>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-[24px] bg-card p-3.5 shadow-soft">
      <span className="block font-display text-2xl leading-none font-medium tabular-nums">{value}</span>
      <span className="mt-1.5 block text-[11px] leading-tight font-semibold break-words text-muted">{label}</span>
    </div>
  );
}
