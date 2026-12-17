import type { MeDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useNav } from '../../app/nav';
import { useT } from '../../i18n/core';
import { haptic } from '../../lib/telegram';
import { levelFor, practicesOf } from './level';
import { yogiMsgs } from './messages';

/** Превью на главной: уровень и прогресс; открывает вкладку «Мой йог». three.js не грузит. */
export function YogiPreviewCard({ me }: { me: MeDto }) {
  const t = useT(yogiMsgs);
  const { setTab } = useNav();
  const lv = levelFor(practicesOf(me.stats));
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.98 }}
      onClick={() => {
        haptic.tap();
        setTab('yogi');
      }}
      className="yogi-sky relative flex w-full items-center gap-3.5 overflow-hidden rounded-[22px] p-3.5 text-start shadow-soft ring-1 ring-line/50"
    >
      <span className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-card/70 text-2xl shadow-soft">
        🧘
        <span className="absolute -end-1 -bottom-1 rounded-full bg-ink px-1.5 py-0.5 text-[10px] font-extrabold text-bg tabular-nums">{lv.level}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">{t('previewTitle')}</span>
        <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug text-ink/70">
          {lv.nextReward ? t('toNext', { n: lv.toNext, level: lv.level + 1 }) : t('previewText')}
        </span>
        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-card/60">
          <motion.span
            className="block h-full rounded-full bg-sage"
            initial={{ width: 0 }}
            animate={{ width: `${Math.max(6, lv.progress * 100)}%` }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />
        </span>
      </span>
      <span aria-label={t('previewCta')} className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-bg rtl:-scale-x-100">
        →
      </span>
    </motion.button>
  );
}
