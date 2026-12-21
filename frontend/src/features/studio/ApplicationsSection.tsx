/** Заявки «стать учителем» в Studio → Team: принять или отклонить (ответ ученику уходит в бот). */
import type { TeacherApplicationDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useApplications, useDecideApplication } from '../../api/hooks';
import { Avatar } from '../../components/Avatar';
import { langNames } from '../../components/LangTags';
import { useToast } from '../../components/ui/Toast';
import { currentLocale, useT } from '../../i18n/core';
import { confirmDialog, haptic, openTelegramProfile } from '../../lib/telegram';
import { studioMsgs } from './messages';

export function ApplicationsSection() {
  const t = useT(studioMsgs);
  const q = useApplications(true);
  const list = q.data ?? [];
  if (!list.length) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between px-1">
        <h3 className="font-display text-lg font-medium">{t('applications')}</h3>
        <span className="rounded-full bg-clay-soft px-2.5 py-0.5 text-xs font-bold text-clay tabular-nums">{list.length}</span>
      </div>
      <AnimatePresence initial={false}>
        {list.map((a) => (
          <motion.div
            key={a.id}
            layout
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <ApplicationCard a={a} />
          </motion.div>
        ))}
      </AnimatePresence>
    </section>
  );
}

function ApplicationCard({ a }: { a: TeacherApplicationDto }) {
  const t = useT(studioMsgs);
  const toast = useToast();
  const decide = useDecideApplication();

  const onDecide = async (approve: boolean) => {
    haptic.tap();
    if (!(await confirmDialog(approve ? t('confirmApprove', { name: a.name }) : t('confirmReject', { name: a.name })))) return;
    decide.mutate(
      { id: a.id, approve },
      {
        onSuccess: (r) => {
          haptic.success();
          if (r.status === 'approved') toast(t('nowTeacher', { name: r.name }), 'success');
          else toast(t('applicationDeclined', { name: r.name }));
        },
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  const date = new Date(a.createdAt).toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' });

  return (
    <div className="mb-3 space-y-3 rounded-[24px] bg-card p-4 shadow-soft ring-1 ring-clay/25">
      <div className="flex items-center gap-3">
        <Avatar name={a.name} src={a.photoUrl} size={44} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{a.name}</p>
          <p className="truncate text-xs text-muted">
            {a.username ? (
              <button type="button" className="font-semibold text-sage" onClick={() => openTelegramProfile(a.username!)}>
                @{a.username}
              </button>
            ) : null}
            {a.username ? ' · ' : ''}
            {date}
          </p>
        </div>
      </div>

      <dl className="space-y-1.5 text-[13px] leading-snug">
        <Row label={t('appStyles')}>{a.styles}</Row>
        <Row label={t('appLanguages')}>{langNames(a.languages)}</Row>
        {a.experience && <Row label={t('appExperience')}>{a.experience}</Row>}
      </dl>
      <p className="rounded-2xl bg-bg p-3 text-[13.5px] leading-relaxed whitespace-pre-line text-ink/85 neu-in-sm">{a.about}</p>

      <div className="flex gap-2.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={decide.isPending}
          onClick={() => onDecide(false)}
          className="neu-sm flex-1 rounded-2xl bg-bg py-3 text-sm font-bold text-muted disabled:opacity-50"
        >
          {t('reject')}
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={decide.isPending}
          onClick={() => onDecide(true)}
          className="neu-sm flex-[1.4] rounded-2xl bg-sage py-3 text-sm font-bold text-on-sage disabled:opacity-50"
        >
          {t('approve')}
        </motion.button>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 text-xs font-bold text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-ink/85">{children}</dd>
    </div>
  );
}
