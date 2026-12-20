/**
 * Каталог внешности йога. id сохраняются на сервере (users.yogi_look), поэтому их не переименовываем.
 * level — с какого уровня вариант открыт (уровни — см. level.ts).
 */
import type { YogiLook } from '@yoga/shared';

export type LookSlot = keyof YogiLook;

export interface LookOption {
  id: string;
  level: number;
  /** Цвет (для образцов и материалов) */
  color?: string;
}

const C = (id: string, color: string, level = 1): LookOption => ({ id, color, level });
const S = (id: string, level = 1): LookOption => ({ id, level });

const CLOTH: LookOption[] = [
  C('sage', '#8ea58f'),
  C('charcoal', '#3c3a36'),
  C('sand', '#d9cbb3'),
  C('white', '#f1ede6'),
  C('clay', '#c47d5b', 3),
  C('lavender', '#a99bc4', 3),
  C('ocean', '#4f7d8c', 3),
  C('gold', '#c9a14a', 6),
  C('plum', '#7a4f6e', 11),
  C('moss', '#6f7f4f', 11),
  C('rose', '#d9a3a8', 21),
  C('midnight', '#2f3a55', 21),
  C('saffron', '#e0a33a', 28),
  C('emerald', '#3f7d5f', 28),
];

export const CATALOG: Record<LookSlot, LookOption[]> = {
  body: [S('female'), S('male')],
  skin: [C('porcelain', '#f3d7c2'), C('light', '#e9c3a4'), C('honey', '#d9a77f'), C('tan', '#b9825a'), C('brown', '#8d5a3b'), C('deep', '#5e3a26')],
  hair: [S('bun'), S('ponytail'), S('short'), S('long'), S('crew'), S('quiff'), S('braid', 4), S('curly', 4), S('twinbuns', 4)],
  hairColor: [
    C('espresso', '#3a2a22'),
    C('black', '#1c1a19'),
    C('chestnut', '#6b3f26'),
    C('auburn', '#8c3b22'),
    C('blonde', '#c9a46a'),
    C('silver', '#c9c5bf', 4),
    C('rose', '#d99aa8', 4),
    C('copper', '#a5532c', 14),
    C('platinum', '#e3dccd', 14),
    C('lilac', '#b8a2d6', 26),
    C('teal', '#4f8f8c', 26),
  ],
  top: [S('tank'), S('tee'), S('long'), S('crop', 3)],
  topColor: CLOTH,
  bottom: [S('leggings'), S('shorts'), S('flare', 3)],
  bottomColor: CLOTH,
  accessory: [
    S('none'),
    S('glasses'),
    S('headband', 2),
    S('earrings', 5),
    S('flower', 5),
    S('crown', 15),
    S('goldband', 22),
  ],
  jewelry: [
    S('none'),
    S('bracelets', 3),
    S('anklets', 6),
    S('mala', 7),
    S('choker', 9),
    S('bangles', 12),
    S('armbands', 17),
    S('goldmala', 25),
  ],
  decor: [
    S('none'),
    S('candles', 10),
    S('bowl', 13),
    S('incense', 16),
    S('plant', 18),
    S('crystals', 20),
    S('lanterns', 24),
    S('petals', 29),
    S('goldlotus', 30),
  ],
  eyeColor: [
    C('brown', '#5a3820'),
    C('hazel', '#7a6230'),
    C('green', '#55703e'),
    C('blue', '#4d77a0'),
    C('gray', '#717c84'),
    C('amber', '#a8692a', 3),
    C('violet', '#7a62a8', 5),
    C('gold', '#c08a2a', 23),
    C('teal', '#3e8a86', 23),
  ],
  eyes: [S('round'), S('almond'), S('sleepy', 2), S('sparkle', 3), S('lashes', 4)],
  brows: [S('soft'), S('straight'), S('arched', 2), S('bold', 3)],
  facial: [S('none'), S('stubble'), S('mustache', 2), S('beard', 3)],
  mouth: [S('soft'), S('smile'), S('calm'), S('open', 3), S('cat', 5)],
  mat: [C('sage', '#9db39b'), C('sand', '#d8c7a6'), C('charcoal', '#4a4842'), C('sunset', '#e39a7a', 2), C('lavender', '#b7a8d6', 2), C('gold', '#d4b25e', 6), C('terracotta', '#c9805e', 8), C('ocean', '#6f97a6', 8), C('indigo', '#4c5a8a', 19), C('blossom', '#e8b9c2', 19), C('pearl', '#ece6dc', 27), C('night', '#2b3040', 27)],
};

export const DEFAULT_LOOK: YogiLook = {
  skin: 'light',
  hair: 'bun',
  hairColor: 'espresso',
  top: 'tank',
  topColor: 'sage',
  bottom: 'leggings',
  bottomColor: 'charcoal',
  accessory: 'none',
  mat: 'sage',
  eyes: 'round',
  eyeColor: 'brown',
  brows: 'soft',
  mouth: 'soft',
  body: 'female',
  facial: 'none',
  jewelry: 'none',
  decor: 'none',
};

export const SLOTS = Object.keys(DEFAULT_LOOK) as LookSlot[];

/** Номер варианта в каталоге (для шейдера лица) */
export const optionIndex = (slot: LookSlot, id: string | undefined) => Math.max(0, CATALOG[slot].findIndex((o) => o.id === id));

export const option = (slot: LookSlot, id: string) => CATALOG[slot].find((o) => o.id === id);

/** Сохранённое + значения по умолчанию; неизвестные и закрытые по уровню варианты — по умолчанию */
export function resolveLook(saved: Partial<YogiLook> | null | undefined, level = Infinity): YogiLook {
  const out = { ...DEFAULT_LOOK };
  // до 7-го уровня украшения носили в слоте «Аксессуар» — переносим в свой слот
  if (saved && !saved.jewelry && saved.accessory && option('jewelry', saved.accessory)) saved = { ...saved, jewelry: saved.accessory, accessory: 'none' };
  for (const slot of SLOTS) {
    const id = saved?.[slot];
    const o = id ? option(slot, id) : undefined;
    if (o && o.level <= level) out[slot] = o.id;
  }
  return out;
}

export const colorOf = (slot: LookSlot, id: string | undefined) => option(slot, id ?? '')?.color ?? option(slot, DEFAULT_LOOK[slot]!)!.color!;
