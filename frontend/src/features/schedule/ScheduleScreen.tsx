import type { MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { SCHEDULE_DAYS, useClasses, useStyles, useTeachers } from '../../api/hooks';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { useNav } from '../../app/nav';
import { addDays, dayKey, dayTitle, pluralRu, todayKey } from '../../lib/dates';
import { dayListVariants } from '../../lib/motion';
import { ClassCard } from './ClassCard';
import { Filters } from './Filters';
import { WeekStrip } from './WeekStrip';

export function ScheduleScreen({ me }: { me: MeDto }) {
  const tz = me.config.studioTz;
  const today = todayKey(tz);
  const { open } = useNav();

  const days = useMemo(() => Array.from({ length: SCHEDULE_DAYS }, (_, i) => addDays(today, i)), [today]);
  const [day, setDay] = useState(today);
  const [dir, setDir] = useState(1);
  const [styleId, setStyleId] = useState<number | null>(null);
  const [teacherId, setTeacherId] = useState<number | null>(null);

  const classes = useClasses(today);
  const styles = useStyles();
  const teachers = useTeachers();

  const filtered = useMemo(
    () =>
      (classes.data ?? []).filter(
        (c) => (styleId === null || c.style.id === styleId) && (teacherId === null || c.teacher.id === teacherId),
      ),
    [classes.data, styleId, teacherId],
  );

  const { byDay, busy, booked } = useMemo(() => {
    const byDay = new Map<string, typeof filtered>();
    const booked = new Set<string>();
    for (const c of filtered) {
      const k = dayKey(c.startsAt, tz);
      byDay.set(k, [...(byDay.get(k) ?? []), c]);
    }
    for (const c of classes.data ?? []) if (c.isBookedByMe && c.status === 'scheduled') booked.add(dayKey(c.startsAt, tz));
    return { byDay, busy: new Set(byDay.keys()), booked };
  }, [filtered, classes.data, tz]);

  const list = byDay.get(day) ?? [];

  const selectDay = (d: string) => {
    setDir(d > day ? 1 : -1);
    setDay(d);
  };

  return (
    <div className="space-y-5">
      <WeekStrip days={days} selected={day} onSelect={selectDay} busy={busy} booked={booked} today={today} />

      {styles.data && teachers.data && (
        <Filters
          styles={styles.data}
          teachers={teachers.data}
          styleId={styleId}
          teacherId={teacherId}
          onStyle={setStyleId}
          onTeacher={setTeacherId}
        />
      )}

      <div>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-display text-[22px] font-medium">{dayTitle(day)}</h2>
          {list.length > 0 && (
            <span className="text-xs font-semibold text-muted">
              {list.length} {pluralRu(list.length, 'занятие', 'занятия', 'занятий')}
            </span>
          )}
        </div>

        {classes.isPending ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : classes.isError ? (
          <EmptyState title="Не удалось загрузить" text={classes.error.message} />
        ) : (
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div
              key={`${day}-${styleId}-${teacherId}`}
              custom={dir}
              variants={dayListVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="space-y-3"
            >
              {list.length === 0 ? (
                <EmptyState
                  title="Свободный день"
                  text={styleId || teacherId ? 'По выбранным фильтрам занятий нет — попробуйте другой день.' : 'В этот день занятий нет. Время для тихой практики дома.'}
                />
              ) : (
                list.map((c) => <ClassCard key={c.id} cls={c} tz={tz} adminView={me.isAdmin} onOpen={(cls) => open({ kind: 'class', id: cls.id, initial: cls })} />)
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}
