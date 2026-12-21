import type { AsanaLevel, ClassLevel } from '@yoga/shared';
import { useState } from 'react';
import { translate, useT } from '../i18n/core';
import { componentMsgs } from './messages';

/** Фото преподавателя или инициалы на тёплом фоне. */
export function Avatar({ name, src, size = 40 }: { name: string; src?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-sage-soft font-display font-medium text-sage-ink ring-2 ring-card"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {src && !broken ? (
        <img src={src} alt={name} className="size-full object-cover" onError={() => setBroken(true)} />
      ) : (
        initials
      )}
    </span>
  );
}

const LEVEL_BARS: Record<ClassLevel, number> = { all: 0, beginner: 1, intermediate: 2, advanced: 3 };

/** Название уровня на языке интерфейса (вне React) */
export const levelLabel = (l: ClassLevel | AsanaLevel) => translate(componentMsgs, `level_${l}`);

/** Уровень с «лесенкой» из трёх столбиков. */
export function LevelBadge({ level, className = '' }: { level: ClassLevel | AsanaLevel; className?: string }) {
  const t = useT(componentMsgs);
  const bars = LEVEL_BARS[level];
  const label = t(`level_${level}`);
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${className}`}>
      <span className="flex h-3 items-end gap-[2px]" aria-hidden>
        {[1, 2, 3].map((b) => (
          <span
            key={b}
            className={`w-[3px] rounded-full ${bars === 0 || b <= bars ? 'bg-current' : 'bg-current opacity-25'}`}
            style={{ height: 4 + b * 2.5 }}
          />
        ))}
      </span>
      {label}
    </span>
  );
}
