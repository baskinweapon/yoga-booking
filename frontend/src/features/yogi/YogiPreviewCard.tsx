import type { MeDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useNav } from '../../app/nav';
import { useT } from '../../i18n/core';
import { haptic } from '../../lib/telegram';
import { levelFor, practicesOf } from './level';
import { yogiMsgs } from './messages';
import { readThumb } from './thumb';

/** Превью на главной: уровень и прогресс; открывает вкладку «Мой йог». three.js не грузит. */
export function YogiPreviewCard({ me }: { me: MeDto }) {
  const t = useT(yogiMsgs);
  const { setTab } = useNav();
  const lv = levelFor(practicesOf(me.stats));
  // портрет снимается на вкладке «Мой йог»; до первого визита — значок
  const thumb = readThumb()?.url;
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.98 }}
      onClick={() => {
        haptic.tap();
        setTab('yogi');
      }}
      className="relative flex w-full items-center gap-3.5 rounded-[20px] bg-card py-3.5 ps-4 pe-3.5 text-start ring-1 ring-line/70"
    >
      {thumb ? (
        <img src={thumb} alt="" className="-my-3 -ms-1 size-[76px] shrink-0 object-contain" />
      ) : (
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-elev text-gold">
        <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="5" r="2" />
          <path d="M12 8v7M7 10l5 1.5 5-1.5M9.5 21l2.5-6 2.5 6" />
        </svg>
      </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2 text-[14px] font-semibold">
          <span className="truncate">{t('previewTitle')} · {t('level', { n: lv.level })}</span>
        </span>
        <span className="mt-2 block h-1 overflow-hidden rounded-full bg-line">
          <motion.span
            className="block h-full rounded-full bg-gold"
            initial={{ width: 0 }}
            animate={{ width: `${Math.max(6, lv.progress * 100)}%` }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />
        </span>
        <span className="mt-1.5 line-clamp-1 block text-[12px] leading-snug text-muted">
          {lv.nextReward ? t('toNext', { n: lv.toNext, level: lv.level + 1 }) : t('previewText')}
        </span>
      </span>
      <svg aria-label={t('previewCta')} role="img" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="shrink-0 text-muted rtl:-scale-x-100">
        <path d="M9 6l6 6-6 6" />
      </svg>
    </motion.button>
  );
}
