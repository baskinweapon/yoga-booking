import { motion } from 'motion/react';
import { useT } from '../../i18n/core';
import { priceMsgs } from './messages';

/** Цена под временем занятия: «₪60». */
export function PriceLabel({ price }: { price: number }) {
  const t = useT(priceMsgs);
  return (
    <span dir="ltr" aria-label={`${t('price')}: ₪${price}`} className="mt-1 text-[13px] font-bold text-ink/80 tabular-nums">
      ₪{price}
    </span>
  );
}

/** Переливающаяся метка бесплатного занятия. */
export function FreeBadge() {
  const t = useT(priceMsgs);
  return (
    <motion.span
      initial={{ scale: 0.85, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 420, damping: 22 }}
      className="free-shine mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-extrabold tracking-wide text-sage shadow-[0_2px_10px_-2px_color-mix(in_srgb,var(--app-sage)_45%,transparent)] ring-1 ring-sage/25"
    >
      <span aria-hidden>🎁</span>
      {t('freeClass')}
    </motion.span>
  );
}
