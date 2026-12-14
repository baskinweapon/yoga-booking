import type { ClassDto, ClassInput, ClassLevel, Lang, MeDto } from '@yoga/shared';
import { currentLocale, LANG_NATIVE, LANGS, useT } from '../../i18n/core';
import { common } from '../../i18n/common';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useSaveClass, useStyles, useTeachers } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { Chip } from '../../components/ui/Chip';
import { Field, inputCls, Segmented, Stepper, Toggle } from '../../components/ui/Form';
import { lastClassPrice, parsePrice, PriceField, rememberClassPrice, type PriceMode } from '../pricing/PriceField';
import { PrimaryAction } from '../../components/ui/PrimaryAction';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { addDays, toLocalInput, todayKey } from '../../lib/dates';
import { haptic } from '../../lib/telegram';
import { LocationPicker } from './LocationPicker';
import { studioMsgs } from './messages';

interface Props {
  me: MeDto;
  classId?: number;
  initial?: ClassDto;
  day?: string;
  depth: number;
  isTop: boolean;
}

const DURATIONS = [60, 75, 90];
/** Неделя в Израиле начинается с воскресенья; 0 = Sun … 6 = Sat (1 янв. 2023 — воскресенье). Названия — из Intl в текущей локали. */
function weekdayNames(): string[] {
  const f = new Intl.DateTimeFormat(currentLocale(), { weekday: 'short', timeZone: 'UTC' });
  // в иврите 'יום א׳' не влезает в узкую кнопку — оставляем 'א׳'
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2023, 0, 1 + i))).replace(/^יום\s+/, ''));
}
/** Как на сервере (services/classes.ts) */
const SERIES_MAX_DAYS = 120;
const SERIES_MAX_CLASSES = 60;

/** 'Tue 15 Dec' (в текущей локали) */
const shortDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(currentLocale(), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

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
  const t = useT(studioMsgs);
  const tc = useT(common);
  const WEEKDAYS = weekdayNames();
  const LEVELS: { value: ClassLevel; label: string }[] = [
    { value: 'all', label: t('levelAll') },
    { value: 'beginner', label: t('levelBeginner') },
    { value: 'intermediate', label: t('levelInterShort') },
    { value: 'advanced', label: t('levelAdvanced') },
  ];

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
  const [priceMode, setPriceMode] = useState<PriceMode>(initial?.price === 0 ? 'free' : 'paid');
  const [priceText, setPriceText] = useState(initial ? (initial.price ? String(initial.price) : '') : lastClassPrice());
  const price = priceMode === 'free' ? 0 : parsePrice(priceText);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const [languages, setLanguages] = useState<Lang[]>(initial?.languages ?? lastClassLanguages());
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
      ? t('pickOneDay')
      : until < date
        ? t('untilAfterFirst')
        : until > addDays(date, SERIES_MAX_DAYS)
          ? t('seriesMaxDays')
          : dates.length > SERIES_MAX_CLASSES
            ? t('seriesMaxClasses', { n: SERIES_MAX_CLASSES })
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
    languages.length > 0 &&
    price !== null &&
    !seriesError;

  const submit = () => {
    setTriedSubmit(true);
    if (!valid) {
      haptic.error();
      toast(seriesError ?? (pickTeacher ? t('chooseStyleTeacher') : t('chooseStyle')), 'error');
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
      price,
      languages: LANGS.filter((l) => languages.includes(l)),
      announce: !classId && announce,
      repeat: isNew && repeat ? { weekdays: [...repeatDays].sort(), until } : null,
    };
    save.mutate(
      { id: classId, input },
      {
        onSuccess: (res) => {
          haptic.success();
          rememberClassLanguages(languages);
          rememberClassPrice(price);
          if (classId) toast(t('changesSaved'), 'success');
          else if (res.seriesCount) {
            const added = t('seriesAdded', { n: res.seriesCount });
            if (res.announced) toast(added + t('seriesAnnouncedSuffix'), 'success');
            else if (res.announced === false) toast(res.announceError ?? added + t('seriesNotAnnouncedSuffix'), 'error');
            else toast(added + t('seriesToScheduleSuffix'), 'success');
          } else if (res.announced) toast(t('classAddedAnnounced'), 'success');
          else if (res.announced === false) toast(res.announceError ?? t('classAddedNotAnnounced'), 'error');
          else toast(t('classAdded'), 'success');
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
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">{classId ? t('edit') : t('teacherStudio')}</p>
          <h2 className="mt-1 font-display text-2xl font-medium">{classId ? t('editClass') : t('createClass')}</h2>
        </div>
      }
      footer={
        isTop ? (
          <PrimaryAction
            text={classId ? t('saveChanges') : repeat && dates.length > 1 && !seriesError ? t('createNClasses', { n: dates.length }) : t('createClass')} onClick={submit} loading={save.isPending} disabled={!valid} />
        ) : undefined
      }
    >
      <div className="space-y-6 pb-6">
        <Field label={t('yogaStyle')}>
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
          <Field label={t('teacher')}>
            <div className="flex flex-wrap gap-2">
              {teachers.data?.map((tch) => (
                <Chip
                  key={tch.id}
                  group="form-teacher"
                  active={teacherId === tch.id}
                  onClick={() => {
                    haptic.select();
                    setTeacherId(tch.id);
                  }}
                >
                  {tch.name}
                </Chip>
              ))}
            </div>
          </Field>
        )}

        <Field label={t('location')}>
          <LocationPicker value={locationId} onChange={setLocationId} current={initial?.place} />
        </Field>

        <div className="grid grid-cols-[1.4fr_1fr] gap-3">
          <Field label={t('date')}>
            <input type="date" value={date} min={todayKey(tz)} onChange={(e) => changeDate(e.target.value)} className={inputCls} />
          </Field>
          <Field label={t('start')}>
            <input type="time" value={time} step={300} onChange={(e) => setTime(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <p className="-mt-4 text-xs text-muted">{t('studioTime', { tz })}</p>

        {isNew && (
          <div className="-mt-1 space-y-3 rounded-[24px] bg-bg p-4 ring-1 ring-line/70">
            <Toggle checked={repeat} onChange={setRepeat} label={t('repeatWeekly')} />
            {repeat && (
              <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAYS.map((name, i) => {
                    const on = repeatDays.includes(i);
                    return (
                      <motion.button
                        key={i}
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
                <Field label={t('repeatUntil')}>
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
                    t('seriesSummary', {
                      classes: tc('classes', { n: dates.length }),
                      time,
                      from: shortDay(dates[0]!),
                      to: shortDay(dates[dates.length - 1]!),
                    })}
                </p>
              </motion.div>
            )}
          </div>
        )}

        <Field label={t('duration')}>
          <Segmented
            group="form-duration"
            options={durations.map((d) => ({ value: String(d), label: tc('minutes', { n: d }) }))}
            value={String(durationMin)}
            onChange={(v) => setDuration(Number(v))}
          />
        </Field>

        <Field label={t('capacity')}>
          <div className="flex items-center gap-3">
            <Stepper label={t('fewerSpots')} onClick={() => setCapacity((c) => Math.max(minCapacity, c - 1))}>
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
            <Stepper label={t('moreSpots')} onClick={() => setCapacity((c) => Math.min(500, c + 1))}>
              +
            </Stepper>
            {initial && initial.bookedCount > 0 && <span className="text-xs text-muted">{t('alreadyBooked', { n: initial.bookedCount })}</span>}
          </div>
        </Field>

        <Field label={tc('classLanguage')}>
          <div className="flex flex-wrap gap-2">
            {LANGS.map((l) => {
              const on = languages.includes(l);
              return (
                <motion.button
                  key={l}
                  type="button"
                  aria-pressed={on}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    haptic.select();
                    setLanguages((ls) => (on ? ls.filter((x) => x !== l) : [...ls, l]));
                  }}
                  dir={l === 'he' ? 'rtl' : 'ltr'}
                  className={`rounded-full px-4 py-2 text-sm font-semibold ring-1 transition-colors ${on ? 'bg-ink text-bg ring-ink' : 'bg-card text-ink/70 ring-line'}`}
                >
                  {LANG_NATIVE[l]}
                </motion.button>
              );
            })}
          </div>
          {languages.length === 0 && <p className="mt-1.5 text-xs font-semibold text-clay">{t('pickOneLanguage')}</p>}
        </Field>

        <Field label={t('level')}>
          <Segmented group="class-level" options={LEVELS} value={level} onChange={setLevel} />
        </Field>

        <PriceField
          mode={priceMode}
          onMode={setPriceMode}
          amount={priceText}
          onAmount={setPriceText}
          showError={triedSubmit && priceMode === 'paid' && price === null}
        />

        <Toggle checked={matsProvided} onChange={setMats} label={t('matsProvided')} />

        <Field label={t('titleOptional')}>
          <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder={t('titlePlaceholder')} className={inputCls} />
        </Field>

        <Field label={t('description')}>
          <textarea
            value={description}
            maxLength={1000}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('descriptionPlaceholder')}
            className={`${inputCls} resize-none`}
          />
        </Field>

        {!classId && (
          <Toggle
            checked={announce}
            onChange={setAnnounce}
            label={repeat ? t('announceFirst') : t('announceNew')}
          />
        )}

        {classId && initial && initial.bookedCount > 0 && (
          <p className="rounded-2xl bg-sage-soft p-3 text-xs text-ink/80">
            {t('rescheduleNote', { n: initial.bookedCount })}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** Языки последнего созданного занятия — обычно учитель ведёт на одних и тех же */
const CLASS_LANGS_KEY = 'yoga.lastClassLangs';
function lastClassLanguages(): Lang[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLASS_LANGS_KEY) ?? 'null') as unknown;
    if (Array.isArray(v)) {
      const ls = LANGS.filter((l) => v.includes(l));
      if (ls.length) return ls;
    }
  } catch {
    // нет сохранённого выбора
  }
  return ['en'];
}
function rememberClassLanguages(ls: Lang[]) {
  try {
    localStorage.setItem(CLASS_LANGS_KEY, JSON.stringify(ls));
  } catch {
    // не критично
  }
}
