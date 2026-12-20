import { HalfFloatType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** Тёплая цветокоррекция, виньетка и мелкое плёночное зерно — после тонмаппинга, в цветах экрана */
const Grade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, aspect: { value: 1 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time, aspect;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // тени чуть в бирюзу, света в золото; лёгкая насыщенность
      col = mix(col, col * vec3(0.96, 1.0, 1.03), 1.0 - smoothstep(0.0, 0.45, l));
      col = mix(col, col * vec3(1.04, 1.0, 0.94), smoothstep(0.5, 1.0, l));
      col = mix(vec3(l), col, 1.08);
      // виньетка
      vec2 q = (vUv - 0.5) * vec2(aspect, 1.0);
      col *= 1.0 - 0.32 * smoothstep(0.35, 0.95, length(q));
      // зерно
      float n = fract(sin(dot(vUv * 1000.0 + time, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * 0.018;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

/** Постобработка для мощных устройств: сглаживание MSAA, мягкое свечение бликов, грейдинг */
export function createPost(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const size = renderer.getDrawingBufferSize(new Vector2());
  const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  // свечение только у самого яркого: солнце, блики на воде, светлячки пыли
  const bloom = new UnrealBloomPass(new Vector2(size.x / 2, size.y / 2), 0.32, 0.55, 0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(Grade);
  composer.addPass(grade);
  return {
    render(dt: number) {
      grade.uniforms.time!.value = (grade.uniforms.time!.value + dt) % 100;
      composer.render(dt);
    },
    resize(w: number, h: number) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
      grade.uniforms.aspect!.value = w / h;
    },
    dispose() {
      bloom.dispose();
      grade.dispose();
      composer.dispose();
    },
  };
}
export type Post = ReturnType<typeof createPost>;
