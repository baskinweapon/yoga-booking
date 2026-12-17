/**
 * Асаны для йога. Каждый поворот кости — цепочка поворотов вокруг осей родителя
 * (выполняются по порядку). Оси нормализованного VRM 1.0, персонаж смотрит на +Z,
 * левая сторона — +X:
 *   левая рука ‖ +X: z− вниз, z+ вверх, y− вперёд;  правая рука ‖ −X: z+ вниз, z− вверх, y+ вперёд
 *   нога ‖ −Y: x− мах вперёд, левая z+ / правая z− в сторону, левая y+ / правая y− — разворот наружу
 *   колено: x+ сгибает;  корпус: x+ наклон вперёд;  голова: y+ поворот влево, x+ взгляд вниз
 */
import type { BoneName } from './rig';

export type Axis = 'x' | 'y' | 'z';
export type Steps = [Axis, number][];

export interface Pose {
  id: string;
  /** Санскрит — не переводится */
  sanskrit: string;
  bones: Partial<Record<BoneName, Steps>>;
  /** Смещение таза вниз/вперёд в долях длины ноги */
  hips?: { y?: number; z?: number };
  eyesClosed?: boolean;
  smile?: boolean;
  /** Кадр: высота точки взгляда камеры (доля роста) и приближение (1 — обычное) */
  frame?: { y: number; zoom: number };
}

const mirror = (s: Steps): Steps => s.map(([a, v]) => [a, a === 'x' ? v : -v]);
/** Симметричная поза: задаём левую сторону, правая — зеркально */
function sym(left: Partial<Record<'UpperArm' | 'LowerArm' | 'Hand' | 'UpperLeg' | 'LowerLeg' | 'Foot' | 'Shoulder', Steps>>) {
  const out: Partial<Record<BoneName, Steps>> = {};
  for (const [k, v] of Object.entries(left) as [string, Steps][]) {
    out[`left${k}` as BoneName] = v;
    out[`right${k}` as BoneName] = mirror(v);
  }
  return out;
}

export const POSES: Pose[] = [
  {
    id: 'tadasana',
    sanskrit: 'Tadasana',
    smile: true,
    bones: {
      ...sym({ UpperArm: [['z', -1.28]], LowerArm: [['y', -0.18]], Hand: [['z', -0.15]] }),
    },
  },
  {
    id: 'urdhva-hastasana',
    sanskrit: 'Urdhva Hastasana',
    bones: {
      ...sym({ UpperArm: [['z', 1.38], ['y', -0.12]], LowerArm: [['z', 0.08]] }),
      chest: [['x', -0.1]],
      head: [['x', -0.22]],
    },
  },
  {
    id: 'vrksasana',
    sanskrit: 'Vrksasana',
    eyesClosed: true,
    bones: {
      leftUpperArm: [['z', 1.42], ['y', -0.08]],
      leftLowerArm: [['z', 0.42]],
      rightUpperArm: [['z', -1.42], ['y', 0.08]],
      rightLowerArm: [['z', -0.42]],
      rightUpperLeg: [['y', -1.4], ['z', -1.22], ['x', -0.28]],
      rightLowerLeg: [['x', 2.62]],
      rightFoot: [['x', 0.6]],
      leftUpperLeg: [['z', -0.03]],
      hips: [['z', 0.04]],
    },
  },
  {
    id: 'virabhadrasana-2',
    sanskrit: 'Virabhadrasana II',
    hips: { y: -0.34 },
    frame: { y: 0.44, zoom: 1 },
    bones: {
      leftUpperLeg: [['y', 1.5], ['z', 1.12]],
      leftLowerLeg: [['x', 1.12]],
      leftFoot: [['z', -0.2]],
      rightUpperLeg: [['y', -0.6], ['z', -0.86]],
      rightFoot: [['z', 0.5]],
      leftUpperArm: [['z', 0.04]],
      rightUpperArm: [['z', -0.04]],
      head: [['y', 1.15]],
    },
  },
  {
    id: 'sukhasana',
    sanskrit: 'Sukhasana',
    eyesClosed: true,
    hips: { y: -0.97, z: -0.04 },
    frame: { y: 0.31, zoom: 0.8 },
    bones: {
      leftUpperLeg: [['y', 1.25], ['x', -1.3], ['y', 0.62]],
      leftLowerLeg: [['x', 2.55]],
      rightUpperLeg: [['y', -1.25], ['x', -1.42], ['y', -0.62]],
      rightLowerLeg: [['x', 2.6]],
      ...sym({ UpperArm: [['z', -1.15], ['y', -0.55]], LowerArm: [['y', -0.75]], Hand: [['z', -0.35]] }),
      spine: [['x', 0.05]],
      head: [['x', 0.12]],
    },
  },
];

export const poseById = (id: string) => POSES.find((p) => p.id === id) ?? POSES[0]!;
