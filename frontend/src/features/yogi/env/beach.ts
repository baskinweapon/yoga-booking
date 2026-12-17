import { CanvasTexture, MathUtils, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial } from 'three';
import type { Uniforms } from './sky';

export function height(x: number, z: number) {
  const dunes =
    MathUtils.smoothstep(Math.hypot(x, z), 1.4, 12) *
    (0.44 + 0.22 * Math.sin(x * 0.72 + z * 0.5) + 0.18 * Math.sin(z * 1.34 - x * 0.36));
  return dunes * MathUtils.smoothstep(z, -5, -1) + 0.105 * Math.min(0, z + 3.2);
}

// Запекаем мягкое затемнение песка один раз, в квадрате 16 × 16 м.
export function contacts() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(256, 256);
  ctx.scale(32, 32);
  ctx.fillStyle = 'white';
  ctx.fillRect(-8, -8, 16, 16);
  function shade(x: number, z: number, r: number) {
    const gradient = ctx.createRadialGradient(x, z, r * 0.45, x, z, r * 1.55);
    gradient.addColorStop(0, 'rgba(0,0,0,.8)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r * 1.6, z - r * 1.6, 3.2 * r, 3.2 * r);
  }
  shade(-1.36, -3.38, 0.71);
  ctx.fillStyle = 'rgba(0,0,0,.09)';
  for (let i = 0; i < 9; i++) {
    const w = 0.92 + i * 0.006,
      h = 0.35 + i * 0.006;
    ctx.fillRect(-w, -h, w * 2, h * 2);
  }
  const map = new CanvasTexture(canvas);
  map.repeat.set(76 / 16, 24 / 16);
  map.offset.set(0.5 - 38 / 16, 0.5 - 12 / 16);
  return { map, shade };
}

export function beach(u: Uniforms, aoMap: CanvasTexture, high = false) {
  const land = new PlaneGeometry(76, 24, high ? 272 : 96, high ? 120 : 44).rotateX(-Math.PI / 2);
  const p = land.attributes.position!;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  land.computeVertexNormals();
  const sand = new Mesh(land, new MeshStandardMaterial({ color: '#efcfaa', roughness: 1, aoMap }));
  sand.receiveShadow = true;
  sand.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 beachPos;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n beachPos = position;');
    shader.fragmentShader =
      'varying vec3 beachPos;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        vec2 p = beachPos.xz;
        float ripple = sin(p.y*37.+p.x*11.+2.*sin(p.x*4.+p.y*2.)+sin(p.y*7.));
        float wet = 1.-smoothstep(-.14,-.045,beachPos.y+.007*sin(p.x*3.));
        diffuseColor.rgb *= (1.-.51*wet) * (1.+.036*ripple+.04*sin(4.*p.x+sin(p.y*5.)));
      `,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor -= .68*wet;');
  };

  // У берега сетка плотнее. Дальнюю часть сжимаем только в буфере глубины.
  const sea = new PlaneGeometry(2, 1, high ? 320 : 86, high ? 224 : 68).rotateX(-Math.PI / 2);
  const v = sea.attributes.position!;
  for (let i = 0; i < v.count; i++) {
    const x = v.getX(i),
      s = 0.5 - v.getZ(i);
    const depth = 3.7 + 10 * s + 370 * s ** 8;
    v.setXYZ(i, x * (9 + depth + 70 * x ** 4), -0.16, -depth);
  }
  const water = new Mesh(
    sea,
    new ShaderMaterial({
      uniforms: u,
      vertexShader: `
      uniform float clock, motion;
      varying vec3 world;
      void main(){
        world = position;
        float wave = sin(position.z*4.2-clock*1.55+sin(position.x*1.7)) +
                     .45*sin(position.z*7.+position.x*2.4-clock*2.);
        world.y += .024*motion*wave;
        gl_Position = projectionMatrix * viewMatrix * vec4(world,1.);
        gl_Position.z = min(gl_Position.z, .99999*gl_Position.w);
      }`,
      fragmentShader: `
      varying vec3 world;
      uniform vec3 horizon, deep, shore, sun, moon;
      uniform float clock, night, motion;
      float glint(vec3 light, vec2 bearing, float crest){
        float side = length(bearing-light.xz/max(.01,length(light.xz)))+.048*crest;
        return exp(-abs(side)*18.)*smoothstep(-.12,.01,light.y)*(1.-smoothstep(.16,.82,light.y));
      }
      void main(){
        vec3 ray = normalize(world-cameraPosition);
        vec2 p = world.xz;
        float t = clock*1.3;
        float crest = sin(11.*p.y-t+1.6*sin(2.5*p.x+.6*t+p.y))*.5+
                      sin(23.*p.y+4.*p.x-1.4*t+sin(5.*p.x-t))*.32+
                      sin(41.*p.y-8.*p.x+t)*.18;
        float distant = .27*sin(2270.*ray.y+3.*sin(94.*ray.x+t+60.*ray.y)-t)
                      + .18*sin(3310.*ray.y+1.6*sin(213.*ray.x-t)+t);
        distant *= 1.-smoothstep(.0005,.0016,fwidth(ray.y));
        crest = motion*mix(crest,distant,smoothstep(.02,.26,fwidth(p.y)));
        vec3 col = mix(shore,deep,smoothstep(4.,13.,-p.y+crest));
        col *= 1.+.32*crest;
        col = mix(col,horizon,.52*exp(-abs(ray.y)*30.));
        vec2 bearing = normalize(ray.xz);
        vec3 shine = mix(vec3(1.,.52,.21)*glint(sun,bearing,crest),
                         vec3(.54,.67,1.)*glint(moon,bearing,crest),night);
        col += shine * (.31+3.5*smoothstep(.27,.72,crest)+1.9*exp(-abs(ray.y)*70.));
        float edge = world.y-.105*(p.y+3.2);
        float foam = (1.-smoothstep(.003,.044,edge+.012*crest))+
          .46*(1.-smoothstep(.0,.009,abs(edge-.071+.012*crest)));
        col = mix(col,mix(vec3(1.,.95,.86),vec3(.18,.27,.41),night),.82*foam);
        gl_FragColor = vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  );
  return [sand, water] as const;
}
