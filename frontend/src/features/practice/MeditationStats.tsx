import type { PracticeStatsDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useNav } from '../../app/nav';
import { useT } from '../../i18n/core';
import { addDays, todayKey, weekdayShort } from '../../lib/dates';
import { softSpring } from '../../lib/motion';
import { haptic } from '../../lib/telegram';
import { practiceMsgs } from './messages';

/** Медитации с йогом: минуты, серия дней, лучшая серия и неделя столбиками. */
export function MeditationStats({ stats, tz }: { stats: PracticeStatsDto; tz: string }) {
  const t = useT(practiceMsgs);
  const { setTab } = useNav();
  const today = todayKey(tz);
  const week = stats.meditationWeek ?? [];
  const max = Math.max(10, ...week);
  const meditatedToday = (week[6] ?? 0) > 0;
  const empty = stats.meditationDays === 0;

  const goMeditate = () => {
    haptic.tap();
    setTab('yogi');
  };

  return (
    <section>
      <h2 className="mb-3 font-display text-[22px] font-medium">{t('medTitle')}</h2>
      <div className="space-y-4 rounded-[24px] bg-card p-4 shadow-soft">
        {empty ? (
          <p className="text-sm leading-relaxed text-muted">{t('medEmpty')}</p>
        ) : (
          <div className="grid grid-cols-3 divide-x divide-line/60 rtl:divide-x-reverse">
            <MiniStat value={stats.meditationMinutes} label={t('medMinutes', { n: stats.meditationMinutes })} />
            <MiniStat value={stats.meditationStreak} label={t('medStreak', { n: stats.meditationStreak })} accent={stats.meditationStreak > 0} />
            <MiniStat value={stats.meditationBestStreak} label={t('medBest')} />
          </div>
        )}

        {!empty && (
          <div className="neu-in-sm rounded-[20px] bg-bg px-3 pt-3 pb-2.5">
            <div className="flex items-end justify-between gap-2" role="img" aria-label={t('medWeekLabel')}>
              {week.map((min, i) => {
                const day = addDays(today, i - 6);
                const isToday = i === 6;
                return (
                  <div key={day} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                    <span className={`text-[11px] leading-none font-bold tabular-nums ${min ? (isToday ? 'text-sage' : 'text-ink/75') : 'text-transparent'}`}>
                      {min || 0}
                    </span>
                    {/* столбик растёт снизу; пустой день — точка на линии */}
                    <div className="relative flex h-20 w-full items-end justify-center">
                      {min ? (
                        <motion.div
                          className={`w-full max-w-[18px] rounded-[7px] ${isToday ? 'bg-sage' : 'bg-sage/55'}`}
                          initial={{ height: 0 }}
                          animate={{ height: `${Math.max(10, (min / max) * 100)}%` }}
                          transition={{ ...softSpring, delay: i * 0.04 }}
                        />
                      ) : (
                        <span className="mb-0.5 size-1.5 rounded-full bg-muted/35" />
                      )}
                    </div>
                    <span className={`max-w-full truncate text-[10px] uppercase ${isToday ? 'font-bold text-sage' : 'font-semibold text-muted'}`}>
                      {weekdayShort(day)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {(empty || !meditatedToday) && (
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-[13px] leading-snug text-muted">
              {empty ? t('medStartHint') : stats.meditationStreak > 0 ? t('medKeepStreak') : t('medTodayHint')}
            </p>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={goMeditate}
              className="neu-sm shrink-0 rounded-full bg-sage px-4 py-2.5 text-[13px] font-bold text-on-sage"
            >
              {t('medGo')}
            </motion.button>
          </div>
        )}
      </div>
    </section>
  );
}

function MiniStat({ value, label, accent }: { value: number; label: string; accent?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col items-center px-1 py-1 text-center">
      <span className={`block font-display text-[28px] leading-none font-medium tabular-nums ${accent ? 'text-sage' : ''}`}>{value}</span>
      <span className="mt-1.5 block text-[11px] leading-tight font-semibold text-muted">{label}</span>
    </div>
  );
}
