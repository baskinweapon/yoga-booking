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
  /** Сгиб пальцев: 0 — ладонь прямая (упор в пол), 1 — почти кулак; по умолчанию 0.45 — расслабленная кисть */
  curl?: number;
  smile?: boolean;
  /** Кадр: высота точки взгляда камеры (доля роста) и приближение (1 — обычное) */
  frame?: { y: number; zoom: number };
  /** С какой стороны смотреть (радианы вокруг йога; 0 — спереди), чтобы было видно, что тянется */
  view?: number;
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
    hips: { y: 0.028 },
    bones: {
      ...sym({ UpperArm: [['z', -1.28]], LowerArm: [['y', -0.18]], Hand: [['z', -0.15]] }),
    },
  },
  {
    id: 'urdhva-hastasana',
    curl: 0.15,
    sanskrit: 'Urdhva Hastasana',
    hips: { y: 0.028 },
    bones: {
      ...sym({ UpperArm: [['z', 1.38], ['y', -0.12]], LowerArm: [['z', 0.08]] }),
      chest: [['x', -0.1]],
      head: [['x', -0.22]],
    },
  },
  {
    id: 'vrksasana',
    curl: 0.2,
    sanskrit: 'Vrksasana',
    eyesClosed: true,
    hips: { y: 0.023 },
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
    curl: 0.12,
    sanskrit: 'Virabhadrasana II',
    hips: { y: -0.255 },
    frame: { y: 0.44, zoom: 1 },
    bones: {
      leftUpperLeg: [['y', 1.5], ['z', 1.12]],
      leftLowerLeg: [['x', 1.12]],
      leftFoot: [['z', -0.2]],
      rightUpperLeg: [['y', -0.6], ['z', -0.775]],
      rightFoot: [['z', 0.5]],
      leftUpperArm: [['z', 0.04]],
      rightUpperArm: [['z', -0.04]],
      head: [['y', 1.15]],
    },
  },
  {
    // наклон вперёд: таз складывается над прямыми ногами, руки свисают к стопам
    id: 'uttanasana',
    curl: 0.5,
    sanskrit: 'Uttanasana',
    eyesClosed: true,
    hips: { y: -0.044, z: -0.08 },
    frame: { y: 0.2, zoom: 1.1 },
    view: -2.2,
    bones: {
      hips: [['x', 1.75]],
      ...sym({ UpperLeg: [['x', -1.75]], UpperArm: [['z', 1.05], ['y', -0.25]], LowerArm: [['y', -0.2]], Hand: [['z', 0.2]] }),
      spine: [['x', 0.3]],
      chest: [['x', 0.28]],
      upperChest: [['x', 0.2]],
      head: [['x', 0.2]],
    },
  },
  {
    // собака мордой вниз: перевёрнутая V, пятки тянутся к полу
    id: 'adho-mukha-svanasana',
    curl: 0,
    sanskrit: 'Adho Mukha Svanasana',
    hips: { y: -0.2 },
    frame: { y: 0.14, zoom: 1.05 },
    view: -0.43,
    bones: {
      // вдоль коврика: сначала наклон, потом разворот
      hips: [['x', 2.38], ['y', -1.571]],
      ...sym({ UpperLeg: [['x', -1.86]], Foot: [['x', -0.45]], UpperArm: [['z', 1.42], ['y', -0.08]], Hand: [['x', -0.9]] }),
      chest: [['x', -0.08]],
      head: [['x', 0.15]],
    },
  },
  {
    // кобра: лёжа на животе, грудь поднимается на руках
    id: 'bhujangasana',
    curl: 0.03,
    sanskrit: 'Bhujangasana',
    hips: { y: -1.01 },
    frame: { y: 0.06, zoom: 0.82 },
    view: 0.57,
    bones: {
      hips: [['x', 1.571], ['y', -1.571]],
      ...sym({ Foot: [['x', 1.4]], UpperArm: [['z', -0.85], ['y', -0.6]], LowerArm: [['y', -2.05]], Hand: [['z', 0.8]] }),
      spine: [['x', -0.3]],
      chest: [['x', -0.35]],
      upperChest: [['x', -0.25]],
      head: [['x', -0.35]],
    },
  },
  {
    id: 'sukhasana',
    curl: 0.35,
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
