import type { MembershipDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useT } from '../../i18n/core';
import { currentLocale } from '../../i18n/core';
import { passMsgs } from './messages';

/** '16 Jan' — дата абонемента (календарный день студии) на языке интерфейса */
export const passDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(currentLocale(), { timeZone: 'UTC', day: 'numeric', month: 'short' });

/** Карточка абонемента: тип, остаток (кольцо прогресса для пакета), срок. */
export function PassCard({ pass, children }: { pass: MembershipDto; children?: React.ReactNode }) {
  const t = useT(passMsgs);
  const dim = pass.status !== 'active' && pass.status !== 'upcoming';
  const total = pass.totalClasses ?? 0;
  const ratio = pass.kind === 'pack' && total ? (pass.left ?? 0) / total : 1;
  const R = 22;
  const C = 2 * Math.PI * R;
  return (
    <div className={`flex items-center gap-4 rounded-[24px] bg-card p-4 shadow-soft ring-1 ring-line/60 ${dim ? 'opacity-60' : ''}`}>
      <div className="relative size-14 shrink-0">
        <svg viewBox="0 0 56 56" className="size-14 -rotate-90" aria-hidden>
          <circle cx="28" cy="28" r={R} fill="none" stroke="var(--app-line)" strokeWidth="5" />
          <motion.circle
            cx="28"
            cy="28"
            r={R}
            fill="none"
            stroke={pass.kind === 'unlimited' ? 'var(--app-clay)' : 'var(--app-sage)'}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={C}
            initial={{ strokeDashoffset: C }}
            animate={{ strokeDashoffset: C * (1 - ratio) }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-display text-lg font-medium tabular-nums">
          {pass.kind === 'pack' ? pass.left : '∞'}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        {pass.status === 'active' && (
          <span className="mb-1 inline-block rounded-full bg-sage-soft px-2 py-0.5 text-[10px] font-bold tracking-wide text-sage uppercase">
            {t('status_active')}
          </span>
        )}
        <p className="font-bold leading-snug">
          {pass.kind === 'pack' ? t('packTitle', { n: total }) : t('unlimitedTitle')}
        </p>
        <p className="mt-0.5 text-[13px] text-muted">
          {pass.kind === 'pack' && pass.status === 'active' && <>{t('classesLeft', { n: pass.left ?? 0 })} · </>}
          {pass.status === 'upcoming'
            ? t('startsOn', { date: passDate(pass.startsOn) })
            : pass.status === 'active'
              ? t('validUntil', { date: passDate(pass.expiresOn) })
              : t(`status_${pass.status}`)}
        </p>
        {children}
      </div>

    </div>
  );
}
