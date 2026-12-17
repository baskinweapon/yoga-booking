/**
 * Полноэкранная медитация: экран рассыпается в частицы → из них собирается йог,
 * он садится и дышит в выбранном ритме (звук дыхания подсказывает вдох и выдох).
 * Досидели до конца — сервер засчитывает практику (одна медитация в день).
 */
import type { MeDto } from "@yoga/shared";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFinishMeditation } from "../../api/hooks";
import { useT } from "../../i18n/core";
import { confirmDialog, haptic } from "../../lib/telegram";
import type { YogiStage } from "../yogi/stage";
import { levelFor, practicesOf } from "../yogi/level";
import { sound } from "./audio";
import { breathAt, type BreathPhase } from "./breath";
import { runDissolve } from "./dissolve";
import { medMsgs } from "./messages";
import type { MedSettings } from "./settings";

/** Кадр медитации: сидящий йог крупно, чуть ниже центра */
const FOCUS = { y: 0.27, zoom: 0.6 };
const DEEP = "#121a16";

export interface MeditationRun {
  settings: MedSettings;
  origin: { x: number; y: number };
  snapshot: HTMLCanvasElement | null;
  fromColor: string;
  /** id сессии на сервере; null — не удалось начать (практика не засчитается) */
  sessionId: Promise<number | null>;
}

type Phase = "intro" | "sit" | "done";

export function MeditationOverlay({
  run,
  stage,
  home,
  me,
  onClose,
}: {
  run: MeditationRun;
  stage: YogiStage;
  /** Куда вернуть 3D-сцену после медитации */
  home: HTMLElement;
  me: MeDto;
  onClose: () => void;
}) {
  const t = useT(medMsgs);
  const layer = useRef<HTMLDivElement>(null);
  const stageBox = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("intro");
  const [deep, setDeep] = useState(false);
  const [stageOn, setStageOn] = useState(false);
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [left, setLeft] = useState(run.settings.minutes * 60);
  const [breath, setBreath] = useState<{ phase: BreathPhase; value: number }>({
    phase: "in",
    value: 0,
  });
  const [result, setResult] = useState<{
    kind: "counted" | "already" | "offline";
    levelUp: number | null;
  } | null>(null);
  const finish = useFinishMeditation();
  const breathStart = useRef(0);
  const total = run.settings.minutes * 60;
  const reduced =
    typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  // 1. сцена медитации, снимки «с йогом / без», запуск частиц — до первой отрисовки
  useLayoutEffect(() => {
    const box = stageBox.current!;
    stage.attachTo(box);
    stage.setAuto(false);
    stage.setFocus(FOCUS);
    stage.pinAzimuth(0);
    // во время перехода йог неподвижен — иначе частицы и живая модель разойдутся
    stage.setBreath(() => 0.5, 1);
    stage.setPose("sukhasana", true, true);
    stage.settleCamera();
    const withYogi = stage.capture(true);
    const silhouette = stage.captureMask();
    const withoutYogi = stage.capture(false);
    let cancel = () => {};
    if (reduced) {
      setStageOn(true);
      setDeep(true);
      const id = setTimeout(() => begin(), 900);
      cancel = () => clearTimeout(id);
    } else {
      stage.setRigVisible(false);
      const deepen = setTimeout(() => setDeep(true), 500);
      const stop = runDissolve({
        host: layer.current!,
        from: run.snapshot,
        fromColor: run.fromColor,
        withYogi,
        withoutYogi,
        silhouette,
        origin: run.origin,
        onBackground: () => setStageOn(true),
        onYogi: () => stage.setRigVisible(true),
        onDone: begin,
      });
      cancel = () => {
        clearTimeout(deepen);
        stop();
      };
    }
    return () => {
      cancel();
      // сцена — обратно на вкладку
      stage.setRigVisible(true);
      stage.setBreath(null);
      stage.setFocus(null);
      stage.pinAzimuth(null);
      stage.attachTo(home);
      stage.setPose("tadasana", true);
      stage.setAuto(true);
      sound.stopBreath();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. начало: колокол, дыхание (звук и тело в одном ритме)
  function begin() {
    setPhase("sit");
    haptic.soft();
    sound.bell(1);
    breathStart.current = sound.time + 1.2;
    if (run.settings.breathSound)
      sound.startBreath(run.settings.breath, breathStart.current);
    // из неподвижного положения плавно входим в ритм к первому вдоху
    stage.setBreath(() => {
      const t = sound.time - breathStart.current;
      if (t < 0) return 0.5 * Math.min(1, -t / 1.2);
      return breathAt(t, run.settings.breath).value;
    }, 1.9);
  }

  // экран не гаснет
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: {
        request(t: "screen"): Promise<{ release(): Promise<void> }>;
      };
    };
    nav.wakeLock?.request("screen").then(
      (l) => (lock = l),
      () => {},
    );
    return () => void lock?.release().catch(() => {});
  }, []);

  // 3. таймер и подсказка дыхания
  useEffect(() => {
    if (phase !== "sit" || paused) return;
    let raf = 0;
    let last = performance.now();
    let acc = total - left;
    const tick = (now: number) => {
      acc += Math.min(2, (now - last) / 1000);
      last = now;
      const remain = Math.max(0, total - acc);
      setLeft(remain);
      const b = breathAt(
        Math.max(0, sound.time - breathStart.current),
        run.settings.breath,
      );
      setBreath((p) =>
        p.phase === b.phase && Math.abs(p.value - b.value) < 0.02
          ? p
          : { phase: b.phase, value: b.value },
      );
      if (remain <= 0) {
        void complete();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, paused]);

  async function complete() {
    setPhase("done");
    haptic.success();
    sound.stopBreath();
    sound.bell(3);
    stage.setBreath(null);
    const before = levelFor(practicesOf(me.stats)).level;
    const id = await run.sessionId;
    if (id === null) return setResult({ kind: "offline", levelUp: null });
    try {
      const r = await finish.mutateAsync(id);
      const after = levelFor(practicesOf(r.stats)).level;
      setResult({
        kind: r.counted ? "counted" : "already",
        levelUp: after > before ? after : null,
      });
    } catch {
      setResult({ kind: "offline", levelUp: null });
    }
  }

  const togglePause = () => {
    haptic.tap();
    if (paused) sound.resume();
    else sound.pause();
    setPaused(!paused);
  };

  const close = async (early: boolean) => {
    if (early && !(await confirmDialog(t("endEarly")))) return;
    haptic.soft();
    if (paused) sound.resume();
    setLeaving(true);
    setTimeout(onClose, 650);
  };

  const mm = Math.floor(Math.ceil(left) / 60);
  const ss = String(Math.ceil(left) % 60).padStart(2, "0");
  const word =
    breath.phase === "in"
      ? t("inhale")
      : breath.phase === "out"
        ? t("exhale")
        : t("hold");

  return createPortal(
    <motion.div
      ref={layer}
      className="fixed inset-0 z-[90] overflow-hidden select-none"
      style={{
        backgroundColor: deep ? DEEP : run.fromColor,
        transition: "background-color 1.8s ease",
      }}
      animate={{ opacity: leaving ? 0 : 1 }}
      transition={{ duration: 0.6 }}
    >
      <div
        ref={stageBox}
        className="pointer-events-none absolute inset-0"
        style={{ opacity: stageOn ? 1 : 0, transition: "opacity 1.1s ease" }}
      />
      {/* мягкое затемнение сверху и снизу — под текст */}
      <div
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.35),transparent_22%,transparent_70%,rgb(0_0_0/0.45))]"
        style={{
          opacity: phase === "intro" ? 0 : 1,
          transition: "opacity 1.2s",
        }}
      />

      <AnimatePresence>
        {phase !== "intro" && (
          <motion.div
            key="ui"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1.2 }}
            className="absolute inset-0 flex flex-col items-center justify-between px-6 pt-[max(env(safe-area-inset-top),28px)] pb-[max(env(safe-area-inset-bottom),28px)] text-white"
          >
            <div className="text-center">
              <p className="text-[12px] font-bold tracking-[0.25em] text-white/70 uppercase">
                {t("title")}
              </p>
              <p className="mt-1 font-display text-[44px] leading-none font-light tabular-nums [text-shadow:0_2px_18px_rgb(0_0_0/0.35)]">
                {mm}:{ss}
              </p>
            </div>

            {phase === "sit" && (
              <div className="flex flex-col items-center gap-5">
                {/* круг дыхания */}
                <div className="relative grid size-16 place-items-center">
                  <span
                    className="absolute inset-0 rounded-full bg-white/15 ring-1 ring-white/40"
                    style={{
                      transform: `scale(${0.55 + breath.value * 0.45})`,
                    }}
                  />
                  <span className="size-1.5 rounded-full bg-white/80" />
                </div>
                <AnimatePresence mode="wait">
                  <motion.p
                    key={breath.phase}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: paused ? 0.4 : 0.9, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.6 }}
                    className="font-display text-[22px] italic [text-shadow:0_2px_12px_rgb(0_0_0/0.4)]"
                  >
                    {paused ? t("pause") : word}
                  </motion.p>
                </AnimatePresence>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={togglePause}
                    className="rounded-full bg-white/15 px-5 py-2.5 text-[14px] font-bold ring-1 ring-white/30 backdrop-blur"
                  >
                    {paused ? `▶ ${t("resume")}` : `❚❚ ${t("pause")}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => close(true)}
                    className="rounded-full bg-white/10 px-5 py-2.5 text-[14px] font-bold text-white/85 ring-1 ring-white/20 backdrop-blur"
                  >
                    {t("end")}
                  </button>
                </div>
              </div>
            )}

            {phase === "done" && (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.4 }}
                className="w-full max-w-sm rounded-[28px] bg-white/12 p-5 text-center ring-1 ring-white/25 backdrop-blur-md"
              >
                <p className="font-display text-[28px] font-medium">
                  {t("doneTitle")}
                </p>
                <p className="mt-1 text-sm text-white/75">
                  {t("min", { n: run.settings.minutes })}
                </p>
                <p className="mt-3 text-[15px] font-bold">
                  {result === null
                    ? "…"
                    : result.kind === "counted"
                      ? `🪷 ${t("doneCounted")}`
                      : result.kind === "already"
                        ? t("doneAlready")
                        : t("doneOffline")}
                </p>
                {result?.levelUp && (
                  <p className="mt-2 text-[17px] font-extrabold text-[#ffe2a8]">
                    ✨ {t("levelUp", { n: result.levelUp })}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => close(false)}
                  className="mt-5 w-full rounded-2xl bg-white px-5 py-3.5 text-[15px] font-extrabold text-[#1d2a22]"
                >
                  {t("close")}
                </button>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>,
    document.body,
  );
}
