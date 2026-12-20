/**
 * Декор у коврика (награды высоких уровней): свечи, поющая чаша, благовония, растение, кристаллы, фонарики, золотой лотос.
 * Координаты — сцены: коврик 1.85 × 0.7 м в центре, верх на y = 0.014; йог смотрит на +Z (к камере).
 * На миниатюре йога декор не виден: stage.thumbnail прячет всё, что не входит в риг.
 */
import {
  AdditiveBlending,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  SphereGeometry,
  Vector2,
  type Material,
} from 'three';

export const DECOR = ['candles', 'bowl', 'incense', 'plant', 'crystals', 'lanterns', 'petals', 'goldlotus'] as const;
export type DecorId = (typeof DECOR)[number];
export const isDecor = (id: string | undefined): id is DecorId => !!id && (DECOR as readonly string[]).includes(id);

const SPHERE = new SphereGeometry(1, 16, 10);

const M = {
  wax: new MeshStandardMaterial({ color: '#f3ead8', roughness: 0.6 }),
  flame: new MeshBasicMaterial({ color: '#ffd27a' }),
  glow: new MeshBasicMaterial({ color: '#ffb54d', transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false }),
  brass: new MeshStandardMaterial({ color: '#c8a04f', roughness: 0.3, metalness: 0.55, emissive: '#3a2a08', emissiveIntensity: 0.4 }),
  cushion: new MeshStandardMaterial({ color: '#a8423a', roughness: 0.9 }),
  wood: new MeshStandardMaterial({ color: '#7a4b2c', roughness: 0.6 }),
  stick: new MeshStandardMaterial({ color: '#6b3a2a', roughness: 0.8 }),
  ember: new MeshBasicMaterial({ color: '#ff6a2a' }),
  smoke: new MeshBasicMaterial({ color: '#e8e2da', transparent: true, opacity: 0.18, depthWrite: false }),
  pot: new MeshStandardMaterial({ color: '#b86a48', roughness: 0.85 }),
  soil: new MeshStandardMaterial({ color: '#3b2a20', roughness: 1 }),
  leaf: new MeshStandardMaterial({ color: '#4f7a4a', roughness: 0.6 }),
  leafLight: new MeshStandardMaterial({ color: '#6f9a5e', roughness: 0.6 }),
  amethyst: new MeshPhysicalMaterial({ color: '#9b7fc4', roughness: 0.12, transmission: 0.35, thickness: 0.02, emissive: '#2a1d40', emissiveIntensity: 0.5 }),
  quartz: new MeshPhysicalMaterial({ color: '#eef0f2', roughness: 0.08, transmission: 0.5, thickness: 0.02, emissive: '#2a2c30', emissiveIntensity: 0.4 }),
  rose: new MeshPhysicalMaterial({ color: '#e7b3b8', roughness: 0.15, transmission: 0.3, thickness: 0.02 }),
  paper: new MeshStandardMaterial({ color: '#f6dcae', roughness: 0.9, emissive: '#ffb64d', emissiveIntensity: 0.9 }),
  rim: new MeshStandardMaterial({ color: '#2c2a26', roughness: 0.7 }),
  gold: new MeshStandardMaterial({ color: '#e6bd5f', roughness: 0.28, metalness: 0.5, emissive: '#6a4a10', emissiveIntensity: 0.6 }),
  petalPink: new MeshStandardMaterial({ color: '#e59aab', roughness: 0.75 }),
  petalWhite: new MeshStandardMaterial({ color: '#f7f0e4', roughness: 0.75 }),
  petalRed: new MeshStandardMaterial({ color: '#c4495a', roughness: 0.75 }),
};

function mesh(geo: Mesh['geometry'], mat: Material, x = 0, y = 0, z = 0): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Тёплый огонёк с мерцанием: язычок, ореол и слабый точечный свет без теней */
function flame(x: number, y: number, z: number, size = 1, light = true): Group {
  const g = new Group();
  g.position.set(x, y, z);
  const tongue = new Mesh(SPHERE, M.flame);
  tongue.scale.set(0.006 * size, 0.016 * size, 0.006 * size);
  tongue.position.y = 0.012 * size;
  const halo = new Mesh(SPHERE, M.glow);
  halo.scale.setScalar(0.022 * size);
  halo.position.y = 0.012 * size;
  g.add(tongue, halo);
  const seed = Math.random() * 10;
  let pl: PointLight | null = null;
  if (light) {
    pl = new PointLight('#ffb760', 0.25, 1.4, 2);
    pl.position.y = 0.03;
    g.add(pl);
  }
  tongue.onBeforeRender = () => {
    const t = performance.now() / 1000 + seed;
    const f = 1 + Math.sin(t * 13) * 0.08 + Math.sin(t * 7.3) * 0.06;
    tongue.scale.y = 0.016 * size * f;
    tongue.rotation.z = Math.sin(t * 5.1) * 0.08;
    if (pl) pl.intensity = 0.25 * f;
  };
  return g;
}

function candle(x: number, z: number, h: number, r = 0.022): Group {
  const g = new Group();
  g.add(mesh(new CylinderGeometry(r, r * 1.03, h, 20), M.wax, x, h / 2, z));
  g.add(mesh(new CylinderGeometry(0.0012, 0.0012, 0.008, 4), M.rim, x, h + 0.004, z));
  g.add(flame(x, h + 0.004, z, 1, h > 0.08));
  return g;
}

/** Ставит предмет в точку (x, z) на песке и увеличивает: камера стоит в ~7 м, мелочь иначе не читается */
function place(o: Object3D, x: number, z: number, k: number, turn = 0): Object3D {
  const g = new Group();
  g.add(o);
  g.position.set(x, 0, z);
  g.scale.setScalar(k);
  g.rotation.y = turn;
  return g;
}

/** Свечи: три справа впереди и две слева сзади */
function candles(): Group {
  const right = new Group();
  right.add(candle(0, 0, 0.11), candle(0.06, 0.06, 0.075, 0.02), candle(-0.05, 0.08, 0.055, 0.018));
  const left = new Group();
  left.add(candle(0, 0, 0.09), candle(0.06, 0.05, 0.06, 0.019));
  const g = new Group();
  g.add(place(right, 1.12, 0.22, 1.9), place(left, -1.12, -0.22, 1.9));
  return g;
}

/** Поющая чаша на подушечке у переднего левого угла коврика и пестик рядом */
function bowl(): Group {
  const g = new Group();
  g.add(mesh(new CylinderGeometry(0.07, 0.075, 0.018, 24), M.cushion, 0, 0.009, 0));
  const profile = [
    new Vector2(0.0, 0.0),
    new Vector2(0.03, 0.002),
    new Vector2(0.05, 0.012),
    new Vector2(0.06, 0.03),
    new Vector2(0.062, 0.05),
    new Vector2(0.058, 0.05),
    new Vector2(0.056, 0.032),
    new Vector2(0.046, 0.016),
    new Vector2(0.0, 0.008),
  ];
  g.add(mesh(new LatheGeometry(profile, 40), M.brass, 0, 0.018, 0));
  const mallet = mesh(new CylinderGeometry(0.006, 0.007, 0.13, 10), M.wood, 0.1, 0.008, 0.02);
  mallet.rotation.set(0, 0.6, Math.PI / 2);
  g.add(mallet);
  return wrap(place(g, -0.78, 0.56, 1.8, 0.4));
}

const wrap = (o: Object3D) => {
  const g = new Group();
  g.add(o);
  return g;
};

/** Благовония: деревянная подставка-лодочка, палочка под углом, тлеющий кончик и тающий дымок */
function incense(): Group {
  const g = new Group();
  const base = mesh(new CylinderGeometry(0.012, 0.012, 0.18, 8), M.wood, 0, 0.006, 0);
  base.rotation.set(Math.PI / 2, 0, 0);
  base.scale.set(1.6, 1, 0.5);
  g.add(base);
  const len = 0.2;
  const ang = 0.45;
  const stick = mesh(new CylinderGeometry(0.0015, 0.0015, len, 5), M.stick, 0, 0.012 + (Math.cos(ang) * len) / 2, (Math.sin(ang) * len) / 2 - 0.07);
  stick.rotation.x = ang;
  g.add(stick);
  const tip = new Mesh(SPHERE, M.ember);
  tip.scale.setScalar(0.0025);
  tip.position.set(0, 0.012 + Math.cos(ang) * len, Math.sin(ang) * len - 0.07);
  g.add(tip);
  // дымок: несколько полупрозрачных шариков поднимаются, расходятся и тают
  const puffs: Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const p = new Mesh(SPHERE, M.smoke.clone());
    puffs.push(p);
    g.add(p);
  }
  tip.onBeforeRender = () => {
    const t = performance.now() / 1000;
    puffs.forEach((p, i) => {
      const k = (t * 0.25 + i / puffs.length) % 1;
      p.position.set(tip.position.x + Math.sin(t * 0.9 + i * 1.7) * 0.02 * k, tip.position.y + k * 0.3, tip.position.z + Math.sin(t * 0.6 + i) * 0.015 * k);
      p.scale.setScalar(0.004 + k * 0.014);
      (p.material as MeshBasicMaterial).opacity = 0.14 * (1 - k) * Math.min(1, k * 6);
    });
  };
  return wrap(place(g, 1.16, -0.05, 1.9, -0.3));
}

/** Растение в терракотовом горшке за правым задним углом коврика */
function plant(): Group {
  const g = new Group();
  g.add(mesh(new CylinderGeometry(0.085, 0.065, 0.15, 24), M.pot, 0, 0.075, 0));
  g.add(mesh(new CylinderGeometry(0.09, 0.09, 0.018, 24), M.pot, 0, 0.15, 0));
  g.add(mesh(new CylinderGeometry(0.08, 0.08, 0.01, 20), M.soil, 0, 0.152, 0));
  // крупные листья на стеблях — веером в разные стороны
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (i % 2) * 0.3;
    const h = 0.16 + (i % 3) * 0.07;
    const tilt = 0.5 + (i % 3) * 0.18;
    const stem = mesh(new CylinderGeometry(0.003, 0.004, h, 5), M.leaf, 0, 0.155 + h / 2, 0);
    stem.rotation.set(Math.cos(a) * tilt * 0.5, 0, -Math.sin(a) * tilt * 0.5);
    stem.position.x += Math.sin(a) * h * 0.22;
    stem.position.z += Math.cos(a) * h * 0.22;
    g.add(stem);
    const leaf = new Mesh(SPHERE, i % 2 ? M.leaf : M.leafLight);
    leaf.castShadow = true;
    leaf.scale.set(0.055, 0.006, 0.085);
    leaf.position.set(Math.sin(a) * (h * 0.45 + 0.05), 0.155 + h * 0.95, Math.cos(a) * (h * 0.45 + 0.05));
    leaf.rotation.set(Math.cos(a) * -0.5, a, 0);
    g.add(leaf);
  }
  return wrap(place(g, 1.22, -0.5, 1.9));
}

/** Кристаллы: друза из шестигранных призм у переднего левого края */
function crystals(): Group {
  const g = new Group();
  const list: [number, number, number, number, number, Material][] = [
    [0, 0, 0.13, 0.024, 0, M.amethyst],
    [0.035, 0.015, 0.09, 0.018, -0.35, M.amethyst],
    [-0.03, 0.02, 0.08, 0.016, 0.4, M.quartz],
    [0.01, -0.035, 0.07, 0.015, 0.3, M.rose],
    [-0.045, -0.02, 0.055, 0.013, -0.5, M.quartz],
    [0.06, -0.02, 0.05, 0.012, -0.6, M.rose],
  ];
  for (const [x, z, h, r, lean, mat] of list) {
    const c = new Group();
    c.add(mesh(new CylinderGeometry(r, r * 1.05, h, 6), mat, 0, h / 2, 0));
    c.add(mesh(new CylinderGeometry(0, r, r * 1.6, 6), mat, 0, h + r * 0.8, 0));
    c.position.set(x, 0, z);
    c.rotation.set(lean * 0.6, x * 20, lean);
    g.add(c);
  }
  return wrap(place(g, -1.16, 0.22, 2.1));
}

/** Бумажные фонарики по задним углам коврика: светятся тёплым */
function lantern(x: number, z: number, h: number): Group {
  const g = new Group();
  g.position.set(x, 0, z);
  const profile: Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    profile.push(new Vector2(0.045 + Math.sin(t * Math.PI) * 0.035, t * h));
  }
  const body = new Mesh(new LatheGeometry(profile, 24), M.paper);
  body.position.y = 0.012;
  g.add(body);
  g.add(mesh(new CylinderGeometry(0.05, 0.05, 0.012, 20), M.rim, 0, 0.006, 0));
  g.add(mesh(new CylinderGeometry(0.047, 0.047, 0.01, 20), M.rim, 0, h + 0.016, 0));
  g.add(flame(0, h * 0.35, 0, 0.8, true));
  return g;
}

function lanterns(): Group {
  const g = new Group();
  g.add(place(lantern(0, 0, 0.2), -1.2, -0.38, 1.9), place(lantern(0, 0, 0.16), 1.2, -0.36, 1.9), place(lantern(0, 0, 0.11), 1.0, -0.6, 1.9));
  return g;
}

/** Золотой лотос: слои лепестков с мягким свечением слева от коврика */
function goldlotus(): Group {
  const g = new Group();

  const layers: [number, number, number, number][] = [
    // n, радиус, подъём лепестка, размер
    [10, 0.075, 0.25, 0.05],
    [8, 0.05, 0.7, 0.045],
    [6, 0.025, 1.1, 0.038],
  ];
  layers.forEach(([n, r, lift, s], li) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + li * 0.3;
      const petal = new Mesh(SPHERE, M.gold);
      petal.castShadow = true;
      petal.scale.set(s * 0.45, s * 0.12, s);
      petal.position.set(Math.sin(a) * r, 0.02 + li * 0.018, Math.cos(a) * r);
      petal.rotation.set(0, a, 0);
      petal.rotateX(-lift);
      g.add(petal);
    }
  });
  const heart = new Mesh(SPHERE, M.gold);
  heart.scale.setScalar(0.018);
  heart.position.y = 0.06;
  g.add(heart);
  const pl = new PointLight('#ffd27a', 0.35, 1.6, 2);
  pl.position.y = 0.12;
  g.add(pl);
  heart.onBeforeRender = () => {
    pl.intensity = 0.35 * (1 + Math.sin(performance.now() / 770) * 0.12);
  };
  return wrap(place(g, -1.2, 0.2, 2.3));
}

/** Лепестки роз и жасмина, рассыпанные вокруг коврика */
function petals(): Group {
  const g = new Group();
  const mats = [M.petalPink, M.petalWhite, M.petalRed];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 110; i++) {
    // по периметру коврика (1.85 × 0.7), с разбросом наружу
    const side = rnd();
    let x: number, z: number;
    if (side < 0.35) { x = (rnd() - 0.5) * 2.1; z = 0.38 + rnd() * 0.18; }
    else if (side < 0.55) { x = (rnd() - 0.5) * 2.1; z = -0.38 - rnd() * 0.15; }
    else { x = (rnd() < 0.5 ? -1 : 1) * (0.95 + rnd() * 0.2); z = (rnd() - 0.5) * 0.9; }
    const p = new Mesh(SPHERE, mats[i % 3]!);
    p.receiveShadow = true;
    p.scale.set(0.022 + rnd() * 0.01, 0.003, 0.016 + rnd() * 0.008);
    p.position.set(x, 0.003, z);
    p.rotation.set((rnd() - 0.5) * 0.3, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.3);
    g.add(p);
  }
  return g;
}

const BUILD: Record<DecorId, () => Group> = { candles, bowl, incense, plant, crystals, lanterns, petals, goldlotus };
const cache = new Map<DecorId, Object3D>();

/** Готовый объект декора (один на вид, переиспользуется) */
export function buildDecor(id: DecorId): Object3D {
  let hit = cache.get(id);
  if (!hit) {
    hit = BUILD[id]();
    hit.name = `decor_${id}`;
    cache.set(id, hit);
  }
  return hit;
}
