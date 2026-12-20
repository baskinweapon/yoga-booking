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
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three';
import type { BodyKind } from './body';
import type { BoneName } from './rig';

export const JEWELRY = ['bracelets', 'mala', 'anklets'] as const;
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
};
const SPHERE = new SphereGeometry(1, 12, 8);

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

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

/** Мала: 54 бусины вокруг шеи, ниспадает на грудь, внизу гуру-бусина и кисточка. Крепится к upperChest (y = 1.26 м). */
function mala(kind: BodyKind): Piece[] {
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
  g.add(beadsAlong(curve, 54, 0.0052, MAT.rudraksha));
  // гуру-бусина и кисточка внизу по центру
  const bottom = at(0, 1.21, front + 0.004);
  const guru = shade(new InstancedMesh(SPHERE, MAT.wood, 1));
  guru.setMatrixAt(0, new Matrix4().compose(bottom, new Quaternion(), new Vector3(0.008, 0.008, 0.008)));
  g.add(guru);
  const cap = shade(new InstancedMesh(new CylinderGeometry(0.0035, 0.005, 0.01, 10), MAT.gold, 1));
  cap.setMatrixAt(0, new Matrix4().compose(bottom.clone().add(new Vector3(0, -0.012, 0)), new Quaternion(), new Vector3(1, 1, 1)));
  g.add(cap);
  const tassel = shade(new InstancedMesh(new ConeGeometry(0.011, 0.045, 12, 1, true), MAT.tassel, 1));
  // конус остриём вверх: основание кисточки внизу
  tassel.setMatrixAt(0, new Matrix4().compose(bottom.clone().add(new Vector3(0, -0.038, 0.002)), new Quaternion(), new Vector3(1, 1, 1)));
  g.add(tassel);
  return [{ bone: 'upperChest', object: g }];
}

const cache = new Map<string, Piece[]>();

/** Украшение под тип тела; одни и те же объекты переиспользуются (их снимают с костей при смене образа) */
export function buildJewelry(id: JewelryId, kind: BodyKind): Piece[] {
  const key = `${id}:${kind}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = id === 'bracelets' ? bracelets(kind) : id === 'anklets' ? anklets(kind) : mala(kind);
    cache.set(key, hit);
  }
  return hit;
}
