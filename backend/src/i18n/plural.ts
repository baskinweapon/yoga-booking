import type { Lang } from '../db/schema.js';

const rules = new Map<Lang, Intl.PluralRules>();

/** Выбор формы по Intl.PluralRules; если нужной категории нет — берётся other. */
export function plural(lang: Lang, n: number, forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }): string {
  let r = rules.get(lang);
  if (!r) {
    r = new Intl.PluralRules(lang);
    rules.set(lang, r);
  }
  return forms[r.select(n)] ?? forms.other;
}
