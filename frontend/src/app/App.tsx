import type { MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { ApiError } from '../api/client';
import { useMe, useMyBookings } from '../api/hooks';
import { LotusIcon } from '../components/ui/Icons';
import { AdminScreen } from '../features/admin/AdminScreen';
import { AttendeesSheet } from '../features/admin/AttendeesSheet';
import { ClassFormSheet } from '../features/admin/ClassFormSheet';
import { ClassSheet } from '../features/class-details/ClassSheet';
import { MyBookingsScreen } from '../features/my-bookings/MyBookingsScreen';
import { ScheduleScreen } from '../features/schedule/ScheduleScreen';
import { useBackButton } from '../hooks/telegram-buttons';
import { screenVariants } from '../lib/motion';
import { useNav, type Sheet } from './nav';
import { TabBar } from './TabBar';

const STUDIO = import.meta.env.VITE_STUDIO_NAME ?? 'The Holy Yoga';

export function App() {
  const me = useMe();

  if (me.isPending) return <Splash />;
  if (me.isError) {
    const unauthorized = me.error instanceof ApiError && me.error.status === 401;
    return (
      <Splash>
        <p className="mt-6 max-w-[260px] text-center text-sm text-muted">
          {unauthorized ? 'Please open the app from our Telegram bot.' : me.error.message}
        </p>
      </Splash>
    );
  }
  return <Shell me={me.data} />;
}

function Shell({ me }: { me: MeDto }) {
  const { tab, sheets, back } = useNav();
  const my = useMyBookings();
  const activeBookings = my.data?.filter((b) => b.class.status === 'scheduled').length ?? 0;

  useBackButton(sheets.length > 0 ? back : null);

  return (
    <div className="relative mx-auto min-h-dvh max-w-md px-5 pt-[max(env(safe-area-inset-top),20px)] pb-32">
      {/* мягкое органическое свечение в шапке */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-24 -z-10 h-72 overflow-hidden">
        <div className="absolute -left-16 top-6 size-64 rounded-full bg-sage/20 blur-3xl" />
        <div className="absolute -right-10 top-0 size-56 rounded-full bg-clay/15 blur-3xl" />
      </div>

      <Header me={me} />

      <AnimatePresence mode="wait">
        <motion.main key={tab} variants={screenVariants} initial="initial" animate="animate" exit="exit">
          {tab === 'schedule' && <ScheduleScreen me={me} />}
          {tab === 'my' && <MyBookingsScreen me={me} />}
          {tab === 'admin' && me.isAdmin && <AdminScreen me={me} />}
        </motion.main>
      </AnimatePresence>

      <TabBar isAdmin={me.isAdmin} bookedCount={activeBookings} />

      <AnimatePresence>
        {sheets.map((s, i) => (
          <SheetView key={sheetKey(s, i)} sheet={s} me={me} depth={i} isTop={i === sheets.length - 1} />
        ))}
      </AnimatePresence>
    </div>
  );
}

const sheetKey = (s: Sheet, i: number) =>
  `${i}-${s.kind}-${s.kind === 'form' ? (s.classId ?? 'new') : s.id}`;

function SheetView({ sheet, me, depth, isTop }: { sheet: Sheet; me: MeDto; depth: number; isTop: boolean }) {
  switch (sheet.kind) {
    case 'class':
      return <ClassSheet id={sheet.id} initial={sheet.initial} me={me} depth={depth} isTop={isTop} />;
    case 'form':
      return <ClassFormSheet me={me} classId={sheet.classId} initial={sheet.initial} day={sheet.day} depth={depth} isTop={isTop} />;
    case 'attendees':
      return <AttendeesSheet id={sheet.id} title={sheet.title} tz={me.config.studioTz} depth={depth} />;
  }
}

function greeting(tz: string): string {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

const TITLES = { schedule: null, my: 'My Classes', admin: 'Studio' } as const;

function Header({ me }: { me: MeDto }) {
  const { tab } = useNav();
  const title = TITLES[tab];
  return (
    <header className="mb-6">
      <div className="flex items-center gap-2 text-sage">
        <LotusIcon width={18} height={18} />
        <span className="text-[12px] font-bold tracking-[0.22em] uppercase">{STUDIO}</span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.h1
          key={title ?? 'greet'}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.25 }}
          className="mt-2 font-display text-[32px] leading-[1.1] font-medium"
        >
          {title ?? (
            <>
              {greeting(me.config.studioTz)},<br />
              <span className="text-sage italic">{me.firstName}</span>
            </>
          )}
        </motion.h1>
      </AnimatePresence>
    </header>
  );
}

function Splash({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center">
      <motion.div
        animate={{ scale: [1, 1.08, 1], opacity: [0.7, 1, 0.7] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        className="flex size-20 items-center justify-center rounded-full bg-sage-soft text-sage"
      >
        <LotusIcon width={36} height={36} />
      </motion.div>
      <span className="mt-4 text-[12px] font-bold tracking-[0.22em] text-sage uppercase">{STUDIO}</span>
      {children}
    </div>
  );
}
