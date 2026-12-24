'use strict';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

/* Pointer and scroll, smoothed once per frame and shared by every scene.
   Touch screens have no pointer, so depth sways slowly by itself. */
const M = { x: 0, y: 0 }, aimM = { x: 0, y: 0 }, touch = matchMedia('(hover: none)').matches, root = document.documentElement;
if (!still) {
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { aimM.x = e.clientX / innerWidth * 2 - 1; aimM.y = 1 - e.clientY / innerHeight * 2; } }, { passive: true });
  const loop = now => {
    if (touch) { aimM.x = Math.sin(now / 2600) * .7; aimM.y = Math.cos(now / 3400) * .5; }
    const dx = aimM.x - M.x, dy = aimM.y - M.y;
    if (Math.abs(dx) + Math.abs(dy) > .0008) {
      M.x += dx * .07; M.y += dy * .07;
      root.style.setProperty('--px', M.x.toFixed(3)); root.style.setProperty('--py', (-M.y).toFixed(3));
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  const scrolled = () => root.style.setProperty('--sy', Math.min(1.2, scrollY / innerHeight).toFixed(3));
  addEventListener('scroll', scrolled, { passive: true }); scrolled();
}

/* Runs a scene only while it is on screen, and lowers its resolution if frames run slow. draw(seconds, dt) */
function scene(canvas, { resize, draw, dpr = 2 }) {
  let raf = 0, last = 0, time = 0, seen = false, q = 1, slow = 0;
  const frame = now => {
    const gap = (now - last) / 1000 || 0, dt = Math.min(.05, gap);
    last = now; time += dt;
    slow = gap > .026 ? slow + 1 : Math.max(0, slow - .5);
    if (slow > 24 && q > .45) { q *= .75; slow = 0; fit(); }
    draw(time, dt);
    raf = still ? 0 : requestAnimationFrame(frame);
  };
  const sync = () => {
    const run = seen && !document.hidden;
    if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(devicePixelRatio || 1, dpr) * q;
    if (!w || !h) return;
    canvas.width = Math.round(w * r); canvas.height = Math.round(h * r);
    resize(w, h, r); draw(time, 0);
  };
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; sync(); }, { rootMargin: '80px' }).observe(canvas);
  document.addEventListener('visibilitychange', sync);
  return { redraw: () => still && draw(time, 0) };
}

/* WebGL scenes. Each fades in over a CSS gradient, which is also the fallback. */
const COMMON = `precision highp float;
uniform vec2 R,M; uniform float T,S,Y;
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 film(vec3 c){c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);return pow(clamp(c,0.,1.),vec3(1./2.2))+(h2(gl_FragCoord.xy+fract(T))-.5)/200.;}
vec3 layer(float k,float depth,float cut){vec2 g=(gl_FragCoord.xy/R.y+M*depth+vec2(T*depth*.16,Y*depth*2.))*k,id=floor(g);float r=h2(id);vec2 o=fract(g)-.5-(vec2(h2(id+3.),h2(id+9.))-.5)*.6;
 return smoothstep(cut,1.,r)*smoothstep(.22,0.,length(o))*(.7+.3*sin(T*1.7+r*400.))*mix(vec3(1.,.86,.7),vec3(.7,.84,1.),h2(id+5.));}
vec3 starry(float k){return layer(k,.02,.968)*.8+layer(k*.62,.055,.978)+layer(k*.42,.12,.986)*1.1;}
`;
const images = {};
const image = n => images[n] ||= new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `/assets/${n}.webp`; });

function shader(id, body, { maps = [], mip = false, dpr = 1.5, rise = 0, set, fixed = false } = {}) {
  const cv = $(id); if (!cv) return;
  const gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, COMMON + body]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(id, gl.getShaderInfoLog(s)); return; }
  }
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const u = n => gl.getUniformLocation(prog, n), uT = u('T'), uS = u('S'), uR = u('R'), uM = u('M'), uY = u('Y');
  if (set) for (const k in set) gl.uniform1f(u(k), set[k]);
  let ready = !maps.length, t0 = null;
  const view = scene(cv, {
    dpr,
    resize() { gl.viewport(0, 0, cv.width, cv.height); gl.uniform2f(uR, cv.width, cv.height); },
    draw(t) {
      if (!ready) return;
      t0 ??= t;
      const k = still || !rise ? 1 : clamp((t - t0) / rise, 0, 1);
      gl.uniform1f(uT, still ? 20 : 20 + t - t0); gl.uniform2f(uM, M.x, M.y);
      gl.uniform1f(uY, still || fixed ? 0 : clamp(-cv.getBoundingClientRect().top / innerHeight, -1, 1)); gl.uniform1f(uS, 1 - Math.pow(1 - k, 3));
      gl.drawArrays(gl.TRIANGLES, 0, 3); cv.classList.add('on');
    }
  });
  const load = () => Promise.all(maps.map(image)).then(list => {
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    list.forEach((img, i) => {
      let src = img;
      if (img.width > max) { src = document.createElement('canvas'); src.width = max; src.height = max / 2; src.getContext('2d').drawImage(img, 0, 0, max, max / 2); }
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, src);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      if (mip) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.uniform1i(u(maps[i]), i);
    });
    ready = true; view.redraw();
  }).catch(() => {});
  if (maps.length) new IntersectionObserver((e, o) => { if (e.some(x => x.isIntersecting)) { o.disconnect(); load(); } }, { rootMargin: '900px' }).observe(cv);
}

/* Hero: sunrise from orbit. Coastlines and city positions are real (Natural Earth); clouds and light are not. */
shader('sunrise', `uniform sampler2D land,lights,clouds;
vec2 uv(vec3 w){return vec2(atan(w.x,w.z)/6.2831853+.5,acos(clamp(w.y,-1.,1.))/3.14159265);}
void main(){
 float asp=R.x/R.y,wide=smoothstep(.45,1.6,asp);
 vec2 p=(gl_FragCoord.xy-vec2(.5*R.x,0.))/R.y;
 float rad=mix(1.05,1.72,wide)*(1.+.14*Y);
 vec2 c=vec2(mix(-.02,-.05,wide),mix(.36,.37,wide)-rad)+vec2(-M.x*.05,M.y*.035+Y*.16);
 float a=mix(.15,.34,wide);
 vec2 dir=vec2(sin(a),cos(a)),q=p-c; float len=length(q),d=len-rad;
 float near=exp(-pow(distance(q/len,dir)*mix(3.4,2.1,wide),2.));
 float el=mix(-.10,.27,S);
 vec3 L=normalize(vec3(dir*el,-sqrt(1.-el*el)));
 vec3 col=vec3(.0012,.0022,.009)+starry(190.)*.55*(1.-.9*exp(-max(d,0.)*7.));
 float e=max(d,0.),air=.10+S*(.25+1.5*near);
 vec3 halo=air*(vec3(.02,.10,.62)*exp(-e*17.)*.5+vec3(.06,.32,1.)*exp(-e*52.)*.8+vec3(.6,.85,1.)*exp(-e*210.)*1.1)
   +S*near*near*vec3(1.,.36,.08)*exp(-e*75.)*.55;
 if(d<.002){
  vec2 u=q/rad; float z=sqrt(max(0.,1.-dot(u,u))); vec3 n=vec3(u,z);
  float tl=.98,ct=cos(tl),st=sin(tl); vec3 w=vec3(n.x,n.y*ct-n.z*st,n.y*st+n.z*ct);
  float y=-1.95+T*.026+M.x*.05,cy=cos(y),sy=sin(y); w=vec3(w.x*cy+w.z*sy,w.y,-w.x*sy+w.z*cy);
  vec2 t=uv(w),drift=vec2(T*.0011,0.);
  float nl=dot(n,L),day=smoothstep(-.03,.24,nl);
  float ld=smoothstep(.42,.58,texture2D(land,t).r);
  float cl=texture2D(clouds,t*vec2(2.,1.)+drift).r; cl=mix(cl,texture2D(clouds,t*vec2(5.,3.)+drift*2.+.3).r,.32);
  float sh=texture2D(clouds,t*vec2(2.,1.)+drift+vec2(-.004,.003)).r;
  float grain=texture2D(clouds,t*vec2(9.,7.)).r;
  vec3 g=mix(vec3(.004,.022,.07),mix(vec3(.05,.06,.045),vec3(.13,.10,.06),grain),ld);
  vec3 sunc=mix(vec3(1.,.42,.16),vec3(1.,.95,.86),smoothstep(0.,.3,nl))*2.6;
  vec3 s=g*day*sunc*(1.-.6*sh);
  vec3 hv=normalize(L+vec3(0.,0.,1.));
  s+=(1.-ld)*(1.-cl)*day*pow(max(dot(n,hv),0.),26.)*vec3(1.,.62,.32)*1.1;
  s=mix(s,vec3(.62,.66,.74)*day*sunc*(.55+.45*(cl-sh+.6)),cl*.85);
  vec3 moon=vec3(.10,.17,.42)*.085;
  s+=moon*(mix(g*7.+.03,vec3(1.),cl*.75));
  float li=texture2D(lights,t).r; float glow=texture2D(lights,t+vec2(.0009,.0006)).r+texture2D(lights,t-vec2(.0009,-.0006)).r;
  s+=(1.-day)*(1.-cl*.78)*(vec3(1.,.60,.24)*pow(li,1.5)*1.7+vec3(1.,.42,.12)*glow*.10);
  float rim=pow(1.-z,3.2);
  s+=air*vec3(.05,.24,.85)*rim*.85+air*vec3(.45,.72,1.)*exp(d*120.)*.7;
  col=mix(s,col+halo,smoothstep(-.0012,.0012,d));
 } else col+=halo;
 vec2 v=p-c-dir*(rad+mix(-.03,.006,S)); float r=length(v),up=S*S;
 col+=up*(vec3(1.,.9,.74)*.0010/(r*r+.0005)+vec3(1.,.45,.16)*exp(-r*6.5)*.17+vec3(.25,.4,1.)*exp(-r*2.6)*.035);
 col+=up*vec3(1.,.86,.7)*(exp(-abs(v.y)*300.)*exp(-abs(v.x)*5.)*.5+exp(-abs(v.x)*380.)*exp(-abs(v.y)*13.)*.35);
 col*=mix(1.,.0,smoothstep(.10,.0,p.y)*.85);
 gl_FragColor=vec4(film(col),1.);
}`, { maps: ['land', 'lights', 'clouds'], rise: 3 });

/* A cloud deck: marches a height field built from the cloud map. W 0 = blue hour, 1 = sunrise */
const DECK = `uniform sampler2D clouds; uniform float W,H0;
float ht(vec2 x){return texture2D(clouds,x*.030,3.).r*.75+texture2D(clouds,x*.085+.37,2.).r*.34+texture2D(clouds,x*.26+.11,1.).r*.13;}
vec3 air(float e,float x){
 vec3 n=mix(vec3(.035,.10,.36),vec3(.002,.006,.035),smoothstep(0.,.36,e))+vec3(1.,.40,.16)*exp(-e*11.)*.55*exp(-x*x*1.6);
 vec3 s=mix(vec3(1.,.42,.15),vec3(.11,.055,.22),smoothstep(0.,.15,e)); s=mix(s,vec3(.004,.010,.055),smoothstep(.07,.36,e));
 s+=vec3(1.,.55,.2)*exp(-length(vec2(x*.8,e))*8.)*.7;
 return mix(n,s,W);}
void main(){
 vec2 p=(gl_FragCoord.xy-vec2(.5*R.x,0.))/R.y; float asp=R.x/R.y,sx=mix(.12,.26,W)*asp,e=p.y-H0-M.y*.02-Y*.10;
 vec3 col=air(max(e,0.),p.x-sx);
 col+=starry(150.)*smoothstep(.2,.5,e)*.5;
 if(W>.5){float r=length(vec2(p.x-sx,e-.022));col+=vec3(1.,.8,.5)*(smoothstep(.022,.019,r)*2.+.0006/(r*r+.0012));}
 if(e<.02){
  vec3 rd=normalize(vec3(p.x,min(e*1.1-.004,-.004),.95)),ro=vec3(M.x*.5,1.7,T*.42),L=normalize(vec3(sx,.30,.9));
  float t=(ro.y-1.)/-rd.y,end=min((ro.y-.05)/-rd.y,60.),a=0.; vec3 sum=vec3(0.);
  vec3 lit=mix(vec3(.50,.30,.34),vec3(1.7,.74,.34),W),sh=mix(vec3(.006,.018,.085),vec3(.05,.03,.14),W),fogc=air(0.,p.x-sx)*.8;
  if(t<60.){
   float st=(end-t)/60.; t+=st*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
   for(int i=0;i<60;i++){
    vec3 x=ro+rd*t; float h=ht(x.xz),dn=smoothstep(0.,.30,h-x.y);
    if(dn>.01){
     vec3 y=x+L*.32; float sd=smoothstep(-.12,.40,ht(y.xz)-y.y),al=(1.-exp(-dn*st*9./(1.+st*3.)-dn*.12))*(1.-a);
     vec3 g=mix(sh,lit,(1.-sd)*(.16+.84*x.y*x.y))+sh*x.y*2.2;
     sum+=al*mix(g,fogc,1.-exp(-t*t*.0016)); a+=al; if(a>.98)break;
    }
    t+=st;
   }
  }
  vec3 below=mix(sh*.5,fogc,1.-exp(-t*t*.0016));
  col=mix(col,sum+(1.-a)*below,smoothstep(.02,-.004,e));
 }
 col*=mix(1.,mix(.35,.12,W),smoothstep(.20,.0,p.y));
 gl_FragColor=vec4(film(col*1.1),1.);
}`;
const sky = (id, W, H0) => shader(id, DECK, { maps: ['clouds'], mip: true, dpr: touch ? 1 : 1.5, set: { W, H0 } });
sky('dusk', 0, .30);     // Home
sky('deck', 0, .60);     // Products
sky('violet', .5, .34);  // Careers
sky('dawn', 1, .17);     // Contact

/* Products and About: drifting stars and faint gas, fixed behind the page */
shader('space', `uniform sampler2D clouds;
void main(){
 vec2 p=gl_FragCoord.xy/R.y;
 float a=texture2D(clouds,p*.16+M*.012+vec2(T*.0022,0.),2.).r,b=texture2D(clouds,p*.09+.4-M*.008-vec2(T*.0012,0.),3.).r;
 vec3 col=vec3(.0014,.003,.013)+vec3(.008,.040,.19)*(a*.5+.35)*(b*.8+.15)*smoothstep(-.2,1.1,p.y)+vec3(.16,.05,.03)*a*b*.35;
 col+=starry(170.)*.42;
 gl_FragColor=vec4(film(col),1.);
}`, { maps: ['clouds'], mip: true, dpr: touch ? 1 : 1.5, fixed: true });

/* Globe: made-up objects in orbit. A drawing, not data */
(() => {
  const cv = $('globe'); if (!cv) return; const c = cv.getContext('2d');
  let W, H, R, cx, cy, yaw = .6, pitch = .42, vel = .2, drag = null, mouse = null, picked = 0, held = false;
  /* What the globe shows: 0 satellites, 1 debris, 2 space weather. Turns by itself until someone picks. */
  const topics = [...document.querySelectorAll('[data-show]')], mix = [1, 0, 0]; let show = 0, turn = 0, chosen = false;
  const pick = i => { show = i; topics.forEach((b, k) => { b.closest('div').classList.toggle('now', k === i); b.setAttribute('aria-pressed', k === i); }); };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const objs = Array.from({ length: 64 }, (_, i) => {
    const high = i % 5 === 0;
    return { r: high ? 1.5 + rnd() * .3 : 1.12 + rnd() * .24, inc: rnd() * Math.PI, node: rnd() * TAU, ph: rnd() * TAU, w: (high ? .1 : .2) + rnd() * .08, x: 0, y: 0, z: 0 };
  });
  const bits = Array.from({ length: 260 }, () => ({ r: 1.06 + rnd() * .42, inc: rnd() * Math.PI, node: rnd() * TAU, ph: rnd() * TAU, w: .16 + rnd() * .16, s: .7 + rnd() * 1.3 }));
  const wind = Array.from({ length: 150 }, () => ({ b: rnd() * 1.7 - .85, ph: rnd(), w: .16 + rnd() * .12 }));
  const gust = (b, k) => { const x = W * (1.05 - k * 1.1), d = (x - cx) / R, e = clamp((2 - d) / 1.9, 0, 1), push = 1.13 * Math.sqrt(e * (2 - e)); return [x, cy + (b < 0 ? -1 : 1) * Math.hypot(b, push) * R]; };
  const project = (x, y, z) => {
    const a = x * Math.cos(yaw) + z * Math.sin(yaw), b = -x * Math.sin(yaw) + z * Math.cos(yaw);
    return [cx + a * R, cy - (y * Math.cos(pitch) - b * Math.sin(pitch)) * R, y * Math.sin(pitch) + b * Math.cos(pitch)];
  };
  const at = (o, ang) => {
    const x = Math.cos(ang) * o.r, s = Math.sin(ang) * o.r, y = s * Math.sin(o.inc), z = s * Math.cos(o.inc);
    return project(x * Math.cos(o.node) + z * Math.sin(o.node), y, -x * Math.sin(o.node) + z * Math.cos(o.node));
  };
  const hidden = p => p[2] < 0 && Math.hypot(p[0] - cx, p[1] - cy) < R;
  const path = (o, from, to, n, rgb, alpha, width) => {
    let a = at(o, from);
    for (let i = 1; i <= n; i++) {
      const b = at(o, from + (to - from) * i / n);
      if (!hidden(a) && !hidden(b)) {
        c.strokeStyle = `rgba(${rgb},${typeof alpha === 'function' ? alpha(i / n) : alpha})`; c.lineWidth = width;
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      }
      a = b;
    }
  };
  const line = pts => {
    let on = false; c.beginPath();
    for (const p of pts) { if (p[2] > 0) { on ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); on = true; } else on = false; }
    c.stroke();
  };
  const view = scene(cv, {
    resize(w, h, r) {
      W = w; H = h; c.setTransform(r, 0, 0, r, 0, 0);
      R = Math.min(w, h) / 2 / (innerWidth > 820 ? 1.45 : 1.6); cx = w * .5; cy = h / 2;
    },
    draw(t, dt) {
      c.clearRect(0, 0, W, H);
      if (!chosen && (turn += dt) > 6) { turn = 0; pick((show + 1) % 3); }
      for (let i = 0; i < 3; i++) mix[i] += ((i === show) - mix[i]) * (still ? 1 : Math.min(1, dt * 3));
      if (!drag) { yaw += vel * dt; vel += (.2 - vel) * dt * 1.5; }
      const g = c.createRadialGradient(cx + R * .45, cy - R * .5, R * .1, cx, cy, R);
      g.addColorStop(0, '#3f6ff0'); g.addColorStop(.55, '#1c3399'); g.addColorStop(1, '#101a5c');
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(190,212,255,.22)'; c.lineWidth = 1;
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; line(Array.from({ length: 37 }, (_, k) => { const l = -Math.PI / 2 + Math.PI * k / 36; return project(Math.cos(l) * Math.cos(a), Math.sin(l), Math.cos(l) * Math.sin(a)); })); }
      for (let i = 1; i < 6; i++) { const l = -Math.PI / 2 + Math.PI * i / 6; line(Array.from({ length: 73 }, (_, k) => project(Math.cos(l) * Math.cos(k / 72 * TAU), Math.sin(l), Math.cos(l) * Math.sin(k / 72 * TAU)))); }
      if (mix[1] > .02) for (const b of bits) {
        const p = at(b, b.ph + t * b.w); if (hidden(p)) continue;
        c.fillStyle = `rgba(255,205,160,${mix[1] * (p[2] > 0 ? .95 : .5)})`; c.fillRect(p[0] - b.s, p[1] - b.s, b.s * 2, b.s * 2);
      }
      if (mix[2] > .02) {
        for (const g of wind) {
          const k = (g.ph + t * g.w) % 1, a = gust(g.b, k), e = gust(g.b, Math.max(0, k - .045));
          c.strokeStyle = `rgba(255,184,119,${mix[2] * .85 * Math.min(1, k * 6, (1 - k) * 4)})`; c.lineWidth = 1.8;
          c.beginPath(); c.moveTo(e[0], e[1]); c.lineTo(a[0], a[1]); c.stroke();
        }
        for (const s of [1, -1]) for (let i = 0; i < 7; i++) {
          c.strokeStyle = `rgba(255,${214 - i * 14},${176 + i * 8},${mix[2] * (.8 - i * .11)})`; c.lineWidth = 1.6;
          line(Array.from({ length: 61 }, (_, k) => { const a = k / 60 * TAU, l = s * (1.13 + Math.sin(a * 5 + t * 1.6) * .05), r = 1 + i * .022; return project(Math.cos(l) * Math.cos(a) * r, Math.sin(l) * r, Math.cos(l) * Math.sin(a) * r); }));
        }
      }
      let best = 30, hit = -1;
      objs.forEach((o, i) => {
        o.a = o.ph + t * o.w; const p = o.p = at(o, o.a);
        if (mouse && !drag && !hidden(p)) { const d = Math.hypot(p[0] - mouse[0], p[1] - mouse[1]); if (d < best) { best = d; hit = i; } }
      });
      if (hit >= 0) { picked = hit; held = true; }
      else if (!held && Math.floor(t / 5) !== Math.floor((t - dt) / 5)) picked = (picked + 11) % objs.length;
      if (!mouse) held = false;
      c.globalAlpha = .22 + .78 * mix[0];
      objs.forEach((o, i) => {
        if (i === picked) return;
        path(o, o.a - .34, o.a, 7, '170,200,255', k => k * .55, 1.4);
        if (!hidden(o.p)) { c.fillStyle = '#e8f0ff'; c.beginPath(); c.arc(o.p[0], o.p[1], 2.3, 0, TAU); c.fill(); }
      });
      const o = objs[picked];
      path(o, o.a, o.a + TAU, 120, '255,184,119', .75, 1.6);
      if (!hidden(o.p) && mix[0] > .5) {
        c.fillStyle = '#ffb877'; c.beginPath(); c.arc(o.p[0], o.p[1], 5, 0, TAU); c.fill();
        c.font = '600 14px Schibsted, sans-serif'; const s = 'Simulated object', tw = c.measureText(s).width;
        const x = o.p[0] + 14 + tw > W - 8 ? o.p[0] - 14 - tw : o.p[0] + 14;
        c.fillStyle = 'rgba(10,16,48,.85)'; c.beginPath(); c.roundRect(x - 8, o.p[1] - 13, tw + 16, 26, 13); c.fill();
        c.fillStyle = '#ffcf9f'; c.textBaseline = 'middle'; c.fillText(s, x, o.p[1] + 1);
      }
      c.globalAlpha = 1;
    }
  });
  pick(0);
  topics.forEach((b, i) => {
    const go = () => { chosen = true; pick(i); view.redraw(); }, box = b.closest('div');
    box.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') go(); });
    box.addEventListener('click', go); b.addEventListener('focus', go);
    box.addEventListener('pointerleave', () => { chosen = false; turn = 0; });
  });
  const pos = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  cv.addEventListener('pointerdown', e => { drag = pos(e); mouse = drag; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    const p = pos(e);
    if (drag) {
      const dx = p[0] - drag[0];
      yaw += dx * .006; vel = clamp(dx * .3, -3, 3);
      if (e.pointerType === 'mouse') pitch = clamp(pitch + (p[1] - drag[1]) * .005, -1.1, 1.1);
      drag = p;
    }
    mouse = p; view.redraw();
  });
  for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => { drag = null; });
  cv.addEventListener('pointerleave', () => { mouse = null; });
})();

/* Glass panels tilt toward the pointer and light up under it */
for (const el of document.querySelectorAll('.glass')) {
  const move = e => {
    const b = el.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
    el.style.setProperty('--mx', x * 100 + '%'); el.style.setProperty('--my', y * 100 + '%');
    if (!still && e.pointerType === 'mouse') { el.style.setProperty('--ry', (x - .5) * 11 + 'deg'); el.style.setProperty('--rx', (.5 - y) * 9 + 'deg'); }
  };
  el.addEventListener('pointermove', move, { passive: true }); el.addEventListener('pointerdown', move, { passive: true });
  el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
}

/* Content glides in as it reaches the screen */
const glide = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) { e.target.classList.add('in'); glide.unobserve(e.target); } }, { rootMargin: '0px 0px 90px 0px' });
document.querySelectorAll('.glide').forEach(el => glide.observe(el));

/* Addresses from the one-page version, such as /#about */
if (location.pathname === '/') {
  const to = { '#products': '/products', '#sentinel': '/products', '#gally': '/products', '#about': '/about', '#contact': '/contact' }[location.hash];
  if (to) location.replace(to);
}

/* Contact */
$('copy')?.addEventListener('click', async e => {
  const b = e.currentTarget, said = $('copy-said');
  let msg = 'Email address copied';
  try { await navigator.clipboard.writeText('jeffrey@gallardospace.dev'); }
  catch { getSelection().selectAllChildren(document.querySelector('.email')); msg = 'Address selected, copy it from there'; }
  b.textContent = said.textContent = msg;
  setTimeout(() => { b.textContent = 'Copy email address'; said.textContent = ''; }, 3000);
});
