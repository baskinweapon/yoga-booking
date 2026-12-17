/**
 * Окружение сцены йога: небо, солнце, свет, тени, пол, коврик, атмосферные частицы.
 *
 * ГРАНИЦА МОДУЛЯ (см. ENVIRONMENT_BRIEF.md): stage.ts вызывает только createEnvironment,
 * update и dispose. Персонаж стоит в начале координат на полу y = 0 и смотрит на +Z,
 * камера — со стороны +Z. Свет и тени для персонажа тоже создаются здесь.
 *
 * Сейчас — базовая версия (закатный свет, коврик, пылинки). Пляж, солнце по времени суток,
 * дерево и камни — задача из ENVIRONMENT_BRIEF.md.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  ShadowMaterial,
  type Material,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface EnvironmentOptions {
  renderer: WebGLRenderer;
  /** Часовой пояс студии (IANA), например 'Asia/Jerusalem' — для солнца по времени суток */
  timeZone: string;
}

export interface Environment {
  /** Каждый кадр. dt — секунды (≤ 0.05), now — текущее время (в отладке может быть подменено) */
  update(dt: number, now: Date): void;
  /** Освободить всё, что создано: геометрии, материалы, текстуры, объекты в сцене */
  dispose(): void;
}

export function createEnvironment(scene: Scene, _opts: EnvironmentOptions): Environment {
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => (owned.push(x), x);

  const hemi = new HemisphereLight('#fff1e2', '#cdb9a5', 1.35);
  scene.add(hemi);

  const sun = new DirectionalLight('#ffd3ad', 2.4);
  sun.position.set(2.2, 4.2, 2.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 2.2, bottom: -0.6, near: 1, far: 10 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 5;
  scene.add(sun);

  const rim = new DirectionalLight('#b9c9ff', 0.9);
  rim.position.set(-3, 2.5, -3);
  scene.add(rim);

  // ловец тени (фон пока рисует CSS .yogi-sky за прозрачным canvas)
  const ground = new Mesh(own(new PlaneGeometry(10, 10)), own(new ShadowMaterial({ opacity: 0.17 })));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // коврик 1.85 × 0.7 м
  const mat = new Mesh(own(new RoundedBoxGeometry(1.85, 0.014, 0.7, 3, 0.006)), own(new MeshStandardMaterial({ color: '#9db39b', roughness: 0.92 })));
  mat.position.y = 0.007;
  mat.receiveShadow = true;
  scene.add(mat);

  // пылинки
  const n = 70;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 3.2;
    pos[i * 3 + 1] = Math.random() * 2.4;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 2;
  }
  const g = own(new BufferGeometry());
  g.setAttribute('position', new BufferAttribute(pos, 3));
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const grd = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 32, 32);
  const dust = new Points(
    g,
    own(
      new PointsMaterial({
        size: 0.035,
        map: own(new CanvasTexture(c)),
        color: '#ffe8c2',
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: AdditiveBlending,
      }) as Material,
    ),
  );
  scene.add(dust);

  let t = 0;
  return {
    update(dt) {
      t += dt;
      const p = g.getAttribute('position') as BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) + dt * 0.06;
        if (y > 2.4) y = 0;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(t * 0.6 + i) * dt * 0.02);
      }
      p.needsUpdate = true;
    },
    dispose() {
      scene.remove(hemi, sun, rim, ground, mat, dust);
      owned.forEach((o) => o.dispose());
    },
  };
}
