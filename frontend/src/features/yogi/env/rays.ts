// Общие функции для прямых лучей камеры и отражённых лучей воды.
export const skyRays = `
uniform sampler2D grain;
uniform vec3 sun,moon,zenith,horizon;
uniform float clock,night,motion;
float noiseAt(vec2 p){return textureLod(grain,(p+.5)/256.,0.).x;}
float fractal(vec2 p){
  return .54*noiseAt(p)+.27*noiseAt(p*2.13+14.)+.13*noiseAt(p*4.52)+.06*noiseAt(p*9.2);
}
vec3 sunlight(){
  return mix(vec3(1.,.35,.095),vec3(1.,.89,.68),smoothstep(-.02,.2,sun.y));
}
// Интегрируем рассеяние от нижней границы облаков к верхней.
vec3 atmosphereRay(vec3 d, bool mirror){
  float y=max(d.y,0.);
  float day=smoothstep(-.12,.06,sun.y);
  vec3 warm=sunlight();
  vec3 solar=normalize(sun+vec3(0.,.009,0.));
  float r=length(d-solar);
  float l=length(d-moon);
  vec3 color=mix(horizon,zenith*.79,1.-exp(-16.*y));
  color+=day*warm*(.96*exp(-5.*r)+3.2*exp(-36.*r));
  color+=night*vec3(.56,.69,1.)*.45*exp(-24.*l);
  if(!mirror){
    vec2 stars=vec2(atan(d.x,-d.z),y)*119.;
    vec3 s=textureLod(grain,(floor(stars)+.5)/256.,0.).rgb;
    float dist=length(fract(stars)-.2-.6*s.yz);
    color+=night*smoothstep(.0,.06,y)*step(.88,s.x)*(1.-smoothstep(.018,.15,dist));
    color+=vec3(10.,6.,2.)*(1.-smoothstep(.013,.0145,r));
    color+=night*vec3(1.9,2.3,3.)*(1.-smoothstep(.011,.0125,l));
  }
  vec3 light=mix(warm*day+vec3(.48,.29,.31)*(1.-day),vec3(.12,.17,.36),night);
  vec3 scattered=vec3(0.);
  float trans=1.;
  vec2 drift=vec2(clock*.048,clock*.013);
  for(int i=0;i<8;i++){
    if(mirror && i>=3) break;
    float h=(float(i)+.5)*(mirror ? .3333 : .125);
    vec2 p=d.xz*(1.4+.38*h)/(.045+y)+drift;
    float density=fractal(p+vec2(0.,h*.43))-.50-.33*abs(h-.5);
    float tau=clamp(density*(mirror ? 2.9 : 1.25),0.,.88)*smoothstep(.002,.05,y);
    float rim=exp(-max(0.,density)*10.);
    if(!mirror && tau>.001){
      // Оптическая толщина облака вдоль луча к солнцу.
      vec2 stepSun=sun.xz*.21;
      float blocking=max(0.,fractal(p+stepSun)-.51)+max(0.,fractal(p+stepSun*2.)-.56);
      rim*=exp(-4.*blocking);
    }
    vec3 lit=light*(.22+.72*h+rim*(.55+2.2*exp(-r*7.)));
    scattered+=trans*tau*lit;
    trans*=1.-tau;
  }
  color=color*trans+scattered;
  if(!mirror){
    vec2 delta=d.xy-solar.xy;
    color+=warm*day*exp(-abs(delta.y)*420.-abs(delta.x)*12.-r*3.)*.58;
  }
  return color;
}
`;

export const highSky =
  skyRays +
  `
varying vec3 ray;
void main(){
  gl_FragColor=vec4(atmosphereRay(normalize(ray),false),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Суперпозиция волн с разными направлениями, длинами и скоростями.
export const waves = `
uniform float clock,motion;
varying vec3 world;
varying vec2 slope;
void swell(inout vec3 displacement,vec2 dir,float k,float a,float phase){
  float angle=k*dot(position.xz,dir)-sqrt(9.81*k)*clock*.56+phase;
  float c=cos(angle),s=sin(angle);
  displacement.xz+=.48*a*dir*c;
  displacement.y+=a*s;
  slope+=dir*(a*k*c);
}
void main(){
  vec3 move=vec3(0.);
  slope=vec2(0.);
  swell(move,vec2(.24,.971),2.18,.043,1.3);
  swell(move,vec2(-.15,.989),3.65,.023,.6);
  swell(move,vec2(.46,.888),5.32,.014,3.1);
  swell(move,vec2(-.63,.777),7.47,.009,2.1);
  swell(move,vec2(.11,.994),12.3,.005,.5);
  float weight=motion*mix(.57,1.,smoothstep(4.,9.,-position.z))*(1.-smoothstep(14.,48.,-position.z));
  slope*=weight;
  world=position+move*weight;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  gl_Position.z=min(gl_Position.z,.99999*gl_Position.w);
}`;

export const ocean =
  skyRays +
  `
uniform vec3 deep,shore;
uniform vec4 boulders[4];
varying vec3 world;
varying vec2 slope;

// Эллипсоиды приближают основные базальтовые валуны. Луч в локальном масштабе камня.
float intersectRock(vec3 origin,vec3 dir){
  float hit=1e4;
  for(int i=0;i<4;i++){
    vec3 inv=vec3(1.12,1.54,1.12)/boulders[i].w;
    vec3 oc=(origin-boulders[i].xyz)*inv;
    vec3 v=dir*inv;
    float a=dot(v,v), b=dot(oc,v);
    float disc=b*b-a*(dot(oc,oc)-1.);
    if(disc>0. && b<0.) hit=min(hit,(-b-sqrt(disc))/a);
  }
  return hit;
}

float sparkle(vec3 reflected,vec3 light,float width){
  vec3 delta=reflected-light;
  float error=dot(delta,delta);
  return exp(-error/(width*width))*(.1/width)*smoothstep(-.08,.015,light.y);
}

void main(){
  vec3 ray=normalize(world-cameraPosition);
  vec2 p=world.xz;
  float t=clock;
  float footprint=max(length(dFdx(p)),length(dFdy(p)));
  float nearField=1.-smoothstep(.035,.31,footprint);
  vec2 textureSlope=texture2D(grain,p*vec2(.021,.068)+vec2(.004,-.024)*t).rg-.5;
  textureSlope+=.55*(texture2D(grain,p*vec2(.061,.147)-vec2(.012,.05)*t).gb-.5);
  vec2 distant=vec2(ray.x*1.7,ray.y*12.)+vec2(.004,-.018)*t;
  vec2 ripples=texture2D(grain,distant).rg-.5;
  vec2 gradient=slope*nearField+motion*mix(.082*ripples,.17*textureSlope,nearField);
  vec3 n=normalize(vec3(-gradient.x,1.,-gradient.y));
  vec3 reflected=reflect(ray,n);
  // Луч, направленный в следующий гребень, видит рассеянный свет воды.
  float openSky=smoothstep(-.065,.035,reflected.y);
  vec3 reflection=mix(deep*.64,atmosphereRay(reflected,true),openSky);
  if(p.y>-7.){
    float hit=intersectRock(world,reflected);
    reflection=mix(reflection,deep*.21,.92*(1.-smoothstep(.1,2.,hit)));
  }
  // Закон Снеллиуса и пересечение луча с наклонным песчаным дном.
  vec3 through=refract(ray,n,1./1.333);
  float depth=max(0.,world.y-.105*(p.y+3.2));
  float travel=depth/max(.01,.105*through.z-through.y);
  vec3 bottom=world+through*travel;
  vec3 absorption=exp(-vec3(4.9,2.4,1.7)*travel);
  float focus=fractal(bottom.xz*5.+textureSlope*.8+t*.18);
  float caustic=pow(max(0.,1.-abs(focus-.51)*10.),3.);
  vec3 seabed=mix(vec3(.61,.44,.26),vec3(.032,.062,.092),night)*(.84+.45*caustic);
  vec3 scatter=mix(shore*vec3(.48,.91,.86),deep*.67,smoothstep(.04,.94,travel));
  vec3 water=mix(scatter,seabed,absorption);
  if(travel<.55 && sun.y>.02){
    float shadow=intersectRock(bottom,sun);
    water*=.55+.45*smoothstep(.01,1.6,shadow);
  }
  float fresnel=.021+.979*pow(1.-clamp(-dot(n,ray),0.,1.),5.);
  vec3 color=mix(water,reflection,.60*fresnel);
  float width=mix(.031,.022,nearField);
  vec3 shine=mix(sunlight()*sparkle(reflected,sun,width),vec3(.35,.52,.9)*sparkle(reflected,moon,width),night);
  color+=shine*(.34+2.85*fresnel);
  color=mix(color,horizon,.62*exp(-abs(ray.y)*123.));
  float bubbles=fractal(p*13.+textureSlope*1.25-t*.34);
  float runup=1.-smoothstep(.005,.065,depth+.045*(bubbles-.5));
  float breaker=(1.-smoothstep(0.,.042,abs(depth-.135+.042*sin(p.x*3.+t)+.04*(bubbles-.5))));
  float foam=clamp((runup+breaker*.87)*smoothstep(.24,.62,bubbles),0.,1.);
  color=mix(color,mix(vec3(1.14,1.1,.98),vec3(.16,.24,.41),night),foam);
  gl_FragColor=vec4(color,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
