import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from 'three';
import { randomSource, wind } from './grove';
import type { Uniforms } from './sky';

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const tau = 2 * Math.PI;

// Лист с сердцевидным основанием, загнутым кончиком и выступающей жилкой.
function leafBlade() {
  const points: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const widths = [0.013, 0.27, 0.374, 0.36, 0.286, 0.165, 0.076, 0.002];
  widths.forEach((width, i) => {
    const t = i / (widths.length - 1);
    for (let side = -1; side <= 1; side++) {
      const x = side * width;
      points.push(
        x,
        0.14 * Math.sin(t * Math.PI) - 0.23 * t * t - Math.abs(x) * 0.24 + x * (t - 0.45) * 0.65,
        t - (i === 1 ? 0.11 : 0) * Math.abs(side),
      );
      uv.push(x, t);
      if (i && side < 1) {
        const n = 3 * (i - 1) + side + 1;
        indices.push(n, n + 3, n + 1, n + 1, n + 3, n + 4);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function translucency(leaves: InstancedMesh<BufferGeometry, MeshStandardMaterial>, u: Uniforms) {
  const mat = leaves.material;
  const base = mat.onBeforeCompile.bind(mat);
  mat.customProgramCacheKey = () => 'sycamore';
  mat.onBeforeCompile = (shader, renderer) => {
    base(shader, renderer);
    shader.uniforms.solar = u.sun;
    shader.vertexShader =
      'varying vec2 blade;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n blade=uv;');
    shader.fragmentShader =
      'varying vec2 blade; uniform vec3 solar;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      float x=abs(blade.x);
      float vein=abs(fract((blade.y-x*.62-x*x*.55)*7.)-.5);
      float midrib=1.-smoothstep(.003,.013+fwidth(x),x);
      float ribs=(1.-smoothstep(.01,.04+fwidth(vein),vein))*exp(-x*4.);
      diffuseColor.rgb*=.67+.47*blade.y+.45*midrib+.21*ribs;
    `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      // Тонкие листья пропускают часть света с обратной стороны.
      vec3 L=mat3(viewMatrix)*solar;
      float back=max(0.,-dot(normal,L));
      float glow=smoothstep(-.105,.08,solar.y)*(.19+1.05*back);
      outgoingLight+=diffuseColor.rgb*mix(vec3(1.32,.56,.14),vec3(.92,.85,.38),smoothstep(-.01,.28,solar.y))*glow;
      #include <opaque_fragment>
    `,
        );
  };
}

export function sycamore(u: Uniforms) {
  const rand = randomSource();
  const points: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  // Сечения перпендикулярны касательной. У корней сильнее выражены продольные складки.
  function wood(path: Vector3[], r0: number, r1: number, steps: number, sides: number) {
    const curve = new CatmullRomCurve3(path);
    const rings = curve.getPoints(steps);
    const axis = V(0, 0, 1);
    const tangent = V(0, 0, 0),
      cross = V(0, 0, 0);
    if (Math.abs(curve.getTangent(0).z) > 0.9) axis.set(1, 0, 0);
    const phase = rand() * tau;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        c = rings[i]!;
      tangent.subVectors(rings[Math.min(i + 1, steps)]!, rings[Math.max(i - 1, 0)]!).normalize();
      cross.crossVectors(tangent, axis).normalize();
      axis.crossVectors(cross, tangent).normalize();
      const radius = r1 + (r0 - r1) * (1 - t) ** 1.22;
      for (let j = 0; j < sides; j++) {
        const a = (j * tau) / sides;
        const fluting =
          Math.cos(5 * a + phase + 2 * t) + 0.45 * Math.sin(9 * a - 3 * t) + 0.3 * Math.sin(2 * a + 8 * t);
        const r =
          radius * (1 + fluting * (0.066 + 0.096 * Math.max(0, 1 - c.y * 1.8)) + 0.04 * Math.sin(18 * t + phase));
        const v = c
          .clone()
          .addScaledVector(axis, r * Math.cos(a))
          .addScaledVector(cross, r * Math.sin(a));
        const shade = 0.82 + 0.15 * fluting + 0.08 * Math.sin(a * 17 + t * 6);
        const k = points.length / 3;
        points.push(v.x, v.y, v.z);
        colors.push(shade, shade, shade);
        uv.push(j / sides, t);
        if (i) {
          const next = j === sides - 1 ? k - j : k + 1;
          indices.push(k - sides, next - sides, k, k, next - sides, next);
        }
      }
    }
  }

  const foot = V(-1.38, -0.13, -3.37);
  const fork = V(-1.31, 1.31, -3.47);
  const crown = V(-1.54, 2.22, -3.67);
  wood(
    [
      foot,
      V(-1.49, 0.23, -3.34),
      V(-1.52, 0.61, -3.39),
      V(-1.38, 1.04, -3.51),
      fork,
      V(-1.35, 1.7, -3.42),
      crown,
      V(-1.38, 3.1, -3.7),
    ],
    0.272,
    0.007,
    64,
    48,
  );
  for (let i = 0; i < 9; i++) {
    const a = (i * tau) / 9,
      dir = V(Math.cos(a), 0, Math.sin(a));
    wood(
      [
        V(-1.48, 0.38 + rand() * 0.22, -3.37),
        foot
          .clone()
          .addScaledVector(dir, 0.25)
          .add(V(0, 0.27, 0)),
        foot
          .clone()
          .addScaledVector(dir, 0.48)
          .add(V(0.07, 0.14, 0)),
        foot.clone().addScaledVector(dir, 0.67 + rand() * 0.51),
      ],
      0.11,
      0.009,
      14,
      14,
    );
  }

  // Скелет кроны: крупные развилки, боковые побеги и розетки на их концах.
  const arms = [
    [fork, V(-0.98, 1.61, -3.4), V(-0.39, 1.86, -3.26), V(0.24, 2.3, -3.1), V(1.09, 2.63, -3.12)],
    [fork, V(-1.72, 1.72, -3.41), V(-2.21, 1.84, -3.18), V(-2.86, 2.32, -3.04)],
    [V(-1.36, 1.67, -3.43), V(-1.1, 2.07, -3.74), V(-0.81, 2.29, -4.1), V(0.11, 2.69, -4.32)],
    [crown, V(-1.84, 2.46, -3.34), V(-1.5, 2.68, -2.5), V(-0.7, 2.54, -2.04)],
    [fork, V(-1.52, 1.8, -3.04), V(-1.56, 2.23, -2.57), V(-2.06, 2.42, -1.96)],
    [crown, V(-1.96, 2.56, -4.04), V(-2.92, 2.73, -4.27)],
    [V(-0.39, 1.86, -3.26), V(-0.21, 2.14, -2.98), V(0.39, 2.47, -2.64), V(0.82, 2.56, -2.01)],
    [crown, V(-1.28, 2.7, -3.4), V(-0.45, 3.12, -3.24), V(0.56, 3.1, -3.3)],
  ];
  const shoots = 12,
    perShoot = 13,
    clusters = 6;
  const foliage = new InstancedMesh(
    leafBlade(),
    new MeshStandardMaterial({ side: DoubleSide, roughness: 0.66 }),
    arms.length * shoots * perShoot * clusters,
  );
  let index = 0;
  const obj = new Object3D();
  for (const [id, arm] of arms.entries()) {
    wood(arm, id === 6 ? 0.05 : id < 2 ? 0.119 : 0.082, 0.002, 32, 18);
    const path = new CatmullRomCurve3(arm);
    for (let j = 0; j < clusters; j++) {
      const a = j * 2.4 + id;
      const origin = path.getPoint(0.41 + (0.58 * j) / (clusters - 1));
      const center = origin.clone().add(V(0.37 * Math.cos(a), 0.12 + rand() * 0.36, 0.46 * Math.sin(a)));
      center.y = Math.max(center.y, 2.34 + 0.28 * Math.exp(-(center.x ** 2) * 3) + rand() * 0.14);
      const bend = origin
        .clone()
        .lerp(center, 0.57)
        .add(V(0.087, 0.025, -0.063));
      wood([origin, bend, center], 0.023, 0.004, 10, 8);
      for (let k = 0; k < shoots; k++) {
        const phi = k * 2.4 + rand() * 0.6;
        const radius = 0.25 + 0.35 * rand();
        const tip = center.clone().add(V(radius * Math.cos(phi), rand() * 0.62 - 0.39, radius * Math.sin(phi)));
        tip.y = Math.max(tip.y, 2.04 + 0.31 * Math.exp(-(tip.x ** 2) * 4) + rand() * 0.12);
        const start = center.clone().lerp(bend, rand() * 0.42);
        const mid = start
          .clone()
          .lerp(tip, 0.52)
          .add(V(0.04, 0.11, 0.02));
        wood([start, mid, tip], 0.009, 0.001, 5, 5);
        const sprig = new CatmullRomCurve3([start, mid, tip]);
        const hue = rand();
        for (let n = 0; n < perShoot; n++) {
          const t = 0.16 + (0.84 * n) / (perShoot - 1);
          sprig.getPoint(t, obj.position);
          obj.rotation.set(
            rand() * 0.95 - 0.13 + (start.y - tip.y) * 0.8,
            phi + n * 2.42 + rand() * 0.35,
            rand() * 1.7 - 0.85,
            'YXZ',
          );
          const scale = 0.095 + rand() * 0.107;
          obj.scale.set(scale * (0.76 + rand() * 0.33), scale, scale);
          obj.updateMatrix();
          foliage.setMatrixAt(index, obj.matrix);
          const shade = 0.035 + 0.41 * hue + 0.25 * rand() + 0.23 * t;
          const color = new Color('#123e31').lerp(new Color('#659136'), shade ** 1.8);
          if (hue > 0.77) color.lerp(new Color('#bdd952'), 0.44 * t);
          foliage.setColorAt(index++, color);
        }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const trunk = new Mesh(g, new MeshStandardMaterial({ color: '#83604b', vertexColors: true, roughness: 0.93 }));
  wind(trunk, u, false);
  wind(foliage, u, true, true);
  translucency(foliage, u);
  trunk.receiveShadow = foliage.receiveShadow = true;
  const group = new Group();
  group.add(trunk, foliage);
  return { group, trunk };
}
