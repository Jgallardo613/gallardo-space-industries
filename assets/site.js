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

/* Hero: sunrise over the edge of the Earth (WebGL; CSS gradient if unavailable) */
(() => {
  const cv = $('sunrise');
  const gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) { cv.remove(); return; }
  const fs = `precision highp float;
uniform vec2 R; uniform float T,S;
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n3(p);p=p*2.03+7.1;a*=.5;}return s;}
void main(){
 float asp=R.x/R.y;
 vec2 p=(gl_FragCoord.xy-vec2(.5*R.x,0.))/R.y;
 float wide=smoothstep(.45,1.6,asp);
 float rad=mix(.95,1.75,wide);
 vec2 c=vec2(mix(-.02,-.12,wide),mix(.40,.36,wide)-rad);
 float a=mix(.16,.33,wide);
 vec2 dir=vec2(sin(a),cos(a));
 vec2 sun=c+dir*(rad-.05+.062*S);
 vec2 q=p-c; float len=length(q), d=len-rad;
 float near=exp(-pow(distance(q/len,dir)*mix(3.6,2.5,wide),2.));
 float lit=.10+S*(.22+1.15*near);
 vec3 col=mix(vec3(.022,.036,.115),vec3(.012,.018,.062),clamp(p.y,0.,1.));
 if(d>0.){
  vec2 g=gl_FragCoord.xy/R.y*230.; vec2 id=floor(g); float r=h2(id);
  vec2 o=fract(g)-.5-(vec2(h2(id+3.),h2(id+9.))-.5)*.6;
  float st=smoothstep(.965,1.,r)*smoothstep(.17,.0,length(o))*(.75+.25*sin(T*1.3+r*400.));
  col+=st*(1.-.85*exp(-d*5.))*vec3(.85,.9,1.);
 }
 float e=max(d,0.);
 float outer=smoothstep(-.004,.002,d);
 col+=outer*lit*(vec3(.10,.24,.95)*exp(-e*15.)*.75+vec3(.22,.55,1.)*exp(-e*48.)*.9+vec3(.9,.97,1.)*exp(-e*190.));
 col+=outer*S*near*near*vec3(1.,.50,.18)*exp(-e*62.)*.55;
 if(d<0.004){
  vec2 u=q/rad; float z=sqrt(max(0.,1.-dot(u,u))); vec3 n=vec3(u,z);
  float ca=cos(T*.008),sa=sin(T*.008);
  vec3 w=vec3(n.x*ca+n.z*sa,n.y,-n.x*sa+n.z*ca);
  float cl=smoothstep(.46,.78,fbm(w*vec3(5.,8.,5.)+fbm(w*9.)*1.1));
  float land=smoothstep(.5,.56,fbm(w*3.1+4.));
  float sunl=smoothstep(.62,.0,z)*S*(.12+near);
  vec3 g=mix(vec3(.012,.03,.12),vec3(.03,.045,.10),land);
  g+=sunl*(mix(vec3(.02,.09,.32),vec3(.08,.12,.22),land)+cl*vec3(.62,.66,.82)*(.35+near*.6));
  g+=lit*vec3(.16,.42,1.)*exp(d*20.)*.6+lit*vec3(.7,.88,1.)*exp(d*110.)*.55;
  col=mix(g,col,smoothstep(-.0015,.0015,d));
 }
 vec2 v=p-sun; float r=length(v);
 float up=S*S;
 col+=up*(vec3(1.,.93,.8)*.0016/(r*r+.0009)*.5+vec3(1.,.62,.3)*exp(-r*7.)*.34);
 col+=up*vec3(1.,.93,.84)*(exp(-abs(v.x)*420.)*exp(-abs(v.y)*11.)+exp(-abs(v.y)*420.)*exp(-abs(v.x)*8.))*.7;
 col=1.-exp(-col*1.35);
 col+=(h2(gl_FragCoord.xy+fract(T))-.5)/255.;
 gl_FragColor=vec4(col,1.);
}`;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { cv.remove(); return; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
  const uR = gl.getUniformLocation(prog, 'R'), uT = gl.getUniformLocation(prog, 'T'), uS = gl.getUniformLocation(prog, 'S');
  scene(cv, {
    dpr: 1.5,
    resize() { gl.viewport(0, 0, cv.width, cv.height); gl.uniform2f(uR, cv.width, cv.height); },
    draw(t) {
      const k = still ? 1 : clamp((t - .2) / 4.2, 0, 1);
      gl.uniform1f(uT, t); gl.uniform1f(uS, 1 - Math.pow(1 - k, 3));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  });
})();

/* SENTINEL: made-up objects around a globe */
(() => {
  const cv = $('globe'), c = cv.getContext('2d');
  let W, H, R, cx, cy, yaw = .6, pitch = .42, vel = .06, drag = null, mouse = null, picked = 0, held = false;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const objs = Array.from({ length: 64 }, (_, i) => {
    const high = i % 5 === 0;
    return { r: high ? 1.5 + rnd() * .3 : 1.12 + rnd() * .24, inc: rnd() * Math.PI, node: rnd() * TAU, ph: rnd() * TAU, w: (high ? .1 : .2) + rnd() * .08, x: 0, y: 0, z: 0 };
  });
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
      R = Math.min(w, h) / 2 / (innerWidth > 820 ? 1.5 : 1.62); cx = w * (innerWidth > 820 ? .62 : .5); cy = h / 2;
    },
    draw(t, dt) {
      c.clearRect(0, 0, W, H);
      if (!drag) { yaw += vel * dt; vel += (.06 - vel) * dt * 1.5; }
      const g = c.createRadialGradient(cx + R * .45, cy - R * .5, R * .1, cx, cy, R);
      g.addColorStop(0, '#3f6ff0'); g.addColorStop(.55, '#1c3399'); g.addColorStop(1, '#101a5c');
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(190,212,255,.22)'; c.lineWidth = 1;
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; line(Array.from({ length: 37 }, (_, k) => { const l = -Math.PI / 2 + Math.PI * k / 36; return project(Math.cos(l) * Math.cos(a), Math.sin(l), Math.cos(l) * Math.sin(a)); })); }
      for (let i = 1; i < 6; i++) { const l = -Math.PI / 2 + Math.PI * i / 6; line(Array.from({ length: 73 }, (_, k) => project(Math.cos(l) * Math.cos(k / 72 * TAU), Math.sin(l), Math.cos(l) * Math.sin(k / 72 * TAU)))); }
      let best = 30, hit = -1;
      objs.forEach((o, i) => {
        o.a = o.ph + t * o.w; const p = o.p = at(o, o.a);
        if (mouse && !drag && !hidden(p)) { const d = Math.hypot(p[0] - mouse[0], p[1] - mouse[1]); if (d < best) { best = d; hit = i; } }
      });
      if (hit >= 0) { picked = hit; held = true; }
      else if (!held && Math.floor(t / 5) !== Math.floor((t - dt) / 5)) picked = (picked + 11) % objs.length;
      if (!mouse) held = false;
      objs.forEach((o, i) => {
        if (i === picked) return;
        path(o, o.a - .34, o.a, 7, '170,200,255', k => k * .55, 1.4);
        if (!hidden(o.p)) { c.fillStyle = '#e8f0ff'; c.beginPath(); c.arc(o.p[0], o.p[1], 2.3, 0, TAU); c.fill(); }
      });
      const o = objs[picked];
      path(o, o.a, o.a + TAU, 120, '255,184,119', .75, 1.6);
      if (!hidden(o.p)) {
        c.fillStyle = '#ffb877'; c.beginPath(); c.arc(o.p[0], o.p[1], 5, 0, TAU); c.fill();
        c.font = '600 14px Schibsted, sans-serif'; const s = 'Simulated object', tw = c.measureText(s).width;
        const x = o.p[0] + 14 + tw > W - 8 ? o.p[0] - 14 - tw : o.p[0] + 14;
        c.fillStyle = 'rgba(10,16,48,.85)'; c.beginPath(); c.roundRect(x - 8, o.p[1] - 13, tw + 16, 26, 13); c.fill();
        c.fillStyle = '#ffcf9f'; c.textBaseline = 'middle'; c.fillText(s, x, o.p[1] + 1);
      }
    }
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

/* Spectre: the reflection shifts as you move or scroll past */
(() => {
  const g = $('reflection'), box = document.querySelector('.helmet');
  if (still) return;
  let mx = 0, queued = false, seen = false;
  const apply = () => {
    queued = false;
    const b = box.getBoundingClientRect(), k = (b.top + b.height / 2) / innerHeight - .5;
    g.setAttribute('transform', `translate(${(-mx * 26).toFixed(1)} ${(clamp(k, -1, 1) * 70).toFixed(1)})`);
  };
  const ask = () => { if (seen && !queued) { queued = true; requestAnimationFrame(apply); } };
  new IntersectionObserver(e => { seen = e[e.length - 1].isIntersecting; ask(); }).observe(box);
  addEventListener('scroll', ask, { passive: true });
  addEventListener('pointermove', e => { mx = e.clientX / innerWidth - .5; ask(); }, { passive: true });
})();

/* GALLY: nine drones hold formation around a point */
(() => {
  const cv = $('flock'), c = cv.getContext('2d');
  let W, H, k, aim = null, until = 0, placed = false;
  const ds = Array.from({ length: 9 }, (_, i) => ({ i, x: 0, y: 0, vx: 0, vy: 0, trail: [] }));
  const slot = (d, t, x, y) => {
    if (d.i === 0) return [x, y];
    const a = (d.i - 1) / 8 * TAU + t * .16, r = (d.i % 2 ? 150 : 225) * k;
    return [x + Math.cos(a) * r * 1.35, y + Math.sin(a) * r * .72];
  };
  const drone = d => {
    const s = (d.i === 0 ? 19 : 14) * Math.max(k, .72), tilt = clamp(d.vx * .0016, -.45, .45);
    c.save(); c.translate(d.x, d.y); c.rotate(tilt); c.strokeStyle = c.fillStyle = '#0a1030'; c.lineCap = 'round';
    c.lineWidth = s * .17;
    c.beginPath(); c.moveTo(-s, -s * .32); c.lineTo(s, -s * .32); c.moveTo(-s * .62, -s * .02); c.lineTo(s * .62, -s * .02); c.stroke();
    c.beginPath(); c.roundRect(-s * .42, -s * .48, s * .84, s * .6, s * .22); c.fill();
    c.lineWidth = s * .08; c.beginPath();
    for (const x of [-s, s]) { c.moveTo(x, -s * .32); c.lineTo(x, -s * .56); }
    c.stroke(); c.globalAlpha = .4; c.beginPath();
    for (const x of [-s, s]) c.ellipse(x, -s * .6, s * .58, s * .08, 0, 0, TAU);
    c.fill(); c.globalAlpha = 1;
    c.fillStyle = '#ffb877'; c.beginPath(); c.arc(0, -s * .17, s * .13, 0, TAU); c.fill();
    c.restore();
  };
  let now = 0;
  const view = scene(cv, {
    resize(w, h, r) { W = w; H = h; k = clamp(w / 1300, .5, 1.1); c.setTransform(r, 0, 0, r, 0, 0); if (still) placed = false; },
    draw(t, dt) {
      now = t; c.clearRect(0, 0, W, H);
      const top = H * .13, low = H * (W > 820 ? .6 : .46);
      let x = W * (W > 820 ? .56 + .2 * Math.sin(t * .22) : .5 + .06 * Math.sin(t * .22)), y = H * (W > 820 ? .36 : .31) + Math.sin(t * .37) * H * .04;
      if (aim && t < until) { x = W > 820 ? aim[0] : clamp(aim[0], W * .38, W * .62); y = clamp(aim[1], top, low); }
      if (!placed) { ds.forEach(d => { [d.x, d.y] = slot(d, t, x, y); d.trail.length = 0; }); placed = true; }
      for (const d of ds) {
        const [sx, sy] = slot(d, t, x, y);
        let ax = (sx - d.x) * (2.6 + d.i * .12), ay = (sy - d.y) * (2.6 + d.i * .12);
        for (const o of ds) if (o !== d) { const dx = d.x - o.x, dy = d.y - o.y, q = Math.hypot(dx, dy) || 1, m = 70 * k; if (q < m) { ax += dx / q * (m - q) * 14; ay += dy / q * (m - q) * 14; } }
        d.vx = (d.vx + ax * dt) * Math.exp(-2.5 * dt); d.vy = (d.vy + ay * dt) * Math.exp(-2.5 * dt);
        d.x += d.vx * dt; d.y += d.vy * dt;
        if (dt) { d.trail.push([d.x, d.y]); if (d.trail.length > 34) d.trail.shift(); }
      }
      c.strokeStyle = 'rgba(10,16,48,.22)'; c.lineWidth = 1; c.beginPath();
      for (const d of ds.slice(1)) { c.moveTo(ds[0].x, ds[0].y); c.lineTo(d.x, d.y); }
      c.stroke();
      for (const d of ds) {
        for (let i = 1; i < d.trail.length; i++) { c.strokeStyle = `rgba(255,255,255,${i / 34 * .7})`; c.lineWidth = 2; c.beginPath(); c.moveTo(...d.trail[i - 1]); c.lineTo(...d.trail[i]); c.stroke(); }
        drone(d);
      }
    }
  });
  const go = e => { const b = cv.getBoundingClientRect(); aim = [e.clientX - b.left, e.clientY - b.top]; until = now + (e.pointerType === 'mouse' ? 3 : 7); if (still) placed = false; view.redraw(); };
  cv.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') go(e); });
  cv.addEventListener('click', go);
})();

/* Aether Apex: dawn ridges with a display you can switch off */
(() => {
  const cv = $('hud'), c = cv.getContext('2d'), btn = $('hud-toggle');
  let W, H, on = true, show = 1, look = 0, want = 0;
  const layers = [
    { y: .36, amp: .085, f: 2.1, s: 1.7, col: '#e2b9b4', m: 8 },
    { y: .47, amp: .10, f: 2.7, s: 5.2, col: '#a596c4', m: 16 },
    { y: .58, amp: .11, f: 2.3, s: 9.4, col: '#5f66b4', m: 28 },
    { y: .71, amp: .10, f: 2.9, s: 13.1, col: '#2c3b93', m: 44 },
    { y: .86, amp: .06, f: 2.2, s: 21.3, col: '#101a55', m: 66 }
  ];
  const hash = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  const noise = x => { const i = Math.floor(x), f = x - i; return hash(i) + (hash(i + 1) - hash(i)) * f; };
  const rise = (l, u) => { let a = 1, s = 0, x = u * l.f + l.s; for (let o = 0; o < 5; o++) { s += a * (noise(x) - .5); x = x * 2.17 + 3.3; a *= .47; } return s; };
  const unit = () => Math.max(W, 900);
  const yAt = (l, x) => H * l.y - rise(l, (x + look * l.m - W / 2) / unit() + 3) * H * l.amp * 2;
  const xOf = (l, f) => W / 2 + f * W - look * l.m;
  const tag = (text, x, y, col) => {
    c.font = `600 ${W < 600 ? 14 : 16}px Schibsted, sans-serif`; c.textBaseline = 'middle';
    const w = c.measureText(text).width, tx = clamp(x - w / 2, 14, W - w - 14);
    c.fillStyle = 'rgba(10,16,48,.88)'; c.beginPath(); c.roundRect(tx - 12, y - 16, w + 24, 32, 16); c.fill();
    c.fillStyle = col; c.fillText(text, tx, y + 1);
  };
  const marks = [
    { l: 3, f: -.33, text: 'Teammate', col: '#bfe0ff' },
    { l: 2, f: -.08, text: 'Teammate', col: '#bfe0ff' },
    { l: 2, f: .31, text: 'Unknown contact', col: '#ffb877', warn: true }
  ];
  const view = scene(cv, {
    resize(w, h, r) { W = w; H = h; c.setTransform(r, 0, 0, r, 0, 0); },
    draw(t, dt) {
      c.clearRect(0, 0, W, H);
      look += (want - look) * Math.min(1, dt * 4);
      show = still ? +on : clamp(show + (on ? dt : -dt) * 2.4, 0, 1);
      const sx = W * .62 - look * 4, sy = H * .33, g = c.createRadialGradient(sx, sy, 0, sx, sy, H * .4);
      g.addColorStop(0, 'rgba(255,250,238,1)'); g.addColorStop(.11, 'rgba(255,246,226,1)'); g.addColorStop(.13, 'rgba(255,226,180,.55)'); g.addColorStop(1, 'rgba(255,214,168,0)');
      c.fillStyle = g; c.fillRect(0, 0, W, H * .7);
      for (const l of layers) {
        c.fillStyle = l.col; c.beginPath(); c.moveTo(0, H + 1);
        for (let x = 0; x <= W + 3; x += 3) c.lineTo(x, yAt(l, x));
        c.lineTo(W + 3, H + 1); c.fill();
      }
      if (!show) return;
      c.globalAlpha = show;
      const near = layers[4], mid = layers[3], hx = xOf(mid, .13), hy = yAt(mid, hx), s0 = xOf(near, W < 600 ? -.02 : -.12), s1 = H * (W < 600 ? .79 : .9);
      c.strokeStyle = '#fff'; c.lineWidth = 3; c.lineCap = 'round'; c.setLineDash([2, 11]); c.lineDashOffset = still ? 0 : -t * 16;
      c.beginPath(); c.moveTo(s0, s1); c.bezierCurveTo(s0 + (hx - s0) * .6, s1 - H * .02, hx - (hx - s0) * .45, hy + (s1 - hy) * .4, hx, hy); c.stroke(); c.setLineDash([]);
      c.save(); c.translate(hx, hy - 16); c.fillStyle = '#fff'; c.beginPath();
      const z = 15; c.moveTo(0, -z); c.quadraticCurveTo(z * .1, -z * .1, z, 0); c.quadraticCurveTo(z * .1, z * .1, 0, z); c.quadraticCurveTo(-z * .1, z * .1, -z, 0); c.quadraticCurveTo(-z * .1, -z * .1, 0, -z); c.fill(); c.restore();
      tag('Way home', hx, hy - 54, '#fff');
      for (const m of marks) {
        const l = layers[m.l], x = xOf(l, m.f), y = yAt(l, x) - 4;
        c.strokeStyle = '#0a1030'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y - 10); c.lineTo(x, y - 40); c.stroke();
        c.fillStyle = m.col; c.strokeStyle = '#0a1030'; c.lineWidth = 3; c.beginPath();
        if (m.warn) { c.moveTo(x, y - 11); c.lineTo(x + 11, y); c.lineTo(x, y + 11); c.lineTo(x - 11, y); c.closePath(); } else c.arc(x, y, 8, 0, TAU);
        c.stroke(); c.fill();
        tag(m.warn && W < 600 ? 'Unknown' : m.text, x, y - 54, m.col);
      }
      c.globalAlpha = 1;
    }
  });
  btn.addEventListener('click', () => { on = !on; btn.textContent = on ? 'Turn display off' : 'Turn display on'; view.redraw(); });
  cv.parentElement.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') want = (e.clientX / innerWidth - .5) * 2; });
})();

/* Contact */
$('copy').addEventListener('click', async e => {
  const b = e.currentTarget, said = $('copy-said');
  let msg = 'Email address copied';
  try { await navigator.clipboard.writeText('jeffrey@gallardospace.dev'); }
  catch { getSelection().selectAllChildren(document.querySelector('.email')); msg = 'Address selected, copy it from there'; }
  b.textContent = said.textContent = msg;
  setTimeout(() => { b.textContent = 'Copy email address'; said.textContent = ''; }, 3000);
});
