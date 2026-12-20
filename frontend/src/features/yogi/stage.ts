/**
 * 3D-сцена йога (three.js, без React). Окружение (небо, свет, пляж, коврик) — в environment.ts.
 * Здесь: плавные переходы между асанами, дыхание, моргание, лёгкое покачивание камеры
 * и поворот свайпом. Пауза, когда сцену не видно.
 */
import {
  ACESFilmicToneMapping,
  Clock,
  Euler,
  MathUtils,
  Mesh,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Raycaster,
  Vector2,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { poseById, POSES, type Pose, type Steps } from './poses';
import { BONES, type BoneName, type Rig } from './rig';
import { createEnvironment, type Environment } from './environment';
import { createPost, type Post } from './post';
import type { YogiLook } from '@yoga/shared';
import { colorOf, DEFAULT_LOOK } from './look';
import { buildDecor, isDecor } from './decor';
import { loadParts, type Parts } from './parts';
import { heatOf, muscleLengths, type MuscleId } from './muscles';

const TRANSITION_S = 2.0;
const HOLD_S = 5.5;
const AXES = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) } as const;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Цепочка поворотов вокруг осей родителя → кватернион */
function stepsToQuat(steps: Steps, mirrored: boolean): Quaternion {
  const q = new Quaternion();
  const tmp = new Quaternion();
  for (const [axis, angle] of steps) q.premultiply(tmp.setFromAxisAngle(AXES[axis], angle));
  // VRM 0.x: нормализованные кости зеркальны по X и Z
  if (mirrored) q.set(-q.x, q.y, -q.z, q.w);
  return q;
}

export interface StageEvents {
  onPose?: (id: string) => void;
  /** Тап попал в живность (черепаха спряталась) — для тактильного отклика */
  onPoke?: () => void;
}

/** Отладка: ?post=0 — без постобработки (только dev) */
const NO_POST = import.meta.env.DEV && new URLSearchParams(location.search).get("post") === "0";

export class YogiStage {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(30, 1, 0.1, 50);
  private clock = new Clock();
  private raf = 0;
  private visible = true;
  private disposed = false;
  private decor: Object3D | null = null;
  private rig: Rig | null = null;
  private hipsRest = new Vector3();
  /** Высота щиколотки над полом в покое — ниже неё стопы не опускаем */
  private ankleRest = 0.05;
  private tmpV = new Vector3();

  // позы
  private pose: Pose = POSES[0]!;
  private from = new Map<BoneName, Quaternion>();
  private to = new Map<BoneName, Quaternion>();
  private base = new Map<BoneName, Quaternion>();
  private hipsFrom = new Vector3();
  private hipsTo = new Vector3();
  private tPose = 1; // 0..1 прогресс перехода
  private holdLeft = HOLD_S;
  private auto = true;
  private autoResumeAt = 0;

  // мимика
  private blinkIn = 2.5;
  private blinkT = -1;
  private eyes = 0;
  private curl = 0.45;

  // камера
  private azimuth = 0;
  /** Пальцы на сцене (pointerId → x, y) */
  private pointers = new Map<number, { x: number; y: number }>();
  private drag: { x: number; az: number } | null = null;
  private pinch: { dist: number; zoom: number } | null = null;
  private userAz = 0;
  /** Приближение пользователя: <1 — ближе, >1 — дальше */
  private userZoom = 1;
  /** Секунд с последнего касания — после паузы камера мягко возвращается к началу */
  private idle = 99;
  private time = 0;

  private env: Environment;
  private post: Post | null = null;
  private ray = new Raycaster();
  /** Отладка: подменённое время суток (часы в поясе студии) */
  private hourOverride: number | null = null;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private cleanup: (() => void)[] = [];

  constructor(
    private container: HTMLElement,
    private events: StageEvents = {},
    private options: { timeZone: string } = { timeZone: 'Asia/Jerusalem' },
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.domElement.style.touchAction = 'pan-y';
    container.appendChild(this.renderer.domElement);

    this.env = createEnvironment(this.scene, { renderer: this.renderer, timeZone: options.timeZone });

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.io = new IntersectionObserver(([e]) => {
      this.visible = !!e?.isIntersecting;
      if (this.visible) this.start();
    });
    this.io.observe(container);
    const onVis = () => (document.hidden ? cancelAnimationFrame(this.raf) : this.start());
    document.addEventListener('visibilitychange', onVis);
    this.cleanup.push(() => document.removeEventListener('visibilitychange', onVis));
    this.bindDrag();
    this.resize();
    this.start();
  }

  /** Зафиксировать поворот камеры, рад; null — вернуть покачивание */
  debugAzimuth(az: number | null) {
    this.pinnedAz = az;
  }
  get canvas() {
    return this.renderer.domElement;
  }

  pinAzimuth(az: number | null) {
    this.pinnedAz = az;
  }

  /* ---------------- медитация ---------------- */

  /** Перенести холст в другой контейнер (полноэкранная медитация и обратно) */
  attachTo(container: HTMLElement) {
    if (container === this.container) return;
    this.ro.unobserve(this.container);
    this.io.unobserve(this.container);
    this.container = container;
    container.appendChild(this.renderer.domElement);
    this.ro.observe(container);
    this.io.observe(container);
    this.resize();
    this.start();
  }

  private breathDriver: (() => number) | null = null;
  private breathAmp = 1;
  /** Дыхание извне (медитация): функция 0 — выдохнул, 1 — вдохнул; amp — сила движения. null — своё спокойное дыхание */
  setBreath(driver: (() => number) | null, amp = 1) {
    this.breathDriver = driver;
    this.breathAmp = amp;
  }

  setRigVisible(v: boolean) {
    if (this.rig) this.rig.root.visible = v;
  }

  /** Камера сразу в конечное положение (без плавного подлёта) */
  settleCamera() {
    this.targetY = this.wantY();
    this.zoom = this.wantZoom();
    if (this.pinnedAz !== null) this.azimuth = this.pinnedAz;
    this.placeCamera();
  }

  /** Силуэт йога: кадр только с ним на прозрачном фоне (без неба, пляжа и тени) — альфа = маска */
  captureMask(): HTMLCanvasElement {
    this.apply(); // поза и дыхание — ровно как в следующем кадре
    const root = this.rig?.root;
    const hidden: Object3D[] = [];
    for (const o of this.scene.children) {
      if (o === root || !o.visible || (o as Object3D & { isLight?: boolean }).isLight) continue;
      o.visible = false;
      hidden.push(o);
    }
    const bg = this.scene.background;
    const fog = this.scene.fog;
    this.scene.background = null;
    this.scene.fog = null;
    const clearAlpha = this.renderer.getClearAlpha();
    this.renderer.setClearAlpha(0);
    const was = root?.visible ?? true;
    if (root) root.visible = true;
    this.renderer.render(this.scene, this.camera);
    const c = this.copyCanvas();
    if (root) root.visible = was;
    this.renderer.setClearAlpha(clearAlpha);
    this.scene.background = bg;
    this.scene.fog = fog;
    hidden.forEach((o) => (o.visible = true));
    return c;
  }

  private copyCanvas() {
    const src = this.renderer.domElement;
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d')!.drawImage(src, 0, 0);
    return c;
  }

  /** Отрисовать кадр сейчас и скопировать в 2D-холст (для эффекта перехода). withRig=false — сцена без йога */
  capture(withRig = true): HTMLCanvasElement {
    this.apply();
    const root = this.rig?.root;
    const was = root?.visible ?? true;
    if (root) root.visible = withRig;
    this.renderer.render(this.scene, this.camera);
    if (root) root.visible = was;
    const src = this.renderer.domElement;
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d')!.drawImage(src, 0, 0);
    return c;
  }
  private pinnedAz: number | null = null;

  /* ---------------- время суток ---------------- */

  /** Отладка/превью: показать сцену в заданный час (0–24, пояс студии); null — реальное время */
  setHour(hour: number | null) {
    this.hourOverride = hour;
  }

  private now(): Date {
    const real = new Date();
    if (this.hourOverride === null) return real;
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: this.options.timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(real);
    const h = Number(parts.find((p) => p.type === 'hour')?.value) + Number(parts.find((p) => p.type === 'minute')?.value) / 60;
    return new Date(real.getTime() + (this.hourOverride - h) * 3_600_000);
  }

  /* ---------------- аватар ---------------- */

  /* ---------------- мышцы ---------------- */

  private musclesWant = false;
  private musclesOn = 0;
  private neutral: Float32Array | null = null;
  private lens: Float32Array | null = null;
  private heat: Float32Array | null = null;

  /** Показать, какие мышцы растягиваются (плавно) */
  setMuscles(on: boolean, instant = false) {
    this.musclesWant = on;
    if (instant && !on && this.musclesOn > 0) {
      this.musclesOn = 0;
      this.rig?.muscles?.setHeat([], 0, this.time);
    }
  }

  /** Длины мышц в позе (без дыхания и переходов); null — у модели нет мышц */
  private lengthsIn(p: Pose): Float32Array | null {
    const rig = this.rig;
    const list = rig?.muscles?.list;
    if (!rig || !list) return null;
    const saved = BONES.map((b) => rig.bone(b)?.quaternion.clone());
    const mirrored = rig.mirrored;
    for (const b of BONES) rig.bone(b)?.quaternion.copy(p.bones[b] ? stepsToQuat(p.bones[b]!, mirrored) : new Quaternion());
    rig.root.updateMatrixWorld(true);
    const out = muscleLengths(list);
    BONES.forEach((b, j) => saved[j] && rig.bone(b)?.quaternion.copy(saved[j]!));
    rig.root.updateMatrixWorld(true);
    return out;
  }

  private neutralLengths() {
    this.neutral ??= this.lengthsIn(poseById('tadasana'));
    return this.neutral;
  }

  /** Какие мышцы растягиваются в позе: по убыванию, сила 0..1 (максимум из двух сторон) */
  stretchOf(poseId: string): { id: MuscleId; heat: number }[] {
    const list = this.rig?.muscles?.list;
    const neutral = this.neutralLengths();
    const lens = list && neutral ? this.lengthsIn(poseById(poseId)) : null;
    if (!list || !neutral || !lens) return [];
    const best = new Map<MuscleId, number>();
    list.forEach((m, j) => best.set(m.id, Math.max(best.get(m.id) ?? 0, heatOf(m, lens[j]!, neutral[j]!))));
    return [...best].map(([id, heat]) => ({ id, heat })).filter((m) => m.heat > 0.25).sort((a, b) => b.heat - a.heat);
  }

  /** Портрет йога в позе на прозрачном фоне (без пейзажа) — превью на главной. Кадр не мигает: холст возвращается до отрисовки браузером */
  /** Тело, причёски и аксессуары загружены — можно снимать портрет */
  get ready() {
    return !!this.rig && (this.rig.isReady?.() ?? true) && this.parts !== null;
  }

  thumbnail(poseId: string, size = 256): string | null {
    const rig = this.rig;
    if (!rig || this.disposed) return null;
    const p = poseById(poseId);
    const saved = BONES.map((b) => rig.bone(b)?.quaternion.clone());
    const hips = rig.bone("hips");
    const hipsSaved = hips?.position.clone();
    const mirrored = rig.mirrored;
    for (const b of BONES) rig.bone(b)?.quaternion.copy(p.bones[b] ? stepsToQuat(p.bones[b]!, mirrored) : new Quaternion());
    if (hips) {
      const leg = rig.legLength ?? 0.82;
      hips.position.copy(this.hipsRest).add(new Vector3(0, (p.hips?.y ?? 0) * leg, (p.hips?.z ?? 0) * leg * (mirrored ? -1 : 1)));
      this.keepAboveFloor(hips);
    }
    rig.root.updateMatrixWorld(true);
    // рамка по суставам + запас на голову и кисти
    const lo = new Vector3(Infinity, Infinity, Infinity);
    const hi = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const b of BONES) {
      const n = rig.bone(b);
      if (!n) continue;
      n.getWorldPosition(this.tmpV);
      lo.min(this.tmpV);
      hi.max(this.tmpV);
    }
    hi.y += 0.3 * (this.rigHeight / 1.7);
    lo.y = Math.max(0, lo.y - 0.08);
    const c = lo.clone().add(hi).multiplyScalar(0.5);
    const half = Math.max(hi.y - lo.y, hi.x - lo.x + 0.2) * 0.55;
    const cam = new PerspectiveCamera(26, 1, 0.1, 50);
    const dist = half / Math.tan((13 * Math.PI) / 180);
    const az = 0.42;
    cam.position.set(c.x + Math.sin(az) * dist, c.y + dist * 0.12, c.z + Math.cos(az) * dist);
    cam.lookAt(c);
    // только йог и свет
    const hidden: Object3D[] = [];
    const own = new Set<Object3D>();
    rig.root.traverse((o) => own.add(o));
    this.scene.traverse((o) => {
      const shape = o as { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
      if (own.has(o) || !o.visible || !(shape.isMesh || shape.isPoints || shape.isLine || shape.isSprite)) return;
      hidden.push(o);
    });
    for (const o of hidden) o.visible = false;
    const bg = this.scene.background;
    const fog = this.scene.fog;
    this.scene.background = null;
    this.scene.fog = null;
    const shadows = this.renderer.shadowMap.enabled;
    let url: string | null = null;
    try {
      this.renderer.shadowMap.enabled = false;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(size, size, false);
      this.renderer.render(this.scene, cam);
      url = this.renderer.domElement.toDataURL("image/webp", 0.85);
      if (!url.startsWith("data:image/webp")) url = this.renderer.domElement.toDataURL("image/png");
    } finally {
      for (const o of hidden) o.visible = true;
      this.scene.background = bg;
      this.scene.fog = fog;
      this.renderer.shadowMap.enabled = shadows;
      BONES.forEach((b, j) => saved[j] && rig.bone(b)?.quaternion.copy(saved[j]!));
      if (hips && hipsSaved) hips.position.copy(hipsSaved);
      rig.root.updateMatrixWorld(true);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
      this.resize();
      if (this.post) this.post.render(0);
      else this.renderer.render(this.scene, this.camera);
    }
    return url;
  }

  private updateMuscles(dt: number) {
    const rig = this.rig;
    const ms = rig?.muscles;
    if (!rig || !ms) return;
    const was = this.musclesOn;
    this.musclesOn += ((this.musclesWant ? 1 : 0) - this.musclesOn) * Math.min(1, dt * 3);
    if (this.musclesOn < 0.002) {
      this.musclesOn = 0;
      if (was > 0) ms.setHeat([], 0, this.time);
      return;
    }
    const neutral = this.neutralLengths();
    if (!neutral) return;
    rig.root.updateMatrixWorld(true);
    this.lens = muscleLengths(ms.list, this.lens ?? undefined);
    this.heat ??= new Float32Array(ms.list.length);
    ms.list.forEach((m, j) => (this.heat![j] = heatOf(m, this.lens![j]!, neutral[j]!)));
    ms.setHeat(this.heat, this.musclesOn, this.time);
  }

  setRig(rig: Rig) {
    this.neutral = null;
    this.lens = null;
    this.heat = null;
    if (this.rig) {
      this.scene.remove(this.rig.root);
      this.rig.dispose();
    }
    this.rig = rig;
    this.scene.add(rig.root);
    this.hipsRest.copy(rig.bone('hips')!.position);
    rig.root.updateMatrixWorld(true);
    this.ankleRest = Math.max(0.02, rig.bone('leftFoot')?.getWorldPosition(this.tmpV).y ?? 0.05);
    rig.lookAt(this.camera);
    rig.setLook?.(this.look, this.parts);
    // сразу в текущую позу, без перехода
    this.computeTargets(this.pose);
    for (const b of BONES) this.base.set(b, this.to.get(b)!.clone());
    this.hipsFrom.copy(this.hipsTo);
    this.tPose = 1;
    this.apply();
    this.resize();
  }

  /* ---------------- внешность ---------------- */

  private look: YogiLook = DEFAULT_LOOK;
  private parts: Parts | null = null;
  private partsRequested = false;

  /** Внешность манекена и цвет коврика. Причёски/аксессуары подгружаются при первом вызове. */
  setLook(look: YogiLook) {
    this.look = look;
    this.rig?.setLook?.(look, this.parts);
    this.env.setMatColor(colorOf('mat', look.mat));
    // декор у коврика — в сцене, не в риге (миниатюры его не показывают)
    this.decor?.removeFromParent();
    this.decor = isDecor(look.decor) ? buildDecor(look.decor) : null;
    if (this.decor) this.scene.add(this.decor);
    if (!this.partsRequested) {
      this.partsRequested = true;
      loadParts()
        .then((p) => {
          if (this.disposed) return;
          this.parts = p;
          this.rig?.setLook?.(this.look, p);
        })
        .catch(() => {
          this.partsRequested = false; // останется процедурная причёска
        });
    }
  }

  /** Кадр редактора внешности: y — высота взгляда (доля роста), zoom — дистанция (1 — весь рост); null — обычный кадр позы */
  setFocus(focus: { y: number; zoom: number } | null) {
    this.focus = focus;
  }
  private focus: { y: number; zoom: number } | null = null;

  /* ---------------- позы ---------------- */

  get poseId() {
    return this.pose.id;
  }

  /** manual — выбрано пользователем: автосмена встаёт на паузу на 20 с */
  setPose(id: string, manual = false, instant = false) {
    if (manual) this.autoResumeAt = this.time + 20;
    if (id === this.pose.id && this.tPose >= 1) return;
    this.pose = poseById(id);
    for (const b of BONES) this.from.set(b, (this.base.get(b) ?? new Quaternion()).clone());
    this.hipsFrom.copy(this.rig?.bone('hips')?.position ?? this.hipsRest);
    this.computeTargets(this.pose);
    this.tPose = 0;
    if (instant) {
      for (const b of BONES) this.base.set(b, this.to.get(b)!.clone());
      this.hipsFrom.copy(this.hipsTo);
      this.tPose = 1;
      this.eyes = this.pose.eyesClosed ? 1 : 0;
      this.curl = this.pose.curl ?? 0.45;
      this.apply();
    }
    this.holdLeft = HOLD_S;
    this.events.onPose?.(id);
  }

  setAuto(on: boolean) {
    this.auto = on;
  }

  private computeTargets(p: Pose) {
    const mirrored = this.rig?.mirrored ?? false;
    for (const b of BONES) this.to.set(b, p.bones[b] ? stepsToQuat(p.bones[b]!, mirrored) : new Quaternion());
    const leg = this.rig?.legLength ?? 0.82;
    const dz = (p.hips?.z ?? 0) * leg * (mirrored ? -1 : 1);
    this.hipsTo.copy(this.hipsRest).add(new Vector3(0, (p.hips?.y ?? 0) * leg, dz));
  }

  private nextPose() {
    const i = POSES.findIndex((p) => p.id === this.pose.id);
    this.setPose(POSES[(i + 1) % POSES.length]!.id);
  }

  /* ---------------- кадр ---------------- */

  private breathQ = new Quaternion();
  private tmpE = new Euler();

  private apply() {
    const rig = this.rig;
    if (!rig) return;
    const e = ease(Math.min(1, this.tPose));
    for (const b of BONES) {
      const node = rig.bone(b);
      const base = this.base.get(b) ?? new Quaternion();
      if (this.tPose < 1) base.slerpQuaternions(this.from.get(b)!, this.to.get(b)!, e);
      this.base.set(b, base);
      if (node) node.quaternion.copy(base);
    }
    // дыхание: грудь чуть раскрывается, плечи поднимаются
    const breath = this.breathDriver ? this.breathDriver() * 2 - 1 : Math.sin((this.time / 5.2) * Math.PI * 2);
    const amp = this.breathDriver ? this.breathAmp : 1;
    const sign = rig.mirrored ? -1 : 1;
    const chest = rig.bone('upperChest') ?? rig.bone('chest');
    if (chest) chest.quaternion.multiply(this.breathQ.setFromEuler(this.tmpE.set(-0.025 * amp * breath * sign, 0, 0)));
    for (const [s, k] of [['leftShoulder', 1], ['rightShoulder', -1]] as const) {
      rig.bone(s)?.quaternion.multiply(this.breathQ.setFromEuler(this.tmpE.set(0, 0, 0.03 * amp * breath * k * sign)));
    }
    if (this.breathDriver) {
      // на вдохе спина чуть вытягивается, голова приподнимается
      rig.bone('spine')?.quaternion.multiply(this.breathQ.setFromEuler(this.tmpE.set(-0.012 * amp * breath * sign, 0, 0)));
      rig.bone('head')?.quaternion.multiply(this.breathQ.setFromEuler(this.tmpE.set(-0.02 * amp * breath * sign, 0, 0)));
    }
    const hips = rig.bone('hips');
    if (hips) {
      hips.position.lerpVectors(this.hipsFrom, this.hipsTo, e);
      this.keepAboveFloor(hips);
    }
  }

  /* ---------- взгляд: йог провожает глазами и головой пролетающую чайку ---------- */
  private glanceW = 0;
  private glanceYaw = 0;
  private glancePitch = 0;
  private glanceQ = new Quaternion();
  private glanceV = new Vector3();

  private glance(dt: number) {
    const rig = this.rig;
    const head = rig?.bone("head");
    if (!rig || !head) return;
    const target = this.focus || this.breathDriver || this.pose.eyesClosed ? null : this.env.attention();
    let want = 0;
    if (target) {
      head.getWorldPosition(this.tmpV);
      const d = this.glanceV.copy(target).sub(this.tmpV);
      d.applyQuaternion(rig.root.getWorldQuaternion(this.glanceQ).invert());
      const yaw = Math.atan2(d.x, d.z);
      const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      // голова стоит прямо (стоя или сидя), цель не за спиной
      const up = this.glanceV.set(0, 1, 0).applyQuaternion(head.getWorldQuaternion(this.glanceQ));
      if (up.y > 0.75 && Math.abs(yaw) < 2.0) {
        want = 1;
        this.glanceYaw = MathUtils.clamp(yaw, -1.2, 1.2);
        this.glancePitch = MathUtils.clamp(pitch, -0.2, 0.55);
      }
    }
    this.glanceW += (want - this.glanceW) * Math.min(1, dt * (want ? 2.5 : 1.5));
    const w = this.glanceW;
    if (w < 0.005) {
      rig.setGaze?.(0, 0);
      return;
    }
    // голова берёт большую часть поворота, остальное — глаза
    const hy = this.glanceYaw * 0.65 * w;
    const hp = this.glancePitch * 0.6 * w;
    const sign = rig.mirrored ? -1 : 1;
    head.quaternion.multiply(this.glanceQ.setFromEuler(this.tmpE.set(-hp * sign, hy * sign, 0)));
    rig.setGaze?.(
      MathUtils.clamp(((this.glanceYaw * w - hy) / 0.45) * sign, -1, 1),
      MathUtils.clamp((this.glancePitch * w - hp) / 0.3, -1, 1),
    );
  }

  /** Стопы и колени не проваливаются в пол (например, в середине перехода «стоя → сидя») */
  private keepAboveFloor(hips: Object3D) {
    const rig = this.rig!;
    rig.root.updateMatrixWorld(true);
    let lack = 0;
    const check = (b: BoneName, min: number) => {
      const n = rig.bone(b);
      if (n) lack = Math.max(lack, min - n.getWorldPosition(this.tmpV).y);
    };
    check('leftFoot', this.ankleRest * 0.8);
    check('rightFoot', this.ankleRest * 0.8);
    check('leftLowerLeg', this.ankleRest * 1.2);
    check('rightLowerLeg', this.ankleRest * 1.2);
    if (lack > 0) hips.position.y += lack;
  }

  private tick = () => {
    if (this.disposed) return;
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    this.time += dt;

    // позы
    if (this.tPose < 1) this.tPose = Math.min(1, this.tPose + dt / TRANSITION_S);
    else if (this.auto && this.time >= this.autoResumeAt) {
      this.holdLeft -= dt;
      if (this.holdLeft <= 0) this.nextPose();
    }
    this.apply();
    this.glance(dt);
    this.updateMuscles(dt);

    // моргание / закрытые глаза / улыбка
    const rig = this.rig;
    if (rig) {
      const wantClosed = this.pose.eyesClosed && this.tPose > 0.6;
      this.blinkIn -= dt;
      if (this.blinkIn <= 0 && this.blinkT < 0) {
        this.blinkT = 0;
        this.blinkIn = 2 + Math.random() * 3.5;
      }
      let blink = 0;
      if (this.blinkT >= 0) {
        this.blinkT += dt;
        blink = Math.sin(Math.min(1, this.blinkT / 0.16) * Math.PI);
        if (this.blinkT > 0.16) this.blinkT = -1;
      }
      this.eyes += ((wantClosed ? 1 : 0) - this.eyes) * Math.min(1, dt * 4);
      rig.setExpression('blink', Math.max(blink, this.eyes));
      rig.setExpression('relaxed', this.pose.eyesClosed ? 0.6 * this.eyes : 0);
      rig.setExpression('happy', this.pose.smile ? 0.35 : 0);
      this.curl += ((this.pose.curl ?? 0.45) - this.curl) * Math.min(1, dt * 3);
      rig.setExpression('curl', this.curl);
      rig.update(dt);
    }

    this.env.update(dt, this.now());

    // камера: покачивание + жесты; через 8 с без касаний — мягко к ближайшему «лицом к нам» и обычному масштабу
    if (this.pointers.size === 0) this.idle += dt;
    if (this.idle > 8) {
      const r = Math.min(1, dt * 0.6);
      const home = Math.round(this.userAz / (Math.PI * 2)) * Math.PI * 2;
      this.userAz += (home - this.userAz) * r;
      this.userZoom += (1 - this.userZoom) * r;
    }
    // ракурс позы: плавно поворачиваемся к нему (в медитации и редакторе — фокус, ракурс спереди)
    const wantView = this.focus ? 0 : (this.pose.view ?? 0);
    this.viewAz += (wantView - this.viewAz) * Math.min(1, dt * 1.4);
    this.azimuth = this.pinnedAz ?? Math.sin(this.time * 0.18) * 0.22 + this.userAz + this.viewAz;
    // кадр под позу: сидя — ниже и ближе
    const k = Math.min(1, dt * 1.6);
    this.targetY += (this.wantY() - this.targetY) * k;
    this.zoom += (this.wantZoom() - this.zoom) * k;
    this.placeCamera();

    // постобработка — только на мощных устройствах (уровень качества сцены выбирается по FPS)
    const wantPost = this.env.quality === "high" && !NO_POST;
    if (wantPost && !this.post) {
      try {
        this.post = createPost(this.renderer, this.scene, this.camera);
        this.resize();
      } catch {
        this.post = null;
      }
    } else if (!wantPost && this.post) {
      this.post.dispose();
      this.post = null;
      this.resize();
    }
    if (this.post) this.post.render(dt);
    else this.renderer.render(this.scene, this.camera);
    if (this.visible && !document.hidden) this.raf = requestAnimationFrame(this.tick);
  };

  private wantY() {
    return this.focus ? this.focus.y * this.rigHeight : this.pose.frame ? this.pose.frame.y * this.rigHeight : this.baseTargetY;
  }
  private wantZoom() {
    return this.focus?.zoom ?? this.pose.frame?.zoom ?? 1;
  }

  private start() {
    cancelAnimationFrame(this.raf);
    this.clock.getDelta();
    this.raf = requestAnimationFrame(this.tick);
  }

  /* ---------------- камера ---------------- */

  private viewAz = 0;
  private dist = 4.2;
  private targetY = 0.85;
  private baseTargetY = 0.85;
  private rigHeight = 1.7;
  private zoom = 1;

  /** Сверху и снизу кадр закрыт плашками (px): йог целиком помещается между ними */
  private safe = { top: 0, bottom: 0 };
  setSafeArea(top: number, bottom: number) {
    if (top === this.safe.top && bottom === this.safe.bottom) return;
    this.safe = { top, bottom };
    this.resize();
  }

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    // на мощных устройствах — чётче (до 2× плотности экрана)
    const ratio = Math.min(window.devicePixelRatio, this.post ? 2 : 1.75);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.post?.resize(w, h);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    const aspect = w / h;
    this.camera.aspect = aspect;
    const height = this.rig?.height ?? 1.7;
    const tanV = Math.tan(((this.camera.fov / 2) * Math.PI) / 180);
    const usable = Math.max(0.5, 1 - (this.safe.top + this.safe.bottom) / h);
    // руки вверх (дерево, руки вверх) — ~1.25 роста; сверху и снизу — плашки
    const needV = (height * 1.25) / 2 / tanV / usable;
    this.shift = (this.safe.bottom - this.safe.top) / h;
    const needH = 1.95 / 2 / (tanV * aspect); // ширина: воин с раскинутыми руками
    this.dist = Math.max(needV, needH) + 0.4;
    this.baseTargetY = height * 0.5;
    this.rigHeight = height;
    this.camera.updateProjectionMatrix();
    this.placeCamera();
  }

  /** Сдвиг кадра вверх (доля высоты), чтобы центр йога пришёлся на середину свободной зоны */
  private shift = 0;

  private placeCamera() {
    const el = 0.1;
    const d = this.dist * this.zoom * this.userZoom;
    // опустить точку взгляда: фигура поднимется в кадре над нижней плашкой
    const lift = this.focus ? 0 : this.shift * d * Math.tan(((this.camera.fov / 2) * Math.PI) / 180);
    this.camera.position.set(
      Math.sin(this.azimuth) * Math.cos(el) * this.dist * this.zoom * this.userZoom,
      this.targetY - lift + Math.sin(el) * d,
      Math.cos(this.azimuth) * Math.cos(el) * this.dist * this.zoom * this.userZoom,
    );
    this.camera.lookAt(0, this.targetY - lift, 0);
  }

  /** Один палец по горизонтали — вращение по кругу (360°), два пальца — приближение. Вертикальный свайп листает страницу. */
  private bindDrag() {
    const el = this.renderer.domElement;
    const ZOOM_MIN = 0.45;
    const ZOOM_MAX = 1.35;
    const spread = () => {
      const [a, b] = [...this.pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const regrip = () => {
      // смена числа пальцев — начинаем жест заново от текущего положения, без скачка
      const first = this.pointers.values().next().value;
      this.drag = this.pointers.size === 1 && first ? { x: first.x, az: this.userAz } : null;
      this.pinch = this.pointers.size >= 2 ? { dist: Math.max(1, spread()), zoom: this.userZoom } : null;
    };
    let tap: { x: number; y: number; t: number } | null = null;
    const down = (e: PointerEvent) => {
      tap = this.pointers.size === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.idle = 0;
      regrip();
    };
    const move = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;
      this.idle = 0;
      if (this.pinch) {
        this.userZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, (this.pinch.zoom * this.pinch.dist) / Math.max(1, spread())));
      } else if (this.drag) {
        const dx = (e.clientX - this.drag.x) / Math.max(1, this.container.clientWidth);
        this.userAz = this.drag.az - dx * Math.PI * 1.6;
      }
    };
    const up = (e: PointerEvent) => {
      if (!this.pointers.delete(e.pointerId)) return;
      // короткое касание без сдвига — тап по сцене
      if (tap && e.type === "pointerup" && performance.now() - tap.t < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) {
        const r = el.getBoundingClientRect();
        this.ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
        if (this.env.poke(this.ray)) this.events.onPoke?.();
      }
      tap = null;
      regrip();
    };
    // трекпад на компьютере: щипок приходит как wheel с ctrlKey
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      this.idle = 0;
      this.userZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.userZoom * Math.exp(e.deltaY * 0.01)));
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    this.cleanup.push(() => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    });
  }


  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io.disconnect();
    this.cleanup.forEach((f) => f());
    this.rig?.dispose();
    this.post?.dispose();
    this.env.dispose();
    this.scene.traverse((o) => {
      const m = o as Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as { dispose?: () => void; map?: { dispose(): void } } | undefined;
      mat?.map?.dispose();
      mat?.dispose?.();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
