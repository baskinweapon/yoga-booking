import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Points,
  ShaderMaterial,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { atmosphere, type Uniforms } from './env/sky';
import { beach, contacts } from './env/beach';
import { randomSource, rocks, tree } from './env/grove';

export interface EnvironmentOptions {
  renderer: WebGLRenderer;
  timeZone: string;
}

export interface Environment {
  update(dt: number, now: Date): void;
  setMatColor(color: string): void;
  dispose(): void;
}

function dust(u: Uniforms) {
  const rand = randomSource();
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      Array.from({ length: 66 * 3 }, () => rand()),
      3,
    ),
  );
  return new Points(
    geometry,
    new ShaderMaterial({
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      uniforms: u,
      vertexShader: `
      uniform float clock, night;
      varying float glow;
      void main(){
        vec3 p = position*vec3(4.,2.7,3.)-vec3(2.,0.,2.);
        p.y = mod(p.y+clock*.045,2.7);
        p.x += .13*sin(clock*.8+p.z*5.);
        glow = (.55+.45*sin(clock*1.4+p.z*12.))*smoothstep(0.,.25,p.y);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize = 4.+night*4.;
      }`,
      fragmentShader: `
      varying float glow;
      void main(){
        float a = max(0.,1.-2.*length(gl_PointCoord-.5));
        gl_FragColor = vec4(1.,.89,.59,glow*a*a);
      }`,
    }),
  );
}

export function createEnvironment(scene: Scene, _opts: EnvironmentOptions): Environment {
  const { u, sky, update, ambient } = atmosphere();
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const previousFog = scene.fog;
  const fog = new FogExp2(0xffffff, 0.047);
  scene.fog = fog;
  const root = new Group();
  const hemi = new HemisphereLight(0xffffff, '#dbbfac');
  const key = new DirectionalLight();
  key.target.position.set(-0.72, 1.2, -1.3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4.3, right: 4.3, top: 4.3, bottom: -4.3, near: 1, far: 15 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.012;
  key.shadow.bias = -0.00025;
  key.shadow.radius = 3;
  const fill = new DirectionalLight('#ffdfc3');
  fill.position.set(2, 2, 3);

  const mat = new Mesh(
    new RoundedBoxGeometry(1.85, 0.014, 0.7, 2, 0.006),
    new MeshStandardMaterial({ color: '#8ea58f', roughness: 0.94 }),
  );
  mat.receiveShadow = true;
  mat.position.y = 0.007;
  const { map, shade } = contacts();
  root.add(hemi, key, key.target, fill, sky, ...beach(u, map), tree(u), rocks(shade, u), mat, dust(u));
  scene.add(root);

  const neutral = new Color('#fff8ec');
  const lunar = new Color('#a3c7ff');
  let last = -Infinity;
  return {
    setMatColor(color) {
      mat.material.color.set(color);
    },
    update(dt, now) {
      u.motion.value = reduce.matches ? 0.32 : 1;
      u.clock.value += dt * u.motion.value;
      if (Math.abs(now.getTime() - last) < 1000) return;
      last = now.getTime();
      const alt = update(now);
      const day = MathUtils.smoothstep(alt, -5, 16);
      const night = u.night.value;
      fog.color.copy(u.horizon.value);
      hemi.color.copy(ambient);
      hemi.groundColor.set('#dfbba2').lerp(lunar, night);
      hemi.intensity = 1.24 + 0.22 * day - 0.42 * night;
      fill.intensity = 0.48 - 0.1 * night;
      key.color.set('#ff994f').lerp(neutral, day).lerp(lunar, night);
      key.intensity = (1.55 + day) * MathUtils.smoothstep(alt, -2, 2) + 0.87 * night;
      // При смене источника тень гаснет. Ниже горизонта остаётся рассеянный свет.
      key.position.copy(alt < -2 ? u.moon.value : u.sun.value);
      key.position.y = Math.max(key.position.y, alt < -2 ? 0.36 : 0.01);
      key.position.setLength(8).add(key.target.position);
    },
    dispose() {
      scene.remove(root);
      if (scene.fog === fog) scene.fog = previousFog;
      map.dispose();
      key.dispose();
      fill.dispose();
      hemi.dispose();
      root.traverse((obj) => {
        if (obj instanceof InstancedMesh) obj.dispose();
        if (obj instanceof Mesh || obj instanceof Points) {
          obj.geometry.dispose();
          obj.material.dispose();
          obj.customDepthMaterial?.dispose();
        }
      });
      root.clear();
    },
  };
}
