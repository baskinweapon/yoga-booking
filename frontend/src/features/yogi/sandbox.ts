/**
 * Песочница сцены йога: /yogi-sandbox.html в `vite` dev-сервере.
 * Без бэкенда и входа — только сцена, манекен (или свой VRM), время суток, позы, камера, FPS.
 * В production-сборку не попадает (vite build собирает только index.html).
 */
import { createMannequin } from './mannequin';
import { POSES } from './poses';
import { YogiStage } from './stage';
import { loadVrmRig } from './vrmRig';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = new URLSearchParams(location.search);

const stage = new YogiStage($('stage'), { onPose: (id) => markPose(id) }, { timeZone: 'Asia/Jerusalem' });
stage.setRig(createMannequin());
(window as unknown as { __yogi: YogiStage }).__yogi = stage;

// время суток
const real = $<HTMLInputElement>('real');
const hour = $<HTMLInputElement>('hour');
const hourLabel = $('hourLabel');
const fmt = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
function applyHour() {
  const h = Number(hour.value);
  stage.setHour(real.checked ? null : h);
  hourLabel.textContent = real.checked ? 'сейчас' : fmt(h);
}
real.onchange = applyHour;
hour.oninput = () => {
  real.checked = false;
  applyHour();
};
for (const [label, h] of [['ночь', 2], ['рассвет', 6.4], ['утро', 9], ['полдень', 12.5], ['вечер', 16], ['закат', 16.7], ['сумерки', 17.2], ['вечер ночь', 21]] as const) {
  const b = document.createElement('button');
  b.textContent = `${label} ${fmt(h)}`;
  b.onclick = () => {
    hour.value = String(h);
    real.checked = false;
    applyHour();
  };
  $('presets').append(b);
}
if (q.has('hour')) {
  hour.value = q.get('hour')!;
  real.checked = false;
}
applyHour();

// позы
const poseBtns = new Map<string, HTMLButtonElement>();
function markPose(id: string) {
  poseBtns.forEach((b, k) => b.classList.toggle('on', k === id));
}
for (const p of POSES) {
  const b = document.createElement('button');
  b.textContent = p.sanskrit;
  b.onclick = () => stage.setPose(p.id, true);
  poseBtns.set(p.id, b);
  $('poses').append(b);
}
const auto = document.createElement('button');
auto.textContent = 'авто ⟳';
auto.classList.add('on');
auto.onclick = () => {
  const on = !auto.classList.contains('on');
  auto.classList.toggle('on', on);
  stage.setAuto(on);
};
$('poses').append(auto);
if (q.has('pose')) {
  stage.setAuto(false);
  auto.classList.remove('on');
  stage.setPose(q.get('pose')!, true);
}
markPose(stage.poseId);

// камера: фиксированные ракурсы (как свайп в приложении)
for (const az of [-1.4, -0.8, 0, 0.8, 1.4]) {
  const b = document.createElement('button');
  b.textContent = `${az > 0 ? '+' : ''}${az}`;
  b.onclick = () => stage.debugAzimuth(az);
  $('cams').append(b);
}
if (q.has('az')) stage.debugAzimuth(Number(q.get('az')));

$('size').onclick = () => $('frame').classList.toggle('full');
$('cssSky').onclick = () => $('frame').classList.toggle('sky');

$<HTMLInputElement>('vrm').onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  try {
    stage.setRig(await loadVrmRig(url));
  } finally {
    URL.revokeObjectURL(url);
  }
};

// FPS
let frames = 0;
let last = performance.now();
const tick = () => {
  frames++;
  const now = performance.now();
  if (now - last >= 1000) {
    $('fps').textContent = `${Math.round((frames * 1000) / (now - last))} fps`;
    frames = 0;
    last = now;
  }
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
