// Thèmes, couleurs et fond liquide WebGL (derrière le verre).
export const ACCENTS = {
  pulp: '#FFC21A', tomato: '#FF5A3C', peach: '#FF9A6B', rose: '#FF6FA8',
  plum: '#9C6BFF', ocean: '#3D8BFF', mint: '#22C79A', matcha: '#8CBF3F',
};
export const THEMES = ['glass', 'midnight', 'paper', 'noir'];

const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export { hex2rgb };
const lin = c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const lum = h => { const [r, g, b] = hex2rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const toHex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');

function rgb2hsl([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hsl2rgb([h, s, l]) {
  const f = n => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
const rot = (c, deg) => { const [h, s, l] = rgb2hsl(c); return hsl2rgb([(h + deg / 360 + 1) % 1, s, l]); };

export function isDark(th) {
  return th.name === 'midnight' || th.name === 'noir' || (th.name === 'glass' && matchMedia('(prefers-color-scheme: dark)').matches);
}

export function bgOf(th) {
  return isDark(th) ? [0.02, 0.02, 0.035] : th.name === 'paper' ? [0.96, 0.953, 0.937] : [0.945, 0.945, 0.965];
}

export function apply(th, calm) {
  const root = document.documentElement;
  const dark = isDark(th), glass = th.name === 'glass' || th.name === 'midnight';
  const hex = ACCENTS[th.accent] || ACCENTS.pulp;
  root.dataset.theme = th.name;
  root.dataset.dark = dark ? '1' : '0';
  root.dataset.glass = glass ? '1' : '0';
  root.style.setProperty('--accent', hex);
  root.style.setProperty('--on-accent', lum(hex) > 0.45 ? '#17140A' : '#FFFFFF');
  root.style.setProperty('--accent-ink', dark ? hex : toHex(mix(hex2rgb(hex), [0, 0, 0], lum(hex) > 0.45 ? 0.45 : 0.08)));
  const reduce = calm || matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.classList.toggle('calm', reduce);
  const bg = toHex(bgOf(th));
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', bg));
  ambient(glass, dark, hex, reduce, th);
}

// ---------- WebGL ----------
export function shader(canvas, frag) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const mk = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    return s;
  };
  const v = mk(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}');
  const f = mk(gl.FRAGMENT_SHADER, frag);
  if (!v || !f) return null;
  const p = gl.createProgram();
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(p, 'a');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  return {
    size(w, h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); },
    set(name, ...v) {
      if (!(name in U)) U[name] = gl.getUniformLocation(p, name);
      if (U[name]) [gl.uniform1f, gl.uniform2f, gl.uniform3f][v.length - 1].call(gl, U[name], ...v);
    },
    draw() { gl.drawArrays(gl.TRIANGLES, 0, 3); },
  };
}

// Fond : trois nappes de couleur qui coulent lentement (bruit déformé), rendu en basse résolution puis étiré.
const AMB = `precision mediump float;
uniform vec2 r;uniform float t;uniform vec3 c1,c2,c3,bg;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return .6*n(p)+.3*n(p*2.03+7.1)+.1*n(p*4.1-3.7);}
void main(){
  vec2 uv=gl_FragCoord.xy/r;vec2 p=uv*vec2(r.x/r.y,1.)*1.4;
  float s=t*.045;
  vec2 w=vec2(fbm(p+vec2(s,-s*.7)),fbm(p+vec2(-s*.6,s)+3.3));
  float a=fbm(p*.9+w*1.6+vec2(s*.5,0.));
  float b=fbm(p*1.2-w*1.3+vec2(0.,s*.8)+5.2);
  vec3 col=bg;
  col=mix(col,c1,smoothstep(.42,.78,a)*.9);
  col=mix(col,c2,smoothstep(.48,.82,b)*.75);
  col=mix(col,c3,smoothstep(.5,.85,fbm(p*.7+w+9.))*.65);
  col+=(h(gl_FragCoord.xy+t)-.5)*.012;
  gl_FragColor=vec4(col,1.);
}`;

let amb = null, cv = null, raf = 0, last = 0;
function resize() {
  if (!amb) return;
  const s = 0.28;
  amb.size(Math.max(2, Math.round(innerWidth * s)), Math.max(2, Math.round(innerHeight * s)));
  amb.set('r', cv.width, cv.height);
  amb.draw();
}

function ambient(on, dark, hex, calm, th) {
  if (!on) { cancelAnimationFrame(raf); raf = 0; if (cv) cv.hidden = true; return; }
  if (!cv) {
    cv = document.createElement('canvas');
    cv.id = 'amb';
    cv.setAttribute('aria-hidden', 'true');
    document.body.prepend(cv);
    amb = shader(cv, AMB);
    if (!amb) { document.documentElement.dataset.nogl = '1'; return; }
    addEventListener('resize', resize);
    resize();
  }
  if (!amb) return;
  cv.hidden = false;
  const base = hex2rgb(hex);
  const tint = c => (dark ? mix(c, [0, 0, 0], 0.42) : mix(c, [1, 1, 1], 0.38));
  amb.set('c1', ...tint(base));
  amb.set('c2', ...tint(rot(base, 38)));
  amb.set('c3', ...tint(rot(base, -52)));
  amb.set('bg', ...bgOf(th));
  cancelAnimationFrame(raf);
  if (calm) { amb.set('t', 40); amb.draw(); return; }
  const loop = now => {
    raf = requestAnimationFrame(loop);
    if (document.hidden || now - last < 42) return; // ~24 i/s suffit pour un fond qui coule lentement
    last = now;
    amb.set('t', now / 1000);
    amb.draw();
  };
  raf = requestAnimationFrame(loop);
}
