/**
 * Манекен-заглушка: мягкая стилизованная фигура со скелетом нормализованного VRM.
 * Показывается, пока грузится VRM-аватар, или если файла аватара ещё нет.
 */
import {
  CapsuleGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
} from 'three';
import type { BoneName, Rig } from './rig';

const SKIN = '#e9c3a4';
const TOP = '#8ea58f'; // шалфей
const PANTS = '#3c3a36';
const HAIR = '#3a2a22';

type Def = { name: BoneName; parent: BoneName | null; at: [number, number, number] };

// T-поза, метры, смотрит на +Z, левая сторона +X
const SKELETON: Def[] = [
  { name: 'hips', parent: null, at: [0, 0.92, 0] },
  { name: 'spine', parent: 'hips', at: [0, 0.08, 0] },
  { name: 'chest', parent: 'spine', at: [0, 0.14, 0] },
  { name: 'upperChest', parent: 'chest', at: [0, 0.12, 0] },
  { name: 'neck', parent: 'upperChest', at: [0, 0.13, 0] },
  { name: 'head', parent: 'neck', at: [0, 0.07, 0] },
  { name: 'leftShoulder', parent: 'upperChest', at: [0.035, 0.085, 0] },
  { name: 'leftUpperArm', parent: 'leftShoulder', at: [0.12, 0, 0] },
  { name: 'leftLowerArm', parent: 'leftUpperArm', at: [0.26, 0, 0] },
  { name: 'leftHand', parent: 'leftLowerArm', at: [0.24, 0, 0] },
  { name: 'rightShoulder', parent: 'upperChest', at: [-0.035, 0.085, 0] },
  { name: 'rightUpperArm', parent: 'rightShoulder', at: [-0.12, 0, 0] },
  { name: 'rightLowerArm', parent: 'rightUpperArm', at: [-0.26, 0, 0] },
  { name: 'rightHand', parent: 'rightLowerArm', at: [-0.24, 0, 0] },
  { name: 'leftUpperLeg', parent: 'hips', at: [0.085, -0.05, 0] },
  { name: 'leftLowerLeg', parent: 'leftUpperLeg', at: [0, -0.41, 0] },
  { name: 'leftFoot', parent: 'leftLowerLeg', at: [0, -0.41, 0] },
  { name: 'rightUpperLeg', parent: 'hips', at: [-0.085, -0.05, 0] },
  { name: 'rightLowerLeg', parent: 'rightUpperLeg', at: [0, -0.41, 0] },
  { name: 'rightFoot', parent: 'rightLowerLeg', at: [0, -0.41, 0] },
];

const UP = new Vector3(0, 1, 0);

export function createMannequin(): Rig {
  const root = new Group();
  root.name = 'mannequin';
  const bones = new Map<BoneName, Object3D>();
  const geos: { dispose(): void }[] = [];
  const mats: Material[] = [];

  const mat = (color: string, roughness = 0.62) => {
    const m = new MeshStandardMaterial({ color, roughness, metalness: 0 });
    mats.push(m);
    return m;
  };
  const skin = mat(SKIN, 0.55);
  const top = mat(TOP, 0.8);
  const pants = mat(PANTS, 0.85);
  const hair = mat(HAIR, 0.7);

  const add = (parent: Object3D, mesh: Mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    geos.push(mesh.geometry);
    parent.add(mesh);
    return mesh;
  };

  /** Капсула от начала кости к точке `to` (в координатах кости) */
  const limb = (bone: Object3D, to: [number, number, number], radius: number, m: Material, scale?: [number, number, number]) => {
    const dir = new Vector3(...to);
    const len = Math.max(0.001, dir.length() - radius * 0.6);
    const mesh = add(bone, new Mesh(new CapsuleGeometry(radius, len, 6, 14), m));
    mesh.position.copy(dir).multiplyScalar(0.5);
    mesh.quaternion.copy(new Quaternion().setFromUnitVectors(UP, dir.clone().normalize()));
    if (scale) mesh.scale.set(...scale);
    return mesh;
  };

  for (const d of SKELETON) {
    const b = new Object3D();
    b.name = d.name;
    b.position.set(...d.at);
    (d.parent ? bones.get(d.parent)! : root).add(b);
    bones.set(d.name, b);
  }
  const B = (n: BoneName) => bones.get(n)!;

  // корпус
  limb(B('hips'), [0, 0.08, 0], 0.115, pants, [1.18, 1, 0.9]);
  limb(B('spine'), [0, 0.14, 0], 0.1, top, [1.08, 1, 0.82]);
  limb(B('chest'), [0, 0.12, 0], 0.112, top, [1.22, 1, 0.86]);
  limb(B('upperChest'), [0, 0.06, 0], 0.1, top, [1.2, 1, 0.84]);
  limb(B('upperChest'), [0, 0.11, 0], 0.07, skin, [1.5, 1, 0.8]);
  limb(B('neck'), [0, 0.07, 0], 0.045, skin);
  // голова + причёска с пучком
  const head = add(B('head'), new Mesh(new SphereGeometry(0.112, 28, 20), skin));
  head.position.set(0, 0.1, 0.005);
  head.scale.set(0.95, 1.05, 1);
  const cap = add(B('head'), new Mesh(new SphereGeometry(0.118, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), hair));
  cap.position.set(0, 0.112, -0.008);
  cap.rotation.x = -0.35;
  const bun = add(B('head'), new Mesh(new SphereGeometry(0.052, 20, 14), hair));
  bun.position.set(0, 0.22, -0.06);

  for (const s of ['left', 'right'] as const) {
    const k = s === 'left' ? 1 : -1;
    limb(B(`${s}Shoulder`), [0.12 * k, 0, 0], 0.05, skin);
    // суставы — сферы, чтобы сгибы были плавными
    const joint = (b: Object3D, r: number, m: Material) => add(b, new Mesh(new SphereGeometry(r, 18, 12), m));
    joint(B(`${s}UpperArm`), 0.05, skin);
    joint(B(`${s}LowerArm`), 0.04, skin);
    joint(B(`${s}Hand`), 0.034, skin);
    joint(B(`${s}UpperLeg`), 0.078, pants);
    joint(B(`${s}LowerLeg`), 0.058, pants);
    joint(B(`${s}Foot`), 0.042, skin);
    limb(B(`${s}UpperArm`), [0.26 * k, 0, 0], 0.044, skin);
    limb(B(`${s}LowerArm`), [0.24 * k, 0, 0], 0.037, skin);
    limb(B(`${s}Hand`), [0.075 * k, 0, 0], 0.032, skin, [1, 1, 0.55]);
    limb(B(`${s}UpperLeg`), [0, -0.41, 0], 0.07, pants);
    limb(B(`${s}LowerLeg`), [0, -0.41, 0], 0.052, pants);
    limb(B(`${s}Foot`), [0, -0.035, 0.13], 0.036, skin, [1.1, 1, 1]);
  }

  return {
    root,
    bone: (n) => bones.get(n) ?? null,
    legLength: 0.82,
    height: 1.72,
    mirrored: false,
    setExpression: () => {},
    lookAt: () => {},
    update: () => {},
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
