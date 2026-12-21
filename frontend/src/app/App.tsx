import type { ClassDto, MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { useMe, useMyBookings, useSetLanguage } from '../api/hooks';
import { LANG_NATIVE, LANG_SHORT, LANGS, translate, useI18n, useT, type Lang } from '../i18n/core';
import { appMsgs } from './messages';
import { LotusIcon } from '../components/ui/Icons';
import { AsanaFormSheet } from '../features/studio/AsanaFormSheet';
import { AttendeesSheet } from '../features/studio/AttendeesSheet';
import { ClassFormSheet } from '../features/studio/ClassFormSheet';
import { AsanaLabScreen } from '../features/asanas/AsanaLabScreen';
import { AsanaSheet } from '../features/asanas/AsanaSheet';
import { MyPracticeScreen } from '../features/practice/MyPracticeScreen';
import { ScheduleScreen } from '../features/schedule/ScheduleScreen';
import { StudioScreen } from '../features/studio/StudioScreen';
import { TeacherSheet } from '../features/teachers/TeacherSheet';
import { TeacherEditSheet } from '../features/teachers/TeacherEditSheet';
import { EventSheet } from '../features/events/EventSheet';
import { useBackButton } from '../hooks/telegram-buttons';
import { screenVariants } from '../lib/motion';
import { haptic, isTelegram, startClassId } from '../lib/telegram';
import { api } from '../api/client';
import { useNav, type Sheet, type Tab } from './nav';
import { TabBar } from './TabBar';
import { startTour, Tour } from './Tour';

/** three.js — отдельный чанк, грузится только при открытии вкладки */
const YogiScreen = lazy(() => import('../features/yogi/YogiScreen'));

const STUDIO = import.meta.env.VITE_STUDIO_NAME ?? 'The Holy Yoga';
const BOT_USERNAME = (import.meta.env.VITE_BOT_USERNAME as string | undefined) ?? 'TheHolyYogaBot';

export function App() {
  const me = useMe();
  const t = useT(appMsgs);
  const { lang, setLang } = useI18n();
  // Сервер помнит выбранный язык — после входа берём его
  const serverLang = me.data?.lang;
  useEffect(() => {
    if (serverLang && serverLang !== lang) setLang(serverLang);
    // только когда пришёл ответ /me
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverLang]);

  if (me.isPending) return <Splash />;
  if (me.isError) {
    const unauthorized = me.error instanceof ApiError && me.error.status === 401;
    return (
      <Splash>
        <p className="mt-6 max-w-[260px] text-center text-sm text-muted">
          {!unauthorized
            ? me.error.message
            : isTelegram
              ? me.error.message // Telegram открыл приложение, но сервер не принял подпись — показываем причину
              : t('onlyInTelegram')}
        </p>
        {unauthorized && !isTelegram && BOT_USERNAME && (
          <a
            href={`https://t.me/${BOT_USERNAME}`}
            className="mt-5 neu-sm rounded-full bg-sage px-5 py-2.5 text-sm font-semibold text-on-sage"
          >
            {t('openBot', { bot: BOT_USERNAME })}
          </a>
        )}
      </Splash>
    );
  }
  return <Shell me={me.data} />;
}

function Shell({ me }: { me: MeDto }) {
  const { tab, sheets, back, open } = useNav();
  useDeepLinkClass(open);
  const my = useMyBookings();
  const activeBookings = (my.data ?? me.bookings).filter((b) => b.class.status === 'scheduled').length;

  useBackButton(sheets.length > 0 ? back : null);

  return (
    // снизу — высота бара (56) + safe-area + воздух, чтобы последняя карточка не уходила под бар
    <div className="relative mx-auto min-h-dvh max-w-md px-4 pt-[max(env(safe-area-inset-top),16px)] pb-[calc(96px+env(safe-area-inset-bottom))]">

      <Header me={me} />

      <AnimatePresence mode="wait">
        <motion.main key={tab} variants={screenVariants} initial="initial" animate="animate" exit="exit">
          {tab === 'schedule' && <ScheduleScreen me={me} />}
          {tab === 'asanas' && <AsanaLabScreen />}
          {tab === 'practice' && <MyPracticeScreen me={me} />}
          {tab === 'yogi' && (
            <Suspense fallback={<div className="yogi-sky h-[min(50vh,420px)] animate-pulse rounded-[24px]" />}>
              <YogiScreen me={me} />
            </Suspense>
          )}
          {tab === 'studio' && (me.isStaff || me.canManageTeam) && <StudioScreen me={me} />}
        </motion.main>
      </AnimatePresence>

      <TabBar isStaff={me.isStaff || me.canManageTeam} bookedCount={activeBookings} />

      <Tour me={me} />

      <AnimatePresence>
        {sheets.map((s, i) => (
          <SheetView key={sheetKey(s, i)} sheet={s} me={me} depth={i} isTop={i === sheets.length - 1} />
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Ссылка t.me/<bot>/<app>?startapp=class_<id> (поделились мероприятием, анонс в группе) — сразу открываем занятие. */
function useDeepLinkClass(open: (s: Sheet) => void) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const id = startClassId();
    if (!id) return;
    api<ClassDto>('GET', `/classes/${id}`)
      .then((cls) => open({ kind: 'event', cls }))
      .catch(() => undefined); // удалено / нет доступа — просто расписание
  }, [open]);
}

function sheetKey(s: Sheet, i: number): string {
  switch (s.kind) {
    case 'asana':
      return `${i}-asana-${s.asana.id}`;
    case 'class-form':
      return `${i}-form-${s.classId ?? (s.initial ? `copy-${s.initial.id}` : 'new')}`;
    case 'attendees':
      return `${i}-att-${s.cls.id}`;
    case 'asana-form':
      return `${i}-asana-form`;
    case 'teacher':
      return `${i}-teacher-${s.teacherId}`;
    case 'teacher-edit':
      return `${i}-teacher-edit-${s.teacherId}`;
    case 'event':
      return `${i}-event-${s.cls.id}`;
  }
}

function SheetView({ sheet, me, depth, isTop }: { sheet: Sheet; me: MeDto; depth: number; isTop: boolean }) {
  switch (sheet.kind) {
    case 'asana':
      return <AsanaSheet asana={sheet.asana} depth={depth} />;
    case 'class-form':
      return <ClassFormSheet me={me} classId={sheet.classId} initial={sheet.initial} day={sheet.day} preset={sheet.preset} depth={depth} isTop={isTop} />;
    case 'attendees':
      return <AttendeesSheet cls={sheet.cls} me={me} depth={depth} />;
    case 'asana-form':
      return <AsanaFormSheet depth={depth} isTop={isTop} />;
    case 'teacher':
      return <TeacherSheet teacherId={sheet.teacherId} me={me} depth={depth} />;
    case 'teacher-edit':
      return <TeacherEditSheet teacherId={sheet.teacherId} me={me} depth={depth} isTop={isTop} />;
    case 'event':
      return <EventSheet initial={sheet.cls} me={me} depth={depth} isTop={isTop} />;
  }
}

function greeting(tz: string): string {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  if (h < 5) return translate(appMsgs, 'goodNight');
  if (h < 12) return translate(appMsgs, 'goodMorning');
  if (h < 18) return translate(appMsgs, 'goodAfternoon');
  return translate(appMsgs, 'goodEvening');
}

const TITLES: Record<Tab, { title: keyof typeof appMsgs.en; sub: keyof typeof appMsgs.en } | null> = {
  schedule: null,
  asanas: { title: 'asanasTitle', sub: 'asanasSub' },
  practice: { title: 'practiceTitle', sub: 'practiceSub' },
  yogi: { title: 'yogiTitle', sub: 'yogiSub' },
  studio: { title: 'studioTitle', sub: 'studioSub' },
};

function Header({ me }: { me: MeDto }) {
  const { tab } = useNav();
  const tr = useT(appMsgs);
  const titles = TITLES[tab];
  const t = titles && { title: tr(titles.title), sub: tr(titles.sub) };
  return (
    <header className="mb-5 px-1">
      <div className="flex items-center gap-2 text-muted">
        <LotusIcon width={16} height={16} className="text-gold" />
        <span className="text-[11px] font-semibold tracking-[0.18em] text-ink/85 uppercase">{STUDIO}</span>
        <TourButton />
        <LanguageMenu />
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.25 }}
        >
          <h1 className="mt-1 font-display text-[34px] leading-[1.1] font-normal tracking-[-0.01em]">
            {t ? (
              t.title
            ) : (
              <>
                {greeting(me.config.studioTz)},{" "}
                {/* имя может быть на иврите — изолируем направление, чтобы не ломать строку */}
                <bdi dir="auto" className="text-gold">{me.firstName}</bdi>
              </>
            )}
          </h1>
          {t && <p className="mt-1.5 text-sm text-muted">{t.sub}</p>}
        </motion.div>
      </AnimatePresence>
    </header>
  );
}

/** «?» в шапке — повторить тур по приложению */
function TourButton() {
  const t = useT(appMsgs);
  return (
    <button
      type="button"
      aria-label={t('appTour')}
      onClick={() => {
        haptic.tap();
        startTour();
      }}
      className="neu-sm ms-auto flex size-11 items-center justify-center rounded-full bg-bg text-[15px] font-semibold text-ink"
    >
      ?
    </button>
  );
}

/** Переключатель языка в шапке: EN / HE / RU. Выбор сохраняется на сервере. */
function LanguageMenu() {
  const { lang, setLang } = useI18n();
  const t = useT(appMsgs);
  const save = useSetLanguage();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const choose = (l: Lang) => {
    setOpen(false);
    if (l === lang) return;
    haptic.select();
    setLang(l);
    save.mutate(l);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={t('chooseLanguage')}
        aria-expanded={open}
        onClick={() => {
          haptic.tap();
          setOpen((v) => !v);
        }}
        className="flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink bg-bg neu-sm"
      >
        <GlobeIcon />
        {LANG_SHORT[lang]}
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            role="menu"
            initial={{ opacity: 0, y: -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className="absolute end-0 top-full z-40 mt-2 w-40 origin-top-right rtl:origin-top-left overflow-hidden rounded-2xl bg-card p-1 shadow-float"
          >
            {LANGS.map((l) => (
              <li key={l}>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={l === lang}
                  onClick={() => choose(l)}
                  dir={l === 'he' ? 'rtl' : 'ltr'}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold ${l === lang ? 'bg-sage-soft text-sage-ink' : 'text-ink'}`}
                >
                  {LANG_NATIVE[l]}
                  {l === lang && <span aria-hidden>✓</span>}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function GlobeIcon() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}

function Splash({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center">
      <motion.div
        animate={{ scale: [1, 1.08, 1], opacity: [0.7, 1, 0.7] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        className="flex size-20 items-center justify-center rounded-full bg-sage-soft text-sage-ink"
      >
        <LotusIcon width={36} height={36} />
      </motion.div>
      <span className="mt-4 text-[12px] font-bold tracking-[0.22em] text-sage uppercase">{STUDIO}</span>
      {children}
    </div>
  );
}
