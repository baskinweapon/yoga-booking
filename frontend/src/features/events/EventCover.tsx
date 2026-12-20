import type { ClassDto } from '@yoga/shared';
import { useState } from 'react';

/**
 * Обложка мероприятия: фото учителя/студии или, если его нет, мягкий градиент
 * в цвете направления с золотым отблеском и знаком вида (солнце / горы / луна).
 */
export function EventCover({ cls, className = '' }: { cls: ClassDto; className?: string }) {
  const [broken, setBroken] = useState(false);
  const color = cls.style.color ?? 'var(--app-sage)';
  if (cls.coverUrl && !broken) {
    return (
      <div className={`relative overflow-hidden bg-sand ${className}`}>
        <img src={cls.coverUrl} alt="" className="size-full object-cover" onError={() => setBroken(true)} loading="lazy" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/5 to-transparent" />
      </div>
    );
  }
  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{
        background: `radial-gradient(120% 90% at 85% 10%, color-mix(in srgb, var(--app-gold) 55%, transparent), transparent 60%),
          linear-gradient(160deg, color-mix(in srgb, ${color} 85%, var(--app-bg)) 0%, color-mix(in srgb, ${color} 35%, var(--app-bg)) 100%)`,
      }}
    >
      <KindArt kind={cls.kind} />
    </div>
  );
}

function KindArt({ kind }: { kind: ClassDto['kind'] }) {
  const common = 'absolute -bottom-3 end-2 h-[78%] text-white/35';
  if (kind === 'retreat') {
    // горы и солнце
    return (
      <svg viewBox="0 0 120 80" className={common} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinejoin="round" aria-hidden>
        <circle cx="86" cy="22" r="10" />
        <path d="M4 78 38 30l18 24 14-16 46 40" />
      </svg>
    );
  }
  if (kind === 'special') {
    // луна и волны
    return (
      <svg viewBox="0 0 120 80" className={common} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden>
        <path d="M84 8a18 18 0 1 0 18 24 14 14 0 0 1-18-24z" />
        <path d="M6 60c10-6 20-6 30 0s20 6 30 0 20-6 30 0 14 4 20 2M6 74c10-6 20-6 30 0s20 6 30 0 20-6 30 0 14 4 20 2" />
      </svg>
    );
  }
  // воркшоп — лотос
  return (
    <svg viewBox="0 0 120 80" className={common} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinejoin="round" aria-hidden>
      <path d="M60 70c-10-10-12-26 0-44 12 18 10 34 0 44z" />
      <path d="M60 70c-14-2-28-12-30-30 14 2 24 10 30 30zM60 70c14-2 28-12 30-30-14 2-24 10-30 30z" />
      <path d="M20 72h80" strokeLinecap="round" />
    </svg>
  );
}
