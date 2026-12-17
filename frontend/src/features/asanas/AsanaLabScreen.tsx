import type { AsanaDto, AsanaLevel } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useDeferredValue, useMemo, useState } from 'react';
import { useAsanas } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { LevelBadge } from '../../components/Avatar';
import { EmptyState } from '../../components/EmptyState';
import { Chip } from '../../components/ui/Chip';
import { CloseIcon, SearchIcon } from '../../components/ui/Icons';
import { gridVariants, itemVariants } from '../../lib/motion';
import { useT } from '../../i18n/core';
import { haptic } from '../../lib/telegram';
import { AsanaImage } from './AsanaImage';
import { asanaMsgs } from './messages';

const LEVELS: { value: AsanaLevel; label: keyof typeof asanaMsgs.en }[] = [
  { value: 'beginner', label: 'levelBeginner' },
  { value: 'intermediate', label: 'levelIntermediate' },
  { value: 'advanced', label: 'levelAdvanced' },
];

/** Поиск без учёта регистра и диакритики: «vrksasana» найдёт «Vṛkṣāsana». */
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export function AsanaLabScreen() {
  const q = useAsanas();
  const { open } = useNav();
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<AsanaLevel | null>(null);
  const deferred = useDeferredValue(query);
  const t = useT(asanaMsgs);

  const list = useMemo(() => {
    const needle = normalize(deferred.trim());
    return (q.data ?? []).filter(
      (a) =>
        (level === null || a.level === level) &&
        (!needle || normalize(`${a.nameEn} ${a.nameSanskrit}`).includes(needle)),
    );
  }, [q.data, deferred, level]);

  return (
    <div className="space-y-4">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 start-4 -translate-y-1/2 text-muted" width={18} height={18} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          enterKeyHint="search"
          className="w-full rounded-[20px] bg-card py-3.5 ps-11 pe-11 text-[15px] shadow-soft ring-1 ring-line/70 outline-none placeholder:text-muted/70 focus:ring-2 focus:ring-sage"
        />
        <AnimatePresence>
          {query && (
            <motion.button
              type="button"
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.5, opacity: 0 }}
              onClick={() => setQuery('')}
              aria-label={t('clearSearch')}
              className="absolute top-1/2 end-3 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-sand text-muted"
            >
              <CloseIcon width={14} height={14} />
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 py-0.5">
        <Chip group="asana-level" active={level === null} onClick={() => { haptic.select(); setLevel(null); }}>
          {t('allPoses')}
        </Chip>
        {LEVELS.map((l) => (
          <Chip key={l.value} group="asana-level" active={level === l.value} onClick={() => { haptic.select(); setLevel(level === l.value ? null : l.value); }}>
            {t(l.label)}
          </Chip>
        ))}
      </div>

      {q.isPending ? (
        <div className="grid grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="aspect-[4/5] animate-pulse rounded-[24px] bg-sand" />
          ))}
        </div>
      ) : q.isError ? (
        <EmptyState title={t('loadError')} text={q.error.message} />
      ) : list.length === 0 ? (
        <EmptyState
          title={q.data.length === 0 ? t('growingTitle') : t('notFoundTitle')}
          text={q.data.length === 0 ? t('growingText') : t('notFoundText')}
        />
      ) : (
        <motion.div
          key={`${level}-${deferred}`}
          variants={gridVariants}
          initial="initial"
          animate="animate"
          className="grid grid-cols-2 gap-3"
        >
          {list.map((a) => (
            <AsanaCard
              key={a.id}
              asana={a}
              onOpen={() => {
                haptic.tap();
                open({ kind: 'asana', asana: a });
              }}
            />
          ))}
        </motion.div>
      )}
    </div>
  );
}

function AsanaCard({ asana, onOpen }: { asana: AsanaDto; onOpen: () => void }) {
  return (
    <motion.button
      type="button"
      variants={itemVariants}
      whileTap={{ scale: 0.97 }}
      onClick={onOpen}
      className="group relative overflow-hidden rounded-[24px] bg-card text-start shadow-soft ring-1 ring-line/60"
    >
      <AsanaImage asana={asana} className="aspect-[4/5] w-full" />
      {asana.level && (
        <span className="glass absolute top-2.5 start-2.5 rounded-full px-2.5 py-1 text-ink">
          <LevelBadge level={asana.level} className="text-[10.5px]" />
        </span>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#1e2420]/90 via-[#1e2420]/55 to-transparent p-3 pt-14 text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.35)]">
        <h3 className="line-clamp-2 text-[14.5px] leading-tight font-bold">{asana.nameEn}</h3>
        <p className="mt-0.5 truncate font-display text-[13px] italic opacity-85">{asana.nameSanskrit}</p>
      </div>
    </motion.button>
  );
}
