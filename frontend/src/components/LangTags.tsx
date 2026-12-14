import type { Lang } from '@yoga/shared';
import { LANG_NATIVE, LANG_SHORT } from '../i18n/core';

/** Языки, на которых ведётся занятие: «EN · RU» — компактно в карточке. */
export function LangTags({ langs, className = '' }: { langs: Lang[]; className?: string }) {
  if (!langs.length) return null;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-md bg-bg px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-muted ring-1 ring-line ${className}`}
      title={langs.map((l) => LANG_NATIVE[l]).join(' · ')}
      aria-label={langs.map((l) => LANG_NATIVE[l]).join(', ')}
    >
      {langs.map((l, i) => (
        <span key={l} dir="ltr">
          {i > 0 && <span className="px-0.5 opacity-50">·</span>}
          {LANG_SHORT[l]}
        </span>
      ))}
    </span>
  );
}

/** «English · Русский» — для раскрытой карточки */
export const langNames = (langs: Lang[]) => langs.map((l) => LANG_NATIVE[l]).join(' · ');
