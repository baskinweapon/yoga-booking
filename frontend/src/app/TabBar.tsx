import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { CalendarIcon, LeafIcon, LotusIcon, SlidersIcon } from '../components/ui/Icons';
import { spring } from '../lib/motion';
import { haptic } from '../lib/telegram';
import { useNav, type Tab } from './nav';

/** Вкладка Studio появляется для ролей teacher и admin. Плавающий таб-бар со стеклом (backdrop-blur) и перетекающей подложкой активной вкладки. */
export function TabBar({ isStaff, bookedCount }: { isStaff: boolean; bookedCount: number }) {
  const { tab, setTab } = useNav();
  const items: { id: Tab; label: string; icon: ReactNode; badge?: number }[] = [
    { id: 'schedule', label: 'Schedule', icon: <CalendarIcon /> },
    { id: 'asanas', label: 'Asana Lab', icon: <LeafIcon /> },
    { id: 'practice', label: 'My Practice', icon: <LotusIcon />, badge: bookedCount },
    ...(isStaff ? [{ id: 'studio' as const, label: 'Studio', icon: <SlidersIcon /> }] : []),
  ];

  return (
    <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(env(safe-area-inset-bottom),14px)]">
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ ...spring, delay: 0.15 }}
        className="glass pointer-events-auto mx-auto flex max-w-md gap-1 rounded-[24px] p-1.5 shadow-float"
      >
        {items.map((it) => {
          const active = tab === it.id;
          return (
            <motion.button
              key={it.id}
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                if (!active) haptic.select();
                setTab(it.id);
              }}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[18px] py-2 text-[10.5px] font-bold transition-colors duration-300 ${active ? 'text-bg' : 'text-muted'}`}
            >
              {active && <motion.span layoutId="tab-pill" transition={spring} className="absolute inset-0 rounded-[18px] bg-ink" />}
              <span className="relative">
                {it.icon}
                {!!it.badge && (
                  <motion.span
                    key={it.badge}
                    initial={{ scale: 0.4 }}
                    animate={{ scale: 1 }}
                    transition={spring}
                    className="absolute -top-1.5 -right-3 flex h-4 min-w-4 items-center justify-center rounded-full bg-clay px-1 text-[10px] text-white"
                  >
                    {it.badge}
                  </motion.span>
                )}
              </span>
              <span className="relative whitespace-nowrap">{it.label}</span>
            </motion.button>
          );
        })}
      </motion.div>
    </nav>
  );
}
