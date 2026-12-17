/**
 * Переход в медитацию: снимок экрана рассыпается на частицы, они закручиваются
 * спиралью и собираются в йога. Всё движение — в вершинном шейдере (одна отрисовка
 * на кадр), поэтому ~35 тыс. частиц идут плавно и на телефоне.
 *
 * Откуда: снимок экрана (html2canvas-pro, сетка 3×3 css-пикселя → частица).
 * Куда: два кадра 3D-сцены медитации — с йогом и без; где они отличаются, там йог.
 * Частицы, попавшие на йога, ложатся точно на его пиксели; остальные гаснут,
 * пока под ними проявляется сцена. Потом настоящий 3D-йог сменяет частицы.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  NormalBlending,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
} from "three";

/** Секунды от начала: сцена (без йога) проявляется, йог появляется, частицы гаснут, конец */
export const TIMELINE = {
  /** сцена без йога начинает проявляться (CSS-переход 1.1 с), фоновая пыль тает */
  bgIn: 2.3,
  /** точный кадр йога проявляется поверх севших частиц */
  imageIn: 3.9,
  imageDur: 0.45,
  /** частицы йога гаснут под кадром */
  fadeAt: 4.15,
  fadeDur: 0.4,
  /** под кадром включается живой 3D-йог (те же пиксели), кадр убираем */
  yogi: 4.6,
  end: 4.75,
};

/** Снимок видимой части страницы в css-пикселях. Холсты WebGL подменяются их кадром. */
export async function snapshotScreen(
  replace: { el: HTMLCanvasElement; frame: HTMLCanvasElement }[] = [],
): Promise<HTMLCanvasElement | null> {
  try {
    const { default: html2canvas } = await import("html2canvas-pro");
    const marks = replace.map((r, i) => {
      r.el.dataset.snap = String(i);
      return r;
    });
    const bg = getComputedStyle(document.body).backgroundColor;
    const shot = await html2canvas(document.body, {
      x: window.scrollX,
      y: window.scrollY,
      width: window.innerWidth,
      height: window.innerHeight,
      windowWidth: document.documentElement.clientWidth,
      windowHeight: window.innerHeight,
      scale: 1,
      backgroundColor: bg,
      logging: false,
      useCORS: true,
      onclone: (doc) => {
        for (const [i, r] of marks.entries()) {
          const el = doc.querySelector<HTMLCanvasElement>(
            `canvas[data-snap="${i}"]`,
          );
          if (!el) continue;
          const img = doc.createElement("img");
          img.src = r.frame.toDataURL("image/jpeg", 0.9);
          img.style.cssText =
            el.style.cssText + ";width:100%;height:100%;display:block";
          el.replaceWith(img);
        }
      },
    });
    marks.forEach((r) => delete r.el.dataset.snap);
    return shot;
  } catch (e) {
    console.warn("snapshot failed", e);
    return null;
  }
}

const VERT = /* glsl */ `
attribute vec2 aStart;
attribute vec2 aEnd;
attribute vec3 aColA;
attribute vec3 aColB;
attribute vec4 aRnd; // x, y — случайные; z — задержка; w — 1 = частица йога
uniform float uT;
uniform vec2 uRes;
uniform float uDpr;
uniform float uCell;
uniform vec2 uCenter;
uniform float uFade;
uniform float uBgFade;
uniform float uLand;
varying vec3 vCol;
varying float vAlpha;
varying float vSquare;
varying float vGlow;

float ease(float x) { return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) / 2.0; }

void main() {
  float t = uT - aRnd.z;
  float lift = clamp(t / 1.5, 0.0, 1.0);
  float L = lift * lift * (3.0 - 2.0 * lift);
  bool isYogi = aRnd.w > 0.5;
  // к йогу летят только его частицы, и садятся к 3.9 с
  float conv = isYogi ? ease(clamp((uT - 2.25 - aRnd.x * 0.55) / 1.1, 0.0, 1.0)) : 0.0;

  // вихрь: наклонённый диск вокруг центра, скорость растёт
  vec2 rel = aStart - uCenter;
  float r0 = length(rel);
  float a0 = atan(rel.y, rel.x);
  float ringR = min(uRes.x, uRes.y) * (0.16 + 0.34 * aRnd.y);
  float ang = a0 + max(t, 0.0) * L * (1.1 + aRnd.x * 0.9);
  float r = mix(r0, ringR, L);
  float depth = sin(ang);
  // фоновая пыль, тая, расходится наружу и не пересекает йога
  r *= 1.0 + (isYogi ? 0.0 : 0.9 * uBgFade);
  vec2 swirl = uCenter + vec2(cos(ang) * r, depth * r * mix(1.0, 0.45, L));
  swirl.y += (aRnd.x - 0.5) * 90.0 * L * (1.0 - conv);
  swirl.y -= L * (1.0 - conv) * 40.0 * (aRnd.y - 0.3);
  swirl += vec2(sin(uT * 1.7 + aRnd.x * 60.0), cos(uT * 1.3 + aRnd.y * 60.0)) * 7.0 * L;

  vec2 p = mix(swirl, aEnd, conv);

  float land = 1.0 - conv;
  float mid = L * land * land;
  vGlow = mid;
  // к посадке — уже точный цвет пикселя йога
  vCol = mix(aColA, aColB, smoothstep(0.0, 0.85, L * 0.3 + conv));
  // в вихре — тёплые цвета студии: шалфей, золото, лаванда
  vec3 pal = aRnd.y < 0.4 ? vec3(0.56, 0.76, 0.62) : aRnd.y < 0.75 ? vec3(0.96, 0.78, 0.45) : vec3(0.74, 0.66, 0.92);
  vCol = mix(vCol, pal, 0.6 * mid);
  vCol += vec3(1.0, 0.9, 0.7) * 0.12 * mid * (0.5 + 0.5 * depth);
  // в начале — квадраты (как пиксели снимка), при посадке снова квадраты: силуэт без щелей
  vSquare = max(1.0 - smoothstep(0.0, 0.12, lift), isYogi ? smoothstep(0.75, 1.0, conv) : 0.0);

  float s0 = uCell * 1.2;
  float sMid = (1.6 + 2.2 * aRnd.x) * (1.0 + 0.45 * depth);
  float sEnd = uLand;
  float size = mix(mix(s0, sMid, smoothstep(0.0, 0.4, lift)), sEnd, conv);

  vAlpha = isYogi ? 1.0 - uFade : 1.0 - smoothstep(0.0, 1.0, uBgFade + aRnd.y * 0.25 * uBgFade);
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
  gl_PointSize = size * uDpr;
}`;

const FRAG = /* glsl */ `
varying vec3 vCol;
varying float vAlpha;
varying float vSquare;
varying float vGlow;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float circ = 1.0 - smoothstep(0.5, 1.0, d);
  float a = mix(circ, 1.0, vSquare) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol, a);
}`;

/** Ореол из искр поверх вихря (аддитивно) — даёт «волшебное» свечение */
const GLOW_FRAG = /* glsl */ `
varying vec3 vCol;
varying float vAlpha;
varying float vGlow;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 4.0) * vGlow * vAlpha * 0.16;
  if (a < 0.005) discard;
  gl_FragColor = vec4(vCol * a, a);
}`;

function pixels(c: HTMLCanvasElement, w: number, h: number) {
  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const g = tmp.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(c, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

export interface DissolveOptions {
  /** Слой поверх всего (position: fixed, на весь экран) */
  host: HTMLElement;
  /** Снимок экрана (css-пиксели); null — начать с цвета фона */
  from: HTMLCanvasElement | null;
  fromColor: string;
  /** Кадры сцены медитации: с йогом, без него и силуэт йога (альфа) */
  withYogi: HTMLCanvasElement;
  withoutYogi: HTMLCanvasElement;
  silhouette: HTMLCanvasElement;
  /** Откуда начинает рассыпаться (точка нажатия) */
  origin: { x: number; y: number };
  onBackground: () => void;
  onYogi: () => void;
  onDone: () => void;
}

/** Запустить переход; вернёт функцию отмены */
export function runDissolve(o: DissolveOptions): () => void {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cell = W * H > 600_000 ? 4 : 3;
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  const N = cols * rows;

  // откуда
  let src: Uint8ClampedArray | null = o.from ? pixels(o.from, W, H) : null;
  const base = parseColor(o.fromColor);
  // куда
  const A = pixels(o.withYogi, W, H);
  const S = pixels(o.silhouette, W, H);
  const yogi: number[] = [];
  for (let i = 0; i < W * H; i++) if (S[i * 4 + 3]! > 200) yogi.push(i);
  const nYogi = Math.min(yogi.length, Math.round(N * 0.6));
  // цели — равномерно по силуэту (через одинаковый шаг), без сгустков и дыр
  const targets: number[] = [];
  for (let i = 0; i < nYogi; i++) targets.push(yogi[Math.floor((i * yogi.length) / nYogi)]!);
  // перемешать, чтобы йог собирался из частиц со всего экрана
  for (let i = targets.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [targets[i], targets[j]] = [targets[j]!, targets[i]!];
  }
  // размер точки, чтобы севшие частицы закрывали силуэт сплошь
  const landSize = Math.max(2.2, Math.sqrt(yogi.length / Math.max(1, nYogi)) * 1.9);

  const aStart = new Float32Array(N * 2);
  const aEnd = new Float32Array(N * 2);
  const aColA = new Float32Array(N * 3);
  const aColB = new Float32Array(N * 3);
  const aRnd = new Float32Array(N * 4);
  const maxD = Math.hypot(
    Math.max(o.origin.x, W - o.origin.x),
    Math.max(o.origin.y, H - o.origin.y),
  );
  const order = new Uint32Array(N).map((_, i) => i);
  for (let i = N - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  for (let k = 0; k < N; k++) {
    const i = order[k]!; // ячейка экрана
    const cx = (i % cols) * cell + cell / 2;
    const cy = Math.floor(i / cols) * cell + cell / 2;
    aStart[k * 2] = cx;
    aStart[k * 2 + 1] = cy;
    const sp = (Math.min(H - 1, cy | 0) * W + Math.min(W - 1, cx | 0)) * 4;
    aColA[k * 3] = (src ? src[sp]! : base[0]) / 255;
    aColA[k * 3 + 1] = (src ? src[sp + 1]! : base[1]) / 255;
    aColA[k * 3 + 2] = (src ? src[sp + 2]! : base[2]) / 255;
    const isYogi = k < nYogi;
    if (isYogi) {
      const ti = targets[k]!;
      aEnd[k * 2] = (ti % W) + 0.5;
      aEnd[k * 2 + 1] = Math.floor(ti / W) + 0.5;
      aColB[k * 3] = A[ti * 4]! / 255;
      aColB[k * 3 + 1] = A[ti * 4 + 1]! / 255;
      aColB[k * 3 + 2] = A[ti * 4 + 2]! / 255;
    } else {
      aColB.set(aColA.subarray(k * 3, k * 3 + 3), k * 3);
    }
    aRnd[k * 4] = Math.random();
    aRnd[k * 4 + 1] = Math.random();
    aRnd[k * 4 + 2] =
      0.05 +
      (Math.hypot(cx - o.origin.x, cy - o.origin.y) / maxD) * 0.95 +
      Math.random() * 0.12;
    aRnd[k * 4 + 3] = isYogi ? 1 : 0;
  }
  src = null;

  const renderer = new WebGLRenderer({
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
  });
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H);
  renderer.setClearColor(0x000000, 0);
  Object.assign(renderer.domElement.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
  });
  // точный кадр йога (с тенью): там, где кадры с йогом и без отличаются, мягкий край
  const handoff = handoffImage(o.withYogi, o.withoutYogi);
  Object.assign(handoff.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    opacity: "0",
    transition: `opacity ${TIMELINE.imageDur}s ease`,
  });
  o.host.appendChild(handoff);
  o.host.appendChild(renderer.domElement);

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute("aStart", new BufferAttribute(aStart, 2));
  geo.setAttribute("aEnd", new BufferAttribute(aEnd, 2));
  geo.setAttribute("aColA", new BufferAttribute(aColA, 3));
  geo.setAttribute("aColB", new BufferAttribute(aColB, 3));
  geo.setAttribute("aRnd", new BufferAttribute(aRnd, 4));
  const uniforms = {
    uT: { value: 0 },
    uRes: { value: [W, H] },
    uDpr: { value: dpr },
    uCell: { value: cell },
    uCenter: { value: [W / 2, H * 0.47] },
    uFade: { value: 0 },
    uBgFade: { value: 0 },
    uLand: { value: landSize },
  };
  const mat = new ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: NormalBlending,
  });
  const glow = new ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const scene = new Scene();
  const pts = new Points(geo, mat);
  pts.frustumCulled = false;
  const halo = new Points(geo, glow);
  halo.frustumCulled = false;
  halo.scale.setScalar(1);
  scene.add(pts, halo);
  const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let raf = 0;
  let t0 = 0;
  let bgShown = false;
  let imageShown = false;
  let yogiShown = false;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    geo.dispose();
    mat.dispose();
    glow.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    // живой йог уже отрисован под кадром — убрать кадр через пару кадров
    setTimeout(() => handoff.remove(), 120);
  };
  const frame = (now: number) => {
    if (done) return;
    if (!t0) t0 = now;
    // отладка: window.__dissolveSpeed = 0.25 — замедлить переход
    const speed = import.meta.env.DEV ? ((window as { __dissolveSpeed?: number }).__dissolveSpeed ?? 1) : 1;
    const t = ((now - t0) / 1000) * speed;
    uniforms.uT.value = t;
    const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
    uniforms.uFade.value = clamp01((t - TIMELINE.fadeAt) / TIMELINE.fadeDur);
    uniforms.uBgFade.value = clamp01((t - TIMELINE.bgIn) / 1.0);
    if (!imageShown && t >= TIMELINE.imageIn) {
      imageShown = true;
      handoff.style.opacity = "1";
    }
    if (!bgShown && t >= TIMELINE.bgIn) {
      bgShown = true;
      o.onBackground();
    }
    if (!yogiShown && t >= TIMELINE.yogi) {
      yogiShown = true;
      o.onYogi();
    }
    renderer.render(scene, cam);
    if (t >= TIMELINE.end) {
      finish();
      o.onDone();
      return;
    }
    raf = requestAnimationFrame(frame);
  };
  renderer.render(scene, cam); // первый кадр — сразу, совпадает со снимком
  raf = requestAnimationFrame(frame);
  return finish;
}

/** Кадр с йогом, оставленный только там, где он отличается от кадра без йога (сам йог и его тень) */
function handoffImage(withYogi: HTMLCanvasElement, without: HTMLCanvasElement) {
  const w = withYogi.width;
  const h = withYogi.height;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(without, 0, 0);
  const b = g.getImageData(0, 0, w, h).data;
  g.drawImage(withYogi, 0, 0);
  const img = g.getImageData(0, 0, w, h);
  const a = img.data;
  for (let p = 0; p < a.length; p += 4) {
    const d = Math.abs(a[p]! - b[p]!) + Math.abs(a[p + 1]! - b[p + 1]!) + Math.abs(a[p + 2]! - b[p + 2]!);
    a[p + 3] = Math.min(255, Math.max(0, (d - 4) * 16));
  }
  g.putImageData(img, 0, 0);
  return c;
}

function parseColor(css: string): [number, number, number] {
  const m = css.match(/[\d.]+/g)?.map(Number) ?? [];
  return [m[0] ?? 245, m[1] ?? 242, m[2] ?? 235];
}
