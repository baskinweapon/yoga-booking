import type { AsanaDto } from '@yoga/shared';
import { motion } from 'motion/react';
import { useNav } from '../../app/nav';
import { LevelBadge } from '../../components/Avatar';
import { Sheet } from '../../components/ui/Sheet';
import { useT } from '../../i18n/core';
import { ease, itemVariants } from '../../lib/motion';
import { AsanaImage } from './AsanaImage';
import { asanaMsgs } from './messages';

/** Подробная техника асаны: фото, описание, пронумерованные alignment tips. */
export function AsanaSheet({ asana, depth }: { asana: AsanaDto; depth: number }) {
  const { back } = useNav();
  const t = useT(asanaMsgs);

  return (
    <Sheet onClose={back} depth={depth}>
      <div className="space-y-5 pb-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4, ease }}
          className="overflow-hidden rounded-[24px] shadow-soft"
        >
          <AsanaImage asana={asana} big className="aspect-[4/3] w-full" />
        </motion.div>

        <div>
          {asana.level && <LevelBadge level={asana.level} className="text-sage" />}
          <h2 className="mt-2 font-display text-[28px] leading-tight font-medium">{asana.nameEn}</h2>
          <p className="mt-0.5 font-display text-lg text-clay italic">{asana.nameSanskrit}</p>
        </div>

        <p className="text-[15px] leading-relaxed text-ink/85">{asana.description}</p>

        {asana.alignmentTips.length > 0 && (
          <section className="rounded-[24px] bg-sage-soft/60 p-4">
            <h3 className="mb-3 text-[11px] font-bold tracking-widest text-sage uppercase">{t('alignmentTips')}</h3>
            <motion.ol initial="initial" animate="animate" transition={{ staggerChildren: 0.06, delayChildren: 0.15 }} className="space-y-3">
              {asana.alignmentTips.map((tip, i) => (
                <motion.li key={i} variants={itemVariants} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-card font-display text-sm font-medium text-sage tabular-nums ring-1 ring-sage/20">
                    {i + 1}
                  </span>
                  <span className="pt-0.5 text-[14.5px] leading-snug">{tip}</span>
                </motion.li>
              ))}
            </motion.ol>
          </section>
        )}

        <p className="text-center text-xs text-muted">{t('practiseMindfully')}</p>
      </div>
    </Sheet>
  );
}
