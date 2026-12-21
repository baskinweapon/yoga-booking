import type { Lang, MeDto } from '@yoga/shared';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { SCHEDULE_DAYS, useClasses, useStyles } from '../../api/hooks';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { Chip } from '../../components/ui/Chip';
import { useBookingActions } from '../../hooks/useBookingActions';
import { addDays, dayKey, dayNumber, dayTitle, todayKey, weekdayShort } from '../../lib/dates';
import { listVariants } from '../../lib/motion';
import { haptic } from '../../lib/telegram';
import { common } from '../../i18n/common';
import { isRtl, LANG_NATIVE, LANGS, useI18n, useT } from '../../i18n/core';
import { scheduleMsgs } from './messages';
import { ClassCard } from './ClassCard';
import { WeekStrip } from './WeekStrip';
import { YogiPreviewCard } from '../yogi/YogiPreviewCard';
import { useNav } from '../../app/nav';
import { EventsStrip } from '../events/EventsStrip';
import { TeachersStrip } from '../teachers/TeachersStrip';

export function ScheduleScreen({ me }: { me: MeDto }) {
  const tz = me.config.studioTz;
  const today = todayKey(tz);

  const days = useMemo(() => Array.from({ length: SCHEDULE_DAYS }, (_, i) => addDays(today, i)), [today]);
  const [day, setDay] = useState(today);
  const [dir, setDir] = useState(1);
  const [styleId, setStyleId] = useState<number | null>(null);
  const [langFilter, setLangFilter] = useState<Lang | null>(savedLangFilter);
  const tc = useT(common);
  const t = useT(scheduleMsgs);
  const { lang } = useI18n();
  const [expanded, setExpanded] = useState<number | null>(null);

  const classes = useClasses(today);
  const styles = useStyles();
  const actions = useBookingActions(me);

  const filtered = useMemo(
    () =>
      (classes.data ?? []).filter(
        (c) => (styleId === null || c.style.id === styleId) && (langFilter === null || c.languages.includes(langFilter)),
      ),
    [classes.data, styleId, langFilter],
  );

  const { byDay, booked } = useMemo(() => {
    const byDay = new Map<string, typeof filtered>();
    const booked = new Set<string>();
    for (const c of filtered) {
      const k = dayKey(c.startsAt, tz);
      byDay.set(k, [...(byDay.get(k) ?? []), c]);
    }
    for (const c of classes.data ?? []) if (c.isBookedByMe && c.status === 'scheduled') booked.add(dayKey(c.startsAt, tz));
    return { byDay, booked };
  }, [filtered, classes.data, tz]);

  const busy = useMemo(() => new Set(byDay.keys()), [byDay]);
  const list = byDay.get(day) ?? [];

  /** В RTL следующий день — слева: зеркалим направление сдвига списка */
  const motionDir = isRtl(lang) ? -dir : dir;

  const emptyText =
    styleId !== null && langFilter !== null
      ? t('emptyFilters')
      : styleId !== null
        ? t('emptyStyle')
        : langFilter !== null
          ? t('emptyLang')
          : t('emptyDay');

  const selectDay = (d: string) => {
    setDir(d > day ? 1 : -1);
    setDay(d);
    setExpanded(null);
  };

  /** Языки, которые вообще есть в расписании — фильтр нужен, только если их больше одного */
  const langsInSchedule = useMemo(() => {
    const present = new Set((classes.data ?? []).flatMap((c) => c.languages));
    return LANGS.filter((l) => present.has(l));
  }, [classes.data]);

  const pickLang = (l: Lang | null) => {
    haptic.select();
    setLangFilter(l);
    setExpanded(null);
    try {
      if (l) localStorage.setItem(LANG_FILTER_KEY, l);
      else localStorage.removeItem(LANG_FILTER_KEY);
    } catch {
      // не критично
    }
  };

  const pickStyle = (id: number | null) => {
    haptic.select();
    setStyleId(id);
    setExpanded(null);
  };

  return (
    <div className="flex flex-col gap-5">
      <YogiPreviewCard me={me} />

      <EventsStrip me={me} />

      <WeekStrip days={days} selected={day} onSelect={selectDay} busy={busy} booked={booked} today={today} />

      {styles.data && styles.data.length > 0 && (
        <div className="fade-x -mx-4 -my-2.5 flex gap-2.5 overflow-x-auto px-4 py-2.5">
          <Chip group="style" active={styleId === null} onClick={() => pickStyle(null)}>
            {t('allStyles')}
          </Chip>
          {styles.data.map((s) => (
            <Chip key={s.id} group="style" color={s.color} active={styleId === s.id} onClick={() => pickStyle(styleId === s.id ? null : s.id)}>
              {s.name}
            </Chip>
          ))}
        </div>
      )}

      {(langsInSchedule.length > 1 || langFilter) && (
        <div className="fade-x -mx-4 -mt-5 -mb-2.5 flex gap-2.5 overflow-x-auto px-4 py-2.5" aria-label={tc('classLanguage')}>
          <Chip group="lang" active={langFilter === null} onClick={() => pickLang(null)}>
            {tc('allLanguages')}
          </Chip>
          {LANGS.filter((l) => langsInSchedule.includes(l) || l === langFilter).map((l) => (
            <Chip key={l} group="lang" active={langFilter === l} onClick={() => pickLang(langFilter === l ? null : l)}>
              <span dir={l === 'he' ? 'rtl' : 'ltr'}>{LANG_NATIVE[l]}</span>
            </Chip>
          ))}
        </div>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
          <AnimatePresence mode="wait" initial={false}>
            <motion.h2
              key={day}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="font-display text-[24px] leading-tight font-normal"
            >
              {dayTitle(day)}
            </motion.h2>
          </AnimatePresence>
          {list.length > 0 && <span className="text-xs font-semibold text-muted">{tc('classes', { n: list.length })}</span>}
        </div>

        {classes.isPending ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : classes.isError ? (
          <EmptyState title={t('loadError')} text={classes.error.message} />
        ) : (
          <AnimatePresence mode="wait" custom={motionDir} initial={false}>
            <motion.div
              key={`${day}-${styleId}-${langFilter}`}
              custom={motionDir}
              variants={listVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="space-y-3"
            >
              {list.length === 0 && styleId === null && langFilter === null ? (
                <RestDayCard
                  day={day}
                  next={days.find((d) => d > day && busy.has(d)) ?? null}
                  onNext={(d) => {
                    haptic.select();
                    selectDay(d);
                  }}
                />
              ) : list.length === 0 ? (
                <EmptyState title={t('restTitle')} text={emptyText} />
              ) : (
                <LayoutGroup id={`day-${day}`}>
                  {list.map((c) => (
                    <ClassCard
                      key={c.id}
                      cls={c}
                      tz={tz}
                      expanded={expanded === c.id}
                      onToggle={() => setExpanded((e) => (e === c.id ? null : c.id))}
                      onBook={() => actions.onBook(c)}
                      onRelease={() => void actions.onRelease(c)}
                      onJoinWaitlist={() => actions.onJoinWaitlist(c)}
                      onLeaveWaitlist={() => void actions.onLeaveWaitlist(c)}
                      pending={actions.isPending(c.id)}
                    />
                  ))}
                </LayoutGroup>
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </section>

      <TeachersStrip />
    </div>
  );
}

const LANG_FILTER_KEY = 'yoga.classLang';
function savedLangFilter(): Lang | null {
  try {
    const v = localStorage.getItem(LANG_FILTER_KEY);
    return v && (LANGS as string[]).includes(v) ? (v as Lang) : null;
  } catch {
    return null;
  }
}

/** День без занятий: не пустота посреди экрана, а спокойная карточка с короткой практикой и переходом к ближайшему дню */
function RestDayCard({ day, next, onNext }: { day: string; next: string | null; onNext: (d: string) => void }) {
  const t = useT(scheduleMsgs);
  const { setTab } = useNav();
  const shabbat = new Date(`${day}T12:00:00Z`).getUTCDay() === 6;
  return (
    <section className="rounded-[20px] bg-card p-5 shadow-soft">
      <p className="flex items-center gap-2 text-[13px] font-medium text-clay">
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
          <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
        </svg>
        {t(shabbat ? 'shabbatKicker' : 'restKicker')}
      </p>
      <h3 className="mt-2.5 font-display text-[26px] leading-tight font-normal">{t(shabbat ? 'shabbatTitle' : 'restTitle')}</h3>
      <p className="mt-1.5 text-sm text-muted">{t(shabbat ? 'shabbatText' : 'restText')}</p>
      <div className="mt-4 flex gap-2">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            haptic.tap();
            setTab('yogi');
          }}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-[14px] bg-sage text-[15px] font-semibold text-on-sage"
        >
          <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden className="rtl:-scale-x-100">
            <path d="M8 5.5v13l10.5-6.5z" />
          </svg>
          {t('restCta')}
        </motion.button>
        {next && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onNext(next)}
            aria-label={t('nextDayAria')}
            className="h-12 shrink-0 rounded-[14px] px-4 text-[15px] font-medium text-ink bg-bg neu-sm"
          >
            {weekdayShort(next)} {dayNumber(next)}
          </motion.button>
        )}
      </div>
    </section>
  );
}
