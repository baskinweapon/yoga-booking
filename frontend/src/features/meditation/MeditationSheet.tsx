/** Выбор медитации: музыка (с прослушиванием), время, ритм дыхания. */
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Chip } from "../../components/ui/Chip";
import { Sheet } from "../../components/ui/Sheet";
import { useT } from "../../i18n/core";
import { haptic } from "../../lib/telegram";
import { sound, TRACKS } from "./audio";
import { BREATH_IDS } from "./breath";
import { medMsgs } from "./messages";
import { DURATIONS, saveSettings, type MedSettings } from "./settings";

type Key = keyof typeof medMsgs.en;

export function MeditationSheet({
  initial,
  onClose,
  onStart,
}: {
  initial: MedSettings;
  onClose: () => void;
  /** origin — центр кнопки «Начать» (оттуда экран начнёт рассыпаться) */
  onStart: (s: MedSettings, origin: { x: number; y: number }) => Promise<void>;
}) {
  const t = useT(medMsgs);
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState(false);
  const startBtn = useRef<HTMLButtonElement>(null);

  const set = (patch: Partial<MedSettings>) => {
    haptic.select();
    const next = { ...s, ...patch };
    setS(next);
    saveSettings(next);
    if (patch.track) {
      if (patch.track === "silence") sound.stopMusic(1.2);
      else sound.play(patch.track, 0.7, 1.5);
    }
  };

  const start = async () => {
    if (busy) return;
    setBusy(true);
    haptic.medium();
    const r = startBtn.current!.getBoundingClientRect();
    try {
      await onStart(s, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    } finally {
      setBusy(false);
    }
  };

  // прослушать выбранную музыку сразу
  useEffect(() => {
    if (s.track === "silence") sound.stopMusic(1.2);
    else sound.play(s.track, 0.7, 1.5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <Sheet
      onClose={onClose}
      header={
        <div className="pb-3">
          <h2 className="font-display text-[26px] leading-tight font-medium text-ink">
            🪷 {t("title")}
          </h2>
          <p className="mt-1 text-[13px] leading-snug text-muted">
            {t("subtitle")}
          </p>
        </div>
      }
    >
      <div className="space-y-5 pt-1">
        <section>
          <h3 className="mb-2 text-xs font-extrabold tracking-wide text-muted uppercase">
            {t("music")}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {TRACKS.map((tr) => {
              const on = s.track === tr.id;
              return (
                <motion.button
                  key={tr.id}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => set({ track: tr.id })}
                  aria-pressed={on}
                  className={`flex items-center gap-2.5 rounded-2xl px-3 py-3 text-start ring-1 transition-colors ${
                    on ? "bg-sage text-on-sage ring-sage" : "bg-bg text-ink ring-transparent neu-sm"
                  }`}
                >
                  <span className="text-xl" aria-hidden>
                    {tr.icon}
                  </span>
                  <span className="text-[13px] leading-tight font-bold">
                    {t(`track_${tr.id}` as Key)}
                  </span>
                  {on && tr.id !== "silence" && <Equalizer />}
                </motion.button>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-extrabold tracking-wide text-muted uppercase">
            {t("duration")}
          </h3>
          <div className="flex flex-wrap gap-2">
            {DURATIONS.map((m) => (
              <Chip
                key={m}
                group="med-min"
                active={s.minutes === m}
                onClick={() => set({ minutes: m })}
              >
                {t("min", { n: m })}
              </Chip>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-extrabold tracking-wide text-muted uppercase">
            {t("breath")}
          </h3>
          <div className="flex flex-wrap gap-2">
            {BREATH_IDS.map((b) => (
              <Chip
                key={b}
                group="med-breath"
                active={s.breath === b}
                onClick={() => set({ breath: b })}
              >
                {t(`breath_${b}` as Key)}
              </Chip>
            ))}
          </div>
          <label className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-bg px-3.5 py-3 neu-sm">
            <span className="text-[13px] font-bold text-ink">
              🌬️ {t("breathSound")}
            </span>
            <input
              type="checkbox"
              checked={s.breathSound}
              onChange={(e) => set({ breathSound: e.target.checked })}
              className="size-5 accent-[var(--color-sage)]"
            />
          </label>
        </section>

        <motion.button
          ref={startBtn}
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={start}
          disabled={busy}
          className="relative w-full overflow-hidden rounded-2xl bg-gradient-to-r from-[#3d5a4c] via-[#567a66] to-[#a58a5c] px-5 py-4 text-[16px] font-extrabold text-white shadow-soft"
        >
          {t("start")}
        </motion.button>
      </div>
    </Sheet>,
    document.body,
  );
}

/** Три полоски, «играет» */
function Equalizer() {
  return (
    <span className="ms-auto flex h-3.5 items-end gap-[2px]" aria-hidden>
      {[0, 0.2, 0.4].map((d) => (
        <motion.span
          key={d}
          className="w-[3px] rounded-full bg-current"
          animate={{ height: ["30%", "100%", "45%", "80%", "30%"] }}
          transition={{
            duration: 1.4,
            repeat: Infinity,
            delay: d,
            ease: "easeInOut",
          }}
        />
      ))}
    </span>
  );
}
