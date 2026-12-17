import {
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  RepeatWrapping,
  ShaderMaterial,
  Vector4,
} from 'three';
export { sycamore } from './sycamore';
import { basalt, randomSource } from './grove';
import { height } from './beach';
import type { Uniforms } from './sky';
import { highSky, ocean, waves } from './rays';

type Surface = Mesh<BufferGeometry, MeshStandardMaterial>;
type Effect = Mesh<BufferGeometry, ShaderMaterial>;

function noiseMap() {
  const rand = randomSource();
  const bytes = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(rand() * 256);
  const map = new DataTexture(bytes, 256, 256);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// Микрорельеф в мировых координатах, без швов на гранях.
function surface(mesh: Surface, grain: DataTexture, kind: 'rock' | 'bark' | 'sand' | 'mat', u: Uniforms) {
  const mat = mesh.material;
  const base = mat.onBeforeCompile.bind(mat);
  mat.customProgramCacheKey = () => kind;
  const patterns = {
    sand: `
      float bands=sin(p.y*62.+p.x*13.+6.*macro);
      float wash=smoothstep(.0,.14,-detailPos.y);
      diffuseColor.rgb*=.93+.09*macro+.15*fine+.052*bands;
      diffuseColor.rgb=mix(diffuseColor.rgb, horizon*.56,wash*.47);
      relief=.038*fine+.009*bands;
    `,
    mat: `
      float stitch=sin(p.x*840.)*sin(p.y*620.);
      diffuseColor.rgb*=1.+fine*.12+.04*stitch;
      vec2 edge=vec2(.925,.35)-abs(p);
      float distanceToSeam=abs(min(edge.x,edge.y)-.026);
      float line=1.-smoothstep(.001,.003+fwidth(distanceToSeam),distanceToSeam);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.73,.48),line*.39);
      relief=.017*fine;
    `,
    rock: `
      float layer=sin(detailPos.y*78.+p.x*8.+macro*7.);
      diffuseColor.rgb*=.73+.44*macro+.27*fine+.044*layer;
      diffuseColor.rgb*=.68+.32*smoothstep(-.1,.24,detailPos.y);
      relief=.054*fine+.013*layer;
    `,
    bark: `
      vec2 fibers=vec2(dot(detailPos.xz,vec2(.16,.09)),detailPos.y*.014);
      float bend=texture2D(grain,fibers*.37).r;
      float bark=texture2D(grain,fibers+vec2(.012*bend,0.)).g;
      diffuseColor.rgb*=.61+.59*bark+.35*fine;
      relief=.14*bark+.032*fine;
    `,
  };
  mat.onBeforeCompile = (shader, renderer) => {
    base(shader, renderer);
    shader.uniforms.grain = { value: grain };
    shader.uniforms.horizon = u.horizon;
    shader.vertexShader =
      'varying vec3 detailPos;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n detailPos=position;');
    shader.fragmentShader =
      'uniform sampler2D grain; uniform vec3 horizon; varying vec3 detailPos;\n' +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
        float relief;
        {
          vec2 p=detailPos.xz+detailPos.y*vec2(.41,.77);
          float macro=texture2D(grain,p*.027).r;
          float fine=texture2D(grain,p*.81).g-.5;
          ${patterns[kind]}
        }
        #include <roughnessmap_fragment>
      `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
        #include <normal_fragment_maps>
        normal=normalize(normal+vec3(dFdx(relief),dFdy(relief),0.));
      `,
        );
  };
}

function duneGrass(u: Uniforms) {
  const rand = randomSource();
  const blade = new BufferGeometry();
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  for (let row = 0; row <= 9; row++) {
    const t = row / 9;
    const w = 0.032 * (1 - t ** 2.4);
    const y = Math.sin(1.91 * t) * 0.57,
      z = t * t * 0.66;
    vertices.push(-w, y, z, 0, y + w * 0.48, z - w * 0.43, w, y, z);
    for (let i = 0; i < 3; i++) colors.push(0.36 + t * 0.94, 0.45 + t * 0.62, 0.32 + t * 0.48);
    if (row === 9) break;
    for (let i = 0; i < 2; i++) {
      const k = row * 3 + i;
      indices.push(k, k + 3, k + 1, k + 1, k + 3, k + 4);
    }
  }
  blade.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  blade.setAttribute('color', new Float32BufferAttribute(colors, 3));
  blade.setIndex(indices);
  blade.computeVertexNormals();
  const centers = [
    [-1.03, -2.84],
    [1.04, -2.23],
    [1.68, -1.69],
    [-3.65, -1.7],
    [3.23, -0.83],
    [5.17, -2.45],
    [-6.3, -2.5],
  ] as const;
  const grass = new InstancedMesh(
    blade,
    new MeshStandardMaterial({ side: DoubleSide, vertexColors: true }),
    centers.length * 168,
  );
  const tmp = new Object3D();
  let i = 0;
  for (const [cx, cz] of centers) {
    for (let j = 0; j < 7; j++) {
      const x = cx + rand() * 0.45 - 0.225,
        z = cz + rand() * 0.38 - 0.19;
      const size = 0.15 + rand() * 0.28;
      for (let k = 0; k < 24; k++) {
        tmp.position.set(x + 0.115 * rand(), height(x, z) - 0.024, z + 0.115 * rand());
        tmp.rotation.set(rand() * 0.55 - 0.43, rand() * 6.28, 0, 'YXZ');
        tmp.scale.setScalar(size * (0.55 + rand() * 0.68));
        tmp.updateMatrix();
        grass.setMatrixAt(i, tmp.matrix);
        grass.setColorAt(i++, new Color('#486128').lerp(new Color('#c2ae53'), rand()));
      }
    }
  }
  grass.material.onBeforeCompile = (shader) => {
    shader.uniforms.clock = u.clock;
    shader.uniforms.motion = u.motion;
    shader.vertexShader =
      'uniform float clock,motion;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      transformed.z+=position.z*.21*motion*sin(clock*2.+instanceMatrix[3].x*6.);
    `,
      );
  };
  grass.receiveShadow = true;
  return grass;
}

interface Layers {
  root: Group;
  sky: Effect;
  water: Effect;
  sand: Surface;
  mat: Surface;
  trunk: Surface;
  stones: Group;
  u: Uniforms;
}

export function enhance({ root, sky, water, sand, mat, trunk, stones, u }: Layers) {
  const grain = noiseMap();
  // У обоих материалов изначально общий набор uniform. Расширяем локально.
  sky.material.uniforms = { ...u, grain: { value: grain } };
  sky.material.fragmentShader = highSky;
  water.material.uniforms = {
    ...u,
    grain: { value: grain },
    boulders: {
      value: basalt.map(([x, z, r]) => new Vector4(x, height(x, z) + 0.12 * r, z, r)),
    },
  };
  water.material.vertexShader = waves;
  water.material.fragmentShader = ocean;
  surface(sand, grain, 'sand', u);
  surface(mat, grain, 'mat', u);
  surface(trunk, grain, 'bark', u);
  for (const mesh of stones.children) {
    if (mesh instanceof Mesh && mesh.castShadow) surface(mesh, grain, 'rock', u);
  }
  root.add(duneGrass(u));
  return () => grain.dispose();
}
