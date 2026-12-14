/**
 * Переводы интерфейса: английский (источник), русский, иврит (RTL).
 *
 * Каждая фича держит свой словарь рядом с кодом: `defineMessages({ en: {...}, ru: {...}, he: {...} })`.
 * TypeScript требует, чтобы в ru/he были все ключи из en — забытый перевод не соберётся.
 *
 *   const t = useT(msgs);
 *   t('bookSpot')                    // строка
 *   t('spotsLeft', { n: 3 })         // множественное число по правилам языка (Intl.PluralRules)
 *   t('withTeacher', { name: 'Noa' }) // подстановка {name}
 *
 * Вне React (тосты в хуках, lib/*) — translate(msgs, key, vars): берёт текущий язык.
 */
import type { Lang } from '@yoga/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type { Lang };
export const LANGS: readonly Lang[] = ['en', 'he', 'ru'];

/** Названия языков на них самих — так их ищут в переключателе */
export const LANG_NATIVE: Record<Lang, string> = { en: 'English', he: 'עברית', ru: 'Русский' };
/** Короткие метки для карточек занятий */
export const LANG_SHORT: Record<Lang, string> = { en: 'EN', he: 'HE', ru: 'RU' };

/** Локаль для Intl (даты, числа, множественное число) */
export const LOCALES: Record<Lang, string> = { en: 'en-GB', he: 'he-IL', ru: 'ru-RU' };
export const isRtl = (lang: Lang) => lang === 'he';

/** Формы множественного числа (CLDR): ru — one/few/many, he — one/two/other, en — one/other */
export interface Plural {
  one: string;
  other: string;
  two?: string;
  few?: string;
  many?: string;
  zero?: string;
}
export type Msg = string | Plural;
type Dict = Record<string, Msg>;
/** Переводы обязаны повторять форму английского: строка → строка, Plural → Plural */
type Shape<E extends Dict> = { [K in keyof E]: E[K] extends string ? string : Plural };
export type Messages<E extends Dict> = { en: E; ru: Shape<E>; he: Shape<E> };

export function defineMessages<const E extends Dict>(m: { en: E; ru: Shape<E>; he: Shape<E> }): Messages<E> {
  return m as Messages<E>;
}

export type Vars = Record<string, string | number>;

const pluralRules = new Map<Lang, Intl.PluralRules>();
function pluralCategory(lang: Lang, n: number): Intl.LDMLPluralRule {
  let r = pluralRules.get(lang);
  if (!r) {
    r = new Intl.PluralRules(LOCALES[lang]);
    pluralRules.set(lang, r);
  }
  return r.select(n);
}

export function format(msg: Msg | undefined, lang: Lang, vars?: Vars): string {
  if (msg === undefined) return '';
  let s: string;
  if (typeof msg === 'string') s = msg;
  else {
    const n = Number(vars?.n ?? 0);
    s = msg[pluralCategory(lang, n)] ?? msg.other;
  }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/* ---------------- текущий язык ---------------- */

const STORAGE_KEY = 'yoga.lang';

/** Язык до ответа /me: сохранённый выбор → язык Telegram → язык браузера */
export function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && (LANGS as string[]).includes(saved)) return saved as Lang;
  } catch {
    // localStorage может быть недоступен
  }
  const tgCode = (window as { Telegram?: { WebApp?: { initDataUnsafe?: { user?: { language_code?: string } } } } }).Telegram
    ?.WebApp?.initDataUnsafe?.user?.language_code;
  const code = (tgCode ?? navigator.language ?? 'en').toLowerCase();
  if (/^(ru|uk|be)/.test(code)) return 'ru';
  if (/^(he|iw)/.test(code)) return 'he';
  return 'en';
}

/** Модульная копия — для translate() и lib/dates вне React */
let current: Lang = initialLang();
export const currentLang = () => current;
export const currentLocale = () => LOCALES[current];

function applyToDocument(lang: Lang) {
  current = lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtl(lang) ? 'rtl' : 'ltr';
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ничего страшного
  }
}
applyToDocument(current);

export function translate<E extends Dict>(m: Messages<E>, key: keyof E & string, vars?: Vars): string {
  return format(m[current][key] ?? m.en[key], current, vars);
}

/* ---------------- React ---------------- */

interface I18nCtx {
  lang: Lang;
  setLang: (lang: Lang) => void;
}
const Ctx = createContext<I18nCtx>({ lang: current, setLang: () => undefined });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);
  const setLang = useCallback((l: Lang) => {
    applyToDocument(l);
    setLangState(l);
  }, []);
  useEffect(() => applyToDocument(lang), [lang]);
  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  // key: при смене языка дерево перерисовывается целиком (даты из lib/dates читают модульный язык)
  return (
    <Ctx.Provider value={value}>
      <LangKey lang={lang}>{children}</LangKey>
    </Ctx.Provider>
  );
}

function LangKey({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <div key={lang} className="contents">{children}</div>;
}

export const useI18n = () => useContext(Ctx);

export function useT<E extends Dict>(m: Messages<E>) {
  const { lang } = useContext(Ctx);
  return useCallback((key: keyof E & string, vars?: Vars) => format(m[lang][key] ?? m.en[key], lang, vars), [lang, m]);
}
