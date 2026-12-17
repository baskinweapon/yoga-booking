/**
 * Мышцы йога: где они на теле и как понять, что мышца растянута.
 *
 * Каждая мышца — линия от места начала до места прикрепления, привязанных к костям
 * (как сухожилия). Когда йог встаёт в позу, линия удлиняется или укорачивается;
 * растяжение = длина в позе / длина в позе горы − 1. Сухожилия ставим с плечом
 * относительно сустава (спереди или сзади), поэтому наклон вперёд удлиняет заднюю
 * поверхность бедра, а прогиб — пресс и сгибатели бедра.
 *
 * Зона подсветки — капсула в координатах T-позы (там же, где шейдер знает vBind).
 * Координаты — для левой стороны (+X), правая зеркальна. Метры, как в mannequin.ts.
 * Это наглядная модель для учеников, а не точная анатомия.
 */
import { Vector3, type Object3D } from 'three';
import type { BoneName } from './rig';

export const MUSCLE_IDS = [
  'hamstrings',
  'calves',
  'quadriceps',
  'hipFlexors',
  'glutes',
  'adductors',
  'back',
  'lats',
  'chest',
  'obliques',
  'abs',
] as const;
export type MuscleId = (typeof MUSCLE_IDS)[number];

type V3 = [number, number, number];
type Side = 'Shoulder' | 'UpperArm' | 'LowerArm' | 'Hand' | 'UpperLeg' | 'LowerLeg' | 'Foot';
/** Кость: общая (hips, spine…) или боковая без префикса left/right */
type B = BoneName | Side;

interface Def {
  id: MuscleId;
  /** Начало и прикрепление: кость и точка в T-позе */
  o: [B, V3];
  i: [B, V3];
  /** Зона на коже: отрезок и радиус */
  zone: [V3, V3, number];
  /** Растяжение (доля длины), при котором подсветка в полную силу */
  full: number;
}

const DEFS: Def[] = [
  { id: 'hamstrings', o: ['hips', [0.06, 0.84, -0.075]], i: ['LowerLeg', [0.085, 0.41, -0.04]], zone: [[0.083, 0.8, -0.05], [0.085, 0.5, -0.04], 0.066], full: 0.2 },
  { id: 'calves', o: ['UpperLeg', [0.085, 0.49, -0.035]], i: ['Foot', [0.085, 0.02, -0.065]], zone: [[0.086, 0.42, -0.032], [0.086, 0.15, -0.025], 0.052], full: 0.07 },
  { id: 'quadriceps', o: ['hips', [0.08, 0.92, 0.075]], i: ['LowerLeg', [0.085, 0.39, 0.055]], zone: [[0.088, 0.8, 0.05], [0.088, 0.5, 0.045], 0.066], full: 0.18 },
  { id: 'hipFlexors', o: ['spine', [0.05, 1.0, 0.045]], i: ['UpperLeg', [0.075, 0.77, 0.035]], zone: [[0.06, 0.97, 0.07], [0.08, 0.81, 0.065], 0.052], full: 0.1 },
  { id: 'glutes', o: ['hips', [0.03, 0.94, -0.105]], i: ['UpperLeg', [0.125, 0.81, -0.025]], zone: [[0.055, 0.9, -0.085], [0.08, 0.85, -0.07], 0.072], full: 0.16 },
  { id: 'adductors', o: ['hips', [0.02, 0.84, 0.03]], i: ['UpperLeg', [0.055, 0.57, 0]], zone: [[0.04, 0.8, 0], [0.062, 0.6, 0], 0.05], full: 0.14 },
  { id: 'back', o: ['hips', [0.03, 0.92, -0.095]], i: ['upperChest', [0.03, 1.34, -0.085]], zone: [[0.035, 0.95, -0.08], [0.035, 1.32, -0.08], 0.05], full: 0.1 },
  { id: 'lats', o: ['hips', [0.07, 1.0, -0.085]], i: ['UpperArm', [0.2, 1.33, 0]], zone: [[0.11, 1.05, -0.06], [0.15, 1.27, -0.04], 0.066], full: 0.16 },
  { id: 'chest', o: ['upperChest', [0.02, 1.29, 0.095]], i: ['UpperArm', [0.2, 1.33, 0.025]], zone: [[0.03, 1.26, 0.08], [0.13, 1.3, 0.06], 0.062], full: 0.6 },
  { id: 'obliques', o: ['hips', [0.125, 0.98, 0]], i: ['chest', [0.125, 1.22, 0.03]], zone: [[0.12, 0.98, 0], [0.12, 1.18, 0.02], 0.056], full: 0.1 },
  { id: 'abs', o: ['hips', [0.03, 0.86, 0.095]], i: ['chest', [0.04, 1.22, 0.095]], zone: [[0.035, 0.92, 0.08], [0.04, 1.2, 0.09], 0.046], full: 0.1 },
];

export interface MuscleInst {
  id: MuscleId;
  side: 'left' | 'right';
  full: number;
  zoneA: Vector3;
  zoneB: Vector3;
  zoneR: number;
  o: { bone: Object3D; at: Vector3 };
  i: { bone: Object3D; at: Vector3 };
}

/** Мышцы обеих сторон на костях манекена */
export function muscleInstances(bones: Map<BoneName, Object3D>, rest: Map<BoneName, Vector3>): MuscleInst[] {
  const out: MuscleInst[] = [];
  for (const d of DEFS) {
    for (const side of ['left', 'right'] as const) {
      const k = side === 'left' ? 1 : -1;
      const v = (p: V3) => new Vector3(p[0] * k, p[1], p[2]);
      const pin = ([b, p]: [B, V3]) => {
        const name = (b.match(/^[A-Z]/) ? `${side}${b}` : b) as BoneName;
        // кости в T-позе без поворотов: локальная точка = мировая − положение сустава
        return { bone: bones.get(name)!, at: v(p).sub(rest.get(name)!) };
      };
      out.push({
        id: d.id,
        side,
        full: d.full,
        zoneA: v(d.zone[0]),
        zoneB: v(d.zone[1]),
        zoneR: d.zone[2],
        o: pin(d.o),
        i: pin(d.i),
      });
    }
  }
  return out;
}

const tA = new Vector3();
const tB = new Vector3();
/** Текущие длины линий мышц (матрицы костей должны быть обновлены) */
export function muscleLengths(list: MuscleInst[], out: Float32Array = new Float32Array(list.length)): Float32Array {
  list.forEach((m, j) => {
    tA.copy(m.o.at).applyMatrix4(m.o.bone.matrixWorld);
    tB.copy(m.i.at).applyMatrix4(m.i.bone.matrixWorld);
    out[j] = tA.distanceTo(tB);
  });
  return out;
}

/** Сила подсветки 0..1 по растяжению относительно позы горы */
export function heatOf(m: MuscleInst, len: number, neutral: number) {
  const s = len / neutral - 1;
  const x = Math.min(1, Math.max(0, (s - m.full * 0.4) / (m.full * 0.6)));
  return x * x * (3 - 2 * x);
}
