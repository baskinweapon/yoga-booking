/** Портрет йога (поза лотоса) для карточки на главной: снимок 3D-сцены, кэш в localStorage. k — внешность, для которой снят */
export const THUMB_KEY = "yogi.thumb.v2";

export function readThumb(): { k: string; url: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(THUMB_KEY) ?? "null") as { k?: unknown; url?: unknown } | null;
    return v && typeof v.k === "string" && typeof v.url === "string" ? { k: v.k, url: v.url } : null;
  } catch {
    return null;
  }
}
