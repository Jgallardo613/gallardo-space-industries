'use strict';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

/* Runs a scene only while it is on screen. draw(seconds, dt) */
function scene(canvas, { resize, draw, dpr = 2 }) {
  let raf = 0, last = 0, time = 0, seen = false;
  const frame = now => {
    const dt = Math.min(.05, (now - last) / 1000 || 0);
    last = now; time += dt;
    draw(time, dt);
    raf = still ? 0 : requestAnimationFrame(frame);
  };
  const sync = () => {
    const run = seen && !document.hidden;
    if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(devicePixelRatio || 1, dpr);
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
uniform vec2 R; uniform float T,S;
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 film(vec3 c){c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);return pow(clamp(c,0.,1.),vec3(1./2.2))+(h2(gl_FragCoord.xy+fract(T))-.5)/200.;}
vec3 starry(float k){vec2 g=gl_FragCoord.xy/R.y*k,id=floor(g);float r=h2(id);vec2 o=fract(g)-.5-(vec2(h2(id+3.),h2(id+9.))-.5)*.6;
 return smoothstep(.965,1.,r)*smoothstep(.2,0.,length(o))*(.8+.2*sin(T*1.1+r*400.))*mix(vec3(1.,.86,.7),vec3(.7,.84,1.),h2(id+5.));}
`;
const images = {};
const image = n => images[n] ||= new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `/assets/${n}.webp`; });

function shader(id, body, { maps = [], mip = false, dpr = 1.5, rise = 0, set } = {}) {
  const cv = $(id), gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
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
  const u = n => gl.getUniformLocation(prog, n), uT = u('T'), uS = u('S'), uR = u('R');
  if (set) for (const k in set) gl.uniform1f(u(k), set[k]);
  let ready = !maps.length, t0 = null;
  const view = scene(cv, {
    dpr,
    resize() { gl.viewport(0, 0, cv.width, cv.height); gl.uniform2f(uR, cv.width, cv.height); },
    draw(t) {
      if (!ready) return;
      t0 ??= t;
      const k = still || !rise ? 1 : clamp((t - t0) / rise, 0, 1);
      gl.uniform1f(uT, still ? 20 : 20 + t - t0); gl.uniform1f(uS, 1 - Math.pow(1 - k, 3));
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
 float rad=mix(1.05,1.72,wide);
 vec2 c=vec2(mix(-.02,-.05,wide),mix(.36,.37,wide)-rad);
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
  float y=-1.62-T*.0035,cy=cos(y),sy=sin(y); w=vec3(w.x*cy+w.z*sy,w.y,-w.x*sy+w.z*cy);
  vec2 t=uv(w),drift=vec2(T*.00035,0.);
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
}`, { maps: ['land', 'lights', 'clouds'], rise: 4.5 });

/* Sentinel AI: long-exposure stars turning around the pole */
shader('stars', `void main(){
 vec2 p=(gl_FragCoord.xy-.5*R)/R.y; float asp=R.x/R.y;
 vec2 c=vec2(asp*.17,.16),q=p-c; float r=length(q),an=atan(q.y,q.x);
 vec3 col=mix(vec3(.002,.004,.018),vec3(.006,.016,.07),smoothstep(.9,.0,r));
 float px=1./R.y;
 for(int k=0;k<3;k++){
  float f=float(k),w=mix(.0052,.0125,f*.5),i=floor(r/w+f*.37),h=h2(vec2(i,f*7.+1.)),g=h2(vec2(i,f*3.+11.));
  float mid=(i+.5-f*.37)*w+(h-.5)*w*.4;
  float x=fract(an/6.2831853*(1.+floor(g*3.))+h+T*.0011),len=.18+.5*g;
  float arc=smoothstep(0.,.10,x)*smoothstep(len+.012,len,x);
  float wd=px*(.8+.7*g);
  float ln=smoothstep(wd+px,0.,abs(r-mid));
  float b=pow(h2(vec2(i,f+23.)),9.)*.95+.012;
  col+=ln*arc*b*mix(vec3(1.,.62,.34),vec3(.45,.68,1.),smoothstep(.2,.7,h2(vec2(i,f+41.))))*smoothstep(.0,.05,r);
 }
 float y=p.y+.5;
 col+=vec3(.02,.09,.42)*exp(-y*4.2)*.75+vec3(1.,.42,.14)*exp(-y*9.)*.30*smoothstep(1.2,0.,abs(p.x-asp*.28));
 gl_FragColor=vec4(film(col*1.25),1.);
}`);

/* A cloud deck: marches a height field built from the cloud map. W 0 = blue hour, 1 = sunrise */
const DECK = `uniform sampler2D clouds; uniform float W,H0;
float ht(vec2 x){return texture2D(clouds,x*.030,3.).r*.75+texture2D(clouds,x*.085+.37,2.).r*.34+texture2D(clouds,x*.26+.11,1.).r*.13;}
vec3 air(float e,float x){
 vec3 n=mix(vec3(.035,.10,.36),vec3(.002,.006,.035),smoothstep(0.,.36,e))+vec3(1.,.40,.16)*exp(-e*11.)*.55*exp(-x*x*1.6);
 vec3 s=mix(vec3(1.,.42,.15),vec3(.11,.055,.22),smoothstep(0.,.15,e)); s=mix(s,vec3(.004,.010,.055),smoothstep(.07,.36,e));
 s+=vec3(1.,.55,.2)*exp(-length(vec2(x*.8,e))*8.)*.7;
 return mix(n,s,W);}
void main(){
 vec2 p=(gl_FragCoord.xy-vec2(.5*R.x,0.))/R.y; float asp=R.x/R.y,sx=mix(.12,.26,W)*asp,e=p.y-H0;
 vec3 col=air(max(e,0.),p.x-sx);
 col+=starry(150.)*smoothstep(.2,.5,e)*.5;
 if(W>.5){float r=length(vec2(p.x-sx,e-.022));col+=vec3(1.,.8,.5)*(smoothstep(.022,.019,r)*2.+.0006/(r*r+.0012));}
 if(e<.02){
  vec3 rd=normalize(vec3(p.x,min(e*1.1-.004,-.004),.95)),ro=vec3(0.,1.7,T*.10),L=normalize(vec3(sx,.30,.9));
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
shader('deck', DECK, { maps: ['clouds'], mip: true, dpr: 1.5, set: { W: 0, H0: .60 } });
shader('dawn', DECK, { maps: ['clouds'], mip: true, dpr: 1.5, set: { W: 1, H0: .28 } });

/* Contact */
$('copy').addEventListener('click', async e => {
  const b = e.currentTarget, said = $('copy-said');
  let msg = 'Email address copied';
  try { await navigator.clipboard.writeText('jeffrey@gallardospace.dev'); }
  catch { getSelection().selectAllChildren(document.querySelector('.email')); msg = 'Address selected, copy it from there'; }
  b.textContent = said.textContent = msg;
  setTimeout(() => { b.textContent = 'Copy email address'; said.textContent = ''; }, 3000);
});
