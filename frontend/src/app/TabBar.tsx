import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { CalendarIcon, LeafIcon, LotusIcon, SlidersIcon } from '../components/ui/Icons';
import { spring } from '../lib/motion';
import { haptic } from '../lib/telegram';
import { useT } from '../i18n/core';
import { appMsgs } from './messages';
import { useNav, type Tab } from './nav';

/** Вкладка Studio появляется для ролей teacher и admin. Нижний бар закреплён у края экрана с отступом под safe-area; активная вкладка — тонкая линия сверху. */
/** Фигурка в позе дерева */
function YogiIcon() {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="4.2" r="2" />
      <path d="M12 7.5v7.5M12 15l-.2 6.5M12 15.2l3.6 1.1-3.4 2.2M8.6 2.8 12 8.4l3.4-5.6" />
    </svg>
  );
}

export function TabBar({ isStaff, bookedCount }: { isStaff: boolean; bookedCount: number }) {
  const { tab, setTab } = useNav();
  const t = useT(appMsgs);
  const items: { id: Tab; label: string; short?: string; icon: ReactNode; badge?: number }[] = [
    { id: 'schedule', label: t('tabSchedule'), short: t('tabScheduleShort'), icon: <CalendarIcon /> },
    { id: 'asanas', label: t('tabAsanas'), icon: <LeafIcon /> },
    { id: 'practice', label: t('tabPractice'), icon: <LotusIcon />, badge: bookedCount },
    { id: 'yogi', label: t('tabYogi'), icon: <YogiIcon /> },
    ...(isStaff ? [{ id: 'studio' as const, label: t('tabStudio'), icon: <SlidersIcon /> }] : []),
  ];

  return (
    <nav
      aria-label={t('mainNav')}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-bg/95 pb-[max(env(safe-area-inset-bottom),12px)] backdrop-blur-xl"
    >
      <div className="mx-auto flex max-w-md px-2">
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
              className={`relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] transition-colors duration-200 ${active ? 'font-semibold text-ink' : 'font-medium text-muted'}`}
            >
              {/* активный таб — тонкая линия сверху, без массивной подложки */}
              {active && <motion.span layoutId="tab-line" transition={spring} className="absolute top-0 h-0.5 w-5 rounded-full bg-sage" />}
              <span className="relative">
                {it.icon}
                {!!it.badge && (
                  <motion.span
                    key={it.badge}
                    initial={{ scale: 0.4 }}
                    animate={{ scale: 1 }}
                    transition={spring}
                    className="absolute -top-1.5 -end-3 flex h-4 min-w-4 items-center justify-center rounded-full bg-clay px-1 text-[10px] font-semibold text-on-sage"
                  >
                    {it.badge}
                  </motion.span>
                )}
              </span>
              {it.short && it.short !== it.label ? (
                <>
                  <span className="relative max-w-full truncate px-0.5 min-[360px]:hidden">{it.short}</span>
                  <span className="relative hidden max-w-full truncate px-0.5 min-[360px]:block">{it.label}</span>
                </>
              ) : (
                <span className="relative max-w-full truncate px-0.5">{it.label}</span>
              )}
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
}
