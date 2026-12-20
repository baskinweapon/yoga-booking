/**
 * Украшения, которые строятся прямо в приложении (не из parts.glb): браслеты из бусин, мала, цепочки на щиколотках.
 * Привязаны к костям манекена; координаты — локальные для кости в T-позе (у костей покоя нет поворота,
 * поэтому оси совпадают с осями корня: X — вдоль рук, Y — вверх, Z — вперёд).
 * Размеры сняты с body.glb / body-m.glb: запястье r ≈ 2.7 / 3.1 см, щиколотка ≈ 3 см,
 * перед шеи z ≈ 0.045, грудь z ≈ 0.095 (на высоте 1.21–1.27 м).
 */
import {
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Material,
} from 'three';
import { HEAD_K, type BodyKind } from './body';
import type { BoneName } from './rig';

/** Всё, что строится в коде: украшения (слот jewelry) и вещи на голову (венок, ободок — слот accessory) */
export const JEWELRY = ['bracelets', 'anklets', 'mala', 'goldmala', 'armbands', 'choker', 'bangles', 'crown', 'goldband'] as const;
export type JewelryId = (typeof JEWELRY)[number];
export const isJewelry = (id: string): id is JewelryId => (JEWELRY as readonly string[]).includes(id);

/** Кусок украшения и кость, к которой он крепится */
export type Piece = { bone: BoneName; object: Object3D };

// общие материалы и геометрии — на все сборки (их немного, не освобождаем)
const MAT = {
  wood: new MeshStandardMaterial({ color: '#7a4b2c', roughness: 0.55 }),
  rudraksha: new MeshStandardMaterial({ color: '#5a3322', roughness: 0.8 }),
  stone: new MeshStandardMaterial({ color: '#8ea58f', roughness: 0.25 }),
  rose: new MeshStandardMaterial({ color: '#d9a7a0', roughness: 0.3 }),
  gold: new MeshStandardMaterial({ color: '#e2b95e', roughness: 0.32, metalness: 0.45, emissive: '#5a4310', emissiveIntensity: 0.35 }),
  tassel: new MeshStandardMaterial({ color: '#b3684a', roughness: 0.9 }),
  goldSide: new MeshStandardMaterial({ color: '#e2b95e', roughness: 0.32, metalness: 0.45, emissive: '#5a4310', emissiveIntensity: 0.35, side: DoubleSide }),
  sandal: new MeshStandardMaterial({ color: '#a8703e', roughness: 0.55 }),
  gem: new MeshStandardMaterial({ color: '#3f8f74', roughness: 0.15, metalness: 0.1, emissive: '#0d2a20' }),
  blossomPink: new MeshStandardMaterial({ color: '#e7a3b3', roughness: 0.7 }),
  blossomWhite: new MeshStandardMaterial({ color: '#f6efe6', roughness: 0.7 }),
  blossomPeach: new MeshStandardMaterial({ color: '#f0b98a', roughness: 0.7 }),
  pistil: new MeshStandardMaterial({ color: '#e8c04f', roughness: 0.6 }),
  leaf: new MeshStandardMaterial({ color: '#6f8f5a', roughness: 0.7 }),
};
const SPHERE = new SphereGeometry(1, 12, 8);

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** Бусины по замкнутому кругу радиуса r вокруг оси axis с центром center */
function beadRing(axis: 'x' | 'y', center: Vector3, r: number, bead: number, mat: Material, gap = 1.05): InstancedMesh {
  const n = Math.max(8, Math.floor((Math.PI * 2 * r) / (bead * 2 * gap)));
  const mesh = new InstancedMesh(SPHERE, mat, n);
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3(bead, bead, bead);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p = axis === 'x' ? new Vector3(0, Math.cos(a) * r, Math.sin(a) * r) : new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
    m.compose(p.add(center), q, s);
    mesh.setMatrixAt(i, m);
  }
  return shade(mesh);
}

/** Бусины вдоль кривой: count штук на равных расстояниях */
function beadsAlong(curve: CatmullRomCurve3, count: number, bead: number, mat: Material): InstancedMesh {
  const mesh = new InstancedMesh(SPHERE, mat, count);
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3(bead, bead, bead);
  for (let i = 0; i < count; i++) {
    m.compose(curve.getPointAt(i / count), q, s);
    mesh.setMatrixAt(i, m);
  }
  return shade(mesh);
}

function shade<T extends Object3D>(o: T): T {
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

function torus(axis: 'x' | 'y', center: Vector3, r: number, tube: number, mat: Material): Object3D {
  const t = shade(new Mesh(new TorusGeometry(r, tube, 6, 40), mat));
  // тор лежит в плоскости XY (ось Z) — поворачиваем ось на нужную
  t.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), axis === 'x' ? X : Y);
  t.position.copy(center);
  return t;
}

/** Браслеты: на левом запястье — деревянные и шалфейные бусины, на правом — розовый кварц */
function bracelets(kind: BodyKind): Piece[] {
  const r = kind === 'male' ? 0.034 : 0.03;
  const out: Piece[] = [];
  for (const side of ['left', 'right'] as const) {
    const k = side === 'left' ? 1 : -1;
    const g = new Group();
    // запястье ≈ x 0.60 от центра (кость предплечья начинается на 0.415), центр по высоте чуть выше кости
    g.add(beadRing('x', new Vector3(0.188 * k, 0.004, 0), r, 0.0048, side === 'left' ? MAT.wood : MAT.rose));
    if (side === 'left') g.add(beadRing('x', new Vector3(0.172 * k, 0.004, 0), r + 0.0015, 0.0042, MAT.stone));
    out.push({ bone: `${side}LowerArm`, object: g });
  }
  return out;
}

/** Цепочки на щиколотках: тонкое золото с тремя бусинами-подвесками спереди */
function anklets(kind: BodyKind): Piece[] {
  const r = kind === 'male' ? 0.033 : 0.0325;
  const out: Piece[] = [];
  for (const side of ['left', 'right'] as const) {
    const g = new Group();
    // кость голени на высоте 0.46 м, щиколотка над косточками — 0.15 м
    const c = new Vector3(0, -0.31, 0);
    g.add(torus('y', c, r, 0.0016, MAT.gold));
    for (const a of [-0.35, 0, 0.35]) {
      const p = new Vector3(Math.sin(a) * r, -0.006, Math.cos(a) * r).add(c);
      const bead = shade(new InstancedMesh(SPHERE, MAT.gold, 1));
      bead.setMatrixAt(0, new Matrix4().compose(p, new Quaternion(), new Vector3(0.0034, 0.0034, 0.0034)));
      g.add(bead);
    }
    out.push({ bone: `${side}LowerLeg`, object: g });
  }
  return out;
}

/** Мала: 54 бусины вокруг шеи, ниспадает на грудь, внизу гуру-бусина и кисточка. Крепится к upperChest (y = 1.26 м).
 *  gold — вариант из сандала с золотыми бусинами через одну. */
function mala(kind: BodyKind, gold = false): Piece[] {
  const B = 1.26;
  const front = kind === 'male' ? 0.112 : 0.106;
  const at = (x: number, y: number, z: number) => new Vector3(x, y - B, z);
  // замкнутая петля: сзади на шее → по бокам шеи → через ключицы → вниз к центру груди
  const pts = [
    at(0, 1.435, -0.068),
    at(0.05, 1.425, -0.05),
    at(0.07, 1.4, -0.005),
    at(0.072, 1.36, 0.05),
    at(0.058, 1.3, front - 0.01),
    at(0.03, 1.245, front),
    at(0, 1.225, front + 0.002),
    at(-0.03, 1.245, front),
    at(-0.058, 1.3, front - 0.01),
    at(-0.072, 1.36, 0.05),
    at(-0.07, 1.4, -0.005),
    at(-0.05, 1.425, -0.05),
  ];
  const curve = new CatmullRomCurve3(pts, true, 'centripetal');
  const g = new Group();
  if (gold) {
    // сандал и золото через одну: две группы бусин со сдвигом на полшага
    const n = 27;
    const sandal = new InstancedMesh(SPHERE, MAT.sandal, n);
    const golden = new InstancedMesh(SPHERE, MAT.gold, n);
    const m = new Matrix4();
    for (let i = 0; i < n; i++) {
      sandal.setMatrixAt(i, m.compose(curve.getPointAt((2 * i) / (2 * n)), new Quaternion(), new Vector3(0.0054, 0.0054, 0.0054)));
      golden.setMatrixAt(i, m.compose(curve.getPointAt((2 * i + 1) / (2 * n)), new Quaternion(), new Vector3(0.0044, 0.0044, 0.0044)));
    }
    g.add(shade(sandal), shade(golden));
  } else {
    g.add(beadsAlong(curve, 54, 0.0052, MAT.rudraksha));
  }
  // гуру-бусина и кисточка внизу по центру
  const bottom = at(0, 1.21, front + 0.004);
  g.add(ball(bottom, 0.008, gold ? MAT.gold : MAT.wood));
  const cap = shade(new Mesh(new CylinderGeometry(0.0035, 0.005, 0.01, 10), MAT.gold));
  cap.position.copy(bottom).add(new Vector3(0, -0.012, 0));
  g.add(cap);
  // конус остриём вверх: основание кисточки внизу
  const tassel = shade(new Mesh(new ConeGeometry(0.011, 0.045, 12, 1, true), gold ? MAT.stone : MAT.tassel));
  tassel.position.copy(bottom).add(new Vector3(0, -0.038, 0.002));
  g.add(tassel);
  return [{ bone: 'upperChest', object: g }];
}

function ball(p: Vector3, r: number, mat: Material): Object3D {
  const b = shade(new Mesh(SPHERE, mat));
  b.position.copy(p);
  b.scale.setScalar(r);
  return b;
}

/** Золотые браслеты на плечах: широкий обод с тонкими кантами, середина плеча (x ≈ 0.30 м от центра) */
function armbands(kind: BodyKind): Piece[] {
  const r = kind === 'male' ? 0.052 : 0.047;
  return (['left', 'right'] as const).map((side) => {
    const k = side === 'left' ? 1 : -1;
    const g = new Group();
    // кость плеча начинается на x 0.155
    const c = new Vector3(0.145 * k, 0.003, 0.002);
    const band = shade(new Mesh(new CylinderGeometry(r, r, 0.016, 40, 1, true), MAT.gold));
    band.material = MAT.goldSide;
    band.quaternion.setFromUnitVectors(Y, X);
    band.position.copy(c);
    g.add(band);
    for (const dx of [-0.008, 0.008]) g.add(torus('x', c.clone().add(new Vector3(dx, 0, 0)), r + 0.0005, 0.0018, MAT.gold));
    return { bone: `${side}UpperArm` as BoneName, object: g };
  });
}

/** Чокер: тонкая золотая цепочка по шее (y ≈ 1.435 м) и подвеска-полумесяц спереди */
function choker(kind: BodyKind): Piece[] {
  const rx = kind === 'male' ? 0.071 : 0.057;
  const rz = kind === 'male' ? 0.066 : 0.05;
  const g = new Group();
  // кость шеи — на высоте 1.39 м
  const y = 0.045;
  const cz = 0.005;
  const pts: Vector3[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    // спереди чуть ниже — цепочка ложится на ямку шеи
    const front = Math.max(0, Math.cos(a));
    pts.push(new Vector3(Math.sin(a) * rx, y - front * 0.008, cz + Math.cos(a) * rz));
  }
  const curve = new CatmullRomCurve3(pts, true);
  const chain = shade(new Mesh(new TubeGeometry(curve, 96, 0.0013, 5, true), MAT.gold));
  g.add(chain);
  // полумесяц: дуга тора рогами вверх
  const moon = shade(new Mesh(new TorusGeometry(0.0075, 0.0022, 6, 20, Math.PI * 1.2), MAT.gold));
  moon.rotation.z = Math.PI * 1.4;
  moon.position.set(0, y - 0.008 - 0.012, cz + rz + 0.004);
  g.add(moon);
  g.add(ball(new Vector3(0, y - 0.008 - 0.003, cz + rz + 0.002), 0.0022, MAT.gold));
  return [{ bone: 'neck', object: g }];
}

/** Тонкие золотые браслеты: по четыре на каждом запястье, чуть разного размера и наклона */
function bangles(kind: BodyKind): Piece[] {
  const r = kind === 'male' ? 0.036 : 0.032;
  return (['left', 'right'] as const).map((side) => {
    const k = side === 'left' ? 1 : -1;
    const g = new Group();
    [0.0, 0.006, 0.012, 0.018].forEach((dx, i) => {
      const t = torus('x', new Vector3((0.172 + dx) * k, 0.004 - i * 0.0015, 0), r + (i % 2) * 0.0012, 0.0014, MAT.gold);
      t.rotateY(((i % 2 ? 1 : -1) * 0.12) / (1 + i * 0.3));
      g.add(t);
    });
    return { bone: `${side}LowerArm` as BoneName, object: g };
  });
}

/** Обод головы, как повязка в parts.glb: кольцо r ≈ 0.123, центр (0, 0.14, 0.004), перед приподнят на 20° (система кости головы) */
function headRing(): { c: Vector3; r: number; tilt: number } {
  return { c: new Vector3(0, 0.14, 0.004).multiplyScalar(HEAD_K), r: 0.124 * HEAD_K, tilt: -0.349 };
}

/** Венок: цветы трёх оттенков и листья по ободу головы */
function crown(): Piece[] {
  const { c, r, tilt } = headRing();
  const g = new Group();
  const n = 20;
  const petals = [MAT.blossomPink, MAT.blossomWhite, MAT.blossomPeach];
  const byMat = petals.map((m) => new InstancedMesh(SPHERE, m, Math.ceil(n / 3) * 3));
  const counts = [0, 0, 0];
  const leaves = new InstancedMesh(SPHERE, MAT.leaf, n * 2);
  const hearts = new InstancedMesh(SPHERE, MAT.pistil, n);
  const m = new Matrix4();
  const q = new Quaternion();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const dir = new Vector3(Math.sin(a), 0, Math.cos(a));
    const p = dir.clone().multiplyScalar(r * (i % 2 ? 1.02 : 1.0));
    // цветок: три лепестка вокруг сердцевины, смотрит наружу
    const kind = i % 3;
    for (let j = 0; j < 3; j++) {
      const off = new Vector3(0, Math.cos((j / 3) * Math.PI * 2) * 0.008, 0).add(
        new Vector3(-dir.z, 0, dir.x).multiplyScalar(Math.sin((j / 3) * Math.PI * 2) * 0.008),
      );
      byMat[kind]!.setMatrixAt(counts[kind]!++, m.compose(p.clone().add(off), q, new Vector3(0.0085, 0.0085, 0.0085)));
    }
    hearts.setMatrixAt(i, m.compose(p.clone().addScaledVector(dir, 0.006), q, new Vector3(0.0045, 0.0045, 0.0045)));
    // листья между цветами
    for (const s of [-1, 1]) {
      const la = a + (s * Math.PI) / n;
      const lp = new Vector3(Math.sin(la), -0.002, Math.cos(la)).multiplyScalar(r * 0.995);
      const lq = new Quaternion().setFromUnitVectors(Z, new Vector3(Math.cos(la), 0, -Math.sin(la)));
      leaves.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), m.compose(lp, lq, new Vector3(0.0045, 0.002, 0.014)));
    }
  }
  byMat.forEach((im, i) => {
    im.count = counts[i]!;
    g.add(shade(im));
  });
  g.add(shade(hearts), shade(leaves));
  g.position.copy(c);
  g.rotation.x = tilt;
  return [{ bone: 'head', object: g }];
}

/** Золотой ободок: тонкий обруч и зелёный камень с двумя бусинами по центру лба */
function goldband(): Piece[] {
  const { c, r, tilt } = headRing();
  const g = new Group();
  const ring = torus('y', new Vector3(), r * 0.985, 0.0022, MAT.gold);
  ring.scale.x = 0.86;
  g.add(ring);
  const front = new Vector3(0, 0.001, r * 0.985 + 0.002);
  g.add(ball(front, 0.0065, MAT.gem));
  for (const s of [-1, 1]) g.add(ball(front.clone().add(new Vector3(s * 0.013, -0.001, -0.0012)), 0.0028, MAT.gold));
  g.position.copy(c);
  g.rotation.x = tilt;
  return [{ bone: 'head', object: g }];
}

const BUILD: Record<JewelryId, (kind: BodyKind) => Piece[]> = {
  bracelets,
  anklets,
  mala: (k) => mala(k),
  goldmala: (k) => mala(k, true),
  armbands,
  choker,
  bangles,
  crown: () => crown(),
  goldband: () => goldband(),
};

const cache = new Map<string, Piece[]>();

/** Украшение под тип тела; одни и те же объекты переиспользуются (их снимают с костей при смене образа) */
export function buildJewelry(id: JewelryId, kind: BodyKind): Piece[] {
  const key = `${id}:${kind}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = BUILD[id](kind);
    cache.set(key, hit);
  }
  return hit;
}
