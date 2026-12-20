import type { YogiLook } from '@yoga/shared';
import type { Parts } from './parts';
import type { MuscleInst } from './muscles';
/**
 * Общий «скелет» йога. Кости и оси — как у нормализованного гуманоида VRM 1.0
 * (three-vrm `getNormalizedBoneNode`): в покое T-поза, все повороты нулевые,
 * персонаж смотрит на +Z, его левая сторона — +X. Поэтому одни и те же позы
 * работают и на VRM-аватаре из VRoid, и на манекене-заглушке.
 */
import type { Object3D } from 'three';

export const BONES = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
] as const;

export type BoneName = (typeof BONES)[number];

export interface Rig {
  /** Что добавить в сцену */
  root: Object3D;
  /** Нормализованная кость (null — у модели такой нет, например upperChest) */
  bone(name: BoneName): Object3D | null;
  /** Длина ноги (бедро + голень), м — позы задают высоту таза в долях ноги */
  legLength: number;
  /** Рост, м — для кадрирования камеры */
  height: number;
  /** VRM 0.x: оси X и Z у нормализованных костей зеркальны */
  mirrored: boolean;
  /** Мимика: 0..1 (у манекена — нет) */
  setExpression(name: 'blink' | 'relaxed' | 'happy' | 'curl', value: number): void;
  /** Взгляд: на что смотрит (камера) */
  lookAt(target: Object3D | null): void;
  /** Каждый кадр: физика волос и одежды, мимика */
  update(dt: number): void;
  /** Внешность (только у манекена; у VRM-аватара игнорируется). parts — причёски и аксессуары, null — ещё грузятся */
  setLook?(look: YogiLook, parts: Parts | null): void;
  /** Загружено ли настоящее тело (а не временные капсулы) */
  isReady?(): boolean;
  /** Взгляд глазами (только манекен): -1..1 */
  setGaze?(x: number, y: number): void;
  /** Мышцы (только у цельного тела манекена): линии на костях и подсветка */
  muscles?: {
    list: MuscleInst[];
    setHeat(heat: ArrayLike<number>, on: number, time: number): void;
  };
  dispose(): void;
}
