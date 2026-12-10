import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { CalendarIcon, LotusIcon, SlidersIcon } from '../components/ui/Icons';
import { spring } from '../lib/motion';
import { haptic } from '../lib/telegram';
import { useNav, type Tab } from './nav';

export function TabBar({ isAdmin, bookedCount }: { isAdmin: boolean; bookedCount: number }) {
  const { tab, setTab } = useNav();
  const items: { id: Tab; label: string; icon: ReactNode; badge?: number }[] = [
    { id: 'schedule', label: 'Расписание', icon: <CalendarIcon /> },
    { id: 'my', label: 'Мои записи', icon: <LotusIcon />, badge: bookedCount },
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Студия', icon: <SlidersIcon /> }] : []),
  ];

  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
      <div className="mx-auto flex max-w-md gap-1 rounded-[26px] bg-elev/85 p-1.5 shadow-soft ring-1 ring-line/70 backdrop-blur-xl">
        {items.map((it) => {
          const active = tab === it.id;
          return (
            <motion.button
              key={it.id}
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => {
                if (!active) haptic.select();
                setTab(it.id);
              }}
              className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] py-2 text-[11px] font-bold transition-colors ${active ? 'text-white' : 'text-muted'}`}
            >
              {active && <motion.span layoutId="tab-pill" transition={spring} className="absolute inset-0 rounded-[20px] bg-sage" />}
              <span className="relative">
                {it.icon}
                {!!it.badge && (
                  <motion.span
                    key={it.badge}
                    initial={{ scale: 0.5 }}
                    animate={{ scale: 1 }}
                    transition={spring}
                    className={`absolute -top-1.5 -right-3 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] ${active ? 'bg-white text-sage' : 'bg-clay text-white'}`}
                  >
                    {it.badge}
                  </motion.span>
                )}
              </span>
              <span className="relative">{it.label}</span>
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
}
