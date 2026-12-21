/** Выбор медитации: музыка (с прослушиванием), время, ритм дыхания. */
import { motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Segmented, Toggle } from "../../components/ui/Form";
import { LotusIcon } from "../../components/ui/Icons";
import { Sheet } from "../../components/ui/Sheet";
import { useT } from "../../i18n/core";
import { haptic } from "../../lib/telegram";
import { sound, TRACKS } from "./audio";
import { BREATH_IDS } from "./breath";
import { medMsgs } from "./messages";
import { DURATIONS, saveSettings, type MedSettings } from "./settings";

type Key = keyof typeof medMsgs.en;

/** Выбранная карточка — «вдавлена» и с мягкой рамкой, как активный чип */
const cardOn = "neu-in bg-sage-soft text-sage-ink ring-1 ring-sage/45 ring-inset";
const cardOff = "neu-sm bg-bg text-ink";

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
            {t("title")}
          </h2>
          <p className="mt-1 text-[13px] leading-snug text-muted">
            {t("subtitle")}
          </p>
        </div>
      }
    >
      <div className="space-y-6 pt-1 pb-1">
        <section>
          <SectionTitle>{t("music")}</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            {TRACKS.map((tr) => {
              const on = s.track === tr.id;
              return (
                <motion.button
                  key={tr.id}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => set({ track: tr.id })}
                  aria-pressed={on}
                  className={`flex min-h-[60px] items-center gap-2.5 rounded-2xl px-3 py-2.5 text-start transition-colors ${on ? cardOn : cardOff}`}
                >
                  <span
                    className={`flex size-9 shrink-0 items-center justify-center rounded-full text-lg ${on ? "bg-bg/50" : "neu-in-sm bg-bg"}`}
                    aria-hidden
                  >
                    {tr.icon}
                  </span>
                  <span className="min-w-0 flex-1 text-[13px] leading-tight font-bold">
                    {t(`track_${tr.id}` as Key)}
                  </span>
                  {on && tr.id !== "silence" && <Equalizer />}
                </motion.button>
              );
            })}
          </div>
        </section>

        <section>
          <SectionTitle>{t("duration")}</SectionTitle>
          <Segmented
            group="med-min"
            value={String(s.minutes)}
            onChange={(v) => set({ minutes: Number(v) })}
            options={DURATIONS.map((m) => ({
              value: String(m),
              label: t("min", { n: m }),
            }))}
          />
        </section>

        <section>
          <SectionTitle>{t("breath")}</SectionTitle>
          <div className="grid grid-cols-3 gap-3">
            {BREATH_IDS.map((b) => {
              const on = s.breath === b;
              const [name, pattern] = splitBreath(t(`breath_${b}` as Key));
              return (
                <motion.button
                  key={b}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => set({ breath: b })}
                  aria-pressed={on}
                  className={`flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl px-1.5 py-3 text-center transition-colors ${on ? cardOn : cardOff}`}
                >
                  <span className="font-display text-[18px] leading-none font-medium whitespace-nowrap tabular-nums">
                    {pattern}
                  </span>
                  <span
                    className={`max-w-full text-[11px] leading-tight font-semibold break-words ${on ? "" : "text-muted"}`}
                  >
                    {name}
                  </span>
                </motion.button>
              );
            })}
          </div>
          <div className="mt-3">
            <Toggle
              checked={s.breathSound}
              onChange={(v) => set({ breathSound: v })}
              label={t("breathSound")}
            />
          </div>
        </section>

        <motion.button
          ref={startBtn}
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={start}
          disabled={busy}
          className="neu-sm flex w-full items-center justify-center gap-2.5 rounded-2xl bg-sage px-5 py-4 text-[16px] font-bold text-on-sage disabled:opacity-70"
        >
          <LotusIcon className="size-5" aria-hidden />
          {t("start")}
        </motion.button>
      </div>
    </Sheet>,
    document.body,
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2.5 text-xs font-extrabold tracking-wide text-muted uppercase">
      {children}
    </h3>
  );
}

/** «Успокаивающее 4–6» → ["Успокаивающее", "4–6"]: ритм крупно, название под ним */
function splitBreath(label: string): [string, string] {
  const i = label.lastIndexOf(" ");
  return i > 0 ? [label.slice(0, i), label.slice(i + 1)] : [label, ""];
}

/** Три полоски, «играет» */
function Equalizer() {
  return (
    <span className="flex h-3.5 shrink-0 items-end gap-[2px]" aria-hidden>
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
