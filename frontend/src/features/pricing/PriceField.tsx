import { AnimatePresence, motion } from 'motion/react';
import { Field, inputCls, Segmented } from '../../components/ui/Form';
import { useT } from '../../i18n/core';
import { haptic } from '../../lib/telegram';
import { priceMsgs } from './messages';

const QUICK = [40, 50, 60, 80];
const LAST_PRICE_KEY = 'yoga.lastClassPrice';

export type PriceMode = 'paid' | 'free';

/** Последняя цена, которую ставил учитель (для новой формы). */
export function lastClassPrice(): string {
  try {
    return localStorage.getItem(LAST_PRICE_KEY) ?? '';
  } catch {
    return '';
  }
}
export function rememberClassPrice(price: number | null) {
  try {
    if (price) localStorage.setItem(LAST_PRICE_KEY, String(price));
  } catch {
    // приватный режим — не страшно
  }
}

/** '60' → 60; пусто, 0 или мусор → null */
export const parsePrice = (s: string): number | null => {
  const n = Number(s.trim());
  return Number.isInteger(n) && n > 0 && n <= 5000 ? n : null;
};

/** Цена занятия: «Платное» (сумма в ₪ + быстрые варианты) или «Бесплатно». */
export function PriceField({
  mode,
  onMode,
  amount,
  onAmount,
  showError,
}: {
  mode: PriceMode;
  onMode: (m: PriceMode) => void;
  amount: string;
  onAmount: (s: string) => void;
  showError: boolean;
}) {
  const t = useT(priceMsgs);
  return (
    <Field label={t('price')}>
      <Segmented
        group="class-price"
        options={[
          { value: 'paid', label: t('paid') },
          { value: 'free', label: `🎁 ${t('free')}` },
        ]}
        value={mode}
        onChange={onMode}
      />
      <AnimatePresence initial={false} mode="wait">
        {mode === 'paid' ? (
          <motion.div
            key="paid"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-2 pt-2.5">
              <div className="relative w-[88px] shrink-0" dir="ltr">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[15px] font-bold text-muted">₪</span>
                <input
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={amount}
                  onChange={(e) => onAmount(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="60"
                  className={`${inputCls} pl-7 text-[16px] font-bold tabular-nums`}
                  aria-label={t('price')}
                />
              </div>
              <div className="flex min-w-0 flex-1 justify-end gap-1.5">
                {QUICK.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      haptic.select();
                      onAmount(String(n));
                    }}
                    className={`shrink-0 rounded-full px-2 py-1.5 text-xs font-bold tabular-nums ring-1 transition-colors ${
                      amount === String(n) ? 'bg-sage text-on-sage ring-sage' : 'bg-card text-ink/70 ring-transparent neu-sm'
                    }`}
                  >
                    ₪{n}
                  </button>
                ))}
              </div>
            </div>
            {showError && <p className="mt-1.5 text-xs font-semibold text-clay">{t('enterPrice')}</p>}
          </motion.div>
        ) : (
          <motion.p
            key="free"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="free-shine mt-2.5 rounded-2xl px-3.5 py-2.5 text-[12.5px] font-semibold text-sage"
          >
            {t('freeHint')}
          </motion.p>
        )}
      </AnimatePresence>
    </Field>
  );
}
