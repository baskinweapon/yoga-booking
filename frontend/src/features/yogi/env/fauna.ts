import {
  BufferGeometry,
  CircleGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  SphereGeometry,
  Vector3,
  type Material,
  type MeshStandardMaterialParameters,
} from 'three';
import { height } from './beach';
import type { Uniforms } from './sky';

/**
 * Живность на пляже: черепаха ползёт за ковриком, над морем кружат чайки, у дерева порхают бабочки.
 * Всё процедурное и дешёвое: несколько мешей на существо, анимация — повороты частей.
 */
export function fauna(u: Uniforms, high: boolean) {
  const group = new Group();
  const mats: Material[] = [];
  const m = (color: string, extra: MeshStandardMaterialParameters = {}) => {
    const x = new MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    mats.push(x);
    return x;
  };

  /* ---------- черепаха ---------- */
  const shellM = m('#6b5a3a', { roughness: 0.55 });
  const scuteM = m('#8a7448', { roughness: 0.5 });
  const skinM = m('#8f9a6e', { roughness: 0.9 });
  const seg = high ? 28 : 16;
  const turtle = new Group();
  const shell = new Mesh(new SphereGeometry(1, seg, seg / 2, 0, Math.PI * 2, 0, Math.PI / 2), shellM);
  shell.scale.set(0.15, 0.075, 0.19);
  shell.position.y = 0.035;
  // щитки: светлые пластинки поверх панциря
  const scutes: Mesh[] = [];
  for (const [x, z, r] of [
    [0, 0.06, 0.045],
    [0, -0.04, 0.045],
    [0, -0.12, 0.035],
    [0.07, 0.02, 0.035],
    [-0.07, 0.02, 0.035],
    [0.065, -0.08, 0.032],
    [-0.065, -0.08, 0.032],
  ] as const) {
    const s = new Mesh(new SphereGeometry(r, 10, 6), scuteM);
    const nx = x / 0.15,
      nz = z / 0.19;
    s.position.set(x, 0.035 + 0.075 * Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz)) - r * 0.82, z);
    s.scale.y = 0.45;
    scutes.push(s);
  }
  const belly = new Mesh(new CircleGeometry(1, seg).rotateX(Math.PI / 2), skinM);
  belly.scale.set(0.14, 1, 0.18);
  belly.position.y = 0.036;
  const neck = new Group();
  neck.position.set(0, 0.04, 0.17);
  const head = new Mesh(new SphereGeometry(0.038, 14, 10), skinM);
  head.scale.set(0.9, 0.8, 1.25);
  head.position.set(0, 0.01, 0.04);
  const eyeM = m('#1b1510', { roughness: 0.3 });
  for (const s of [1, -1]) {
    const eye = new Mesh(new SphereGeometry(0.0065, 8, 6), eyeM);
    eye.position.set(0.022 * s, 0.022, 0.065);
    neck.add(eye);
  }
  neck.add(head);
  const flippers: { g: Group; front: boolean; side: number }[] = [];
  for (const [x, z, front] of [
    [0.12, 0.1, true],
    [-0.12, 0.1, true],
    [0.1, -0.13, false],
    [-0.1, -0.13, false],
  ] as const) {
    const g = new Group();
    g.position.set(x, 0.03, z);
    const f = new Mesh(new SphereGeometry(1, 12, 8), skinM);
    f.scale.set(front ? 0.075 : 0.045, 0.014, front ? 0.032 : 0.028);
    f.position.x = Math.sign(x) * (front ? 0.06 : 0.035);
    f.rotation.y = Math.sign(x) * (front ? -0.5 : 0.4);
    g.add(f);
    turtle.add(g);
    flippers.push({ g, front, side: Math.sign(x) });
  }
  const tail = new Mesh(new SphereGeometry(0.018, 8, 6), skinM);
  tail.scale.set(0.6, 0.5, 1.6);
  tail.position.set(0, 0.03, -0.2);
  turtle.add(shell, belly, neck, tail, ...scutes);
  turtle.traverse((o) => {
    if (o instanceof Mesh) o.castShadow = o.receiveShadow = true;
  });
  turtle.scale.setScalar(1.15);
  group.add(turtle);

  // маршрут: за ковриком перед камнями, туда и обратно с передышками
  const X0 = -2.1,
    X1 = 2.3,
    Z = -1.35,
    SPEED = 0.065;
  let tx = -0.4,
    dir = 1,
    heading = Math.PI / 2,
    rest = 0,
    gait = 0;

  /* ---------- чайки ---------- */
  const gullBody = m('#f4f2ee', { roughness: 0.7 });
  const gullWing = m('#cfd3d6', { roughness: 0.7, side: DoubleSide });
  const gullTip = m('#2b2e33', { roughness: 0.7, side: DoubleSide });
  const wingGeo = (tip: boolean) => {
    // крыло: от плеча к кончику, кончик — тёмный
    const g = new BufferGeometry();
    const p = tip
      ? [0.24, 0, 0.02, 0.34, 0, -0.03, 0.22, 0, -0.07]
      : [0, 0, 0.05, 0.24, 0, 0.02, 0.22, 0, -0.07, 0, 0, 0.05, 0.22, 0, -0.07, 0, 0, -0.06];
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    return g;
  };
  const gulls: { g: Group; wings: Group[]; r: number; h: number; cx: number; cz: number; w: number; ph: number }[] = [];
  for (let i = 0; i < (high ? 4 : 3); i++) {
    const g = new Group();
    const body = new Mesh(new SphereGeometry(0.05, 10, 6), gullBody);
    body.scale.set(0.8, 0.7, 2.6);
    const headG = new Mesh(new SphereGeometry(0.035, 8, 6), gullBody);
    headG.position.set(0, 0.025, 0.13);
    const beak = new Mesh(new SphereGeometry(0.012, 6, 4), m('#e8b040'));
    beak.scale.set(0.7, 0.6, 2);
    beak.position.set(0, 0.02, 0.17);
    g.add(body, headG, beak);
    const wings: Group[] = [];
    for (const s of [1, -1]) {
      const w = new Group();
      const a = new Mesh(wingGeo(false), gullWing);
      const b = new Mesh(wingGeo(true), gullTip);
      w.add(a, b);
      w.scale.x = s;
      g.add(w);
      wings.push(w);
    }
    g.scale.setScalar(2.1);
    group.add(g);
    gulls.push({
      g,
      wings,
      r: 2.4 + i * 0.9,
      h: 2.3 + i * 0.45,
      cx: (i % 2 ? -1 : 1) * (0.6 + 0.8 * i),
      cz: -5.5 - i * 1.4,
      w: (0.22 + i * 0.04) * (i % 2 ? -1 : 1),
      ph: i * 1.9,
    });
  }

  /* ---------- бабочки ---------- */
  const flies: { g: Group; wings: Mesh[]; c: [number, number, number]; ph: number }[] = [];
  for (const [i, color] of (['#f0a040', '#f3e7a8', ...(high ? ['#9fc3e8'] : [])] as const).entries()) {
    const g = new Group();
    const wm = m(color, { side: DoubleSide, roughness: 0.6, emissive: color, emissiveIntensity: 0.12 });
    const wings: Mesh[] = [];
    for (const s of [1, -1]) {
      const w = new Mesh(new CircleGeometry(0.03, 10).rotateX(-Math.PI / 2).translate(0.03 * s, 0, 0.006), wm);
      const hind = new Mesh(new CircleGeometry(0.02, 8).rotateX(-Math.PI / 2).translate(0.022 * s, 0, -0.022), wm);
      w.add(hind);
      g.add(w);
      wings.push(w);
    }
    const body = new Mesh(new SphereGeometry(0.006, 6, 4), m('#2b2420'));
    body.scale.z = 4;
    g.add(body);
    group.add(g);
    flies.push({ g, wings, c: [i === 0 ? -0.9 : 0.9, 1.0 + i * 0.15, -1.4 - i * 0.3], ph: i * 2.7 });
  }

  // одна из чаек иногда пролетает близко, прямо над пляжем
  let flyIn = import.meta.env.DEV && location.search.includes("flyby") ? 1 : 12 + Math.random() * 10,
    flyT = -1,
    flyDir = 1;
  const FLY_S = 4.5;

  // касание: черепаха прячет голову и ласты и замирает
  let hide = 0,
    tuck = 0;
  const attn = new Vector3();

  // сразу на маршрут: до первого кадра черепаха не должна стоять в центре сцены (в йоге)
  turtle.position.set(tx, height(tx, Z) - 0.005, Z);
  turtle.rotation.y = heading;

  let t = 0;
  return {
    group,
    /** Куда стоит посмотреть йогу: чайка, пролетающая рядом; null — некуда */
    attention(): Vector3 | null {
      const b = gulls[0];
      if (flyT < 0 || !b || !b.g.visible) return null;
      return b.g.getWorldPosition(attn);
    },
    /** Тап по сцене: попали в черепаху — прячется. true — попали */
    poke(ray: Raycaster): boolean {
      turtle.updateMatrixWorld(true);
      if (!ray.intersectObject(turtle, true).length) return false;
      hide = 4 + Math.random() * 2;
      return true;
    },
    update(dt: number) {
      const mo = u.motion.value;
      t += dt * mo;
      const day = 1 - u.night.value;

      // черепаха: идёт, у края маршрута отдыхает и разворачивается
      if (hide > 0) hide -= dt;
      tuck += ((hide > 0 ? 1 : 0) - tuck) * Math.min(1, dt * (hide > 0 ? 9 : 2));
      if (rest > 0) rest -= dt;
      else if (hide > 0) {
        /* спряталась — стоит */
      } else {
        const want = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        const turn = MathUtils.euclideanModulo(want - heading + Math.PI, Math.PI * 2) - Math.PI;
        if (Math.abs(turn) > 0.05) {
          heading += Math.sign(turn) * Math.min(Math.abs(turn), dt * 0.5 * mo);
          gait += dt * 2.2 * mo;
        } else {
          heading = want;
          // шаг рывками: тянется ластами — продвигается
          const push = Math.max(0, Math.sin(gait));
          tx += dir * SPEED * dt * mo * (0.35 + 1.3 * push);
          gait += dt * 3.2 * mo;
          if ((dir > 0 && tx > X1) || (dir < 0 && tx < X0)) {
            dir = -dir;
            rest = 6 + Math.random() * 6;
          }
        }
      }
      const tz = Z + 0.12 * Math.sin(tx * 1.3);
      turtle.position.set(tx, height(tx, tz) - 0.005, tz);
      turtle.rotation.y = heading;
      const sw = Math.sin(gait);
      for (const f of flippers) {
        f.g.rotation.y = f.side * (f.front ? 0.35 * sw : -0.3 * sw);
        f.g.rotation.z = f.side * (f.front ? 0.12 * Math.max(0, sw) : 0);
      }
      neck.rotation.y = 0.25 * Math.sin(t * 0.4);
      neck.position.z = 0.17 + (rest > 0 ? 0.01 * Math.sin(t * 0.8) - 0.01 : 0.012 * sw) - 0.1 * tuck;
      neck.scale.setScalar(1 - 0.35 * tuck);
      for (const f of flippers) f.g.scale.setScalar(1 - 0.6 * tuck);
      tail.scale.set(0.6, 0.5, 1.6).multiplyScalar(1 - 0.6 * tuck);
      shell.position.y = scutes[0] ? 0.035 + 0.004 * Math.abs(sw) : 0.035;

      // чайки: круги над морем, крылья машут сериями и планируют
      if (flyT < 0) {
        flyIn -= dt * mo;
        if (flyIn <= 0 && day > 0.3) {
          flyT = 0;
          flyDir = Math.random() < 0.5 ? 1 : -1;
        }
      }
      for (const [i, b] of gulls.entries()) {
        b.g.visible = day > 0.3;
        if (!b.g.visible) continue;
        if (i === 0 && flyT >= 0) {
          flyT += dt * mo;
          const k = flyT / FLY_S;
          if (k >= 1) {
            flyT = -1;
            flyIn = 22 + Math.random() * 18;
          } else {
            b.g.position.set(flyDir * (-5.5 + 11 * k), 1.95 + 0.35 * Math.sin(k * Math.PI) + 0.06 * Math.sin(t * 3), -0.35 - 0.5 * k);
            b.g.rotation.set(0, (flyDir * Math.PI) / 2 - flyDir * 0.12, flyDir * 0.12 * Math.sin(k * 6));
            const flap = Math.sin(t * 8.5) * 0.6;
            b.wings[0]!.rotation.z = flap;
            b.wings[1]!.rotation.z = -flap;
            continue;
          }
        }
        const a = t * b.w + b.ph;
        b.g.position.set(b.cx + Math.cos(a) * b.r, b.h + 0.4 * Math.sin(a * 2.3), b.cz + Math.sin(a) * b.r * 0.6);
        b.g.rotation.set(0, Math.atan2(-Math.sin(a) * b.r * b.w, Math.cos(a) * 0.6 * b.r * b.w), b.w > 0 ? -0.3 : 0.3);
        const flap = Math.sin(t * 2.2 + b.ph) > -0.2 ? Math.sin(t * 9 + b.ph) * 0.55 : 0.08;
        b.wings[0]!.rotation.z = flap;
        b.wings[1]!.rotation.z = -flap;
      }

      // бабочки: блуждают у дерева и йога, крылья часто хлопают
      for (const f of flies) {
        f.g.visible = day > 0.4;
        if (!f.g.visible) continue;
        const p = t * 0.6 + f.ph;
        f.g.position.set(
          f.c[0] + 0.45 * Math.sin(p) + 0.2 * Math.sin(p * 2.7),
          f.c[1] + 0.25 * Math.sin(p * 1.3) + 0.06 * Math.sin(t * 7 + f.ph),
          f.c[2] + 0.35 * Math.cos(p * 0.8),
        );
        f.g.rotation.y = Math.atan2(0.45 * Math.cos(p) + 0.54 * Math.cos(p * 2.7), -0.28 * Math.sin(p * 0.8));
        const flap = 0.15 + 1.1 * Math.abs(Math.sin(t * 13 + f.ph));
        f.wings[0]!.rotation.z = flap;
        f.wings[1]!.rotation.z = -flap;
      }
    },
    dispose() {
      group.traverse((o) => {
        if (o instanceof Mesh) o.geometry.dispose();
      });
      for (const x of mats) x.dispose();
    },
  };
}
