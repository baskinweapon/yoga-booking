import { BackSide, Color, MathUtils, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';

const rad = Math.PI / 180;
const lat = 32.08 * rad;

// Упрощённые орбиты SunCalc. Дни от J2000, время UTC.
export function ephemeris(now: Date, sun: Vector3, moon: Vector3) {
  const d = now.getTime() / 86400000 - 10957.5;
  const sidereal = (280.16 + 360.9856235 * d + 34.78) * rad;
  const tilt = 23.4397 * rad;
  function project(out: Vector3, lon: number, b = 0) {
    const ra = Math.atan2(Math.sin(lon) * Math.cos(tilt) - Math.tan(b) * Math.sin(tilt), Math.cos(lon));
    const dec = Math.asin(Math.sin(b) * Math.cos(tilt) + Math.cos(b) * Math.sin(tilt) * Math.sin(lon));
    const h = sidereal - ra;
    const meridian = Math.cos(dec) * Math.cos(h);
    out.set(
      Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * meridian,
      Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * meridian,
      -Math.cos(dec) * Math.sin(h),
    );
  }
  const m = (357.5291 + 0.98560028 * d) * rad;
  const c = 1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m);
  project(sun, m + (c + 282.9372) * rad);
  project(
    moon,
    rad * (218.316 + 13.176396 * d + 6.289 * Math.sin(rad * (134.963 + 13.064993 * d))),
    rad * 5.128 * Math.sin(rad * (93.272 + 13.22935 * d)),
  );
  return Math.asin(sun.y) / rad;
}

// Высота, зенит, горизонт, глубина, мелководье, цвет рассеянного света.
const stops = [
  [-13, '#101633', '#515787', '#25335d', '#45718b', '#a5bafa'],
  [-7, '#293976', '#e59a96', '#475685', '#7495ac', '#a4acd8'],
  [-1, '#88599a', '#ff8754', '#713e67', '#d18476', '#ffd2c3'],
  [5, '#9789bb', '#ffcb91', '#756d89', '#e2b08d', '#ffe1c5'],
  [17, '#70abd6', '#ffe6c7', '#337f99', '#7dc9bf', '#fff1de'],
  [40, '#3899db', '#bddee9', '#217799', '#71d6c9', '#fff9ee'],
] as const;

export function atmosphere() {
  const u = {
    sun: { value: new Vector3() },
    moon: { value: new Vector3() },
    zenith: { value: new Color() },
    horizon: { value: new Color() },
    deep: { value: new Color() },
    shore: { value: new Color() },
    night: { value: 0 },
    clock: { value: 0 },
    motion: { value: 1 },
  };
  const ambient = new Color();
  const tmp = new Color();
  const colors = [u.zenith.value, u.horizon.value, u.deep.value, u.shore.value, ambient];
  function update(now: Date) {
    const alt = ephemeris(now, u.sun.value, u.moon.value);
    const i = Math.max(
      1,
      stops.reduce((count, stop) => count + Number(alt >= stop[0]), 0),
    );
    const a = stops[i - 1]!,
      b = stops[Math.min(i, stops.length - 1)]!;
    const t = a === b ? 0 : MathUtils.smoothstep(alt, a[0], b[0]);
    colors.forEach((color, j) => color.set(a[j + 1]!).lerp(tmp.set(b[j + 1]!), t));
    u.night.value = 1 - MathUtils.smoothstep(alt, -13, -2);
    return alt;
  }

  const sky = new Mesh(
    new SphereGeometry(42, 32, 16),
    new ShaderMaterial({
      uniforms: u,
      side: BackSide,
      depthWrite: false,
      vertexShader: `
      varying vec3 ray;
      void main(){
        ray = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
      }`,
      fragmentShader: `
      varying vec3 ray;
      uniform vec3 sun, moon, zenith, horizon;
      uniform float night;
      float hash(vec2 p){
        vec3 a = fract(p.xyx * .1031);
        a += dot(a, a.yzx + 33.33);
        return fract((a.x+a.y)*a.z);
      }
      void main(){
        vec3 d = normalize(ray);
        float y = max(0., d.y);
        vec3 col = mix(horizon, zenith, 1.-exp(-y*13.));
        vec2 p = vec2(atan(d.x,-d.z), y)*85.;
        float seed = hash(floor(p));
        float star = length(fract(p)-.2-.6*vec2(seed,hash(floor(p)+7.)));
        col += night * smoothstep(.0,.065,y) * step(.86,seed) * (1.-smoothstep(.01,.115,star));
        float l = distance(d,moon);
        col += night * vec3(.65,.82,1.) * (.3*exp(-l*36.)+3.*(1.-smoothstep(.012,.013,l)));
        // Рефракция у горизонта, слегка увеличенный диск.
        float r = distance(d, normalize(sun+vec3(0.,.009,0.)));
        vec3 warm = mix(vec3(1.,.36,.11),vec3(1.,.87,.65),smoothstep(.0,.24,sun.y));
        col += smoothstep(-.14,.02,sun.y) * warm * (.67*exp(-r*5.)+2.7*exp(-r*29.));
        col += vec3(9.,5.,1.6)*(1.-smoothstep(.014,.015,r))*smoothstep(-.008,-.005,d.y);
        gl_FragColor = vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  );
  sky.renderOrder = -10;
  return { u, sky, update, ambient };
}

export type Uniforms = ReturnType<typeof atmosphere>['u'];
