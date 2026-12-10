import type { InviteDto, TeamMemberDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useCreateInvite, useGrantTeacher, useInvites, useRevokeInvite, useRevokeTeacher, useTeam } from '../../api/hooks';
import { Avatar } from '../../components/Avatar';
import { EmptyState } from '../../components/EmptyState';
import { inputCls } from '../../components/ui/Form';
import { CloseIcon, SparkleIcon } from '../../components/ui/Icons';
import { useToast } from '../../components/ui/Toast';
import { count } from '../../lib/dates';
import { itemVariants } from '../../lib/motion';
import { confirmDialog, haptic, openTelegramProfile, shareLink } from '../../lib/telegram';

const STUDIO = import.meta.env.VITE_STUDIO_NAME ?? 'The Holy Yoga';

/** Team (admin): преподаватели, выдача роли по @username и одноразовые инвайт-ссылки. */
export function TeamPanel() {
  const toast = useToast();
  const team = useTeam(true);
  const invites = useInvites(true);
  const grant = useGrantTeacher();
  const revoke = useRevokeTeacher();
  const createInvite = useCreateInvite();
  const revokeInvite = useRevokeInvite();
  const [username, setUsername] = useState('');

  const onGrant = () => {
    const u = username.trim();
    if (!u) return;
    grant.mutate(u, {
      onSuccess: (m) => {
        haptic.success();
        toast(`${m.firstName} is now a teacher ✨`, 'success');
        setUsername('');
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };

  const onRevoke = async (m: TeamMemberDto) => {
    haptic.warning();
    if (!(await confirmDialog(`Remove ${m.firstName} from the teaching team? Their scheduled classes stay in place.`))) return;
    revoke.mutate(m.userId, {
      onSuccess: () => toast(`${m.firstName} is no longer a teacher`),
      onError: (e) => toast(e.message, 'error'),
    });
  };

  const onInvite = () =>
    createInvite.mutate(undefined, {
      onSuccess: (inv) => {
        haptic.success();
        shareInvite(inv);
      },
      onError: (e) => toast(e.message, 'error'),
    });

  const shareInvite = (inv: InviteDto) => shareLink(inv.link, `Join the ${STUDIO} teaching team 🪷`);

  const copy = async (inv: InviteDto) => {
    try {
      await navigator.clipboard.writeText(inv.link);
      haptic.soft();
      toast('Invite link copied', 'success');
    } catch {
      shareInvite(inv);
    }
  };

  return (
    <div className="space-y-6">
      {/* выдать роль по @username */}
      <section className="space-y-3 rounded-[24px] bg-card p-4 shadow-soft ring-1 ring-line/60">
        <div>
          <h3 className="font-display text-lg font-medium">Add a teacher</h3>
          <p className="mt-0.5 text-xs text-muted">They need to have opened our bot or app at least once.</p>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onGrant();
          }}
        >
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="@username"
            autoCapitalize="none"
            autoCorrect="off"
            className={`${inputCls} flex-1`}
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.95 }}
            disabled={!username.trim() || grant.isPending}
            className="shrink-0 rounded-2xl bg-ink px-5 text-sm font-bold text-bg disabled:opacity-40"
          >
            Add
          </motion.button>
        </form>

        <div className="flex items-center gap-3 py-1 text-[11px] font-bold tracking-widest text-muted uppercase">
          <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onInvite}
          disabled={createInvite.isPending}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-clay py-3.5 text-sm font-bold text-white shadow-soft disabled:opacity-60"
        >
          <SparkleIcon width={18} height={18} /> Create invite link
        </motion.button>
        <p className="text-center text-[11px] text-muted">One-time link, valid for 7 days. Whoever opens it becomes a teacher.</p>

        <AnimatePresence initial={false}>
          {(invites.data ?? []).map((inv) => (
            <motion.div
              key={inv.token}
              layout
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="flex items-center gap-2 rounded-2xl bg-bg p-2.5 pl-3.5 ring-1 ring-line">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[11.5px] text-ink/80">{inv.link.replace(/^https:\/\//, '')}</p>
                  <p className="text-[10.5px] text-muted">expires {new Date(inv.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</p>
                </div>
                <button type="button" onClick={() => void copy(inv)} className="rounded-full bg-card px-3 py-1.5 text-xs font-bold text-sage ring-1 ring-line">
                  Copy
                </button>
                <button type="button" onClick={() => shareInvite(inv)} className="rounded-full bg-card px-3 py-1.5 text-xs font-bold text-sage ring-1 ring-line">
                  Share
                </button>
                <button
                  type="button"
                  aria-label="Revoke invite"
                  onClick={() => revokeInvite.mutate(inv.token)}
                  className="flex size-8 items-center justify-center rounded-full text-muted"
                >
                  <CloseIcon width={14} height={14} />
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </section>

      {/* команда */}
      <section>
        <h3 className="mb-3 font-display text-[22px] font-medium">Teaching Team</h3>
        {team.isPending ? (
          <p className="py-8 text-center text-sm text-muted">Loading…</p>
        ) : team.isError ? (
          <EmptyState title="Couldn't load the team" text={team.error.message} />
        ) : team.data.length === 0 ? (
          <EmptyState title="No teachers yet" text="Add one by @username or send an invite link." />
        ) : (
          <motion.ul initial="initial" animate="animate" transition={{ staggerChildren: 0.05 }} className="space-y-2.5">
            <AnimatePresence initial={false}>
              {team.data.map((m) => (
                <motion.li
                  key={m.userId}
                  layout
                  variants={itemVariants}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="flex items-center gap-3 rounded-[24px] bg-card p-3.5 shadow-soft ring-1 ring-line/60"
                >
                  <Avatar name={`${m.firstName} ${m.lastName ?? ''}`} src={m.photoUrl} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate font-semibold">
                      {m.firstName} {m.lastName ?? ''}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase ${m.role === 'admin' ? 'bg-clay-soft text-clay' : 'bg-sage-soft text-sage'}`}
                      >
                        {m.role}
                      </span>
                    </p>
                    <p className="truncate text-xs text-muted">
                      {m.username ? (
                        <button type="button" onClick={() => openTelegramProfile(m.username!)} className="text-sage">
                          @{m.username}
                        </button>
                      ) : (
                        'no username'
                      )}
                      {' · '}
                      {count(m.upcomingClasses, 'upcoming class', 'upcoming classes')}
                    </p>
                  </div>
                  {!m.locked && (
                    <button
                      type="button"
                      onClick={() => void onRevoke(m)}
                      className="shrink-0 rounded-full bg-bg px-3 py-1.5 text-xs font-bold text-clay ring-1 ring-line"
                    >
                      Remove
                    </button>
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </motion.ul>
        )}
      </section>
    </div>
  );
}
