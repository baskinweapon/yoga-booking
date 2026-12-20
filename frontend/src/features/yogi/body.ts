/**
 * Цельное гибкое тело йога: одна гладкая поверхность (public/yogi/body.glb, собрана скриптом
 * frontend/tools/yogi-body.py) на скелете манекена. Веса костей считаются здесь, по расстоянию
 * от вершины до каждой кости, и сглаживаются по соседним вершинам — суставы гнутся и тянутся
 * плавно, без изломов.
 *
 * Одежда — не отдельные куски, а зоны той же поверхности: шейдер красит пиксель в цвет кожи,
 * верха или низа по его положению в исходной T-позе (рукав до локтя, шорты до середины бедра…),
 * поэтому края ровные при любой позе.
 */
import type { YogiLook } from '@yoga/shared';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  Skeleton,
  SkinnedMesh,
  Vector2,
  Vector3,
  Vector4,
  type Bone,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { colorOf, optionIndex } from './look';
import type { MuscleInst } from './muscles';
import type { BoneName } from './rig';

export type BodyKind = 'female' | 'male';
const URL_BODY: Record<BodyKind, string> = {
  female: `${import.meta.env.BASE_URL}yogi/body.glb`,
  male: `${import.meta.env.BASE_URL}yogi/body-m.glb`,
};
const caches = new Map<BodyKind, Promise<BufferGeometry>>();

/** Канон Дорифора: голова = 1/7 роста. Модель тела строит голову в прежних мерах ×HEAD_K вокруг сустава head (y=1.46); тот же масштаб — в tools/yogi-body.py */
export const HEAD_K = 1.06;
export const HEAD_Y = 1.46;

export const bodyKind = (id: string | undefined): BodyKind => (id === 'male' ? 'male' : 'female');

export function loadBodyGeometry(kind: BodyKind = 'female'): Promise<BufferGeometry> {
  const hit = caches.get(kind);
  if (hit) return hit;
  const p = new GLTFLoader()
    .loadAsync(URL_BODY[kind])
    .then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      let geo: BufferGeometry | null = null;
      gltf.scene.traverse((o) => {
        if (geo || !(o instanceof Mesh)) return;
        const g = (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld);
        // веса кожи из Blender (bone heat): номера костей в файле → имена, переназначим на скелет манекена
        if (o instanceof SkinnedMesh && g.getAttribute('skinIndex')) g.userData.boneNames = o.skeleton.bones.map((b) => b.name);
        // корректирующие формы суставов: имена «cs|кость|ось|угол» по порядку целей
        if (o.morphTargetDictionary) {
          const names: string[] = [];
          for (const [n, i] of Object.entries(o.morphTargetDictionary)) names[i] = n;
          g.userData.morphNames = names;
        }
        geo = g;
      });
      if (!geo) throw new Error('body.glb: no mesh');
      return geo;
    })
    .catch((err: unknown) => {
      caches.delete(kind);
      throw err;
    });
  caches.set(kind, p);
  return p;
}

/** Кость для весов: отрезок от её сустава до конца и «толщина» тела вокруг неё */
interface Seg {
  bone: BoneName;
  a: Vector3;
  b: Vector3;
  r: number;
}

/** Отрезки костей в T-позе (rest — положения суставов в системе корня) */
function segments(rest: Map<BoneName, Vector3>): Seg[] {
  const P = (n: BoneName) => rest.get(n)!;
  const off = (n: BoneName, x: number, y: number, z: number) => P(n).clone().add(new Vector3(x, y, z));
  const segs: Seg[] = [
    { bone: 'hips', a: off('hips', 0, -0.07, 0), b: P('spine'), r: 0.12 },
    { bone: 'spine', a: P('spine'), b: P('chest'), r: 0.1 },
    { bone: 'chest', a: P('chest'), b: P('upperChest'), r: 0.11 },
    { bone: 'upperChest', a: P('upperChest'), b: P('neck'), r: 0.115 },
    { bone: 'neck', a: P('neck'), b: P('head'), r: 0.075 },
    { bone: 'head', a: off('head', 0, 0.03, 0), b: off('head', 0, 0.2, 0), r: 0.1 },
  ];
  for (const s of ['left', 'right'] as const) {
    const k = s === 'left' ? 1 : -1;
    const n = (b: string) => `${s}${b}` as BoneName;
    segs.push(
      { bone: n('Shoulder'), a: P(n('Shoulder')), b: P(n('UpperArm')), r: 0.06 },
      { bone: n('UpperArm'), a: P(n('UpperArm')), b: P(n('LowerArm')), r: 0.045 },
      { bone: n('LowerArm'), a: P(n('LowerArm')), b: P(n('Hand')), r: 0.036 },
      { bone: n('Hand'), a: P(n('Hand')), b: off(n('Hand'), 0.1 * k, 0, 0), r: 0.03 },
      { bone: n('UpperLeg'), a: P(n('UpperLeg')), b: P(n('LowerLeg')), r: 0.07 },
      { bone: n('LowerLeg'), a: P(n('LowerLeg')), b: P(n('Foot')), r: 0.047 },
      { bone: n('Foot'), a: P(n('Foot')), b: off(n('Foot'), 0, -0.035, 0.14), r: 0.04 },
    );
  }
  return segs;
}

function distToSeg(p: Vector3, a: Vector3, ab: Vector3, tmp: Vector3) {
  const t = Math.min(1, Math.max(0, tmp.subVectors(p, a).dot(ab) / ab.lengthSq()));
  return tmp.copy(a).addScaledVector(ab, t).distanceTo(p);
}

/** Веса из файла: индексы костей файла → индексы скелета манекена (по имени) */
function remapSkin(geo: BufferGeometry, names: string[], index: Map<BoneName, number>) {
  const si = geo.getAttribute('skinIndex');
  const sw = geo.getAttribute('skinWeight');
  const map = names.map((n) => index.get(n as BoneName) ?? 0);
  const outI = new Uint16Array(si.count * 4);
  const outW = new Float32Array(si.count * 4);
  for (let i = 0; i < si.count; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += sw.getComponent(i, k);
    for (let k = 0; k < 4; k++) {
      outI[i * 4 + k] = map[si.getComponent(i, k)] ?? 0;
      outW[i * 4 + k] = sum > 0 ? sw.getComponent(i, k) / sum : k === 0 ? 1 : 0;
    }
  }
  geo.setAttribute('skinIndex', new BufferAttribute(outI, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(outW, 4));
}

/** Веса 4 ближайших костей для каждой вершины */
function computeSkin(geo: BufferGeometry, segs: Seg[], index: Map<BoneName, number>) {
  const pos = geo.getAttribute('position');
  const n = pos.count;
  const S = segs.length;
  const w = new Float32Array(n * S);
  const p = new Vector3();
  const tmp = new Vector3();
  const abs = segs.map((s) => s.b.clone().sub(s.a));
  const d = new Float32Array(S);
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(pos, i);
    let min = Infinity;
    for (let j = 0; j < S; j++) {
      const sg = segs[j]!;
      // таз ниже паха почти не тянет: внутренняя сторона бедра целиком идёт за ногой
      // (пах и ягодицы остаются на тазу — иначе провисают в широкой стойке)
      let r = sg.r;
      if (sg.bone === 'hips') {
        const below = Math.min(1, Math.max(0, (sg.a.y - 0.03 - p.y) / 0.05));
        const front = Math.min(1, Math.max(0, (p.z + 0.02) / 0.03));
        r *= 1 - 0.6 * below * front;
      }
      d[j] = distToSeg(p, sg.a, abs[j]!, tmp) / r;
      min = Math.min(min, d[j]!);
    }
    let sum = 0;
    for (let j = 0; j < S; j++) {
      const v = Math.exp(-6 * (d[j]! - min));
      w[i * S + j] = v;
      sum += v;
    }
    for (let j = 0; j < S; j++) w[i * S + j]! /= sum;
  }

  // сгладить веса по соседям: изгиб расходится по коже мягко
  const idx = geo.index;
  if (idx) {
    const nb: number[][] = Array.from({ length: n }, () => []);
    for (let f = 0; f < idx.count; f += 3) {
      const a = idx.getX(f);
      const b = idx.getX(f + 1);
      const c = idx.getX(f + 2);
      nb[a]!.push(b, c);
      nb[b]!.push(a, c);
      nb[c]!.push(a, b);
    }
    let src = w;
    let dst = new Float32Array(n * S);
    for (let it = 0; it < 6; it++) {
      for (let i = 0; i < n; i++) {
        const list = nb[i]!;
        for (let j = 0; j < S; j++) {
          let acc = src[i * S + j]!;
          for (const k of list) acc += src[k * S + j]!;
          dst[i * S + j] = acc / (list.length + 1);
        }
      }
      [src, dst] = [dst, src];
    }
    w.set(src);
  }

  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const order = Array.from({ length: S }, (_, j) => j);
  for (let i = 0; i < n; i++) {
    order.sort((x, y) => w[i * S + y]! - w[i * S + x]!);
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += w[i * S + order[k]!]!;
    for (let k = 0; k < 4; k++) {
      skinIndex[i * 4 + k] = index.get(segs[order[k]!]!.bone)!;
      skinWeight[i * 4 + k] = w[i * S + order[k]!]! / sum;
    }
  }
  geo.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
}

/** Где кончается одежда (координаты T-позы, метры) */
function cut(look: YogiLook) {
  const sleeve = { tank: 0.135, crop: 0.135, tee: 0.3, long: 0.64 }[look.top] ?? 0.3;
  return {
    sleeve,
    topLow: look.top === 'crop' ? 1.14 : 0.995,
    pantsLow: look.bottom === 'shorts' ? 0.64 : 0.075,
    flare: look.bottom === 'flare' ? 1 : 0,
  };
}

export interface Body {
  mesh: SkinnedMesh;
  setLook(look: YogiLook): void;
  /** Подсветка мышц: сила для каждой (порядок muscles), on — общий показ 0..1 */
  setHeat(heat: ArrayLike<number>, on: number, time: number): void;
  /** Выражение лица: глаза закрыты 0..1, улыбка 0..1 */
  /** curl — сгиб пальцев 0..1 */
  setFace(blink: number, happy: number, curl?: number): void;
  /** Взгляд: -1..1 вбок (к левому плечу йога +) и вверх */
  setGaze(x: number, y: number): void;
  dispose(): void;
}

/**
 * Собрать тело на костях манекена. bones — в T-позе с нулевыми поворотами;
 * rest — положения их суставов в системе корня (до любых поз).
 */
/** Матрица кости (поворот + перенос) → кватернион поворота */
const DQ_FUNCS = /* glsl */ `
vec4 dqRot(mat4 m) {
  float t = m[0][0] + m[1][1] + m[2][2];
  vec4 q;
  if (t > 0.0) {
    float s = sqrt(t + 1.0) * 2.0;
    q = vec4((m[1][2] - m[2][1]) / s, (m[2][0] - m[0][2]) / s, (m[0][1] - m[1][0]) / s, 0.25 * s);
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    float s = sqrt(1.0 + m[0][0] - m[1][1] - m[2][2]) * 2.0;
    q = vec4(0.25 * s, (m[1][0] + m[0][1]) / s, (m[2][0] + m[0][2]) / s, (m[1][2] - m[2][1]) / s);
  } else if (m[1][1] > m[2][2]) {
    float s = sqrt(1.0 + m[1][1] - m[0][0] - m[2][2]) * 2.0;
    q = vec4((m[1][0] + m[0][1]) / s, 0.25 * s, (m[2][1] + m[1][2]) / s, (m[2][0] - m[0][2]) / s);
  } else {
    float s = sqrt(1.0 + m[2][2] - m[0][0] - m[1][1]) * 2.0;
    q = vec4((m[2][0] + m[0][2]) / s, (m[2][1] + m[1][2]) / s, 0.25 * s, (m[0][1] - m[1][0]) / s);
  }
  return q;
}
vec4 qMul(vec4 a, vec4 b) {
  return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}
void dqAdd(mat4 m, float w, vec4 ref, inout vec4 r, inout vec4 d) {
  vec4 q = dqRot(m);
  if (dot(q, ref) < 0.0) w = -w;
  vec4 dd = 0.5 * qMul(vec4(m[3].xyz, 0.0), q);
  r += q * w;
  d += dd * w;
}
`;
const DQ_BLEND = /* glsl */ `
  vec4 dqR = vec4(0.0);
  vec4 dqD = vec4(0.0);
  vec4 dqRef = dqRot(boneMatX);
  dqAdd(boneMatX, skinWeight.x, dqRef, dqR, dqD);
  dqAdd(boneMatY, skinWeight.y, dqRef, dqR, dqD);
  dqAdd(boneMatZ, skinWeight.z, dqRef, dqR, dqD);
  dqAdd(boneMatW, skinWeight.w, dqRef, dqR, dqD);
  float dqLen = length(dqR);
  dqR /= dqLen;
  dqD /= dqLen;
`;
const DQ_NORMAL = `
#ifdef USE_SKINNING
${DQ_BLEND}
  objectNormal += 2.0 * cross(dqR.xyz, cross(dqR.xyz, objectNormal) + dqR.w * objectNormal);
#endif
`;
const DQ_VERTEX = /* glsl */ `
#ifdef USE_SKINNING
  transformed += 2.0 * cross(dqR.xyz, cross(dqR.xyz, transformed) + dqR.w * transformed);
  transformed += 2.0 * (dqR.w * dqD.xyz - dqD.w * dqR.xyz + cross(dqR.xyz, dqD.xyz));
#endif
`;

/** Суставы со складками: [кость сустава, следующая кость] */
const FOLDS: [BoneName, BoneName][] = [
  ['leftLowerArm', 'leftHand'],
  ['rightLowerArm', 'rightHand'],
  ['leftLowerLeg', 'leftFoot'],
  ['rightLowerLeg', 'rightFoot'],
  ['leftUpperLeg', 'leftLowerLeg'],
  ['rightUpperLeg', 'rightLowerLeg'],
];

export function createBody(
  src: BufferGeometry,
  bones: Map<BoneName, Bone>,
  rest: Map<BoneName, Vector3>,
  muscles: MuscleInst[],
): Body {
  const NM = muscles.length;
  const geo = src.clone();
  const list = [...bones.values()];
  const index = new Map([...bones.keys()].map((name, i) => [name, i]));
  const names = geo.userData.boneNames as string[] | undefined;
  if (names && geo.getAttribute('skinIndex')) remapSkin(geo, names, index);
  else computeSkin(geo, segments(rest), index);

  const u = {
    uSkin: { value: new Color() },
    uTop: { value: new Color() },
    uBottom: { value: new Color() },
    uSleeve: { value: 0.3 },
    uTopLow: { value: 0.995 },
    uPantsLow: { value: 0.075 },
    uFlare: { value: 0 },
    uMA: { value: muscles.map((m) => new Vector4(m.zoneA.x, m.zoneA.y, m.zoneA.z, m.zoneR)) },
    uMB: { value: muscles.map((m) => new Vector4(m.zoneB.x, m.zoneB.y, m.zoneB.z, 0)) },
    uMH: { value: new Float32Array(NM) },
    uMOn: { value: 0 },
    uTime: { value: 0 },
    uBlink: { value: 0 },
    uGaze: { value: new Vector2() },
    uHappy: { value: 0 },
    uBrow: { value: new Color() },
    uFace: { value: new Vector3() },
    uIris: { value: new Color('#5a3820') },
    uFacial: { value: 0 },
    // складки на сгибах: сустав (T-поза), ось нижнего сегмента, куда и насколько согнут
    uJ: { value: FOLDS.map(([j]) => rest.get(j)!.clone()) },
    uAx: { value: FOLDS.map(([j, c]) => rest.get(c)!.clone().sub(rest.get(j)!).normalize()) },
    uIn: { value: FOLDS.map(() => new Vector3()) },
  };
  const mat = new MeshStandardMaterial({ roughness: 0.7, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;\nuniform float uFlare;\n' + DQ_FUNCS)
      // скиннинг дуальными кватернионами: на сгибах (бёдра сидя, плечи) кожа не схлопывается
      .replace('#include <skinnormal_vertex>', DQ_NORMAL)
      .replace('#include <skinning_vertex>', DQ_VERTEX)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vBind = position;
// голова увеличена вокруг сустава head: лицо и щёки рисуем в прежних мерах
vBind = mix(position, vec3(0.0, ${HEAD_Y}, 0.0) + (position - vec3(0.0, ${HEAD_Y}, 0.0)) / ${HEAD_K.toFixed(3)}, smoothstep(1.43, 1.47, position.y));
// клёш: штанина расширяется книзу
if (uFlare > 0.5 && position.y < 0.48 && position.y > 0.02) {
  vec2 axis = vec2(0.085 * sign(position.x), 0.0);
  float k = smoothstep(0.42, 0.08, position.y);
  transformed.xz += (position.xz - axis) * k * 1.5;
}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBind;
uniform vec3 uSkin;
uniform vec3 uTop;
uniform vec3 uBottom;
uniform float uSleeve;
uniform float uTopLow;
uniform float uPantsLow;
uniform vec4 uMA[${NM}];
uniform vec4 uMB[${NM}];
uniform float uMH[${NM}];
uniform float uMOn;
uniform float uTime;
uniform float uBlink;
uniform float uHappy;
uniform vec3 uBrow;
uniform vec3 uFace;
uniform vec2 uGaze;
uniform vec3 uIris;
uniform float uFacial;
uniform vec3 uJ[6];
uniform vec3 uAx[6];
uniform vec3 uIn[6];
float line(float v, float at, float w) { float a = fwidth(v) * 0.8 + 1e-5; return 1.0 - smoothstep(w - a, w + a, abs(v - at)); }
float edge(float v, float at) { float w = fwidth(v) * 0.8 + 1e-4; return smoothstep(at - w, at + w, v); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float ax = abs(vBind.x);
float y = vBind.y;
// верх: от низа до выреза горловины, по рукаву — до uSleeve
float neck = 1.372 + smoothstep(0.05, 0.14, ax) * 0.06;
float topM = edge(y, uTopLow) * (1.0 - edge(y, neck)) * (1.0 - edge(ax, uSleeve));
// низ: от пояса до uPantsLow (руки в T-позе выше пояса)
float botM = (1.0 - edge(y, 0.995)) * edge(y, uPantsLow);
vec3 cloth = mix(mix(uSkin, uBottom, botM), uTop, topM);
// ---- детали одежды: кромки, швы, строчка, трикотаж, складки ----
{
  float ang = atan(vBind.z, vBind.x);
  float dash = step(0.45, fract(ang * 36.0 + y * 0.0));
  float dashV = step(0.45, fract(y * 260.0));
  float dashA = step(0.45, fract(ax * 260.0));
  float dk = 0.0;   // затемнение (кромка, шов)
  float st = 0.0;   // строчка — чуть светлее ткани
  // верх: подгибка снизу, окантовка горловины и рукава/проймы
  if (topM > 0.01) {
    float hem = edge(y, uTopLow) * (1.0 - edge(y, uTopLow + 0.016));
    dk += hem * 0.06;
    st += line(y, uTopLow + 0.011, 0.0007) * step(0.45, fract(ang * 40.0));
    float nb = edge(y, neck - 0.011);
    dk += nb * 0.1;
    st += line(y, neck - 0.008, 0.0006) * step(0.45, fract(vBind.x * 260.0));
    if (ax > 0.1 && y > 1.22) {
      float cuff = edge(ax, uSleeve - 0.013);
      dk += cuff * 0.08;
      st += line(ax, uSleeve - 0.009, 0.0007) * step(0.45, fract(atan(vBind.z, y - 1.345) * 9.0));
      // шов снизу рукава
      dk += line(vBind.z, 0.0, 0.0011) * step(y, 1.345) * 0.16;
    }
    // боковые швы
    if (ax > 0.07 && ax < 0.2 && y < 1.29) {
      dk += line(vBind.z, -0.004, 0.0012) * 0.16;
      st += line(vBind.z, -0.0075, 0.0006) * dashV;
    }
  }
  // низ: широкая резинка на поясе, подгибка штанины, швы по ноге
  if (botM > 0.01) {
    float wb = edge(y, 0.948) * botM;
    dk += wb * 0.07;
    dk += line(y, 0.948, 0.0012) * 0.18;
    st += (line(y, 0.953, 0.0006) + line(y, 0.988, 0.0006)) * dash;
    float cuff = (1.0 - edge(y, uPantsLow + 0.014)) * botM;
    dk += cuff * 0.07;
    st += line(y, uPantsLow + 0.01, 0.0007) * step(0.45, fract(atan(vBind.z, vBind.x - sign(vBind.x) * 0.085) * 6.0));
    if (y < 0.93) {
      dk += line(vBind.z, 0.0, 0.0012) * 0.15;
      st += line(vBind.z, 0.0035, 0.0006) * dashV;
    }
  }
  float clothHere = max(topM, botM);
  // трикотаж: мелкая петля, гаснет вдали (без муара)
  float kp = y * 1500.0;
  float kq = (vBind.x + vBind.z) * 1500.0;
  float kfade = 1.0 - smoothstep(0.12, 0.5, max(fwidth(kp), fwidth(kq)));
  float knit = sin(kp) * sin(kq) * 0.022 * kfade;
  // складки там, где сустав согнут: гармошка на внутренней стороне сгиба
  float crease = 0.0;
  for (int i = 0; i < 6; i++) {
    float amt = length(uIn[i]);
    if (amt < 0.08) continue;
    vec3 r = vBind - uJ[i];
    float d = dot(r, uAx[i]);
    vec3 pp = r - uAx[i] * d;
    float pl = length(pp);
    if (abs(d) > 0.07 || pl > 0.1) continue;
    float side = dot(pp / max(pl, 1e-4), uIn[i] / amt);
    float inner = smoothstep(-0.2, 0.7, side);
    float win = 1.0 - smoothstep(0.012, 0.06, abs(d));
    float wave = 0.5 + 0.5 * sin(d * 230.0 + side * 2.5 + float(i));
    crease = max(crease, amt * inner * win * pow(wave, 2.0));
  }
  cloth *= 1.0 - clamp(dk, 0.0, 0.3) * clothHere;
  cloth = mix(cloth, cloth * 1.18 + 0.035, clamp(st, 0.0, 1.0) * 0.55 * clothHere);
  cloth *= 1.0 + knit * clothHere;
  cloth *= 1.0 - 0.4 * crease * clothHere;
}
// борода, усы, щетина — цветом волос; 1 щетина, 2 усы, 3 борода
if (uFacial > 0.5 && vBind.z > -0.02 && y > 1.43 && y < 1.6) {
  vec2 f = vec2(vBind.x, y - 1.56);
  float px = max(fwidth(f.y), 1e-5);
  float ax2 = abs(f.x);
  // нижняя часть лица: от скул вниз, с бакенбардами по бокам, под подбородком
  // нижняя часть лица: от линии чуть выше рта вниз, мягкие края, к затылку сходит на нет
  float topY = -0.037 + 0.006 * smoothstep(0.02, 0.075, ax2);
  float jaw = (1.0 - smoothstep(topY - 0.016, topY + 0.002, f.y)) * smoothstep(0.0, 0.05, vBind.z);
  // не заходить на губы
  vec2 mm = vec2(f.x, f.y + 0.047);
  float lips = 1.0 - smoothstep(0.0, 0.004, length(vec2(max(abs(mm.x) - 0.012, 0.0), mm.y - 16.0 * mm.x * mm.x)) - 0.0015);
  float grain = fract(sin(dot(floor(vBind * 900.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float stub = jaw * (0.24 + 0.2 * grain);
  // усы: дуга над верхней губой
  vec2 mu = vec2(f.x, f.y + 0.0375);
  // густые усы: плотная подкова над губой, концы чуть опускаются
  float mo = length(vec2(mu.x / 0.031, (mu.y + 8.0 * mu.x * mu.x) / (0.0068 - 0.06 * abs(mu.x) * abs(mu.x) * 4.0)));
  float must = 1.0 - smoothstep(1.0 - px * 160.0, 1.0 + px * 160.0, mo);
  must *= 1.0 - 0.25 * smoothstep(0.3, 1.0, mo) * grain;
  float fa = 0.0;
  if (uFacial < 1.5) fa = stub;
  else if (uFacial < 2.5) fa = max(must * 0.9, stub * 0.3);
  else fa = max(jaw * (0.82 + 0.15 * grain), must) * (1.0 - lips * 0.9);
  cloth = mix(cloth, uBrow * 0.85, clamp(fa, 0.0, 1.0));
}
// лицо: рисуется на передней стороне головы (в координатах T-позы); варианты — uFace (глаза, брови, рот)
if (vBind.z > 0.06 && y > 1.47 && y < 1.64) {
  vec2 f = vec2(vBind.x, y - 1.56);
  float px = max(fwidth(f.y), 1e-5);
  float open = 1.0 - uBlink;
  float eyeT = uFace.x;
  float browT = uFace.y;
  float mouthT = uFace.z;
  vec3 lash = vec3(0.13, 0.09, 0.08);

  // ---- глаза ----
  vec2 e = vec2(abs(f.x) - 0.036, f.y + 0.001);
  vec2 er = vec2(0.0128, 0.0132);                       // круглые
  if (eyeT > 0.5 && eyeT < 1.5) er = vec2(0.0132, 0.0102); // миндаль
  if (eyeT > 2.5 && eyeT < 3.5) er = vec2(0.0125, 0.0148); // сияющие
  float eo = length(e / vec2(er.x, er.y * max(open, 0.05)));
  float eyeA = (1.0 - smoothstep(1.0 - px * 90.0, 1.0 + px * 90.0, eo)) * smoothstep(0.08, 0.3, open);
  float lid = 0.0;
  if (eyeT > 1.5 && eyeT < 2.5) {
    // мечтательные: верхнее веко прикрывает половину глаза
    float lidY = 0.0025 - 22.0 * e.x * e.x;
    eyeA *= 1.0 - smoothstep(lidY - px, lidY + px, e.y);
    lid = (1.0 - smoothstep(0.0011, 0.0011 + px * 1.5, abs(e.y - lidY))) * (1.0 - smoothstep(0.0105, 0.012, abs(e.x))) * open;
  }
  if (eyeT > 0.5 && eyeT < 1.5) {
    // миндаль: подводка верхнего века, уголок наружу
    float ly = er.y * open * 0.92 - 60.0 * e.x * e.x + 0.12 * e.x;
    lid = (1.0 - smoothstep(0.0012, 0.0012 + px * 1.5, abs(e.y - ly))) * (1.0 - smoothstep(0.0125, 0.0142, abs(e.x))) * smoothstep(0.2, 0.6, open);
  }
  if (eyeT > 3.5) {
    // ресницы: три штриха у внешнего верхнего края
    for (int k = 0; k < 3; k++) {
      float ang = 0.35 + float(k) * 0.42;
      vec2 base = vec2(cos(ang), sin(ang)) * vec2(er.x, er.y * open) * 0.95;
      vec2 dir = normalize(vec2(cos(ang), sin(ang) * 1.3));
      vec2 q = e - base;
      float tq = clamp(dot(q, dir), 0.0, 0.0042);
      float dq = length(q - dir * tq);
      lid = max(lid, (1.0 - smoothstep(0.0007, 0.0007 + px * 1.5, dq)) * smoothstep(0.4, 0.8, open));
    }
  }
  float glint = (1.0 - smoothstep(0.0018, 0.0018 + px, length(e - vec2(0.0032 * sign(f.x), 0.005)))) * smoothstep(0.5, 0.9, open);
  if (eyeT > 2.5 && eyeT < 3.5) {
    glint = max((1.0 - smoothstep(0.0026, 0.0026 + px, length(e - vec2(0.0035 * sign(f.x), 0.0058)))),
                (1.0 - smoothstep(0.0012, 0.0012 + px, length(e - vec2(-0.0032 * sign(f.x), -0.0055))))) * smoothstep(0.5, 0.9, open);
  }
  // закрытый глаз — дужка ‿
  float arc = abs(e.y + 0.002 - 42.0 * e.x * e.x);
  float closedA = (1.0 - smoothstep(0.0011, 0.0011 + px * 1.5, arc)) * (1.0 - smoothstep(0.0105, 0.0118, abs(e.x))) * smoothstep(0.3, 0.9, uBlink);

  // ---- брови ----
  vec2 b = vec2(abs(f.x) - 0.038, f.y - 0.0215);
  float bk = 22.0;
  float bw = 0.0014;
  float bl = 0.013;
  if (browT > 0.5 && browT < 1.5) { bk = 3.0; b.y += 0.12 * b.x - 0.001; }       // прямые, чуть вниз к вискам
  if (browT > 1.5 && browT < 2.5) { bk = 48.0; b.y -= 0.0015; }                   // дугой
  if (browT > 2.5) { bk = 16.0; bw = 0.0024 - 0.06 * max(b.x, 0.0); bl = 0.014; } // густые, сужаются к краю
  float browA = (1.0 - smoothstep(bw, bw + px * 1.5, abs(b.y + bk * b.x * b.x))) * (1.0 - smoothstep(bl - 0.0015, bl, abs(b.x))) * 0.88;

  // ---- рот ----
  vec2 m = vec2(f.x, f.y + 0.047);
  float curv = mix(14.0, 50.0, uHappy);
  float mw = mix(0.010, 0.0135, uHappy);
  if (mouthT > 0.5 && mouthT < 1.5) { curv = 48.0; mw = 0.0135; }
  if (mouthT > 1.5 && mouthT < 2.5) { curv = 6.0 + 20.0 * uHappy; mw = 0.0075; }
  float mouthA = (1.0 - smoothstep(0.0011, 0.0011 + px * 1.5, abs(m.y - curv * m.x * m.x))) * (1.0 - smoothstep(mw - 0.0015, mw, abs(m.x)));
  float mouthFill = 0.0;
  if (mouthT > 2.5 && mouthT < 3.5) {
    // широкая открытая улыбка: ровный верх, дуга снизу
    float top = 0.002 + 30.0 * m.x * m.x;
    float bot = -0.0105 + 60.0 * m.x * m.x;
    float inside = smoothstep(bot - px, bot + px, m.y) * (1.0 - smoothstep(top - px, top + px, m.y));
    mouthFill = inside;
    mouthA = 0.0;
  }
  if (mouthT > 3.5) {
    // котик :3 — две маленькие дужки
    vec2 c = vec2(abs(m.x) - 0.0052, m.y + 0.001);
    mouthA = (1.0 - smoothstep(0.001, 0.001 + px * 1.5, abs(c.y - 70.0 * c.x * c.x + 0.0012))) * (1.0 - smoothstep(0.0045, 0.0058, abs(c.x)));
  }

  // румянец
  float blush = (1.0 - smoothstep(0.002, 0.022, length(vec2((abs(f.x) - 0.052) * 0.85, f.y + 0.024)))) * (0.16 + 0.1 * uHappy);
  cloth = mix(cloth, cloth * vec3(1.08, 0.78, 0.74), blush);
  // нижняя губа — мягкий тон под линией рта (у открытой улыбки свой рисунок)
  float lowLip = (1.0 - smoothstep(0.55, 1.0, length(vec2(m.x / 0.0088, (m.y - curv * m.x * m.x + 0.0029) / 0.0023)))) * step(mouthT, 2.5);
  cloth = mix(cloth, uSkin * vec3(0.86, 0.6, 0.58), lowLip * 0.45);
  cloth = mix(cloth, uBrow, browA);
  vec3 lip = uSkin * vec3(0.62, 0.38, 0.38);
  cloth = mix(cloth, mix(vec3(0.86, 0.45, 0.45), vec3(0.42, 0.13, 0.14), smoothstep(0.0012, 0.0035, m.y - (-0.0105 + 60.0 * m.x * m.x))), mouthFill);
  cloth = mix(cloth, lip, mouthA);
  // глаз: белок с тенью от века, радужка с тёмным ободком и светлым низом, зрачок, линия ресниц сверху
  vec2 ic = vec2(uGaze.x * sign(f.x) * 0.0036, -0.0008 + uGaze.y * 0.0024);
  float ri = min(er.y * 0.74, er.x * 0.7);
  float id = length(e - ic);
  float irisA = (1.0 - smoothstep(ri - px * 1.2, ri + px * 1.2, id)) * eyeA;
  float pupilA = (1.0 - smoothstep(ri * 0.46 - px, ri * 0.46 + px, id)) * eyeA;
  float ny = e.y / max(er.y * open, 1e-4);
  vec3 sclera = vec3(0.96, 0.94, 0.91) * (1.0 - 0.22 * smoothstep(0.1, 0.95, ny));
  vec3 iris = mix(uIris * 0.32, uIris * 1.15, smoothstep(0.15, 0.95, -(e.y - ic.y) / ri * 0.5 + 0.55));
  iris = mix(iris, uIris * 0.22, smoothstep(0.72, 1.0, id / ri)); // ободок
  iris *= 1.0 - 0.3 * smoothstep(0.2, 0.9, ny);                              // тень века
  float lashTop = smoothstep(0.78, 0.9, eo) * (1.0 - smoothstep(1.14, 1.22, eo)) * smoothstep(-0.35, 0.15, ny) * smoothstep(0.08, 0.3, open);
  cloth = mix(cloth, sclera, eyeA);
  cloth = mix(cloth, iris, irisA);
  cloth = mix(cloth, vec3(0.04, 0.03, 0.03), pupilA);
  cloth = mix(cloth, lash, max(max(lashTop, closedA), lid));
  cloth = mix(cloth, vec3(1.0), glint);
}
float clothM = max(topM, botM);
float skinM = 1.0 - clothM;
// кожа: там, где она тоньше и кровь ближе, — теплее и розовее (уши, нос, щёки, пальцы, колени, локти)
{
  float warm = 0.0;
  warm += (1.0 - smoothstep(0.004, 0.02, abs(ax - 0.104))) * (1.0 - smoothstep(0.02, 0.04, abs(y - 1.552))); // уши
  warm += (1.0 - smoothstep(0.006, 0.02, length(vec2(vBind.x, y - 1.538)))) * smoothstep(0.1, 0.118, vBind.z) * 0.8; // кончик носа
  warm += (1.0 - smoothstep(0.01, 0.035, length(vec2(ax - 0.05, y - 1.53)))) * step(0.06, vBind.z) * 0.45; // щёки
  warm += smoothstep(0.7, 0.79, ax) * step(1.2, y) * 0.7; // пальцы рук
  warm += (1.0 - smoothstep(0.015, 0.05, length(vec2(ax - 0.085, y - 0.46)))) * smoothstep(0.0, 0.04, vBind.z) * 0.5; // колени
  warm += (1.0 - smoothstep(0.012, 0.04, length(vec2(ax - 0.415, y - 1.345)))) * 0.35; // локти
  warm += (1.0 - smoothstep(0.0, 0.03, y)) * 0.5 + smoothstep(0.1, 0.16, vBind.z) * step(y, 0.06) * 0.4; // пятки, пальцы ног
  cloth = mix(cloth, cloth * vec3(1.04, 0.8, 0.78), clamp(warm, 0.0, 1.0) * 0.55 * skinM);
}
diffuseColor.rgb = cloth;
// мышцы: тело светлеет, растянутые мышцы наливаются красным
float heat = 0.0;
float flow = 0.0;
if (uMOn > 0.001) {
  for (int i = 0; i < ${NM}; i++) {
    float h = uMH[i];
    if (h < 0.004) continue;
    vec3 a = uMA[i].xyz;
    vec3 ab = uMB[i].xyz - a;
    float t = clamp(dot(vBind - a, ab) / dot(ab, ab), 0.0, 1.0);
    float r = uMA[i].w;
    float d = length(vBind - a - ab * t);
    // мягкий край, к сухожилиям сужается
    float m = (1.0 - smoothstep(r * 0.35, r, d)) * (0.45 + 0.55 * sin(t * 3.14159));
    float v = m * h;
    if (v > heat) {
      heat = v;
      // волна вдоль мышцы — «тянется» от середины к концам
      flow = 0.5 + 0.5 * sin(abs(t - 0.5) * 22.0 - uTime * 3.2);
    }
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.9, 0.87), 0.45 * uMOn);
  vec3 red = mix(vec3(0.98, 0.52, 0.38), vec3(0.82, 0.07, 0.09), smoothstep(0.2, 0.9, heat));
  diffuseColor.rgb = mix(diffuseColor.rgb, red, smoothstep(0.02, 0.55, heat) * uMOn);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(0.5, 0.82, clothM);`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        `// ткань: мягкий бархатистый отлив по краю силуэта
{
  float fr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * fr * 0.16 * max(topM, botM);
  // кожа: свет рассеивается под поверхностью — тени тёплые, край силуэта чуть просвечивает красным
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.95, 0.42, 0.3) * (0.09 + pow(fr, 0.7) * 0.3) * skinM * (1.0 - uMOn);
}
#include <lights_fragment_begin>`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.85, 0.08, 0.06) * heat * uMOn * (0.28 + 0.2 * flow);`,
      );
  };
  mat.customProgramCacheKey = () => `yogi-body-v8-${NM}`;

  const mesh = new SkinnedMesh(geo, mat);
  mesh.name = 'body';
  mesh.castShadow = true;
  // тень считается тем же скиннингом, что и тело
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + DQ_FUNCS)
      .replace('#include <skinning_vertex>', '#ifdef USE_SKINNING\n' + DQ_BLEND + '\n#endif\n' + DQ_VERTEX);
  };
  depth.customProgramCacheKey = () => 'yogi-body-depth-v1';
  mesh.customDepthMaterial = depth;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const inverses = list.map((b) => {
    const r = rest.get(b.name as BoneName)!;
    return new Matrix4().makeTranslation(-r.x, -r.y, -r.z);
  });
  mesh.bind(new Skeleton(list, inverses), new Matrix4());
  // корректирующие формы: включаются по углу сустава в направлении, для которого слеплены
  const drivers: { i: number; bone: Bone; r0: Vector3; len2: number }[] = [];
  ((geo.userData.morphNames as string[] | undefined) ?? []).forEach((n, i) => {
    const [tag, bone, axis, ang] = n.split('|');
    const b = bones.get(bone as BoneName);
    if (tag !== 'cs' || !b || !axis) return;
    const r0 = new Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0).multiplyScalar(Number(ang));
    drivers.push({ i, bone: b, r0, len2: r0.lengthSq() });
  });
  const curlIdx: number[] = [];
  ((geo.userData.morphNames as string[] | undefined) ?? []).forEach((n, i) => {
    if (n.startsWith('hand|')) curlIdx.push(i);
  });
  const rv = new Vector3();
  const rotVec = (b: Bone) => {
    const q = b.quaternion;
    const sgn = q.w < 0 ? -1 : 1;
    const w = Math.min(1, Math.abs(q.w));
    const ang = 2 * Math.acos(w);
    const sn = Math.sqrt(1 - w * w);
    if (sn < 1e-5) return rv.set(0, 0, 0);
    return rv.set(q.x * sgn, q.y * sgn, q.z * sgn).multiplyScalar(ang / sn);
  };
  // каждый кадр: насколько согнуты локти, колени, бёдра — и в какую сторону (для складок ткани)
  const qv = new Vector3();
  mesh.onBeforeRender = () => {
    const inf = mesh.morphTargetInfluences;
    if (inf) {
      for (const d of drivers) {
        const t = Math.min(1, Math.max(0, rotVec(d.bone).dot(d.r0) / d.len2));
        inf[d.i] = t * t * (3 - 2 * t);
      }
    }
    FOLDS.forEach(([j], i) => {
      const bone = bones.get(j);
      const out = u.uIn.value[i]!;
      if (!bone) return void out.set(0, 0, 0);
      const ax = u.uAx.value[i]!;
      qv.copy(ax).applyQuaternion(bone.quaternion);
      out.copy(qv).addScaledVector(ax, -qv.dot(ax));
    });
  };

  return {
    mesh,
    setLook(look) {
      u.uSkin.value.set(colorOf('skin', look.skin));
      u.uTop.value.set(colorOf('topColor', look.topColor));
      u.uBottom.value.set(colorOf('bottomColor', look.bottomColor));
      const c = cut(look);
      u.uSleeve.value = c.sleeve;
      u.uTopLow.value = c.topLow;
      u.uPantsLow.value = c.pantsLow;
      u.uFlare.value = c.flare;
      // брови — цвета волос, чуть темнее
      u.uIris.value.set(colorOf('eyeColor', look.eyeColor));
      u.uFace.value.set(optionIndex('eyes', look.eyes), optionIndex('brows', look.brows), optionIndex('mouth', look.mouth));
      u.uFacial.value = optionIndex('facial', look.facial);
      u.uBrow.value.set(colorOf('hairColor', look.hairColor)).multiplyScalar(0.8);
    },
    setHeat(heat, on, time) {
      for (let j = 0; j < NM; j++) u.uMH.value[j] = heat[j] ?? 0;
      u.uMOn.value = on;
      u.uTime.value = time;
    },
    setFace(blink, happy, curl = 0.45) {
      for (const i of curlIdx) if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = curl;
      u.uBlink.value = blink;
      u.uHappy.value = happy;
    },
    setGaze(x, y) {
      u.uGaze.value.set(x, y);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      depth.dispose();
      mesh.skeleton.dispose();
    },
  };
}
