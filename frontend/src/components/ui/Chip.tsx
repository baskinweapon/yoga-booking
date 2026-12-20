import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { spring } from '../../lib/motion';

interface ChipProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  color?: string | null;
  /** layoutId группы: подложка плавно переезжает между чипами */
  group: string;
}

export function Chip({ active, onClick, children, color, group }: ChipProps) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.95 }}
      onClick={onClick}
      className={[
        'relative flex h-10 shrink-0 items-center gap-2 rounded-full px-3.5 text-[14px] font-medium transition-colors duration-200',
        active ? 'text-bg' : 'text-ink ring-1 ring-line',
      ].join(' ')}
    >
      {active && (
        <motion.span
          layoutId={`chip-${group}`}
          transition={spring}
          className="absolute inset-0 rounded-full bg-ink"
        />
      )}
      {color && <span className="relative size-2 rounded-full" style={{ backgroundColor: color }} />}
      <span className="relative">{children}</span>
    </motion.button>
  );
}
