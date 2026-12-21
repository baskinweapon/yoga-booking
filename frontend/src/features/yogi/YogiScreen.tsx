/**
 * Вкладка «Мой йог»: 3D-йог делает асаны, уровень растёт с практиками в студии.
 * Грузится лениво (React.lazy) — three.js не попадает в основной бандл.
 */
import type { MeDto } from "@yoga/shared";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n/core";
import { haptic } from "../../lib/telegram";
import { levelFor, practicesOf, REWARDS } from "./level";
import { startMeditation } from "../../api/hooks";
import { sound } from "../meditation/audio";
import { snapshotScreen } from "../meditation/dissolve";
import {
  MeditationOverlay,
  type MeditationRun,
} from "../meditation/MeditationOverlay";
import { MeditationSheet } from "../meditation/MeditationSheet";
import { medMsgs } from "../meditation/messages";
import {
  loadSettings,
  musicOn,
  setMusicOn,
  type MedSettings,
} from "../meditation/settings";
import { LookEditor } from "./LookEditor";
import { resolveLook } from "./look";
import { createMannequin } from "./mannequin";
import { yogiMsgs } from "./messages";
import { POSES } from "./poses";
import { readThumb, THUMB_KEY } from "./thumb";
import { CheckIcon, LotusIcon } from "../../components/ui/Icons";

/** Сколько наград видно в свёрнутом блоке (3 ряда по 3) */
const SHOWN = 9;
import { YogiStage } from "./stage";
import { loadVrmRig } from "./vrmRig";

type YogiKey = keyof typeof yogiMsgs.en;

/** Аватар по умолчанию: положите VRM из VRoid Studio в frontend/public/avatars/yogi.vrm */
/** Камера редактора внешности по вкладкам */
const FOCUS = {
  look: { y: 0.86, zoom: 0.42 },
  face: { y: 0.9, zoom: 0.24 },
  clothes: { y: 0.5, zoom: 0.92 },
  mat: { y: 0.2, zoom: 1.05 },
} as const;

const DEFAULT_VRM = `${import.meta.env.BASE_URL}avatars/yogi.vrm`;

export default function YogiScreen({ me }: { me: MeDto }) {
  const t = useT(yogiMsgs);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<YogiStage | null>(null);
  const [poseId, setPoseId] = useState(POSES[0]!.id);
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState(true);
  const [allRewards, setAllRewards] = useState(false);
  const lv = levelFor(practicesOf(me.stats));
  const savedLook = resolveLook(me.yogiLook, lv.level);
  const lookKey = JSON.stringify(savedLook);
  const [editing, setEditing] = useState(false);
  const tm = useT(medMsgs);
  const [medOpen, setMedOpen] = useState(false);
  const [run, setRun] = useState<MeditationRun | null>(null);
  // мышцы: какие растягиваются в текущей позе
  const [muscles, setMuscles] = useState(
    () => localStorage.getItem("yogi.muscles") === "1",
  );
  const [stretch, setStretch] = useState<{ id: string; heat: number }[]>([]);
  const [music, setMusic] = useState(musicOn);

  // фоновая музыка вкладки (океан); во время медитации музыкой управляет она
  useEffect(() => {
    if (run || medOpen) return;
    if (!music) {
      sound.stopMusic(1.5);
      return;
    }
    sound.play("ocean", 0.45, 3);
    // браузер даёт звук только после касания
    const unlock = () => sound.unlock();
    document.addEventListener("pointerdown", unlock, { once: true });
    return () => document.removeEventListener("pointerdown", unlock);
  }, [music, run, medOpen]);
  useEffect(() => {
    const onVis = () => {
      if (run) return;
      if (document.hidden) sound.pause();
      else sound.resume();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [run]);
  useEffect(() => () => sound.stopMusic(1.2), []);

  const toggleMusic = () => {
    haptic.tap();
    sound.unlock();
    setMusicOn(!music);
    setMusic(!music);
  };

  const beginMeditation = async (
    s: MedSettings,
    origin: { x: number; y: number },
  ) => {
    const st = stage.current;
    if (!st) return;
    sound.unlock();
    if (s.track === "silence") sound.stopMusic(1.5);
    else sound.play(s.track, 1, 2);
    const sessionId = startMeditation(s.track, s.minutes * 60).then(
      (r) => r.id,
      () => null,
    );
    const snapshot = await snapshotScreen([
      { el: st.canvas, frame: st.capture(true) },
    ]);
    setMedOpen(false);
    // переход снимает кадры сцены сразу — подсветка мышц должна уже погаснуть
    st.setMuscles(false, true);
    setRun({
      settings: s,
      origin,
      snapshot,
      fromColor: pageColor(),
      sessionId,
    });
  };
  const chips = useRef(new Map<string, HTMLButtonElement>());

  // активная поза — в видимой части ленты
  // кадр: йог целиком между чипами сверху и плашкой асаны снизу (в редакторе плашек нет)
  useEffect(() => {
    stage.current?.setSafeArea(editing ? 0 : 52, editing ? 0 : 90);
  }, [editing]);

  // портрет йога в позе лотоса для главной — снимаем, когда тело и причёска загрузились; заново после смены внешности
  useEffect(() => {
    if (editing || loading !== null || readThumb()?.k === lookKey) return;
    let tries = 0;
    const id = window.setInterval(() => {
      const s = stage.current;
      if (!s || ++tries > 30) return window.clearInterval(id);
      if (!s.ready) return;
      window.clearInterval(id);
      const url = s.thumbnail("sukhasana");
      if (url) {
        try {
          localStorage.setItem(THUMB_KEY, JSON.stringify({ k: lookKey, url }));
        } catch {
          /* нет места — превью останется иконкой */
        }
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [editing, loading, lookKey]);

  useEffect(() => {
    chips.current.get(poseId)?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [poseId]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let s: YogiStage;
    try {
      s = new YogiStage(
        el,
        { onPose: setPoseId, onPoke: () => haptic.select() },
        { timeZone: me.config.studioTz },
      );
    } catch {
      setError(t("noWebgl"));
      return;
    }
    stage.current = s;
    s.setSafeArea(52, 90);
    if (import.meta.env.DEV)
      (window as unknown as { __yogi?: YogiStage }).__yogi = s;
      if (import.meta.env.DEV) (window as unknown as { __poses?: unknown }).__poses = POSES;
    // отладка: ?yogiHour=18.5 — сцена в заданный час
    const forced = import.meta.env.DEV
      ? new URLSearchParams(location.search).get("yogiHour")
      : null;
    if (forced) s.setHour(Number(forced));
    s.setRig(createMannequin());
    s.setLook(savedLook);

    let cancelled = false;
    void (async () => {
      // есть ли аватар студии
      const head = await fetch(DEFAULT_VRM, { method: "HEAD" }).catch(
        () => null,
      );
      if (!head?.ok || cancelled) return;
      setLoading(0);
      try {
        const rig = await loadVrmRig(
          DEFAULT_VRM,
          (r) => !cancelled && setLoading(r),
        );
        if (cancelled) return rig.dispose();
        s.setRig(rig);
      } catch {
        // остаётся манекен
      } finally {
        if (!cancelled) setLoading(null);
      }
    })();

    const hideHint = setTimeout(() => setHint(false), 4500);
    return () => {
      cancelled = true;
      clearTimeout(hideHint);
      s.dispose();
      stage.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    stage.current?.setMuscles(muscles && !editing && !run);
  }, [muscles, editing, run, loading]);
  useEffect(() => {
    setStretch(stage.current?.stretchOf(poseId) ?? []);
  }, [poseId, loading]);
  const toggleMuscles = () => {
    haptic.tap();
    setMuscles((on) => {
      localStorage.setItem("yogi.muscles", on ? "0" : "1");
      return !on;
    });
  };

  const pick = (id: string) => {
    haptic.select();
    stage.current?.setPose(id, true);
  };

  const pose = POSES.find((p) => p.id === poseId)!;

  return (
    <div className="flex flex-col gap-5">
      {/* сцена */}
      <div
        className={`yogi-sky overflow-hidden rounded-[24px] shadow-soft transition-[height] duration-300 ${
          editing
            ? "sticky top-2 z-20 h-[min(42vh,360px)]"
            : "relative h-[min(50vh,420px)]"
        }`}
      >
        {/* солнце */}
        <div
          aria-hidden
          className="absolute top-[9%] right-[14%] size-24 rounded-full bg-[#fff1cf] opacity-80 blur-[2px]"
        />
        <div
          aria-hidden
          className="absolute top-[4%] right-[8%] size-40 rounded-full bg-[#ffe2b0] opacity-40 blur-2xl"
        />
        <div ref={host} className="absolute inset-0" />

        <div className="absolute top-3 start-3 flex items-center gap-2">
        <span className="flex h-9 items-center gap-2 rounded-full bg-black/45 ps-2 pe-3 text-[13px] font-medium text-white backdrop-blur">
          <svg width={20} height={20} viewBox="0 0 20 20" aria-hidden className="-rotate-90">
            <circle cx="10" cy="10" r="8" fill="none" stroke="rgb(255 255 255 / 0.25)" strokeWidth="2.5" />
            <circle cx="10" cy="10" r="8" fill="none" stroke="var(--app-gold)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${Math.max(0.06, lv.progress) * 50.3} 60`} />
          </svg>
          {t("level", { n: lv.level })}
        </span>
        {!editing && loading === null && (
          <button
            type="button"
            onClick={toggleMuscles}
            aria-pressed={muscles}
            className={`flex h-9 items-center gap-2 rounded-full px-3 text-[13px] font-medium backdrop-blur transition-colors ${muscles ? "bg-gold text-on-sage" : "bg-black/45 text-white"}`}
          >
            <span aria-hidden className={`size-1.5 rounded-full ${muscles ? "bg-on-sage" : "bg-gold"}`} />
            {t("muscles")}
          </button>
        )}
        </div>
        {!editing && (
          <button
            type="button"
            onClick={toggleMusic}
            aria-label={music ? tm("musicOn") : tm("musicOff")}
            aria-pressed={music}
            className="absolute top-2 end-2 z-10 flex size-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur"
          >
            <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
              {music ? <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" /> : <path d="M16 10l4 4M20 10l-4 4" />}
            </svg>
          </button>
        )}

        <AnimatePresence>
          {loading !== null && (
            <motion.span
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="absolute top-3.5 end-3.5 rounded-full bg-card/80 px-3 py-1 text-xs font-semibold text-ink/80 backdrop-blur"
            >
              {t("waking")} {loading > 0 ? `${Math.round(loading * 100)}%` : ""}
            </motion.span>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {hint && (
            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute top-[54px] start-3 flex max-w-[calc(100%-24px)] items-center gap-1.5 truncate whitespace-nowrap rounded-full bg-black/45 px-3 py-1.5 text-[12px] leading-snug font-medium text-white/90 backdrop-blur"
            >
              <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden className="shrink-0">
                <path d="M7 12h10M7 12l3-3M7 12l3 3M17 12l-3-3M17 12l-3 3" />
              </svg>
              {t("swipeHint")}
            </motion.span>
          )}
        </AnimatePresence>

        {/* название позы */}
        <div className={`pointer-events-none absolute inset-x-3 bottom-3 transition-opacity ${editing ? "opacity-0" : ""}`}>
          <AnimatePresence mode="wait">
            <motion.div
              key={pose.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.35 }}
              className="min-w-0 rounded-2xl bg-black/45 px-4 py-3 text-white backdrop-blur-md"
            >
              <p className="font-display text-[24px] leading-none font-normal italic">
                {pose.sanskrit}
              </p>
              <p className="mt-1 text-[13px] font-medium text-white/75">
                {t(`pose_${pose.id}` as YogiKey)}
              </p>
              <AnimatePresence initial={false}>
                {muscles && !editing && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="mt-1.5 border-t border-white/15 pt-1.5">
                      {stretch.length ? (
                        <>
                          <p className="text-[10px] font-extrabold tracking-wider text-[#c8372d] uppercase">
                            {t("stretches")}
                          </p>
                          <ul className="mt-0.5 space-y-0.5">
                            {stretch.slice(0, 3).map((m) => (
                              <li
                                key={m.id}
                                className="flex items-center gap-1.5 text-xs leading-snug font-semibold text-white/85"
                              >
                                <span
                                  aria-hidden
                                  className="size-1.5 shrink-0 rounded-full bg-[#c8372d]"
                                  style={{ opacity: 0.45 + 0.55 * m.heat }}
                                />
                                {t(`muscle_${m.id}` as YogiKey)}
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <p className="text-[11px] leading-snug font-semibold text-white/65">
                          {t("stretchNone")}
                        </p>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </AnimatePresence>
        </div>

        {error && (
          <p className="absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-2xl bg-card/90 p-3 text-center text-sm font-semibold text-clay">
            {error}
          </p>
        )}
      </div>

      {editing && (
        <LookEditor
          initial={savedLook}
          level={lv.level}
          onChange={(l) => stage.current?.setLook(l)}
          onTab={(tb) => stage.current?.setFocus(FOCUS[tb])}
          onClose={() => {
            setEditing(false);
            stage.current?.setFocus(null);
            stage.current?.setAuto(true);
          }}
        />
      )}

      <AnimatePresence>
        {medOpen && (
          <MeditationSheet
            initial={loadSettings()}
            onClose={() => setMedOpen(false)}
            onStart={beginMeditation}
          />
        )}
      </AnimatePresence>
      {run && stage.current && host.current && (
        <MeditationOverlay
          run={run}
          stage={stage.current}
          home={host.current}
          me={me}
          onClose={() => setRun(null)}
        />
      )}

      {/* позы */}
      {!editing && (
        <>
          <div className="fade-x -mx-4 -my-2.5 flex gap-2.5 overflow-x-auto px-4 py-2.5">
            {POSES.map((p) => {
              const on = p.id === poseId;
              return (
                <button
                  key={p.id}
                  ref={(el) => {
                    if (el) chips.current.set(p.id, el);
                  }}
                  type="button"
                  onClick={() => pick(p.id)}
                  className={`relative h-10 shrink-0 rounded-full px-3.5 text-[14px] font-medium ring-1 transition-colors ${on ? "font-semibold text-sage ring-transparent" : "bg-card text-ink/75 ring-transparent neu-sm"}`}
                >
                  {on && (
                    <motion.span
                      layoutId="yogi-pose"
                      className="neu-in absolute inset-0 rounded-full bg-bg"
                      transition={{
                        type: "spring",
                        stiffness: 500,
                        damping: 38,
                      }}
                    />
                  )}
                  <span className="relative">
                    {t(`pose_${p.id}` as YogiKey)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* главное действие + вторичное */}
          {!error && (
            <div className="space-y-3">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  haptic.tap();
                  sound.unlock();
                  setMedOpen(true);
                }}
                className="neu-sm flex h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl bg-sage text-[16px] font-semibold text-on-sage"
              >
                <LotusIcon width={22} height={22} />
                {tm("open")}
              </motion.button>
              {loading === null && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => {
                    haptic.tap();
                    setEditing(true);
                    // стоим спокойно и смотрим поближе
                    stage.current?.setAuto(false);
                    stage.current?.setPose("tadasana", true);
                    stage.current?.setFocus(FOCUS.look);
                  }}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-medium text-ink bg-bg neu-sm"
                >
                  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                    <path d="M4 20l4-1 10-10-3-3L5 16z" />
                  </svg>
                  {t("editLook")}
                </motion.button>
              )}
            </div>
          )}

          {/* уровень и награды */}
          <section className="rounded-[24px] bg-card p-4 shadow-soft">
            <div className="flex items-baseline justify-between">
              <p className="font-display text-[22px] font-medium">
                {t("level", { n: lv.level })}
              </p>
              <p className="text-xs font-semibold text-muted">
                {lv.nextReward
                  ? t("toNext", { n: lv.toNext, level: lv.level + 1 })
                  : t("maxLevel")}
              </p>
            </div>
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-line/70">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-sage to-[#c9b06b]"
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(4, lv.progress * 100)}%` }}
                transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <ul className="mt-5 grid grid-cols-3 gap-x-3 gap-y-4">
              {/* 29 наград: 3 последние открытые + 6 ближайших; остальные — по кнопке */}
              {REWARDS.filter((_, i) => {
                if (allRewards) return true;
                const nextAt = REWARDS.findIndex((x) => x.level > lv.level);
                const from = nextAt < 0 ? REWARDS.length - SHOWN : Math.max(0, Math.min(nextAt - 3, REWARDS.length - SHOWN));
                return i >= from && i < from + SHOWN;
              }).map((r) => {
                const open = lv.level >= r.level;
                const next = lv.nextReward?.key === r.key;
                return (
                  <li
                    key={r.key}
                    className="flex h-full min-w-0 flex-col items-center text-center"
                  >
                    <span
                      className={`relative flex size-14 items-center justify-center rounded-[18px] text-[26px] ring-1 ${
                        open
                          ? "free-shine ring-sage/30"
                          : next
                            ? "bg-bg ring-clay/50 neu-sm"
                            : "bg-bg ring-transparent neu-in-sm"
                      }`}
                    >
                      <span className={open || next ? "" : "opacity-45 grayscale"}>{r.icon}</span>
                      {open && (
                        <span className="absolute -end-1 -top-1 flex size-5 items-center justify-center rounded-full bg-sage text-on-sage ring-2 ring-card">
                          <CheckIcon width={12} height={12} strokeWidth={3} aria-hidden />
                        </span>
                      )}
                    </span>
                    <span
                      className={`mt-2 line-clamp-3 min-h-[2lh] max-w-full text-[11.5px] leading-tight font-semibold break-words ${open ? "text-ink" : next ? "text-ink/85" : "text-muted"}`}
                    >
                      {t(r.key)}
                    </span>
                    <span
                      className={`mt-auto pt-0.5 text-[10.5px] font-bold tabular-nums ${open ? "text-sage" : next ? "text-clay" : "text-muted/70"}`}
                    >
                      {t("rewardAt", { n: r.level })}
                    </span>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              onClick={() => setAllRewards((v) => !v)}
              className="mx-auto mt-5 block rounded-full bg-bg px-5 py-2 text-[13px] font-semibold text-sage neu-sm"
            >
              {allRewards ? t("fewerRewards") : `${t("allRewards")} · ${REWARDS.length}`}
            </button>
          </section>
        </>
      )}

    </div>
  );
}

/** Цвет фона страницы (с него начинается переход в медитацию) */
function pageColor() {
  for (const el of [document.body, document.documentElement]) {
    const c = getComputedStyle(el).backgroundColor;
    if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return "#f5f2eb";
}

