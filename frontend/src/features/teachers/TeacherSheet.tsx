import type { MeDto, TeacherProfileDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useFollowTeacher, useGrantWriteAccess, useTeacherProfile } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { Avatar } from '../../components/Avatar';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { CheckIcon, PencilIcon } from '../../components/ui/Icons';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { useBookingActions } from '../../hooks/useBookingActions';
import { LANG_NATIVE, useT } from '../../i18n/core';
import { ease, layoutSpring } from '../../lib/motion';
import { haptic, openExternal, requestWriteAccess } from '../../lib/telegram';
import { ClassCard } from '../schedule/ClassCard';
import { teacherMsgs } from './messages';

/**
 * Карточка учителя: фото, одна строка, опыт, языки и направления, био, сертификаты,
 * ближайшие занятия (с записью) и «Следить» — бот напишет о новых занятиях и заменах.
 */
export function TeacherSheet({ teacherId, me, depth }: { teacherId: number; me: MeDto; depth: number }) {
  const { back, open } = useNav();
  const t = useT(teacherMsgs);
  const q = useTeacherProfile(teacherId);
  const canEdit = me.isAdmin || me.teacherId === teacherId;

  return (
    <Sheet onClose={back} depth={depth}>
      <div className="pb-8">
        {q.isPending ? (
          <div className="space-y-4">
            <div className="mx-auto size-24 animate-pulse rounded-full bg-sand" />
            <CardSkeleton />
          </div>
        ) : q.isError ? (
          <EmptyState title={t('loadError')} text={q.error.message} />
        ) : (
          <Profile p={q.data} me={me} onEdit={canEdit ? () => open({ kind: 'teacher-edit', teacherId }) : undefined} />
        )}
      </div>
    </Sheet>
  );
}

function Profile({ p, me, onEdit }: { p: TeacherProfileDto; me: MeDto; onEdit?: () => void }) {
  const t = useT(teacherMsgs);
  const years = p.teachingSince ? Math.max(1, new Date().getFullYear() - p.teachingSince) : null;
  const langs = p.languages.length ? p.languages : [...new Set(p.upcoming.flatMap((c) => c.languages))];
  const stats = [
    years !== null && { value: years, label: t('years', { n: years }) },
    p.classesTaught > 0 && { value: p.classesTaught, label: t('taught', { n: p.classesTaught }) },
    p.followers > 0 && { value: p.followers, label: t('followers', { n: p.followers }) },
  ].filter(Boolean) as { value: number; label: string }[];

  return (
    <div className="space-y-6">
      {/* шапка */}
      <motion.header
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease }}
        className="flex flex-col items-center text-center"
      >
        <div className="relative">
          <span className="absolute -inset-1.5 rounded-full bg-gradient-to-br from-gold/70 via-gold/20 to-sage/40" aria-hidden />
          <span className="relative block rounded-full">
            <Avatar name={p.name} src={p.photoUrl} size={104} />
          </span>
        </div>
        <p className="mt-4 text-[11px] font-bold tracking-widest text-gold uppercase">{t('kicker')}</p>
        <h2 className="mt-1 font-display text-[30px] leading-tight font-medium">{p.name}</h2>
        {p.tagline && <p className="mt-1 max-w-[300px] text-[14.5px] leading-snug text-muted">{p.tagline}</p>}

        {stats.length > 0 && (
          <dl className="mt-5 flex w-full justify-center divide-x divide-line rounded-2xl bg-bg/70 py-3 ring-1 ring-line/60 rtl:divide-x-reverse">
            {stats.map((s) => (
              <div key={s.label} className="min-w-0 flex-1 px-2">
                <dt className="sr-only">{s.label}</dt>
                <dd className="font-display text-[22px] leading-none font-medium tabular-nums">{s.value}</dd>
                <dd className="mt-1 text-[11px] leading-tight text-muted">{s.label}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-4 flex w-full gap-2">
          <FollowButton p={p} me={me} />
          {onEdit && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => {
                haptic.tap();
                onEdit();
              }}
              aria-label={t('editProfile')}
              className="flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-[14px] px-4 text-[14px] font-semibold text-ink ring-1 ring-line"
            >
              <PencilIcon width={16} height={16} /> {t('editProfile')}
            </motion.button>
          )}
        </div>
        {!p.isFollowing && <p className="mt-2 text-[12px] leading-snug text-muted">{t('followHint', { name: firstName(p.name) })}</p>}
      </motion.header>

      {/* языки и направления */}
      {(langs.length > 0 || p.styles.length > 0) && (
        <section className="space-y-3">
          {langs.length > 0 && (
            <Row label={t('teachesIn')}>
              {langs.map((l) => (
                <Tag key={l}>
                  <span dir={l === 'he' ? 'rtl' : 'ltr'}>{LANG_NATIVE[l]}</span>
                </Tag>
              ))}
            </Row>
          )}
          {p.styles.length > 0 && (
            <Row label={t('styles')}>
              {p.styles.map((s) => (
                <Tag key={s.id}>
                  <span className="size-2 rounded-full" style={{ backgroundColor: s.color ?? 'var(--app-sage)' }} />
                  {s.name}
                </Tag>
              ))}
            </Row>
          )}
        </section>
      )}

      {p.bio && <Bio text={p.bio} />}

      {p.certifications.length > 0 && (
        <section>
          <h3 className="mb-2.5 text-[11px] font-bold tracking-widest text-muted uppercase">{t('certifications')}</h3>
          <ul className="space-y-2">
            {p.certifications.map((c) => (
              <li key={c} className="flex items-start gap-2.5 text-[14px] leading-snug">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold">
                  <CheckIcon width={12} height={12} />
                </span>
                {c}
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.instagram && (
        <button
          type="button"
          onClick={() => {
            haptic.tap();
            openExternal(`https://instagram.com/${p.instagram}`);
          }}
          className="flex w-full items-center gap-3 rounded-2xl bg-bg/70 p-3 text-start ring-1 ring-line/60"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-clay-soft text-clay">
            <InstagramIcon />
          </span>
          <span className="min-w-0">
            <span className="block text-[11px] font-bold tracking-widest text-muted uppercase">Instagram</span>
            <span dir="ltr" className="block truncate font-semibold">
              @{p.instagram}
            </span>
          </span>
        </button>
      )}

      <Upcoming p={p} me={me} />
    </div>
  );
}

function FollowButton({ p, me }: { p: TeacherProfileDto; me: MeDto }) {
  const t = useT(teacherMsgs);
  const toast = useToast();
  const follow = useFollowTeacher(p.id);
  const grant = useGrantWriteAccess();
  const on = p.isFollowing;

  const toggle = () => {
    haptic.tap();
    const next = !on;
    follow.mutate(next, {
      onSuccess: async () => {
        haptic.success();
        toast(t(next ? 'followedToast' : 'unfollowedToast', { name: firstName(p.name) }), 'success');
        // без разрешения писать в личку бот не сможет сообщить о новых занятиях
        if (next && !me.canMessage && (await requestWriteAccess())) grant.mutate();
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      onClick={toggle}
      aria-pressed={on}
      className={`relative flex h-12 flex-1 items-center justify-center gap-2 overflow-hidden rounded-[14px] text-[15px] font-semibold transition-colors ${
        on ? 'bg-sage-soft text-sage ring-1 ring-sage/30' : 'bg-sage text-on-sage'
      }`}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={on ? 'on' : 'off'}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.18 }}
          className="flex items-center gap-2"
        >
          {on ? <CheckIcon width={17} height={17} /> : <BellIcon />}
          {on ? t('following') : t('follow')}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}

function Bio({ text }: { text: string }) {
  const t = useT(teacherMsgs);
  const long = text.length > 320;
  const [open, setOpen] = useState(!long);
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-bold tracking-widest text-muted uppercase">{t('about')}</h3>
      <motion.div layout transition={layoutSpring} className="relative overflow-hidden">
        <p className={`text-[15px] leading-relaxed whitespace-pre-line text-ink/85 ${open ? '' : 'line-clamp-5'}`}>{text}</p>
      </motion.div>
      {long && (
        <button
          type="button"
          onClick={() => {
            haptic.select();
            setOpen((o) => !o);
          }}
          className="mt-1.5 text-[13px] font-semibold text-sage"
        >
          {open ? t('less') : t('more')}
        </button>
      )}
    </section>
  );
}

function Upcoming({ p, me }: { p: TeacherProfileDto; me: MeDto }) {
  const t = useT(teacherMsgs);
  const actions = useBookingActions(me);
  const [expanded, setExpanded] = useState<number | null>(null);
  return (
    <section>
      <h3 className="mb-3 font-display text-[22px] leading-tight font-normal">{t('upcoming')}</h3>
      {p.upcoming.length === 0 ? (
        <p className="rounded-2xl bg-bg/70 p-4 text-[14px] leading-relaxed text-muted ring-1 ring-line/60">{t('noUpcoming')}</p>
      ) : (
        <div className="space-y-3">
          {p.upcoming.map((c) => (
            <ClassCard
              key={c.id}
              cls={c}
              tz={me.config.studioTz}
              showDay
              hideTeacherLink
              expanded={expanded === c.id}
              onToggle={() => setExpanded((e) => (e === c.id ? null : c.id))}
              onBook={() => actions.onBook(c)}
              onRelease={() => void actions.onRelease(c)}
              onJoinWaitlist={() => actions.onJoinWaitlist(c)}
              onLeaveWaitlist={() => void actions.onLeaveWaitlist(c)}
              pending={actions.isPending(c.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-bold tracking-widest text-muted uppercase">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-bg px-3 py-1.5 text-[13px] font-semibold text-ink/80 ring-1 ring-line/70">
      {children}
    </span>
  );
}

const firstName = (name: string) => name.split(/\s+/)[0] ?? name;

function BellIcon() {
  return (
    <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} aria-hidden>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}
