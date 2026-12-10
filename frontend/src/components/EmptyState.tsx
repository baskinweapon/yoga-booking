import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { LeafIcon } from './ui/Icons';

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="flex flex-col items-center px-6 py-14 text-center"
    >
      <motion.div
        animate={{ rotate: [0, -6, 0, 6, 0], y: [0, -3, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
        className="mb-5 flex size-16 items-center justify-center rounded-full bg-sage-soft text-sage"
      >
        <LeafIcon width={28} height={28} />
      </motion.div>
      <h3 className="font-display text-xl font-medium">{title}</h3>
      {text && <p className="mt-1.5 max-w-[260px] text-sm text-muted">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </motion.div>
  );
}

export function CardSkeleton() {
  return (
    <div className="flex gap-4 rounded-3xl bg-card p-4 ring-1 ring-line/60">
      <div className="w-14 space-y-2">
        <div className="h-5 w-12 animate-pulse rounded-md bg-line" />
        <div className="h-3 w-10 animate-pulse rounded-md bg-line/70" />
      </div>
      <div className="flex-1 space-y-2.5">
        <div className="h-4 w-2/3 animate-pulse rounded-md bg-line" />
        <div className="h-3 w-1/3 animate-pulse rounded-md bg-line/70" />
        <div className="h-1 w-full animate-pulse rounded-full bg-line/70" />
      </div>
    </div>
  );
}
