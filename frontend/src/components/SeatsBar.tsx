import { motion } from 'motion/react';
import { softSpring } from '../lib/motion';

export function SeatsBar({ booked, capacity, color, thick = false }: { booked: number; capacity: number; color: string; thick?: boolean }) {
  const ratio = capacity > 0 ? Math.min(1, booked / capacity) : 1;
  return (
    <div className={`neu-in-sm overflow-hidden rounded-full bg-bg ${thick ? 'h-2.5' : 'h-1.5'}`}>
      <motion.div
        className="h-full rounded-full"
        style={{ backgroundColor: color }}
        initial={false}
        animate={{ width: `${Math.max(ratio * 100, ratio > 0 ? 6 : 0)}%` }}
        transition={softSpring}
      />
    </div>
  );
}
