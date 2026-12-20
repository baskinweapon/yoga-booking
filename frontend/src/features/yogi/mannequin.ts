/**
 * Манекен-заглушка: мягкая стилизованная фигура со скелетом нормализованного VRM.
 * Показывается, пока грузится VRM-аватар, или если файла аватара ещё нет.
 */
import type { YogiLook } from '@yoga/shared';
import {
  Bone,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
} from 'three';
import { bodyKind, createBody, HEAD_K, loadBodyGeometry, type Body, type BodyKind } from './body';
import { buildJewelry, isJewelry } from './jewelry';
import { colorOf, DEFAULT_LOOK } from './look';
import { muscleInstances } from './muscles';
import type { Parts } from './parts';
import type { BoneName, Rig } from './rig';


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
  const bones = new Map<BoneName, Bone>();
  /** Положения суставов в T-позе (система корня) — для привязки цельного тела */
  const rest = new Map<BoneName, Vector3>();
  /** Капсулы-заглушки: прячутся, когда загрузится цельное тело */
  const capsules: Mesh[] = [];
  const geos: { dispose(): void }[] = [];
  const mats: Material[] = [];

  const mat = (color: string, roughness = 0.62) => {
    const m = new MeshStandardMaterial({ color, roughness, metalness: 0 });
    mats.push(m);
    return m;
  };
  const skin = mat(colorOf('skin', DEFAULT_LOOK.skin), 0.55);
  const top = mat(colorOf('topColor', DEFAULT_LOOK.topColor), 0.8);
  const pants = mat(colorOf('bottomColor', DEFAULT_LOOK.bottomColor), 0.85);
  const hair = mat(colorOf('hairColor', DEFAULT_LOOK.hairColor), 0.66);
  // пряди: тёмные бороздки и светлые гребни — тот же рисунок, что рельеф в yogi-parts.py (координаты кости головы)
  hair.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vHP;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
vec3 hp = vHP - vec3(0.0, 0.10, 0.005);
float az = atan(-hp.z - 0.02, hp.x - 0.032);
float ridge = sin(26.0 * az) * 0.6 + sin(13.0 * az + 1.3) * 0.4;
float fine = sin(78.0 * az + 2.0 * sin(hp.y * 40.0));
float hh = clamp((0.92 - hp.y / 0.127) / 0.5, 0.0, 1.0);
hh = hh * hh * (3.0 - 2.0 * hh);
float strand = (0.7 * ridge + 0.3 * fine) * hh;
diffuseColor.rgb *= 0.8 + 0.28 * smoothstep(-0.9, 0.9, strand);`,
    );
  };
  hair.customProgramCacheKey = () => 'yogi-hair-v1';

  /** Сегменты, чей материал зависит от фасона: правило → skin / top / pants / null (скрыть) */
  type Pick = (l: YogiLook) => Material | null;
  const styled: { mesh: Mesh; pick: Pick }[] = [];
  const style = (mesh: Mesh, pick: Pick) => {
    styled.push({ mesh, pick });
    return mesh;
  };
  const sleeve = (l: YogiLook) => (l.top === 'tee' || l.top === 'long' ? top : skin);
  const longSleeve = (l: YogiLook) => (l.top === 'long' ? top : skin);
  const shin = (l: YogiLook) => (l.bottom === 'shorts' ? skin : l.bottom === 'flare' ? null : pants);

  const add = (parent: Object3D, mesh: Mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    geos.push(mesh.geometry);
    parent.add(mesh);
    capsules.push(mesh);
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
    const b = new Bone();
    b.name = d.name;
    b.position.set(...d.at);
    (d.parent ? bones.get(d.parent)! : root).add(b);
    bones.set(d.name, b);
    rest.set(d.name, new Vector3(...d.at).add(d.parent ? rest.get(d.parent)! : new Vector3()));
  }
  const B = (n: BoneName) => bones.get(n)!;

  // корпус
  limb(B('hips'), [0, 0.08, 0], 0.115, pants, [1.18, 1, 0.9]);
  style(limb(B('spine'), [0, 0.14, 0], 0.1, top, [1.08, 1, 0.82]), (l) => (l.top === 'crop' ? skin : top));
  limb(B('chest'), [0, 0.12, 0], 0.112, top, [1.22, 1, 0.86]);
  limb(B('upperChest'), [0, 0.06, 0], 0.1, top, [1.2, 1, 0.84]);
  limb(B('upperChest'), [0, 0.11, 0], 0.07, skin, [1.5, 1, 0.8]);
  limb(B('neck'), [0, 0.07, 0], 0.045, skin);
  // голова + причёска с пучком
  const head = add(B('head'), new Mesh(new SphereGeometry(0.112, 28, 20), skin));
  head.position.set(0, 0.1, 0.005);
  head.scale.set(0.95, 1.05, 1);
  const fallbackHair: Mesh[] = [];
  const cap = add(B('head'), new Mesh(new SphereGeometry(0.118, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), hair));
  cap.position.set(0, 0.112, -0.008);
  cap.rotation.x = -0.35;
  const bun = add(B('head'), new Mesh(new SphereGeometry(0.052, 20, 14), hair));
  bun.position.set(0, 0.22, -0.06);
  fallbackHair.push(cap, bun);
  // голова по канону (×HEAD_K от сустава head) — заглушка и причёски того же размера
  for (const m of [head, cap, bun]) {
    m.position.multiplyScalar(HEAD_K);
    m.scale.multiplyScalar(HEAD_K);
  }
  capsules.splice(capsules.indexOf(cap), 1);
  capsules.splice(capsules.indexOf(bun), 1);

  for (const s of ['left', 'right'] as const) {
    const k = s === 'left' ? 1 : -1;
    style(limb(B(`${s}Shoulder`), [0.12 * k, 0, 0], 0.05, skin), (l) => (l.top === 'tank' || l.top === 'crop' ? skin : top));
    // суставы — сферы, чтобы сгибы были плавными
    const joint = (b: Object3D, r: number, m: Material) => add(b, new Mesh(new SphereGeometry(r, 18, 12), m));
    style(joint(B(`${s}UpperArm`), 0.05, skin), sleeve);
    style(joint(B(`${s}LowerArm`), 0.04, skin), longSleeve);
    joint(B(`${s}Hand`), 0.034, skin);
    joint(B(`${s}UpperLeg`), 0.078, pants);
    style(joint(B(`${s}LowerLeg`), 0.058, pants), (l) => (l.bottom === 'shorts' ? skin : pants));
    joint(B(`${s}Foot`), 0.042, skin);
    style(limb(B(`${s}UpperArm`), [0.26 * k, 0, 0], 0.044, skin), sleeve);
    style(limb(B(`${s}LowerArm`), [0.24 * k, 0, 0], 0.037, skin), longSleeve);
    limb(B(`${s}Hand`), [0.075 * k, 0, 0], 0.032, skin, [1, 1, 0.55]);
    limb(B(`${s}UpperLeg`), [0, -0.41, 0], 0.07, pants);
    style(limb(B(`${s}LowerLeg`), [0, -0.41, 0], 0.052, pants), shin);
    // клёш: расширяется книзу
    const flare = add(B(`${s}LowerLeg`), new Mesh(new CylinderGeometry(0.056, 0.092, 0.39, 18, 1), pants));
    flare.position.set(0, -0.2, 0);
    style(flare, (l) => (l.bottom === 'flare' ? pants : null));
    limb(B(`${s}Foot`), [0, -0.035, 0.13], 0.036, skin, [1.1, 1, 1]);
  }

  // причёски и аксессуары из parts.glb — дочерние объекты кости головы (координаты уже в её системе)
  let worn: Object3D[] = [];
  let body: Body | null = null;
  const muscles = muscleInstances(bones, rest);
  let current = DEFAULT_LOOK;
  let disposed = false;
  // цельное гибкое тело (женское или мужское) — подменяет капсулы, когда загрузится; при смене типа — подмена на лету
  let shownKind: BodyKind | null = null;
  let wantKind: BodyKind | null = null;
  const loadBody = (kind: BodyKind) => {
    if (wantKind === kind) return;
    wantKind = kind;
    loadBodyGeometry(kind)
      .then((geo) => {
        if (disposed || wantKind !== kind) return;
        const next = createBody(geo, bones, rest, muscles);
        next.setLook(current);
        next.setFace(face.blink, face.happy);
        if (body) {
          body.mesh.removeFromParent();
          body.dispose();
        }
        body = next;
        shownKind = kind;
        root.add(body.mesh);
        for (const m of capsules) m.visible = false;
      })
      .catch((e: unknown) => {
        if (wantKind === kind) wantKind = shownKind;
        console.warn('yogi body', e);
      });
  };
  const setLook = (look: YogiLook, parts: Parts | null) => {
    current = look;
    body?.setLook(look);
    if (bodyKind(look.body) !== shownKind) loadBody(bodyKind(look.body));
    skin.color.set(colorOf('skin', look.skin));
    top.color.set(colorOf('topColor', look.topColor));
    pants.color.set(colorOf('bottomColor', look.bottomColor));
    hair.color.set(colorOf('hairColor', look.hairColor));
    for (const { mesh, pick } of styled) {
      const m = pick(look);
      mesh.visible = m !== null && !body;
      if (m) mesh.material = m;
    }
    if (!parts) return;
    for (const o of worn) o.removeFromParent();
    worn = [];
    for (const name of [`hair_${look.hair}`, look.accessory !== 'none' && !isJewelry(look.accessory) ? `acc_${look.accessory}` : '']) {
      const src = name && parts.get(name);
      if (!src) continue;
      const o = src.clone();
      o.traverse((n) => {
        if (!(n instanceof Mesh)) return;
        n.castShadow = true;
        n.receiveShadow = true;
        // «tint» — цвет волос; остальные материалы (золото, оправа, лепестки) — как в модели
        if ((n.material as Material).name === 'tint') n.material = hair;
      });
      o.position.multiplyScalar(HEAD_K);
      o.scale.multiplyScalar(HEAD_K);
      B('head').add(o);
      worn.push(o);
    }
    // украшения (браслеты, мала, чокер…) и венок/ободок — строятся в коде и крепятся к своим костям
    for (const id of [look.jewelry, look.accessory]) {
      if (!id || !isJewelry(id)) continue;
      for (const { bone, object } of buildJewelry(id, bodyKind(look.body))) {
        B(bone).add(object);
        worn.push(object);
      }
    }
    for (const m of fallbackHair) m.visible = !worn.some((o) => o.name.startsWith('hair_'));
  };
  setLook(DEFAULT_LOOK, null);

  const face = { blink: 0, happy: 0, curl: 0.45 };

  loadBody(bodyKind(current.body));

  return {
    setGaze: (x, y) => body?.setGaze(x, y),
    isReady: () => body !== null && shownKind === wantKind,
    root,
    setLook,
    muscles: {
      list: muscles,
      setHeat: (heat, on, time) => body?.setHeat(heat, on, time),
    },
    bone: (n) => bones.get(n) ?? null,
    legLength: 0.82,
    height: 1.72,
    mirrored: false,
    setExpression: (name, value) => {
      if (name === 'blink') face.blink = value;
      else if (name === 'happy') face.happy = value;
      else if (name === 'curl') face.curl = value;
      body?.setFace(face.blink, face.happy, face.curl);
    },
    lookAt: () => {},
    update: () => {},
    dispose: () => {
      disposed = true;
      body?.dispose();
      // геометрии и материалы частей общие (кэш parts.ts) — их не освобождаем
      for (const o of worn) o.removeFromParent();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
