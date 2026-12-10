import type { ClassDto, ClassInput, MeDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { useSaveClass, useStyles, useTeachers } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { Chip } from '../../components/ui/Chip';
import { PrimaryAction } from '../../components/ui/PrimaryAction';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { addDays, toLocalInput, todayKey } from '../../lib/dates';
import { haptic } from '../../lib/telegram';

interface Props {
  me: MeDto;
  classId?: number;
  initial?: ClassDto;
  day?: string;
  depth: number;
  isTop: boolean;
}

const DURATIONS = [45, 60, 75, 90, 120];
const inputCls = 'w-full rounded-2xl bg-bg px-4 py-3.5 text-[15px] ring-1 ring-line outline-none transition-shadow focus:ring-2 focus:ring-sage';

export function ClassFormSheet({ me, classId, initial, day, depth, isTop }: Props) {
  const tz = me.config.studioTz;
  const { back } = useNav();
  const toast = useToast();
  const styles = useStyles();
  const teachers = useTeachers();
  const save = useSaveClass();

  const start = initial ? toLocalInput(initial.startsAt, tz) : { date: day ?? addDays(todayKey(tz), 1), time: '19:00' };
  const [styleId, setStyleId] = useState<number | null>(initial?.style.id ?? null);
  const [teacherId, setTeacherId] = useState<number | null>(initial?.teacher.id ?? null);
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [durationMin, setDuration] = useState(initial?.durationMin ?? 60);
  const [capacity, setCapacity] = useState(initial?.capacity ?? 12);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');

  const minCapacity = Math.max(1, initial?.bookedCount ?? 1);
  const valid = styleId !== null && teacherId !== null && /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time);

  const submit = () => {
    if (!valid) {
      haptic.error();
      toast('Выберите направление и преподавателя', 'error');
      return;
    }
    const input: ClassInput = {
      styleId: styleId!,
      teacherId: teacherId!,
      startsAtLocal: `${date}T${time}`,
      durationMin,
      capacity,
      title: title.trim() || null,
      location: location.trim() || null,
      description: description.trim() || null,
    };
    save.mutate(
      { id: classId, input },
      {
        onSuccess: () => {
          haptic.success();
          toast(classId ? 'Изменения сохранены' : 'Занятие добавлено', 'success');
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
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">{classId ? 'Редактирование' : 'Новое занятие'}</p>
          <h2 className="mt-1 font-display text-2xl font-medium">{classId ? 'Изменить занятие' : 'Добавить в расписание'}</h2>
        </div>
      }
      footer={isTop ? <PrimaryAction text={classId ? 'Сохранить' : 'Добавить занятие'} onClick={submit} loading={save.isPending} disabled={!valid} /> : undefined}
    >
      <div className="space-y-6 pb-6">
        <Field label="Направление">
          <div className="flex flex-wrap gap-2">
            {styles.data?.map((s) => (
              <Chip key={s.id} group="form-style" color={s.color} active={styleId === s.id} onClick={() => { haptic.select(); setStyleId(s.id); }}>
                {s.name}
              </Chip>
            ))}
          </div>
        </Field>

        <Field label="Преподаватель">
          <div className="flex flex-wrap gap-2">
            {teachers.data?.map((t) => (
              <Chip key={t.id} group="form-teacher" active={teacherId === t.id} onClick={() => { haptic.select(); setTeacherId(t.id); }}>
                {t.name}
              </Chip>
            ))}
          </div>
        </Field>

        <div className="grid grid-cols-[1.4fr_1fr] gap-3">
          <Field label="Дата">
            <input type="date" value={date} min={todayKey(tz)} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Начало">
            <input type="time" value={time} step={300} onChange={(e) => setTime(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <p className="-mt-4 text-xs text-muted">Время студии ({tz})</p>

        <Field label="Длительность">
          <div className="flex flex-wrap gap-2">
            {DURATIONS.map((d) => (
              <Chip key={d} group="form-duration" active={durationMin === d} onClick={() => { haptic.select(); setDuration(d); }}>
                {d} мин
              </Chip>
            ))}
          </div>
        </Field>

        <Field label="Мест">
          <div className="flex items-center gap-3">
            <Stepper onClick={() => setCapacity((c) => Math.max(minCapacity, c - 1))}>−</Stepper>
            <motion.span key={capacity} initial={{ scale: 0.8, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }} className="w-12 text-center font-display text-3xl font-medium tabular-nums">
              {capacity}
            </motion.span>
            <Stepper onClick={() => setCapacity((c) => Math.min(500, c + 1))}>+</Stepper>
            {initial && initial.bookedCount > 0 && <span className="text-xs text-muted">уже записано {initial.bookedCount}</span>}
          </div>
        </Field>

        <Field label="Название (необязательно)">
          <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Например, «Йога для спины»" className={inputCls} />
        </Field>

        <Field label="Зал / адрес">
          <input value={location} maxLength={120} onChange={(e) => setLocation(e.target.value)} placeholder="Зал «Тишина»" className={inputCls} />
        </Field>

        <Field label="Описание">
          <textarea
            value={description}
            maxLength={1000}
            rows={3}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Если пусто — покажем описание направления"
            className={`${inputCls} resize-none`}
          />
        </Field>

        {classId && initial && initial.bookedCount > 0 && (
          <p className="rounded-2xl bg-sage-soft p-3 text-xs text-ink/80">
            Если изменить дату или время, записавшиеся ({initial.bookedCount}) получат уведомление о переносе.
          </p>
        )}
      </div>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-bold tracking-widest text-muted uppercase">{label}</span>
      {children}
    </label>
  );
}

function Stepper({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.88 }}
      onClick={() => {
        haptic.select();
        onClick();
      }}
      className="flex size-11 items-center justify-center rounded-full bg-bg text-xl font-semibold ring-1 ring-line"
    >
      {children}
    </motion.button>
  );
}
