import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Object3D,
  RGBADepthPacking,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { height } from './beach';
import type { Uniforms } from './sky';

// Одинаковая композиция при каждом открытии.
export function randomSource() {
  let seed = 197;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function batch(parts: BufferGeometry[], roughness = 0.93) {
  const geometry = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: !!geometry.attributes.color, roughness }));
}

function tint(g: BufferGeometry, color: Color) {
  const colors = new Float32Array(g.attributes.position!.count * 3);
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return g;
}

export const basalt = [
  [1.18, -4.76, 0.38],
  [-2.4, -4.9, 0.51],
  [3.7, -5.1, 0.6],
  [-7, -5, 0.9],
] as const;

export function rocks(shade: (x: number, z: number, r: number) => void, u: Uniforms, high = false) {
  const rand = randomSource();
  const dry: BufferGeometry[] = [],
    wet: BufferGeometry[] = [];
  function stone(x: number, z: number, r: number, dark = false) {
    shade(x, z, r);
    const raw = new IcosahedronGeometry(1, high ? (r > 0.23 ? 14 : 4) : r > 0.23 ? 2 : 1);
    raw.deleteAttribute('uv');
    raw.deleteAttribute('normal');
    const g = mergeVertices(raw);
    raw.dispose();
    const p = g.attributes.position!;
    const phase = rand() * 6;
    for (let i = 0; i < p.count; i++) {
      const a = p.getX(i),
        b = p.getY(i),
        c = p.getZ(i);
      const k = 1 + 0.09 * Math.sin(4 * a + phase) * Math.cos(3 * c + 2 * b) + 0.04 * Math.sin(6 * b + 3 * a);
      if (!high) {
        p.setXYZ(i, a * k, (b + 0.15 * a) * k, c * k);
        continue;
      }
      // Слоистый куркар с обломанными гранями. Базальт сильнее обкатан морем.
      const exponent = dark ? 2.45 : 3.65;
      const norm = (Math.abs(a) ** exponent + Math.abs(b) ** exponent + Math.abs(c) ** exponent) ** (1 / exponent);
      const facets = Math.max(norm, 0.64 * a + 0.77 * b - 0.41 * c, -0.76 * a + 0.73 * b + 0.44 * c);
      const erosion = 0.025 * Math.sin(12 * a + phase) * Math.cos(9 * c - 5 * b) + 0.012 * Math.sin(24 * b + 5 * c);
      const scale = (k + erosion) / facets;
      const top = b + 0.14 * a - 0.08 * c;
      p.setXYZ(i, (a + 0.09 * b) * scale, top * scale * (dark ? 0.88 : 0.84), c * scale);
    }
    g.scale(r, r * (0.46 + rand() * 0.42), r * 0.74)
      .rotateY(phase)
      .translate(x, height(x, z) + r * 0.12, z);
    g.computeVertexNormals();
    const color = new Color(dark ? '#464651' : '#968478').lerp(new Color(dark ? '#65606a' : '#e3c6a5'), rand());
    (dark ? wet : dry).push(tint(g, color));
  }
  for (const [x, z, r] of [
    [1.62, -2.65, 0.62],
    [-1.44, -2.22, 0.34],
    [3.1, -1.54, 0.43],
    [-4.8, -2.2, 0.64],
    [6, -3.4, 0.8],
    ...basalt,
  ] as const) {
    stone(x, z, r, z < -4);
    for (let i = 0; i < 8; i++) {
      const a = rand() * 6.28,
        d = r * (0.77 + rand() * 0.83);
      stone(
        x + d * Math.cos(a),
        z + d * Math.sin(a),
        r * (i < 3 ? 0.29 + rand() * 0.32 : 0.06 + rand() * 0.12),
        z < -4,
      );
    }
  }
  const group = new Group();
  group.add(batch(dry), batch(wet, 0.39));
  group.children.forEach((m) => {
    m.castShadow = m.receiveShadow = true;
  });

  // Дальний силуэт Яффо и светлые дома вдоль берега.
  const houses: BufferGeometry[] = [];
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 48; i++) {
      const x = sign * (21 + rand() * 9),
        z = 6 - rand() * 17;
      const h = sign < 0 ? 1.1 + 1.4 * Math.exp(-((z + 5) ** 2) / 13) + rand() : 1 + rand() * 3.3;
      houses.push(
        tint(
          new BoxGeometry(0.6 + rand(), h, 1 + rand()).translate(x, h / 2 - 1, z),
          new Color('#c59c86').lerp(new Color('#fff0d9'), rand()),
        ),
      );
    }
  }
  const town = batch(houses);
  town.material.onBeforeCompile = (shader) => {
    shader.uniforms.night = u.night;
    shader.vertexShader =
      'varying vec3 facade;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n facade = position;');
    shader.fragmentShader =
      'varying vec3 facade; uniform float night;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        vec2 grid = vec2(facade.x+facade.z,facade.y)*vec2(4.,3.3);
        vec2 mask = smoothstep(vec2(.18,.13),vec2(.23,.19),abs(fract(grid)-.5));
        float windowMask = (1.-mask.x)*(1.-mask.y)*step(.32,facade.y);
        diffuseColor.rgb *= 1.-.32*windowMask;
        totalEmissiveRadiance += vec3(.94,.51,.21)*windowMask*night*
          step(.35,sin(dot(floor(grid),vec2(71.4,82.1))));
      `,
      );
  };
  group.add(town);
  for (const side of [-1, 1]) {
    const cape = new Mesh(new IcosahedronGeometry(1, 3), new MeshStandardMaterial({ color: '#ac9076' }));
    cape.scale.set(9, 1.18, 13);
    cape.position.set(side * 26, -0.48, -2);
    group.add(cape);
  }
  return group;
}

export function wind(mesh: Mesh<BufferGeometry, MeshStandardMaterial>, u: Uniforms, leaves: boolean, attached = false) {
  // Тот же ветер в проходе теней.
  mesh.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  for (const mat of [mesh.material, mesh.customDepthMaterial]) {
    mat.customProgramCacheKey = () => (leaves ? 'leaves' : 'bark');
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { clock: u.clock, motion: u.motion });
      shader.vertexShader =
        'uniform float clock, motion;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
          vec4 mvPosition = vec4(transformed,1.);
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
          #endif
          vec3 p = mvPosition.xyz;
          float gust = .7+.3*sin(clock*.73+p.z);
          float sway = smoothstep(.6,3.2,p.y)*sin(clock*1.35+p.x*.9+p.z)*gust;
          mvPosition.xz += motion*sway*vec2(.085,.046);
          #ifdef USE_INSTANCING
            mvPosition.y += motion*gust*${attached ? 'position.z*.029' : '.042'}*sin(clock*3.8+7.*p.x+5.*p.z);
          #endif
          mvPosition = modelViewMatrix * mvPosition;
          gl_Position = projectionMatrix * mvPosition;
        `,
        );
    };
  }
  mesh.castShadow = true;
}

export function tree(u: Uniforms) {
  const sides = 5,
    segments = 6;
  const rand = randomSource();
  const limbs: BufferGeometry[] = [];
  function limb(points: Vector3[], start: number, end: number) {
    const path = new CatmullRomCurve3(points);
    const g = new TubeGeometry(path, segments, 1, sides);
    const pos = g.attributes.position!;
    const v = new Vector3();
    for (let i = 0; i <= segments; i++) {
      const center = path.getPointAt(i / segments);
      for (let j = 0; j <= sides; j++) {
        const k = i * (sides + 1) + j;
        v.fromBufferAttribute(pos, k)
          .sub(center)
          .multiplyScalar(end + (start - end) * (1 - i / segments) ** 1.6)
          .add(center);
        pos.setXYZ(k, v.x, v.y, v.z);
      }
    }
    g.computeVertexNormals();
    limbs.push(g);
  }
  const root = new Vector3(-1.36, -0.07, -3.38);
  const fork = new Vector3(-1.28, 1.36, -3.41);
  limb([root, new Vector3(-1.48, 0.66, -3.36), fork, new Vector3(-1.53, 2.53, -3.5)], 0.275, 0.069);
  for (let i = 0; i < 7; i++) {
    limb(
      [
        new Vector3(-1.39, 0.42, -3.38),
        root.clone().add(new Vector3(0.32 * Math.cos(i), 0.15, 0.32 * Math.sin(i))),
        root.clone().add(new Vector3(0.87 * Math.cos(i), 0, 0.87 * Math.sin(i))),
      ],
      0.084,
      0.02,
    );
  }

  const leaf = new BufferGeometry();
  leaf.setAttribute(
    'position',
    new Float32BufferAttribute([0, 0, 0, -0.48, 0.1, 0.4, 0, 0.29, 0.5, 0.48, 0.1, 0.4, 0, 0.1, 1], 3),
  );
  leaf.setIndex([0, 1, 2, 2, 1, 4, 0, 2, 3, 3, 2, 4]);
  const count = 57;
  leaf.computeVertexNormals();
  const foliage = new InstancedMesh(leaf, new MeshStandardMaterial({ side: DoubleSide }), 14 * 4 * count);
  const dummy = new Object3D();
  let index = 0;
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4,
      radius = 1.98 - i * 0.105;
    const tip = new Vector3(
      -1.55 + radius * Math.cos(a),
      2.47 + i * 0.065 + 0.23 * rand(),
      -3.4 + radius * 0.76 * Math.sin(a),
    );
    const base = fork.clone().add(new Vector3(-i * 0.013, i * 0.061, -i * 0.005));
    const bend = base.clone().lerp(tip, 0.53);
    bend.y -= 0.17;
    bend.z += 0.16 * rand();
    limb([base, bend, tip], 0.092, 0.02);
    for (let j = 0; j < 4; j++) {
      const center = tip.clone().add(new Vector3(0.53 * Math.cos(j * 1.6), 0.38 * rand(), 0.53 * Math.sin(j * 1.6)));
      limb([bend, bend.clone().lerp(center, 0.6), center], 0.034, 0.009);
      for (let k = 0; k < count; k++) {
        const angle = rand() * 6.28,
          r = Math.sqrt(rand());
        const y = (rand() - 0.42) * Math.sqrt(1 - r * r);
        dummy.position.set(
          center.x + 0.69 * r * Math.cos(angle),
          center.y + 0.83 * y,
          center.z + 0.63 * r * Math.sin(angle),
        );
        dummy.rotation.set(0.55 - y + rand() * 0.55, angle + rand(), rand() - 0.5, 'YXZ');
        dummy.scale.setScalar(0.13 + rand() * 0.21);
        dummy.updateMatrix();
        foliage.setMatrixAt(index, dummy.matrix);
        foliage.setColorAt(
          index++,
          new Color('#304c3c').lerp(new Color('#b6bd63'), Math.max(0, 0.21 + y + 0.26 * rand())),
        );
      }
    }
  }
  const trunk = batch(limbs);

  trunk.material.color.set('#765141');
  wind(trunk, u, false);
  wind(foliage, u, true);
  const group = new Group();
  group.add(trunk, foliage);
  return { group, trunk };
}
