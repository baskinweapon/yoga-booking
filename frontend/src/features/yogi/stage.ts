/**
 * 3D-сцена йога (three.js, без React): свет заката, коврик, пылинки, мягкая тень,
 * плавные переходы между асанами, дыхание, моргание, лёгкое покачивание камеры
 * и поворот свайпом. Пауза, когда сцену не видно.
 */
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Clock,
  DirectionalLight,
  Euler,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { poseById, POSES, type Pose, type Steps } from './poses';
import { BONES, type BoneName, type Rig } from './rig';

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
}

export class YogiStage {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(30, 1, 0.1, 50);
  private clock = new Clock();
  private raf = 0;
  private visible = true;
  private disposed = false;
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

  // камера
  private azimuth = 0;
  private drag: { x: number; az: number } | null = null;
  private userAz = 0;
  private time = 0;

  private particles: Points;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private cleanup: (() => void)[] = [];

  constructor(
    private container: HTMLElement,
    private events: StageEvents = {},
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

    this.buildWorld();
    this.particles = this.buildParticles();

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

  /* ---------------- мир ---------------- */

  private buildWorld() {
    const hemi = new HemisphereLight('#fff1e2', '#cdb9a5', 1.35);
    this.scene.add(hemi);

    const sun = new DirectionalLight('#ffd3ad', 2.4);
    sun.position.set(2.2, 4.2, 2.8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -1.6;
    sun.shadow.camera.right = 1.6;
    sun.shadow.camera.top = 2.2;
    sun.shadow.camera.bottom = -0.6;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 10;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 5;
    this.scene.add(sun);

    const rim = new DirectionalLight('#b9c9ff', 0.9);
    rim.position.set(-3, 2.5, -3);
    this.scene.add(rim);

    // ловец тени
    const ground = new Mesh(new PlaneGeometry(10, 10), new ShadowMaterial({ opacity: 0.17 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // коврик
    const mat = new Mesh(
      new RoundedBoxGeometry(1.85, 0.014, 0.7, 3, 0.006),
      new MeshStandardMaterial({ color: '#9db39b', roughness: 0.92 }),
    );
    mat.position.y = 0.007;
    mat.receiveShadow = true;
    this.scene.add(mat);
  }

  private buildParticles(): Points {
    const n = 70;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 3.2;
      pos[i * 3 + 1] = Math.random() * 2.4;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 2;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    // круглая мягкая точка
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d')!;
    const grd = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 32, 32);
    const p = new Points(
      g,
      new PointsMaterial({
        size: 0.035,
        map: new CanvasTexture(c),
        color: '#ffe8c2',
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    this.scene.add(p);
    return p;
  }

  /* ---------------- аватар ---------------- */

  setRig(rig: Rig) {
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
    // сразу в текущую позу, без перехода
    this.computeTargets(this.pose);
    for (const b of BONES) this.base.set(b, this.to.get(b)!.clone());
    this.hipsFrom.copy(this.hipsTo);
    this.tPose = 1;
    this.apply();
    this.resize();
  }

  /* ---------------- позы ---------------- */

  get poseId() {
    return this.pose.id;
  }

  /** manual — выбрано пользователем: автосмена встаёт на паузу на 20 с */
  setPose(id: string, manual = false) {
    if (manual) this.autoResumeAt = this.time + 20;
    if (id === this.pose.id && this.tPose >= 1) return;
    this.pose = poseById(id);
    for (const b of BONES) this.from.set(b, (this.base.get(b) ?? new Quaternion()).clone());
    this.hipsFrom.copy(this.rig?.bone('hips')?.position ?? this.hipsRest);
    this.computeTargets(this.pose);
    this.tPose = 0;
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
    const breath = Math.sin((this.time / 5.2) * Math.PI * 2);
    const sign = rig.mirrored ? -1 : 1;
    const chest = rig.bone('upperChest') ?? rig.bone('chest');
    if (chest) chest.quaternion.multiply(this.breathQ.setFromEuler(this.tmpE.set(-0.025 * breath * sign, 0, 0)));
    for (const [s, k] of [['leftShoulder', 1], ['rightShoulder', -1]] as const) {
      rig.bone(s)?.quaternion.multiply(this.breathQ.setFromEuler(this.tmpE.set(0, 0, 0.03 * breath * k * sign)));
    }
    const hips = rig.bone('hips');
    if (hips) {
      hips.position.lerpVectors(this.hipsFrom, this.hipsTo, e);
      this.keepAboveFloor(hips);
    }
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
      rig.update(dt);
    }

    // пылинки поднимаются
    const pos = this.particles.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) + dt * 0.06;
      if (y > 2.4) y = 0;
      pos.setY(i, y);
      pos.setX(i, pos.getX(i) + Math.sin(this.time * 0.6 + i) * dt * 0.02);
    }
    pos.needsUpdate = true;

    // камера: покачивание + свайп, возврат к центру
    if (!this.drag) this.userAz *= 1 - Math.min(1, dt * 0.35);
    this.azimuth = Math.sin(this.time * 0.18) * 0.22 + this.userAz;
    // кадр под позу: сидя — ниже и ближе
    const k = Math.min(1, dt * 1.6);
    const wantY = this.pose.frame ? this.pose.frame.y * this.rigHeight : this.baseTargetY;
    this.targetY += (wantY - this.targetY) * k;
    this.zoom += ((this.pose.frame?.zoom ?? 1) - this.zoom) * k;
    this.placeCamera();

    this.renderer.render(this.scene, this.camera);
    if (this.visible && !document.hidden) this.raf = requestAnimationFrame(this.tick);
  };

  private start() {
    cancelAnimationFrame(this.raf);
    this.clock.getDelta();
    this.raf = requestAnimationFrame(this.tick);
  }

  /* ---------------- камера ---------------- */

  private dist = 4.2;
  private targetY = 0.85;
  private baseTargetY = 0.85;
  private rigHeight = 1.7;
  private zoom = 1;

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    const aspect = w / h;
    this.camera.aspect = aspect;
    const height = this.rig?.height ?? 1.7;
    const tanV = Math.tan(((this.camera.fov / 2) * Math.PI) / 180);
    const needV = (height * 1.22) / 2 / tanV;
    const needH = 1.95 / 2 / (tanV * aspect); // ширина: воин с раскинутыми руками
    this.dist = Math.max(needV, needH) + 0.4;
    this.baseTargetY = height * 0.5;
    this.rigHeight = height;
    this.camera.updateProjectionMatrix();
    this.placeCamera();
  }

  private placeCamera() {
    const el = 0.1;
    this.camera.position.set(
      Math.sin(this.azimuth) * Math.cos(el) * this.dist * this.zoom,
      this.targetY + Math.sin(el) * this.dist * this.zoom,
      Math.cos(this.azimuth) * Math.cos(el) * this.dist * this.zoom,
    );
    this.camera.lookAt(0, this.targetY, 0);
  }

  private bindDrag() {
    const el = this.renderer.domElement;
    const down = (e: PointerEvent) => {
      this.drag = { x: e.clientX, az: this.userAz };
    };
    const move = (e: PointerEvent) => {
      if (!this.drag) return;
      const dx = (e.clientX - this.drag.x) / Math.max(1, this.container.clientWidth);
      this.userAz = Math.max(-1.4, Math.min(1.4, this.drag.az - dx * 3));
    };
    const up = () => (this.drag = null);
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.cleanup.push(() => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io.disconnect();
    this.cleanup.forEach((f) => f());
    this.rig?.dispose();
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
