import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { CalendarIcon, LeafIcon, LotusIcon, SlidersIcon } from '../components/ui/Icons';
import { spring } from '../lib/motion';
import { haptic } from '../lib/telegram';
import { useT } from '../i18n/core';
import { appMsgs } from './messages';
import { useNav, type Tab } from './nav';

/** Вкладка Studio появляется для ролей teacher и admin. Нижний бар — плавающая панель над safe-area; активная вкладка — вдавленная капсула. */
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
      // Сплошной фон под панелью и вокруг неё: прокручиваемое содержимое не просвечивает снизу и по бокам
      className="fixed inset-x-0 bottom-0 z-30 bg-bg px-3 pt-2 pb-[max(env(safe-area-inset-bottom),10px)]"
    >
      {/* мягкий край над фоном — без резкой линии, но и без содержимого под панелью */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-3 h-3 bg-gradient-to-t from-bg to-transparent" />
      {/* Soft UI: плавающая выпуклая панель, активная вкладка — вдавленная капсула */}
      <div className="mx-auto flex max-w-md gap-0.5 rounded-[26px] bg-bg p-1.5 shadow-float">
        {items.map((it) => {
          const active = tab === it.id;
          return (
            <motion.button
              key={it.id}
              type="button"
              data-tour={`tab-${it.id}`}
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                if (!active) haptic.select();
                setTab(it.id);
              }}
              aria-current={active ? 'page' : undefined}
              className={`relative flex h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10px] leading-tight tracking-[-0.01em] transition-colors duration-200 ${active ? 'font-bold text-sage' : 'font-medium text-muted'}`}
            >
              {active && <motion.span layoutId="tab-pill" transition={spring} className="neu-in absolute inset-0 rounded-[20px] bg-bg" />}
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
                  <span className="relative max-w-full truncate px-1 min-[400px]:hidden">{it.short}</span>
                  <span className="relative hidden max-w-full truncate px-1 min-[400px]:block">{it.label}</span>
                </>
              ) : (
                <span className="relative max-w-full truncate px-1">{it.label}</span>
              )}
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
}
