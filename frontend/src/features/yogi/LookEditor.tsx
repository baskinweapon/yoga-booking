/**
 * Редактор внешности йога: под сценой, изменения сразу видны на йоге (onChange), «Сохранить» — в профиль.
 * Закрытые по уровню варианты видны с замочком и уровнем — это и есть награды.
 */
import type { YogiLook } from '@yoga/shared';
import { motion } from 'motion/react';
import { useRef, useState } from 'react';
import { useSaveYogiLook } from '../../api/hooks';
import { useToast } from '../../components/ui/Toast';
import { useT } from '../../i18n/core';
import { haptic } from '../../lib/telegram';
import { CATALOG, type LookOption, type LookSlot } from './look';
import { yogiMsgs } from './messages';

type YogiKey = keyof typeof yogiMsgs.en;

export type LookTab = 'look' | 'face' | 'clothes' | 'mat';

const TABS: { id: LookTab; slots: LookSlot[] }[] = [
  { id: 'look', slots: ['body', 'skin', 'hair', 'hairColor', 'accessory', 'jewelry'] },
  { id: 'face', slots: ['eyes', 'eyeColor', 'brows', 'mouth', 'facial'] },
  { id: 'clothes', slots: ['top', 'topColor', 'bottom', 'bottomColor'] },
  { id: 'mat', slots: ['mat', 'decor'] },
];

const isColor = (slot: LookSlot) => CATALOG[slot].every((o) => o.color);

export function LookEditor({
  initial,
  level,
  onChange,
  onClose,
  onTab,
}: {
  initial: YogiLook;
  level: number;
  onChange: (look: YogiLook) => void;
  onClose: (saved: boolean) => void;
  /** Камера под вкладку: лицо / весь рост / коврик */
  onTab?: (tab: LookTab) => void;
}) {
  const t = useT(yogiMsgs);
  const toast = useToast();
  const save = useSaveYogiLook();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('look');
  const [look, setLook] = useState(initial);
  const latest = useRef(initial); // быстрые нажатия подряд не теряют предыдущий выбор

  const choose = (slot: LookSlot, o: LookOption) => {
    if (o.level > level) {
      haptic.error();
      toast(t('lockedHint', { n: o.level }));
      return;
    }
    haptic.select();
    const next = { ...latest.current, [slot]: o.id };
    latest.current = next;
    setLook(next);
    onChange(next);
  };

  return (
    <section className="rounded-[24px] bg-card p-4 shadow-soft">
      <div className="flex gap-1 rounded-full bg-bg p-1 neu-in">
        {TABS.map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => {
              setTab(tb.id);
              onTab?.(tb.id);
            }}
            className={`relative flex-1 rounded-full py-1.5 text-[13px] font-bold transition-colors ${tab === tb.id ? 'text-sage' : 'text-muted'}`}
          >
            {tab === tb.id && <motion.span layoutId="look-tab" className="neu-in-sm absolute inset-0 rounded-full bg-bg" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            <span className="relative">{t(`tab_${tb.id}` as YogiKey)}</span>
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-4">
        {TABS.find((tb) => tb.id === tab)!.slots.map((slot) => (
          <div key={slot}>
            <p className="mb-2 text-xs font-bold tracking-wide text-muted uppercase">{t(`slot_${slot}` as YogiKey)}</p>
            <div className="flex flex-wrap gap-2">
              {CATALOG[slot].map((o) => {
                const on = look[slot] === o.id;
                const locked = o.level > level;
                return isColor(slot) ? (
                  <button
                    key={o.id}
                    type="button"
                    aria-label={o.id}
                    aria-pressed={on}
                    onClick={() => choose(slot, o)}
                    className={`relative size-10 rounded-full ring-offset-2 ring-offset-card transition ${on ? 'ring-2 ring-ink' : 'ring-1 ring-line'}`}
                    style={{ backgroundColor: o.color }}
                  >
                    {locked && <Lock level={o.level} />}
                  </button>
                ) : (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => choose(slot, o)}
                    className={`relative rounded-full px-3.5 py-2 text-[13px] font-bold ring-1 transition-colors ${
                      on ? 'bg-sage text-on-sage ring-sage' : locked ? 'bg-bg text-muted ring-transparent neu-in-sm' : 'bg-card text-ink/80 ring-transparent neu-sm'
                    }`}
                  >
                    {t(`opt_${slot}_${o.id}` as YogiKey)}
                    {locked && <span className="ms-1.5 text-[10.5px] font-extrabold opacity-80">🔒 {t('lockedAt', { n: o.level })}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-5 flex gap-2">
        <button
          type="button"
          onClick={() => {
            onChange(initial);
            onClose(false);
          }}
          className="flex-1 rounded-full bg-bg py-3 text-sm font-bold text-ink neu-sm"
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          disabled={save.isPending}
          onClick={() =>
            save.mutate(look, {
              onSuccess: () => {
                haptic.success();
                toast(t('saved'), 'success');
                onClose(true);
              },
              onError: () => {
                haptic.error();
                toast(t('saveError'), 'error');
              },
            })
          }
          className="neu-sm flex-[1.4] rounded-full bg-sage py-3 text-sm font-bold text-on-sage disabled:opacity-60"
        >
          {t('save')}
        </button>
      </div>
    </section>
  );
}

function Lock({ level }: { level: number }) {
  return (
    <span className="absolute -end-1.5 -bottom-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-card px-1 text-[10px] font-extrabold text-muted shadow-soft">
      🔒{level}
    </span>
  );
}
