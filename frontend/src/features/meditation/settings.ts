/** Последний выбор медитации и музыка на вкладке «Йог» — запоминаются на устройстве. */
import type { TrackId } from "./audio";
import type { BreathId } from "./breath";

export interface MedSettings {
  track: TrackId;
  minutes: number;
  breath: BreathId;
  breathSound: boolean;
}

export const DURATIONS = [3, 5, 10, 15, 20] as const;
const DEFAULTS: MedSettings = {
  track: "bowls",
  minutes: 5,
  breath: "calm",
  breathSound: true,
};
const KEY = "yogi.meditation";
const MUSIC_KEY = "yogi.music";

export function loadSettings(): MedSettings {
  try {
    const s = JSON.parse(
      localStorage.getItem(KEY) ?? "null",
    ) as Partial<MedSettings> | null;
    return { ...DEFAULTS, ...s };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: MedSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* приватный режим */
  }
}

/** Фоновая музыка на вкладке «Йог» (по умолчанию включена) */
export const musicOn = () => localStorage.getItem(MUSIC_KEY) !== "off";
export const setMusicOn = (on: boolean) => {
  try {
    localStorage.setItem(MUSIC_KEY, on ? "on" : "off");
  } catch {
    /* ignore */
  }
};
