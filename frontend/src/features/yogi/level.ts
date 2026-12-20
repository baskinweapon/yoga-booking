/** Уровень йога по числу практик (отметка «пришёл» или прошедшая запись). Без three.js — для превью. */

/** Награды = вещи гардероба, открывающиеся на уровне (уровни вариантов — в look.ts) */
export type RewardKey = 'rew_mat' | 'rew_outfit' | 'rew_hair' | 'rew_jewel' | 'rew_gold' | 'rew_mala';

/** Награда открывается на уровне */
export const REWARDS: { level: number; key: RewardKey; icon: string }[] = [
  { level: 2, key: 'rew_mat', icon: '🧘' },
  { level: 3, key: 'rew_outfit', icon: '👕' },
  { level: 4, key: 'rew_hair', icon: '💇' },
  { level: 5, key: 'rew_jewel', icon: '🪷' },
  { level: 6, key: 'rew_gold', icon: '✨' },
  { level: 7, key: 'rew_mala', icon: '📿' },
];

/** Практики для уровня: посещённые занятия + дни с законченной медитацией */
export const practicesOf = (s: { attended: number; meditationDays?: number }) => s.attended + (s.meditationDays ?? 0);

/** Порог уровня L: 0, 1, 3, 6, 10, 15… практик */
export const practicesFor = (level: number) => ((level - 1) * level) / 2;

export function levelFor(practices: number) {
  let level = 1;
  while (practicesFor(level + 1) <= practices) level++;
  const cur = practicesFor(level);
  const next = practicesFor(level + 1);
  return {
    level,
    progress: (practices - cur) / (next - cur),
    toNext: next - practices,
    nextReward: REWARDS.find((r) => r.level > level) ?? null,
  };
}
