import type { MembershipKind, StudentDto, StudioMembershipDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useCreatePass, useStudents, useStudioPasses, useVoidPass } from '../../api/hooks';
import { Avatar } from '../../components/Avatar';
import { EmptyState } from '../../components/EmptyState';
import { Field, inputCls, Segmented, Stepper } from '../../components/ui/Form';
import { useToast } from '../../components/ui/Toast';
import { common } from '../../i18n/common';
import { useT } from '../../i18n/core';
import { addDays, todayKey } from '../../lib/dates';
import { itemVariants } from '../../lib/motion';
import { confirmDialog, haptic } from '../../lib/telegram';
import { passMsgs } from './messages';
import { PassCard } from './PassCard';

const fullName = (s: StudentDto) => `${s.firstName} ${s.lastName ?? ''}`.trim();

/** Абонементы (только admin): добавить после оплаты в студии, список, аннулирование. */
export function PassesPanel({ tz }: { tz: string }) {
  const t = useT(passMsgs);
  const tc = useT(common);
  const toast = useToast();
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const q = useStudioPasses(all);
  const voidPass = useVoidPass();

  const onVoid = async (p: StudioMembershipDto) => {
    if (!(await confirmDialog(t('voidConfirm', { name: fullName(p.student) })))) return;
    voidPass.mutate(p.id, {
      onSuccess: () => {
        haptic.success();
        toast(t('passVoided'), 'success');
      },
      onError: (e) => toast(e.message, 'error'),
    });
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">{t('passesIntro')}</p>

      <button
        type="button"
        onClick={() => {
          haptic.tap();
          setAdding((v) => !v);
        }}
        className={`w-full rounded-2xl py-3 text-sm font-bold ring-1 transition-colors ${adding ? 'bg-card text-ink ring-transparent neu-sm' : 'bg-sage text-on-sage ring-sage'}`}
      >
        {adding ? '×' : '+'} {t('addPass')}
      </button>

      <AnimatePresence initial={false}>
        {adding && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <AddPassForm tz={tz} onDone={() => setAdding(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      <section>
        {q.isPending ? (
          <p className="py-8 text-center text-sm text-muted">{tc('loading')}</p>
        ) : q.isError ? (
          <EmptyState title={tc('somethingWrong')} text={q.error.message} />
        ) : q.data.length === 0 ? (
          <EmptyState title={t('noPasses')} text={t('noPassesText')} />
        ) : (
          <motion.div initial="initial" animate="animate" transition={{ staggerChildren: 0.04 }} className="space-y-2.5">
            {q.data.map((p) => (
              <motion.div key={p.id} variants={itemVariants}>
                <PassCard pass={p}>
                  <p className="mt-1 flex items-center gap-1.5 truncate text-[12.5px] font-semibold text-ink/80">
                    <Avatar name={fullName(p.student)} size={18} />
                    {fullName(p.student)}
                    {p.student.username && <span className="font-normal text-muted">@{p.student.username}</span>}
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] text-muted">
                    {[p.kind === 'pack' ? t('used', { n: p.used }) : null, p.note].filter(Boolean).join(' · ')}
                  </p>
                  {p.status !== 'void' && p.status !== 'expired' && (
                    <button
                      type="button"
                      disabled={voidPass.isPending}
                      onClick={() => void onVoid(p)}
                      className="mt-1.5 text-[12px] font-bold text-clay disabled:opacity-50"
                    >
                      {t('voidPass')}
                    </button>
                  )}
                </PassCard>
              </motion.div>
            ))}
          </motion.div>
        )}
        <button
          type="button"
          onClick={() => {
            haptic.select();
            setAll((v) => !v);
          }}
          className="mt-3 w-full py-2 text-center text-xs font-semibold text-muted"
        >
          {all ? t('showCurrent') : t('showAll')}
        </button>
      </section>
    </div>
  );
}

function AddPassForm({ tz, onDone }: { tz: string; onDone: () => void }) {
  const t = useT(passMsgs);
  const toast = useToast();
  const create = useCreatePass();
  const today = todayKey(tz);

  const [query, setQuery] = useState('');
  const debounced = useDebounced(query.trim(), 250);
  const students = useStudents(debounced, debounced.length > 0);
  const [student, setStudent] = useState<StudentDto | null>(null);
  const [kind, setKind] = useState<MembershipKind>('pack');
  const [classes, setClasses] = useState(10);
  const [startsOn, setStartsOn] = useState(today);
  const [expiresOn, setExpiresOn] = useState(addDays(today, 60));
  const [note, setNote] = useState('');

  const changeKind = (k: MembershipKind) => {
    setKind(k);
    // безлимит обычно на месяц, пакет — на 2 месяца
    setExpiresOn(addDays(startsOn, k === 'unlimited' ? 30 : 60));
  };

  const submit = () => {
    if (!student) {
      haptic.error();
      toast(t('pickStudentFirst'), 'error');
      return;
    }
    create.mutate(
      {
        userId: student.id,
        kind,
        totalClasses: kind === 'pack' ? classes : null,
        startsOn,
        expiresOn,
        note: note.trim() || null,
      },
      {
        onSuccess: (r) => {
          haptic.success();
          toast(r.appliedToBookings ? t('passSavedApplied', { n: r.appliedToBookings }) : t('passSaved'), 'success');
          onDone();
        },
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  return (
    <div className="space-y-5 rounded-[24px] bg-bg p-4 neu-in">
      <Field label={t('student')}>
        {student ? (
          <button
            type="button"
            onClick={() => setStudent(null)}
            className="flex w-full items-center gap-3 rounded-2xl bg-card p-3 text-start ring-1 ring-sage"
          >
            <Avatar name={fullName(student)} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{fullName(student)}</span>
              {student.username && <span className="block truncate text-xs text-muted">@{student.username}</span>}
            </span>
            <span className="text-muted">×</span>
          </button>
        ) : (
          <div className="space-y-1.5">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('searchStudent')}
              className={inputCls}
              autoComplete="off"
            />
            {debounced && students.data && (
              <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-2xl bg-card neu-in">
                {students.data.length === 0 ? (
                  <li className="p-3 text-xs text-muted">{t('noStudentsFound')}</li>
                ) : (
                  students.data.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => {
                          haptic.select();
                          setStudent(s);
                        }}
                        className="flex w-full items-center gap-3 p-2.5 text-start"
                      >
                        <Avatar name={fullName(s)} size={30} />
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{fullName(s)}</span>
                        {s.username && <span className="truncate text-xs text-muted">@{s.username}</span>}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        )}
      </Field>

      <Field label={t('kind')}>
        <Segmented
          group="pass-kind"
          options={[
            { value: 'pack', label: t('kindPack') },
            { value: 'unlimited', label: t('kindUnlimited') },
          ]}
          value={kind}
          onChange={changeKind}
        />
      </Field>

      {kind === 'pack' && (
        <Field label={t('classesCount')}>
          <div className="flex items-center gap-3">
            <Stepper label="−" onClick={() => setClasses((n) => Math.max(1, n - 1))}>
              −
            </Stepper>
            <motion.span
              key={classes}
              initial={{ scale: 0.8, opacity: 0.4 }}
              animate={{ scale: 1, opacity: 1 }}
              className="w-12 text-center font-display text-3xl font-medium tabular-nums"
            >
              {classes}
            </motion.span>
            <Stepper label="+" onClick={() => setClasses((n) => Math.min(200, n + 1))}>
              +
            </Stepper>
            <div className="ms-auto flex gap-1.5">
              {[5, 10, 20].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    haptic.select();
                    setClasses(n);
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ring-1 ${classes === n ? 'bg-sage text-on-sage ring-sage' : 'bg-card text-ink/70 ring-transparent neu-sm'}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('validFrom')}>
          <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} className={inputCls} />
        </Field>
        <Field label={t('validTo')}>
          <input type="date" value={expiresOn} min={startsOn} onChange={(e) => setExpiresOn(e.target.value)} className={inputCls} />
        </Field>
      </div>

      <Field label={t('note')}>
        <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t('notePlaceholder')} className={inputCls} />
      </Field>

      <button
        type="button"
        disabled={create.isPending || !student}
        onClick={submit}
        className="w-full rounded-2xl bg-sage py-3 font-bold text-on-sage disabled:opacity-50"
      >
        {t('savePass')}
      </button>
    </div>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}
