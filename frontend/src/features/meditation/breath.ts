/** Ритмы дыхания для медитации: длительности фаз «вдох, задержка, выдох, задержка», с. */

export type BreathId = "calm" | "even" | "box";
export type BreathPhase = "in" | "holdIn" | "out" | "holdOut";

export const BREATHS: Record<
  BreathId,
  readonly [number, number, number, number]
> = {
  /** Успокаивающее: выдох длиннее вдоха */
  calm: [4, 0, 6, 0],
  /** Ровное */
  even: [5, 0, 5, 0],
  /** «Квадрат» */
  box: [4, 4, 4, 4],
};
export const BREATH_IDS = Object.keys(BREATHS) as BreathId[];

export const cycleOf = (id: BreathId) => BREATHS[id].reduce((a, b) => a + b, 0);

const PHASES: BreathPhase[] = ["in", "holdIn", "out", "holdOut"];
const smooth = (k: number) => k * k * (3 - 2 * k);

/** Где мы в цикле дыхания через t секунд от начала. value: 0 — выдохнул, 1 — вдохнул */
export function breathAt(
  t: number,
  id: BreathId,
): { phase: BreathPhase; k: number; value: number; left: number } {
  const p = BREATHS[id];
  let x = ((t % cycleOf(id)) + cycleOf(id)) % cycleOf(id);
  for (let i = 0; i < 4; i++) {
    const d = p[i]!;
    if (d > 0 && x < d) {
      const k = x / d;
      const phase = PHASES[i]!;
      const value =
        phase === "in"
          ? smooth(k)
          : phase === "out"
            ? 1 - smooth(k)
            : phase === "holdIn"
              ? 1
              : 0;
      return { phase, k, value, left: d - x };
    }
    x -= d;
  }
  return { phase: "in", k: 0, value: 0, left: p[0] };
}

/** Начала фаз в интервале [from, to) — для расписания звуков дыхания */
export function phasesBetween(
  from: number,
  to: number,
  id: BreathId,
): { at: number; phase: BreathPhase; dur: number }[] {
  const p = BREATHS[id];
  const cyc = cycleOf(id);
  const out: { at: number; phase: BreathPhase; dur: number }[] = [];
  let c = Math.floor(from / cyc) * cyc;
  while (c < to) {
    let a = c;
    for (let i = 0; i < 4; i++) {
      const d = p[i]!;
      if (d > 0 && a >= from && a < to)
        out.push({ at: a, phase: PHASES[i]!, dur: d });
      a += d;
    }
    c += cyc;
  }
  return out;
}
