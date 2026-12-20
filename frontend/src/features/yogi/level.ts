/** Уровень йога по числу практик (отметка «пришёл» или прошедшая запись). Без three.js — для превью. */

/** Награды = вещи гардероба, открывающиеся на уровне (уровни вариантов — в look.ts) */
export type RewardKey =
  | 'rew_mat'
  | 'rew_outfit'
  | 'rew_hair'
  | 'rew_jewel'
  | 'rew_gold'
  | 'rew_mala'
  | 'rew_mats2'
  | 'rew_choker'
  | 'rew_candles'
  | 'rew_colors'
  | 'rew_bangles'
  | 'rew_bowl'
  | 'rew_haircolor'
  | 'rew_crown'
  | 'rew_incense'
  | 'rew_armbands'
  | 'rew_plant'
  | 'rew_mats3'
  | 'rew_crystals'
  | 'rew_colors2'
  | 'rew_goldband'
  | 'rew_eyes'
  | 'rew_lanterns'
  | 'rew_goldmala'
  | 'rew_haircolor2'
  | 'rew_mats4'
  | 'rew_colors3'
  | 'rew_petals'
  | 'rew_lotus';

/** Награда открывается на уровне */
export const REWARDS: { level: number; key: RewardKey; icon: string }[] = [
  { level: 2, key: 'rew_mat', icon: '🧘' },
  { level: 3, key: 'rew_outfit', icon: '👕' },
  { level: 4, key: 'rew_hair', icon: '💇' },
  { level: 5, key: 'rew_jewel', icon: '🪷' },
  { level: 6, key: 'rew_gold', icon: '✨' },
  { level: 7, key: 'rew_mala', icon: '📿' },
  { level: 8, key: 'rew_mats2', icon: '🎨' },
  { level: 9, key: 'rew_choker', icon: '🌙' },
  { level: 10, key: 'rew_candles', icon: '🕯️' },
  { level: 11, key: 'rew_colors', icon: '👚' },
  { level: 12, key: 'rew_bangles', icon: '💫' },
  { level: 13, key: 'rew_bowl', icon: '🔔' },
  { level: 14, key: 'rew_haircolor', icon: '💇' },
  { level: 15, key: 'rew_crown', icon: '🌸' },
  { level: 16, key: 'rew_incense', icon: '🪔' },
  { level: 17, key: 'rew_armbands', icon: '💪' },
  { level: 18, key: 'rew_plant', icon: '🪴' },
  { level: 19, key: 'rew_mats3', icon: '🧘' },
  { level: 20, key: 'rew_crystals', icon: '🔮' },
  { level: 21, key: 'rew_colors2', icon: '👘' },
  { level: 22, key: 'rew_goldband', icon: '👑' },
  { level: 23, key: 'rew_eyes', icon: '👁️' },
  { level: 24, key: 'rew_lanterns', icon: '🏮' },
  { level: 25, key: 'rew_goldmala', icon: '📿' },
  { level: 26, key: 'rew_haircolor2', icon: '💜' },
  { level: 27, key: 'rew_mats4', icon: '🌌' },
  { level: 28, key: 'rew_colors3', icon: '🧡' },
  { level: 29, key: 'rew_petals', icon: '🌹' },
  { level: 30, key: 'rew_lotus', icon: '🪷' },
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
