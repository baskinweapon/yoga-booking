/**
 * Тур по приложению при первом запуске: затемнение с «окном» над настоящими элементами
 * (вкладки, карточка занятия, заявка «стать учителем») и карточка с объяснением.
 * Пройден — помним в localStorage и в Telegram CloudStorage (на всех устройствах пользователя).
 * Повторить можно кнопкой «?» в шапке (событие `yoga:tour`).
 */
import type { MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CalendarIcon, ChatIcon, LeafIcon, LotusIcon, SlidersIcon, SparkleIcon } from '../components/ui/Icons';
import { useSetLanguage } from '../api/hooks';
import { defineMessages, useI18n, useT, type Lang } from '../i18n/core';
import { haptic, isTelegram, startClassId, WebApp } from '../lib/telegram';
import { useNav, type Tab } from './nav';

const KEY = 'yoga.tour.v1';
/** Язык выбран на первом экране (до тура). Смена языка пересоздаёт дерево, поэтому флаг — в localStorage. */
const LANG_PICKED = 'yoga.lang.picked';
const TOUR_EVENT = 'yoga:tour';

export const startTour = () => window.dispatchEvent(new Event(TOUR_EVENT));

const msgs = defineMessages({
  en: {
    welcomeTitle: 'Welcome to {studio}',
    welcomeText: 'A one-minute tour of everything the app can do — booking, your practice, your yogi and teaching with us.',
    showMe: 'Show me around',
    skip: 'Skip',
    next: 'Next',
    back: 'Back',
    done: 'Find a class',
    scheduleTitle: 'Book a class',
    scheduleText: 'Pick a day and a style, tap a class for the teacher, place and price. “Book Spot” saves your mat.',
    scheduleB1: 'Outdoor classes show the weather and sunset',
    scheduleB2: 'Class full? Join the waitlist — we’ll message you when a spot opens',
    asanasTitle: 'Asana Lab',
    asanasText: 'Postures from our teachers, with photos and technique — warm up at home or look up a pose after class.',
    practiceTitle: 'My Practice',
    practiceText: 'Your upcoming classes, practice stats and a meditation timer. Plans changed? Release your spot here.',
    yogiTitle: 'Your yogi',
    yogiText: 'Every class you attend grows your 3D yogi: new poses, new levels and rewards for its wardrobe up to level 30.',
    botTitle: 'The bot has your back',
    botText: 'Before class the bot reminds you and asks if you’re still coming — answer in one tap.',
    botB1: 'Class moved or cancelled? You’ll know right away',
    botB2: 'Add classes to your calendar and share events with friends',
    teachTitle: 'Teach yoga?',
    teachText: 'Apply right here: your styles, languages and a few words about you. When the studio approves, the Studio tab opens for you.',
    studioTitle: 'Teacher Studio',
    studioText: 'Create classes and events — in the studio, on the beach or in the park — see who’s coming and publish poses to Asana Lab.',
    teamText: 'In Team you accept teacher applications and invite new teachers.',
    finishTitle: 'You’re all set 🤍',
    finishText: 'See you on the mat. You can replay this tour any time with the “?” at the top.',
    stepOf: '{n} of {total}',
  },
  ru: {
    welcomeTitle: 'Добро пожаловать в {studio}',
    welcomeText: 'Минутный тур по всему, что умеет приложение: запись, ваша практика, ваш йог и как стать учителем.',
    showMe: 'Показать',
    skip: 'Пропустить',
    next: 'Дальше',
    back: 'Назад',
    done: 'Найти занятие',
    scheduleTitle: 'Запись на занятие',
    scheduleText: 'Выберите день и стиль, нажмите на занятие — увидите учителя, место и цену. «Записаться» — и коврик ваш.',
    scheduleB1: 'У занятий на улице — прогноз погоды и закат',
    scheduleB2: 'Мест нет? Встаньте в лист ожидания — напишем, когда место освободится',
    asanasTitle: 'Асаны',
    asanasText: 'Позы от наших учителей с фото и техникой — разогреться дома или вспомнить позу после занятия.',
    practiceTitle: 'Моя практика',
    practiceText: 'Ваши занятия, статистика практики и таймер медитации. Планы поменялись? Освободите место здесь.',
    yogiTitle: 'Ваш йог',
    yogiText: 'Каждое посещённое занятие растит вашего 3D-йога: новые позы, уровни и награды для гардероба до 30 уровня.',
    botTitle: 'Бот всегда на связи',
    botText: 'Перед занятием бот напомнит и спросит, придёте ли вы, — ответ в одно нажатие.',
    botB1: 'Занятие перенесли или отменили — узнаете сразу',
    botB2: 'Добавляйте занятия в календарь и делитесь мероприятиями с друзьями',
    teachTitle: 'Ведёте йогу?',
    teachText: 'Подайте заявку прямо здесь: стили, языки и пара слов о себе. Когда студия примет заявку, у вас откроется вкладка «Студия».',
    studioTitle: 'Студия учителя',
    studioText: 'Создавайте занятия и мероприятия — в зале, на пляже или в парке, — смотрите, кто придёт, и публикуйте асаны.',
    teamText: 'В разделе «Команда» вы принимаете заявки учителей и приглашаете новых.',
    finishTitle: 'Всё готово 🤍',
    finishText: 'До встречи на коврике. Тур можно повторить в любой момент — кнопка «?» вверху.',
    stepOf: '{n} из {total}',
  },
  he: {
    welcomeTitle: 'ברוכים הבאים ל-{studio}',
    welcomeText: 'סיור של דקה בכל מה שהאפליקציה יודעת: הרשמה, התרגול שלכם, היוגי שלכם ואיך מלמדים אצלנו.',
    showMe: 'הראו לי',
    skip: 'דלג',
    next: 'הבא',
    back: 'חזרה',
    done: 'למצוא שיעור',
    scheduleTitle: 'הרשמה לשיעור',
    scheduleText: 'בחרו יום וסגנון, לחצו על שיעור לפרטי המורה, המקום והמחיר. „שמירת מקום” — והמזרן שלכם.',
    scheduleB1: 'בשיעורים בחוץ — תחזית מזג אוויר ושקיעה',
    scheduleB2: 'השיעור מלא? הצטרפו לרשימת ההמתנה — נודיע כשיתפנה מקום',
    asanasTitle: 'מעבדת אסאנות',
    asanasText: 'תנוחות מהמורים שלנו עם תמונות וטכניקה — לחימום בבית או לתזכורת אחרי השיעור.',
    practiceTitle: 'התרגול שלי',
    practiceText: 'השיעורים הקרובים, סטטיסטיקת תרגול וטיימר מדיטציה. התוכניות השתנו? פנו את המקום כאן.',
    yogiTitle: 'היוגי שלכם',
    yogiText: 'כל שיעור שהגעתם אליו מגדל את היוגי בתלת־ממד: תנוחות חדשות, רמות ופרסים לארון הבגדים עד רמה 30.',
    botTitle: 'הבוט תמיד איתכם',
    botText: 'לפני השיעור הבוט מזכיר ושואל אם אתם מגיעים — תשובה בלחיצה אחת.',
    botB1: 'השיעור זז או בוטל? תדעו מיד',
    botB2: 'הוסיפו שיעורים ליומן ושתפו אירועים עם חברים',
    teachTitle: 'מלמדים יוגה?',
    teachText: 'הגישו בקשה כאן: סגנונות, שפות וכמה מילים עליכם. כשהסטודיו יאשר, תיפתח לכם לשונית הסטודיו.',
    studioTitle: 'סטודיו המורה',
    studioText: 'צרו שיעורים ואירועים — בסטודיו, בחוף או בפארק — ראו מי מגיע ופרסמו אסאנות.',
    teamText: 'בלשונית הצוות מאשרים בקשות של מורים ומזמינים מורים חדשים.',
    finishTitle: 'הכול מוכן 🤍',
    finishText: 'נתראה על המזרן. אפשר לחזור על הסיור בכל רגע עם „?” למעלה.',
    stepOf: '{n} מתוך {total}',
  },
});

type Key = keyof typeof msgs.en;

interface Step {
  id: string;
  tab?: Tab;
  /** CSS-селектор подсвечиваемого элемента; первый найденный. Нет — карточка по центру. */
  target?: string[];
  icon: ReactNode;
  title: Key;
  text: Key;
  bullets?: Key[];
  extra?: Key;
}

const STUDIO = import.meta.env.VITE_STUDIO_NAME ?? 'The Holy Yoga';

function stepsFor(me: MeDto): Step[] {
  const teach: Step =
    me.isStaff || me.canManageTeam
      ? {
          id: 'studio',
          tab: 'studio',
          target: ['[data-tour="tab-studio"]'],
          icon: <SlidersIcon width={22} height={22} />,
          title: 'studioTitle',
          text: 'studioText',
          extra: me.canManageTeam ? 'teamText' : undefined,
        }
      : {
          id: 'teach',
          tab: 'practice',
          target: ['[data-tour="become-teacher"]', '[data-tour="tab-practice"]'],
          icon: <SparkleIcon width={22} height={22} />,
          title: 'teachTitle',
          text: 'teachText',
        };
  return [
    { id: 'welcome', tab: 'schedule', icon: <LotusIcon width={30} height={30} />, title: 'welcomeTitle', text: 'welcomeText' },
    {
      id: 'schedule',
      tab: 'schedule',
      target: ['main article', '[data-tour="tab-schedule"]'],
      icon: <CalendarIcon width={22} height={22} />,
      title: 'scheduleTitle',
      text: 'scheduleText',
      bullets: ['scheduleB1', 'scheduleB2'],
    },
    { id: 'asanas', tab: 'asanas', target: ['[data-tour="tab-asanas"]'], icon: <LeafIcon width={22} height={22} />, title: 'asanasTitle', text: 'asanasText' },
    { id: 'practice', tab: 'practice', target: ['[data-tour="tab-practice"]'], icon: <LotusIcon width={22} height={22} />, title: 'practiceTitle', text: 'practiceText' },
    { id: 'yogi', tab: 'yogi', target: ['[data-tour="tab-yogi"]'], icon: <SparkleIcon width={22} height={22} />, title: 'yogiTitle', text: 'yogiText' },
    { id: 'bot', icon: <ChatIcon width={24} height={24} />, title: 'botTitle', text: 'botText', bullets: ['botB1', 'botB2'] },
    teach,
    { id: 'finish', tab: 'schedule', icon: <LotusIcon width={30} height={30} />, title: 'finishTitle', text: 'finishText' },
  ];
}

/* ---------------- «уже видел тур» ---------------- */

const cloud = () => (isTelegram && WebApp.isVersionAtLeast('6.9') ? WebApp.CloudStorage : null);

function markSeen() {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* приватный режим */
  }
  cloud()?.setItem(KEY, '1', () => undefined);
}

function seenLocally(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function seenInCloud(): Promise<boolean> {
  const c = cloud();
  if (!c) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 1500);
    c.getItem(KEY, (err, value) => {
      clearTimeout(timer);
      resolve(!err && value === '1');
    });
  });
}

/* ---------------- тур ---------------- */

function langPicked(): boolean {
  try {
    return localStorage.getItem(LANG_PICKED) === '1';
  } catch {
    return true;
  }
}

export function Tour({ me }: { me: MeDto }) {
  const [stage, setStage] = useState<'lang' | 'tour' | null>(null);

  // первый запуск: сначала язык, потом тур. Не мешаем ссылке на занятие/вкладку — тогда покажем в следующий раз
  useEffect(() => {
    if (seenLocally()) return;
    const deepLink = startClassId() !== null || new URLSearchParams(location.search).has('tab');
    if (deepLink) return;
    let alive = true;
    void seenInCloud().then((seen) => {
      if (!alive) return;
      if (seen) {
        markSeen();
        return;
      }
      if (langPicked()) setTimeout(() => alive && setStage('tour'), 500);
      else setStage('lang');
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const on = () => setStage('tour');
    window.addEventListener(TOUR_EVENT, on);
    return () => window.removeEventListener(TOUR_EVENT, on);
  }, []);

  const close = useCallback(() => {
    markSeen();
    setStage(null);
  }, []);

  return createPortal(
    <AnimatePresence>
      {stage === 'lang' && <LangPicker key="lang" onDone={() => setStage('tour')} />}
      {stage === 'tour' && <TourOverlay key="tour" me={me} onClose={close} />}
    </AnimatePresence>,
    document.body,
  );
}

/* ---------------- выбор языка при первом запуске ---------------- */

const LANG_OPTIONS: { lang: Lang; name: string; hint: string }[] = [
  { lang: 'en', name: 'English', hint: 'Continue in English' },
  { lang: 'ru', name: 'Русский', hint: 'Продолжить на русском' },
  { lang: 'he', name: 'עברית', hint: 'המשך בעברית' },
];

function LangPicker({ onDone }: { onDone: () => void }) {
  const { lang, setLang } = useI18n();
  const save = useSetLanguage();

  const choose = (l: Lang) => {
    haptic.select();
    try {
      localStorage.setItem(LANG_PICKED, '1');
    } catch {
      /* приватный режим */
    }
    save.mutate(l);
    if (l === lang) onDone();
    else setLang(l); // дерево пересоздастся, а Tour по флагу сразу перейдёт к туру
  };

  return (
    <motion.div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(10,14,12,0.72)] px-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      role="dialog"
      aria-modal="true"
      aria-label="Choose your language"
    >
      <motion.div
        className="w-full max-w-[400px] rounded-[28px] bg-bg p-5 text-center shadow-float"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1], delay: 0.05 }}
      >
        <span className="neu-sm mx-auto flex size-16 items-center justify-center rounded-full bg-bg text-gold">
          <LotusIcon width={30} height={30} />
        </span>
        <h2 className="mt-3 font-display text-[26px] leading-tight font-medium">Choose your language</h2>
        <p className="mt-1 text-[14px] leading-snug text-muted">
          <span>Выберите язык</span> · <span dir="rtl">בחרו שפה</span>
        </p>
        <div className="mt-5 flex flex-col gap-3">
          {LANG_OPTIONS.map((o) => (
            <button
              key={o.lang}
              type="button"
              onClick={() => choose(o.lang)}
              dir={o.lang === 'he' ? 'rtl' : 'ltr'}
              className={`neu-sm flex min-h-14 items-center justify-between rounded-2xl bg-bg px-5 py-3 text-start transition active:scale-[0.98] ${
                o.lang === lang ? 'ring-2 ring-sage/70' : ''
              }`}
            >
              <span>
                <span className="block text-[17px] font-semibold">{o.name}</span>
                <span className="block text-[12.5px] text-muted">{o.hint}</span>
              </span>
              {o.lang === lang && <span className="size-2.5 shrink-0 rounded-full bg-sage" aria-hidden />}
            </button>
          ))}
        </div>
      </motion.div>
    </motion.div>
  );
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PAD = 8;

function TourOverlay({ me, onClose }: { me: MeDto; onClose: () => void }) {
  const t = useT(msgs);
  const { setTab, closeAll } = useNav();
  const steps = stepsFor(me);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  /** элемент шага не нашёлся — карточка встаёт по центру */
  const [missing, setMissing] = useState(false);
  const [vh, setVh] = useState(window.innerHeight);
  const cardRef = useRef<HTMLDivElement>(null);
  const [, reflow] = useState(0);
  // после первой отрисовки знаем высоту карточки — пересчитать позицию
  useLayoutEffect(() => reflow((v) => v + 1), [i, rect]);
  const step = steps[i]!;
  const last = i === steps.length - 1;

  useEffect(() => closeAll(), [closeAll]);

  // переключаем вкладку, ждём анимацию экрана и находим элемент
  useLayoutEffect(() => {
    if (step.tab) setTab(step.tab);
    setMissing(false);
    if (!step.target) {
      setRect(null);
      return;
    }
    let cancelled = false;
    let el: Element | null = null;
    const measure = () => {
      if (cancelled || !el) return;
      const r = el.getBoundingClientRect();
      setRect({ x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 });
      setVh(window.innerHeight);
    };
    const find = (attempt: number) => {
      if (cancelled) return;
      el = step.target!.map((s) => document.querySelector(s)).find(Boolean) ?? null;
      if (!el) {
        if (attempt < 12) setTimeout(() => find(attempt + 1), 120);
        else {
          setRect(null);
          setMissing(true);
        }
        return;
      }
      // элемент в контенте — к верху экрана, карточка встанет под ним
      if (!el.closest('nav')) window.scrollBy({ top: el.getBoundingClientRect().top - 110, behavior: 'smooth' });
      setTimeout(measure, el.closest('nav') ? 0 : 450);
    };
    const timer = setTimeout(() => find(0), 380);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  const go = (d: number) => {
    haptic.select();
    if (last && d > 0) {
      setTab('schedule');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      onClose();
      return;
    }
    setRect(null);
    setI((v) => Math.max(0, Math.min(steps.length - 1, v + d)));
  };

  // карточка — где помещается: под элементом, над ним или по центру
  const cardH = cardRef.current?.offsetHeight ?? 320;
  const M = 12;
  let top = (vh - cardH) / 2;
  let below = false;
  if (rect) {
    if (rect.y + rect.h + 14 + cardH <= vh - M) {
      top = rect.y + rect.h + 14;
      below = true;
    } else if (rect.y - 14 - cardH >= M) top = rect.y - 14 - cardH;
    else top = Math.max(M, vh - cardH - M);
  }

  // карточку шага с целью показываем только когда знаем, где цель: иначе она мелькает по центру и прыгает к кнопке
  const ready = !step.target || rect !== null || missing;

  const hero = step.id === 'welcome' || step.id === 'finish';
  const content = steps.length - 2; // шаги без приветствия и финала

  return (
    <motion.div
      className="fixed inset-0 z-[60]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      role="dialog"
      aria-modal="true"
      aria-label={t(step.title, { studio: STUDIO })}
    >
      {/* затемнение с окном */}
      <svg className="absolute inset-0 h-full w-full" aria-hidden>
        <defs>
          <mask id="tour-hole">
            <rect width="100%" height="100%" fill="white" />
            {rect && (
              <motion.rect
                initial={false}
                animate={{ x: rect.x, y: rect.y, width: rect.w, height: rect.h }}
                transition={{ type: 'spring', stiffness: 260, damping: 30 }}
                rx={22}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(10,14,12,0.72)" mask="url(#tour-hole)" />
      </svg>
      {rect && (
        <motion.div
          className="pointer-events-none absolute rounded-[22px] ring-2 ring-sage/80"
          initial={false}
          animate={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
          transition={{ type: 'spring', stiffness: 260, damping: 30 }}
          style={{ boxShadow: '0 0 0 6px rgba(150,180,150,0.18)' }}
        />
      )}

      {/* карточка */}
      {ready && (
      <motion.div
        key={step.id}
        className="absolute inset-x-4 mx-auto max-w-[400px]"
        style={{ top }}
        initial={{ opacity: 0, y: below ? -10 : 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1], delay: 0.05 }}
      >
        <div ref={cardRef} className={`rounded-[28px] bg-bg p-5 shadow-float ${hero ? 'text-center' : ''}`}>
          <div className={`flex gap-3.5 ${hero ? 'flex-col items-center' : 'items-start'}`}>
            <span
              className={`neu-sm flex shrink-0 items-center justify-center rounded-full bg-bg text-sage ${hero ? 'size-16 text-gold' : 'size-11'}`}
            >
              {step.icon}
            </span>
            <div className="min-w-0 flex-1">
              {!hero && (
                <p className="text-[10.5px] font-bold tracking-widest text-muted uppercase">
                  {t('stepOf', { n: i, total: content })}
                </p>
              )}
              <h2 className={`font-display leading-tight font-medium ${hero ? 'text-[28px]' : 'mt-0.5 text-[22px]'}`}>
                {t(step.title, { studio: STUDIO })}
              </h2>
              <p className="mt-1.5 text-[14px] leading-snug text-ink/80">{t(step.text)}</p>
              {step.bullets && (
                <ul className="mt-2.5 space-y-1.5">
                  {step.bullets.map((b) => (
                    <li key={b} className="flex gap-2 text-[13px] leading-snug text-muted">
                      <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-sage" />
                      {t(b)}
                    </li>
                  ))}
                </ul>
              )}
              {step.extra && <p className="mt-2 text-[13px] leading-snug text-muted">{t(step.extra)}</p>}
            </div>
          </div>

          {/* прогресс */}
          {!hero && (
            <div className="mt-4 flex justify-center gap-1.5" aria-hidden>
              {steps.slice(1, -1).map((s, k) => (
                <span key={s.id} className={`h-1.5 rounded-full transition-all ${k + 1 === i ? 'w-5 bg-sage' : 'w-1.5 bg-line'}`} />
              ))}
            </div>
          )}

          <div className="mt-4 flex gap-2.5">
            {i === 0 ? (
              <button type="button" onClick={onClose} className="neu-sm flex-1 rounded-2xl bg-bg py-3 text-sm font-bold text-muted">
                {t('skip')}
              </button>
            ) : (
              !last && (
                <button type="button" onClick={() => go(-1)} className="neu-sm flex-1 rounded-2xl bg-bg py-3 text-sm font-bold text-muted">
                  {t('back')}
                </button>
              )
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => go(1)}
              className="neu-sm flex-[1.5] rounded-2xl bg-sage py-3 text-sm font-bold text-on-sage"
            >
              {i === 0 ? t('showMe') : last ? t('done') : t('next')}
            </motion.button>
          </div>
          {i > 0 && !last && (
            <button type="button" onClick={onClose} className="mx-auto mt-2.5 block text-[12px] font-semibold text-muted">
              {t('skip')}
            </button>
          )}
        </div>
      </motion.div>
      )}
    </motion.div>
  );
}
