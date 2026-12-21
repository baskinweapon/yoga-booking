/**
 * «Ведёте занятия? Станьте учителем студии» — карточка внизу «Моей практики» (только у учеников)
 * и короткая форма заявки. Заявка уходит админам студии и админам группы, ответ приходит в бот.
 */
import type { Lang, MeDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMyApplication, useSubmitApplication } from '../../api/hooks';
import { Field, inputCls } from '../../components/ui/Form';
import { CheckIcon, SparkleIcon } from '../../components/ui/Icons';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { defineMessages, LANG_NATIVE, useT } from '../../i18n/core';
import { haptic } from '../../lib/telegram';

const LANGS: Lang[] = ['en', 'he', 'ru'];

const msgs = defineMessages({
  en: {
    title: 'Do you teach yoga?',
    text: 'Become a teacher at the studio: add your classes on the beach, in the park or in the studio, and see who’s coming.',
    apply: 'Apply to teach',
    pendingTitle: 'Your application is with the studio',
    pendingText: 'We’ll reply here in Telegram. Thank you for reaching out 🤍',
    rejectedText: 'Last time we couldn’t add new teachers — you’re welcome to apply again.',
    formTitle: 'Become a teacher',
    formSub: 'A few words for the studio team. If they approve, Teacher Studio opens for you and your teacher card is filled in from this form.',
    name: 'Your name',
    namePh: 'As students will see it',
    styles: 'Styles you teach',
    stylesPh: 'Hatha, Yin, Vinyasa…',
    languages: 'You teach in',
    about: 'About you',
    aboutPh: 'How you came to yoga, what your classes feel like, where you teach now',
    aboutHint: 'at least 20 characters',
    experience: 'Training & experience',
    experiencePh: 'RYT-200, teaching since 2019',
    optional: 'optional',
    send: 'Send application',
    sent: 'Application sent — we’ll reply in Telegram',
  },
  ru: {
    title: 'Ведёте занятия по йоге?',
    text: 'Станьте учителем студии: добавляйте свои занятия на пляже, в парке или в зале и смотрите, кто придёт.',
    apply: 'Подать заявку',
    pendingTitle: 'Заявка у команды студии',
    pendingText: 'Ответим здесь, в Телеграме. Спасибо, что написали 🤍',
    rejectedText: 'В прошлый раз мы не смогли взять новых учителей — заявку можно подать снова.',
    formTitle: 'Стать учителем',
    formSub: 'Пара слов для команды студии. Если заявку примут, для вас откроется Teacher Studio, а карточка учителя заполнится из этой формы.',
    name: 'Ваше имя',
    namePh: 'Как его увидят ученики',
    styles: 'Какие стили ведёте',
    stylesPh: 'Хатха, инь, виньяса…',
    languages: 'На каких языках',
    about: 'О себе',
    aboutPh: 'Как пришли в йогу, какие у вас занятия, где ведёте сейчас',
    aboutHint: 'не меньше 20 символов',
    experience: 'Обучение и опыт',
    experiencePh: 'RYT-200, преподаю с 2019 года',
    optional: 'необязательно',
    send: 'Отправить заявку',
    sent: 'Заявка отправлена — ответим в Телеграме',
  },
  he: {
    title: 'מלמדים יוגה?',
    text: 'הצטרפו כמורים לסטודיו: הוסיפו שיעורים בחוף, בפארק או בסטודיו, וראו מי מגיע.',
    apply: 'להגיש בקשה',
    pendingTitle: 'הבקשה אצל צוות הסטודיו',
    pendingText: 'נענה כאן בטלגרם. תודה שפניתם 🤍',
    rejectedText: 'בפעם הקודמת לא יכולנו לצרף מורים חדשים — אפשר להגיש שוב.',
    formTitle: 'להצטרף כמורה',
    formSub: 'כמה מילים לצוות הסטודיו. אם הבקשה תאושר, ייפתח לכם Teacher Studio וכרטיס המורה יתמלא מהטופס הזה.',
    name: 'השם שלכם',
    namePh: 'כפי שהמתאמנים יראו אותו',
    styles: 'סגנונות שאתם מלמדים',
    stylesPh: 'האטה, יין, ויניאסה…',
    languages: 'שפות השיעור',
    about: 'עליכם',
    aboutPh: 'איך הגעתם ליוגה, איך נראים השיעורים שלכם, איפה אתם מלמדים היום',
    aboutHint: 'לפחות 20 תווים',
    experience: 'הכשרה וניסיון',
    experiencePh: 'RYT-200, מלמדת מאז 2019',
    optional: 'לא חובה',
    send: 'לשלוח בקשה',
    sent: 'הבקשה נשלחה — נענה בטלגרם',
  },
});

export function BecomeTeacherCard({ me }: { me: MeDto }) {
  const t = useT(msgs);
  const student = me.role === 'student';
  const q = useMyApplication(student);
  const [open, setOpen] = useState(false);
  if (!student || q.isLoading) return null;
  const a = q.data;
  const pending = a?.status === 'pending';

  return (
    <section data-tour="become-teacher" className="rounded-[24px] bg-card p-4 shadow-soft">
      <div className="flex items-start gap-3">
        <span className="neu-in-sm flex size-11 shrink-0 items-center justify-center rounded-full bg-bg text-sage">
          {pending ? <CheckIcon width={20} height={20} /> : <SparkleIcon width={20} height={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-[19px] leading-tight font-medium">{pending ? t('pendingTitle') : t('title')}</h3>
          <p className="mt-1 text-[13px] leading-snug text-muted">
            {pending ? t('pendingText') : a?.status === 'rejected' ? t('rejectedText') : t('text')}
          </p>
        </div>
      </div>
      {!pending && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            haptic.tap();
            setOpen(true);
          }}
          className="neu-sm mt-4 w-full rounded-2xl bg-bg py-3 text-[14px] font-bold text-sage"
        >
          {t('apply')}
        </motion.button>
      )}
      <AnimatePresence>{open && <ApplySheet me={me} onClose={() => setOpen(false)} />}</AnimatePresence>
    </section>
  );
}

function ApplySheet({ me, onClose }: { me: MeDto; onClose: () => void }) {
  const t = useT(msgs);
  const toast = useToast();
  const submit = useSubmitApplication();
  const [name, setName] = useState([me.firstName, me.lastName].filter(Boolean).join(' '));
  const [styles, setStyles] = useState('');
  const [languages, setLanguages] = useState<Lang[]>([me.lang]);
  const [about, setAbout] = useState('');
  const [experience, setExperience] = useState('');

  const ready = name.trim().length >= 2 && styles.trim().length >= 2 && languages.length > 0 && about.trim().length >= 20;

  const toggleLang = (l: Lang) => {
    haptic.select();
    setLanguages((ls) => (ls.includes(l) ? ls.filter((x) => x !== l) : [...ls, l]));
  };

  const send = () => {
    if (!ready || submit.isPending) return;
    submit.mutate(
      { name: name.trim(), styles: styles.trim(), languages, about: about.trim(), experience: experience.trim() || null },
      {
        onSuccess: () => {
          haptic.success();
          toast(t('sent'), 'success');
          onClose();
        },
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  return createPortal(
    <Sheet
      onClose={onClose}
      header={
        <div className="pb-3">
          <h2 className="font-display text-[26px] leading-tight font-medium">{t('formTitle')}</h2>
          <p className="mt-1 text-[13px] leading-snug text-muted">{t('formSub')}</p>
        </div>
      }
      footer={
        <div className="border-t border-line/60 bg-card px-5 pt-3 pb-[max(env(safe-area-inset-bottom),14px)]">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={!ready || submit.isPending}
          onClick={send}
          className="neu-sm w-full rounded-2xl bg-sage py-4 text-[16px] font-bold text-on-sage disabled:opacity-45"
        >
          {t('send')}
        </motion.button>
        </div>
      }
    >
      <div className="space-y-5 pt-1 pb-2">
        <Field label={t('name')}>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={t('namePh')} className={inputCls} />
        </Field>
        <Field label={t('styles')}>
          <input value={styles} maxLength={160} onChange={(e) => setStyles(e.target.value)} placeholder={t('stylesPh')} className={inputCls} />
        </Field>
        <div>
          <span className="mb-2 block text-[11px] font-bold tracking-widest text-muted uppercase">{t('languages')}</span>
          <div className="flex flex-wrap gap-2">
            {LANGS.map((l) => {
              const on = languages.includes(l);
              return (
                <button
                  key={l}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleLang(l)}
                  className={`flex h-10 items-center gap-1.5 rounded-full px-4 text-[14px] transition-colors ${
                    on ? 'neu-in bg-sage-soft font-semibold text-sage-ink ring-1 ring-sage/45 ring-inset' : 'neu-sm bg-bg text-ink'
                  }`}
                >
                  {on && <CheckIcon width={14} height={14} />}
                  {LANG_NATIVE[l]}
                </button>
              );
            })}
          </div>
        </div>
        <Field label={t('about')} hint={t('aboutHint')}>
          <textarea
            value={about}
            maxLength={1500}
            rows={5}
            onChange={(e) => setAbout(e.target.value)}
            placeholder={t('aboutPh')}
            className={`${inputCls} resize-none leading-relaxed`}
          />
        </Field>
        <Field label={t('experience')} hint={t('optional')}>
          <input
            value={experience}
            maxLength={300}
            onChange={(e) => setExperience(e.target.value)}
            placeholder={t('experiencePh')}
            className={inputCls}
          />
        </Field>
      </div>
    </Sheet>,
    document.body,
  );
}
