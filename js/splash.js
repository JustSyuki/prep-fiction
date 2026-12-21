// Intro : un œuf au plat dessiné en shader. Le blanc s'étale (élastique), le jaune tombe, s'écrase et rebondit,
// éclairé comme une sphère 3D ; puis le nom s'écrit lettre par lettre et tout s'ouvre sur l'appli.
import { shader } from './theme.js';

const FRAG = `precision highp float;
uniform vec2 r;uniform float t;uniform vec3 bg,acc;uniform float dark;
float c01(float x){return clamp(x,0.,1.);}
float eo(float x){x=c01(x);return 1.-pow(1.-x,3.);}
float elastic(float x){x=c01(x);return x<=0.?0.:pow(2.,-9.*x)*sin((x*9.-.75)*2.0944)+1.;}
float bounce(float x){x=c01(x);float n=7.5625,d=2.75;
  if(x<1./d)return n*x*x;
  if(x<2./d){x-=1.5/d;return n*x*x+.75;}
  if(x<2.5/d){x-=2.25/d;return n*x*x+.9375;}
  x-=2.625/d;return n*x*x+.984375;}
float white(vec2 p,float rad,float wob){
  float a=atan(p.y,p.x);
  return length(p)-rad*(1.+wob*(.075*sin(3.*a+1.3)+.05*sin(5.*a-2.1)+.025*sin(8.*a+t*2.5)));}
void main(){
  float m=min(r.x,r.y);
  vec2 p=(gl_FragCoord.xy-.5*r)/m;
  p.y-=.07;
  vec3 col=bg;
  vec3 L=normalize(vec3(-.45,.62,.75));
  // halo doux derrière le logo
  col=mix(col,acc,(1.-smoothstep(0.,.75,length(p)))*.10*eo(t/.8));
  // --- blanc ---
  float rad=.27*elastic((t-.05)/1.);
  float wob=1.-.55*eo(t/1.6);
  vec2 wc=vec2(0.,-.02);
  float d=white(p-wc,rad,wob);
  float ds=white(p-wc-vec2(.012,-.03),rad*1.02,wob);
  col*=1.-(dark>.5?.35:.16)*(1.-smoothstep(-.04,.10,ds))*step(.002,rad);
  if(rad>.002){
    float e=.004;
    float h0=(1.-smoothstep(-.085,0.,d));
    float hx=(1.-smoothstep(-.085,0.,white(p-wc+vec2(e,0.),rad,wob)));
    float hy=(1.-smoothstep(-.085,0.,white(p-wc+vec2(0.,e),rad,wob)));
    vec3 n=normalize(vec3((h0-hx)/e*.03,(h0-hy)/e*.03,1.));
    float dif=.80+.20*dot(n,L);
    float sp=pow(max(dot(reflect(-L,n),vec3(0,0,1)),0.),70.)*.55;
    vec3 wcol=vec3(.985,.98,.968)*dif+sp;
    float aa=1.5/m;
    col=mix(col,wcol,(1.-smoothstep(-aa,aa,d)));
  }
  // --- jaune ---
  float ty=(t-.42)/.78;
  float yy=ty<0.?1.6:mix(1.05,0.,bounce(ty));
  float hit=.42+.78/2.75;
  float k=t-hit;
  float imp=k>0.?exp(-9.*k)*sin(k*26.)*.24:0.;
  float sx=1.+imp,sy=1.-imp;
  float R=.104;
  vec2 yc=vec2(.012,yy+R*(sy-1.));
  // ombre du jaune sur le blanc : se resserre quand il approche
  float g=c01(1.-yy);
  float sh=length((p-vec2(.03,-.04))/vec2(1.2,.72))-R*(1.1+yy*.9);
  col*=1.-.30*g*(1.-smoothstep(-.03,.07,sh))*step(0.,ty);
  vec2 q=(p-yc)/vec2(sx,sy)/R;
  float l=length(q);
  if(l<1.05){
    float z=sqrt(max(1.-l*l,0.));
    vec3 n=normalize(vec3(q,z));
    float dif=max(dot(n,L),0.);
    vec3 deep=acc*vec3(.78,.55,.32);
    vec3 lite=mix(acc,vec3(1.,.97,.86),.28);
    vec3 yc3=mix(deep,lite,smoothstep(0.,1.,dif));
    yc3+=pow(max(dot(reflect(-L,n),vec3(0,0,1)),0.),46.)*.9;
    yc3+=pow(max(dot(reflect(-normalize(vec3(.5,-.3,.6)),n),vec3(0,0,1)),0.),12.)*.08;
    yc3=mix(yc3,deep*.85,pow(1.-z,3.)*.55);
    float aa=1.8/(R*m);
    col=mix(col,yc3,(1.-smoothstep(1.-aa,1.,l)));
  }
  gl_FragColor=vec4(col,1.);
}`;

export function splash({ bg, accent, dark, word, tagline, calm }) {
  return new Promise(done => {
    const el = document.createElement('div');
    el.id = 'splash';
    el.setAttribute('role', 'presentation');
    el.style.background = `rgb(${bg.map(v => Math.round(v * 255)).join(',')})`;
    el.innerHTML = `<canvas></canvas><img class="flat-logo" src="icon.svg" alt="">
      <div class="wm">${[...word].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('')}</div>
      <p class="tg">${tagline}</p>`;
    document.body.appendChild(el);
    const cv = el.querySelector('canvas');
    const S = calm ? null : shader(cv, FRAG);
    let raf = 0, finished = false;
    if (S) {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      S.size(Math.round(innerWidth * dpr), Math.round(innerHeight * dpr));
      S.set('r', cv.width, cv.height);
      S.set('bg', ...bg);
      S.set('acc', ...accent);
      S.set('dark', dark ? 1 : 0);
      let t0 = 0;
      const frame = now => {
        if (!t0) t0 = now;
 const t = (now - t0) / 1000;
        S.set('t', t);
        S.draw();
        if (t < 3) raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    } else {
      el.classList.add('flat');
    }
    const end = () => {
      if (finished) return;
      finished = true;
      el.classList.add('out');
      document.body.classList.remove('intro');
      setTimeout(() => { cancelAnimationFrame(raf); el.remove(); done(); }, 600);
    };
    const timer = setTimeout(end, calm ? 600 : 2400);
    el.addEventListener('pointerdown', () => { clearTimeout(timer); end(); }, { once: true });
  });
}
