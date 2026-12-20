import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { spring } from '../../lib/motion';
import { haptic } from '../../lib/telegram';

export const inputCls =
  'neu-in w-full rounded-2xl bg-bg px-4 py-3.5 text-[15px] outline-none placeholder:text-muted/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 flex items-baseline justify-between">
        <span className="text-[11px] font-bold tracking-widest text-muted uppercase">{label}</span>
        {hint && <span className="text-[11px] text-muted">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function Stepper({ children, onClick, label }: { children: ReactNode; onClick: () => void; label: string }) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      whileTap={{ scale: 0.88 }}
      onClick={() => {
        haptic.select();
        onClick();
      }}
      className="neu-sm flex size-11 items-center justify-center rounded-full bg-bg text-xl font-semibold"
    >
      {children}
    </motion.button>
  );
}

/** Сегментированный переключатель с перетекающей подложкой (layoutId). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  group,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  group: string;
}) {
  return (
    <div className="neu-in flex gap-1 rounded-[20px] bg-bg p-1.5">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => {
              if (!active) haptic.select();
              onChange(o.value);
            }}
            className={`relative min-w-0 flex-1 rounded-2xl px-2 py-2.5 text-[12.5px] leading-tight font-bold transition-colors ${active ? 'text-ink' : 'text-muted'}`}
          >
            {active && <motion.span layoutId={`seg-${group}`} transition={spring} className="neu-sm absolute inset-0 rounded-2xl bg-bg" />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => {
        haptic.select();
        onChange(!checked);
      }}
      className="neu-sm flex w-full items-center justify-between gap-3 rounded-2xl bg-bg px-4 py-3.5 text-start text-[15px]"
    >
      <span>{label}</span>
      <span className={`neu-in-sm relative flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${checked ? 'bg-sage-soft' : 'bg-bg'}`}>
        <motion.span layout transition={spring} className={`neu-sm size-5 rounded-full ${checked ? 'ms-auto bg-sage' : 'bg-bg'}`} />
      </span>
    </button>
  );
}
