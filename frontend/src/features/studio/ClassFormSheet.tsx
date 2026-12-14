import type { ClassDto, ClassInput, ClassLevel, MeDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useSaveClass, useStyles, useTeachers } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { Chip } from '../../components/ui/Chip';
import { Field, inputCls, Segmented, Stepper, Toggle } from '../../components/ui/Form';
import { PrimaryAction } from '../../components/ui/PrimaryAction';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { addDays, count, toLocalInput, todayKey } from '../../lib/dates';
import { haptic } from '../../lib/telegram';
import { LocationPicker } from './LocationPicker';

interface Props {
  me: MeDto;
  classId?: number;
  initial?: ClassDto;
  day?: string;
  depth: number;
  isTop: boolean;
}

const DURATIONS = [60, 75, 90];
/** Неделя в Израиле начинается с воскресенья; 0 = Sun … 6 = Sat */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Как на сервере (services/classes.ts) */
const SERIES_MAX_DAYS = 120;
const SERIES_MAX_CLASSES = 60;

/** 'Tue 15 Dec' */
const shortDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

const weekdayOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

/** Даты серии — тот же расчёт, что на сервере: первое занятие + отмеченные дни до until. */
function seriesDates(first: string, weekdays: number[], until: string): string[] {
  const out: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first) || !/^\d{4}-\d{2}-\d{2}$/.test(until)) return out;
  for (let d = first; d <= until && out.length <= SERIES_MAX_CLASSES; d = addDays(d, 1)) {
    if (d === first || weekdays.includes(weekdayOf(d))) out.push(d);
  }
  return out;
}
const LEVELS: { value: ClassLevel; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Inter.' },
  { value: 'advanced', label: 'Advanced' },
];

/**
 * Create Class / Edit Class (Teacher Studio).
 * Учитель всегда ведёт своё занятие сам; admin выбирает преподавателя.
 */
export function ClassFormSheet({ me, classId, initial, day, depth, isTop }: Props) {
  const tz = me.config.studioTz;
  const { back } = useNav();
  const toast = useToast();
  const styles = useStyles();
  const teachers = useTeachers();
  const save = useSaveClass();

  const start = initial ? toLocalInput(initial.startsAt, tz) : { date: day ?? addDays(todayKey(tz), 1), time: '19:00' };
  const [styleId, setStyleId] = useState<number | null>(initial?.style.id ?? null);
  const [teacherId, setTeacherId] = useState<number | null>(initial?.teacher.id ?? me.teacherId);
  const [locationId, setLocationId] = useState<number | null>(initial?.place?.id ?? null);
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [durationMin, setDuration] = useState(initial?.durationMin ?? 60);
  const [capacity, setCapacity] = useState(initial?.capacity ?? 12);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [level, setLevel] = useState<ClassLevel>(initial?.level ?? 'all');
  const [matsProvided, setMats] = useState(initial?.matsProvided ?? true);
  const [description, setDescription] = useState(initial?.description ?? '');
  const [announce, setAnnounce] = useState(true);
  const [repeat, setRepeat] = useState(false);
  const [repeatDays, setRepeatDays] = useState<number[]>(() => [weekdayOf(start.date)]);
  const [until, setUntil] = useState(() => addDays(start.date, 7 * 8 - 1));

  const isNew = !classId;
  const dates = isNew && repeat ? seriesDates(date, repeatDays, until) : [];
  const seriesError = !isNew || !repeat
    ? null
    : repeatDays.length === 0
      ? 'Pick at least one day'
      : until < date
        ? '"Repeat until" must be after the first class'
        : until > addDays(date, SERIES_MAX_DAYS)
          ? 'A series can run for up to 4 months at a time'
          : dates.length > SERIES_MAX_CLASSES
            ? `Up to ${SERIES_MAX_CLASSES} classes per series`
            : null;

  /** Сменили дату первого занятия — подставить её день недели, если дней ещё не выбирали вручную. */
  const changeDate = (d: string) => {
    if (repeatDays.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(date) && repeatDays[0] === weekdayOf(date) && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      setRepeatDays([weekdayOf(d)]);
    }
    setDate(d);
  };

  const pickTeacher = me.isAdmin;
  const durations = DURATIONS.includes(durationMin) ? DURATIONS : [...DURATIONS, durationMin].sort((a, b) => a - b);
  const minCapacity = Math.max(1, initial?.bookedCount ?? 1);
  const valid =
    styleId !== null &&
    (!pickTeacher || teacherId !== null) &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    /^\d{2}:\d{2}$/.test(time) &&
    !seriesError;

  const submit = () => {
    if (!valid) {
      haptic.error();
      toast(seriesError ?? (pickTeacher ? 'Please choose a style and a teacher' : 'Please choose a style'), 'error');
      return;
    }
    const input: ClassInput = {
      styleId: styleId!,
      teacherId: pickTeacher ? teacherId : null,
      locationId,
      startsAtLocal: `${date}T${time}`,
      durationMin,
      capacity,
      title: title.trim() || null,
      location: locationId ? null : (initial?.place ? null : (initial?.location ?? null)),
      description: description.trim() || null,
      level,
      matsProvided,
      announce: !classId && announce,
      repeat: isNew && repeat ? { weekdays: [...repeatDays].sort(), until } : null,
    };
    save.mutate(
      { id: classId, input },
      {
        onSuccess: (res) => {
          haptic.success();
          if (classId) toast('Changes saved', 'success');
          else if (res.seriesCount) {
            const added = `${count(res.seriesCount, 'class', 'classes')} added`;
            if (res.announced) toast(`${added} · first one announced ✨`, 'success');
            else if (res.announced === false) toast(res.announceError ?? `${added}, but not announced`, 'error');
            else toast(`${added} to the schedule`, 'success');
          } else if (res.announced) toast('Class added & announced in the group ✨', 'success');
          else if (res.announced === false) toast(res.announceError ?? 'Class added, but not announced', 'error');
          else toast('Class added to the schedule', 'success');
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
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">{classId ? 'Edit' : 'Teacher Studio'}</p>
          <h2 className="mt-1 font-display text-2xl font-medium">{classId ? 'Edit class' : 'Create Class'}</h2>
        </div>
      }
      footer={
        isTop ? (
          <PrimaryAction
            text={classId ? 'Save Changes' : repeat && dates.length > 1 && !seriesError ? `Create ${dates.length} Classes` : 'Create Class'} onClick={submit} loading={save.isPending} disabled={!valid} />
        ) : undefined
      }
    >
      <div className="space-y-6 pb-6">
        <Field label="Yoga style">
          <div className="flex flex-wrap gap-2">
            {styles.data?.map((s) => (
              <Chip
                key={s.id}
                group="form-style"
                color={s.color}
                active={styleId === s.id}
                onClick={() => {
                  haptic.select();
                  setStyleId(s.id);
                }}
              >
                {s.name}
              </Chip>
            ))}
          </div>
        </Field>

        {pickTeacher && (
          <Field label="Teacher">
            <div className="flex flex-wrap gap-2">
              {teachers.data?.map((t) => (
                <Chip
                  key={t.id}
                  group="form-teacher"
                  active={teacherId === t.id}
                  onClick={() => {
                    haptic.select();
                    setTeacherId(t.id);
                  }}
                >
                  {t.name}
                </Chip>
              ))}
            </div>
          </Field>
        )}

        <Field label="Location">
          <LocationPicker value={locationId} onChange={setLocationId} current={initial?.place} />
        </Field>

        <div className="grid grid-cols-[1.4fr_1fr] gap-3">
          <Field label="Date">
            <input type="date" value={date} min={todayKey(tz)} onChange={(e) => changeDate(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Start">
            <input type="time" value={time} step={300} onChange={(e) => setTime(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <p className="-mt-4 text-xs text-muted">Studio time ({tz})</p>

        {isNew && (
          <div className="-mt-1 space-y-3 rounded-[24px] bg-bg p-4 ring-1 ring-line/70">
            <Toggle checked={repeat} onChange={setRepeat} label="Repeat weekly" />
            {repeat && (
              <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAYS.map((name, i) => {
                    const on = repeatDays.includes(i);
                    return (
                      <motion.button
                        key={name}
                        type="button"
                        aria-pressed={on}
                        whileTap={{ scale: 0.9 }}
                        onClick={() => {
                          haptic.select();
                          setRepeatDays((ds) => (on ? ds.filter((x) => x !== i) : [...ds, i]));
                        }}
                        className={`rounded-xl py-2 text-[12px] font-bold ring-1 transition-colors ${on ? 'bg-ink text-bg ring-ink' : 'bg-card text-muted ring-line'}`}
                      >
                        {name}
                      </motion.button>
                    );
                  })}
                </div>
                <Field label="Repeat until">
                  <input
                    type="date"
                    value={until}
                    min={date}
                    max={addDays(date, SERIES_MAX_DAYS)}
                    onChange={(e) => setUntil(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <p className={`text-xs ${seriesError ? 'font-semibold text-clay' : 'text-muted'}`}>
                  {seriesError ??
                    `${count(dates.length, 'class', 'classes')} at ${time} · ${shortDay(dates[0]!)} → ${shortDay(dates[dates.length - 1]!)}. Each one can still be edited or cancelled on its own.`}
                </p>
              </motion.div>
            )}
          </div>
        )}

        <Field label="Duration">
          <Segmented
            group="form-duration"
            options={durations.map((d) => ({ value: String(d), label: `${d} min` }))}
            value={String(durationMin)}
            onChange={(v) => setDuration(Number(v))}
          />
        </Field>

        <Field label="Spots (capacity)">
          <div className="flex items-center gap-3">
            <Stepper label="Fewer spots" onClick={() => setCapacity((c) => Math.max(minCapacity, c - 1))}>
              −
            </Stepper>
            <motion.span
              key={capacity}
              initial={{ scale: 0.8, opacity: 0.4 }}
              animate={{ scale: 1, opacity: 1 }}
              className="w-12 text-center font-display text-3xl font-medium tabular-nums"
            >
              {capacity}
            </motion.span>
            <Stepper label="More spots" onClick={() => setCapacity((c) => Math.min(500, c + 1))}>
              +
            </Stepper>
            {initial && initial.bookedCount > 0 && <span className="text-xs text-muted">{initial.bookedCount} already booked</span>}
          </div>
        </Field>

        <Field label="Level">
          <Segmented group="class-level" options={LEVELS} value={level} onChange={setLevel} />
        </Field>

        <Toggle checked={matsProvided} onChange={setMats} label="Mats & props provided" />

        <Field label="Title (optional)">
          <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sunrise Flow by the Sea" className={inputCls} />
        </Field>

        <Field label="Description">
          <textarea
            value={description}
            maxLength={1000}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What to expect, what to bring… Leave empty to show the style description"
            className={`${inputCls} resize-none`}
          />
        </Field>

        {!classId && (
          <Toggle
            checked={announce}
            onChange={setAnnounce}
            label={repeat ? 'Announce the first class in the group' : 'Announce the new class in the group'}
          />
        )}

        {classId && initial && initial.bookedCount > 0 && (
          <p className="rounded-2xl bg-sage-soft p-3 text-xs text-ink/80">
            If you change the date or time, the {initial.bookedCount} booked students will be notified about the new time.
          </p>
        )}
      </div>
    </Sheet>
  );
}
