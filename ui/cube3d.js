// Cube 3D en verre à angles arrondis (WebGL minimal, sans dépendance) + repli Canvas 2D.
// Une "scène" = un canvas ; on lui donne la liste des cubes à dessiner à chaque image.
const VS = `attribute vec3 aPos;attribute vec3 aNrm;
uniform mat3 uRot;uniform vec2 uCenter;uniform float uSize;uniform vec2 uRes;uniform vec2 uSq;
varying vec3 vN;
void main(){
  vec3 p=uRot*aPos; vec3 n=uRot*aNrm; p.xy*=uSq;
  float D=uSize*6.0; float z=p.z*uSize*0.5; float k=D/(D-z);
  vec2 px=uCenter+vec2(p.x,-p.y)*uSize*0.5*k;
  gl_Position=vec4(px.x/uRes.x*2.0-1.0,1.0-px.y/uRes.y*2.0,0.0,1.0);
  vN=n;
}`;
// Verre "liquide" : reflet doux en haut, teinte qui s'épaissit vers le bas, liseré clair sur les bords
const FS = `precision mediump float;varying vec3 vN;
uniform vec3 uTint;uniform float uAlpha;uniform float uGlow;uniform float uBack;
void main(){
  vec3 n=normalize(vN); if(uBack>0.5) n=-n;
  float f=pow(1.0-clamp(n.z,0.0,1.0),2.0);
  vec3 L=normalize(vec3(-0.4,0.8,0.5)); float dif=max(dot(n,L),0.0);
  vec3 H=normalize(L+vec3(0.0,0.0,1.0)); float spec=pow(max(dot(n,H),0.0),36.0);
  float low=clamp(0.5-n.y*0.5,0.0,1.0);
  vec3 col=mix(uTint*0.9,vec3(1.0),0.18+0.62*f+0.25*dif)+uTint*0.25*low+spec*0.9+uGlow*0.2;
  float a=(0.2+0.5*f+0.3*spec+0.12*dif+0.1*low+uGlow*0.2)*uAlpha; if(uBack>0.5) a*=0.5;
  a=clamp(a,0.0,1.0); gl_FragColor=vec4(col*a,a);
}`;
const VS_I = `attribute vec2 aP;attribute vec2 aUV;
uniform mat3 uRot;uniform vec2 uCenter;uniform float uSize;uniform vec2 uRes;uniform float uZ;uniform float uQ;uniform vec2 uSq;
varying vec2 vUV;
void main(){
  vec3 p=uRot*vec3(aP*uQ,uZ); p.xy*=uSq;
  float D=uSize*6.0; float z=p.z*uSize*0.5; float k=D/(D-z);
  vec2 px=uCenter+vec2(p.x,-p.y)*uSize*0.5*k;
  gl_Position=vec4(px.x/uRes.x*2.0-1.0,1.0-px.y/uRes.y*2.0,0.0,1.0); vUV=aUV;
}`;
const FS_I = `precision mediump float;varying vec2 vUV;uniform sampler2D uTex;uniform float uA;
void main(){ vec4 c=texture2D(uTex,vUV); float a=c.a*uA; gl_FragColor=vec4(c.rgb*a/max(c.a,0.0001),a); }`;
// ombre au sol : quad à plat
const VS_Q = `attribute vec2 aP;attribute vec2 aUV;uniform vec2 uC;uniform vec2 uS;uniform vec2 uRes;varying vec2 vUV;
void main(){ vec2 px=uC+aP*uS; gl_Position=vec4(px.x/uRes.x*2.0-1.0,1.0-px.y/uRes.y*2.0,0.0,1.0); vUV=aUV; }`;

function sh(gl, type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
function prog(gl, vs, fs) {
  const p = gl.createProgram(); gl.attachShader(p, sh(gl, gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, vs.includes('aPos') ? 'aPos' : 'aP'); gl.bindAttribLocation(p, 1, vs.includes('aNrm') ? 'aNrm' : 'aUV');
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p;
}
// Cube arrondi : sommets denses dans les zones arrondies, un seul grand quad plat au milieu (≈1 450 triangles)
function roundedCube(r = 0.36, bandSeg = 5) {
  const pos = [], nrm = [], idx = [], inner = 1 - r, T = [];
  for (let i = 0; i <= bandSeg; i++) T.push(-1 + r * i / bandSeg);
  for (let i = 0; i <= bandSeg; i++) T.push(inner + r * i / bandSeg);
  const n = T.length; let base = 0;
  for (const [a, b, c, s] of [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]]) {
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const p = [0, 0, 0]; p[a] = T[i]; p[b] = T[j]; p[c] = s;
      const q = p.map(v => Math.max(-inner, Math.min(inner, v))), d = p.map((v, k) => v - q[k]), l = Math.hypot(...d) || 1, nn = d.map(v => v / l);
      pos.push(q[0] + nn[0] * r, q[1] + nn[1] * r, q[2] + nn[2] * r); nrm.push(...nn);
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) {
      const k0 = base + i * n + j, k1 = k0 + 1, k2 = k0 + n, k3 = k2 + 1;
      for (const t of [[k0, k1, k2], [k1, k3, k2]]) {
        const A = t.map(k => pos.slice(k * 3, k * 3 + 3)), e1 = A[1].map((v, m) => v - A[0][m]), e2 = A[2].map((v, m) => v - A[0][m]);
        const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], nr = t.map(k => nrm.slice(k * 3, k * 3 + 3)), av = [0, 1, 2].map(m => nr[0][m] + nr[1][m] + nr[2][m]);
        idx.push(...(cr[0] * av[0] + cr[1] * av[1] + cr[2] * av[2] > 0 ? t : [t[0], t[2], t[1]]));
      }
    }
    base += n * n;
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
}
const rotM = (rx, ry) => { // R = Rx * Ry, colonne-major
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
  return new Float32Array([cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy]);
};

export class CubeStage {
  constructor(canvas, icons, onReady) {
    this.c = canvas; this.ok = false; this.tex = {}; this.imgs = {}; this.onReady = onReady || (() => {}); this.q = 1; this.maxPx = 1.6e6;
    const forced = /[?&]nogl\b/.test(location.search);
    const gl = forced ? null : canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'low-power' });
    if (gl) {
      try {
        this.gl = gl; this.pc = prog(gl, VS, FS); this.pi = prog(gl, VS_I, FS_I); this.pq = prog(gl, VS_Q, FS_I.replace('uA', 'uA'));
        const m = roundedCube(); this.n = m.idx.length;
        const buf = (t, d) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
        this.bp = buf(gl.ARRAY_BUFFER, m.pos); this.bn = buf(gl.ARRAY_BUFFER, m.nrm); this.bi = buf(gl.ELEMENT_ARRAY_BUFFER, m.idx);
        this.bq = buf(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 1, 1, -1, 1, 1, -1, 1, 0, 0, 1, 1, 1, 0]));
        const U = (p, names) => Object.fromEntries(names.map(n => [n, gl.getUniformLocation(p, n)]));
        this.u = { c: U(this.pc, ['uRot', 'uCenter', 'uSize', 'uRes', 'uSq', 'uTint', 'uAlpha', 'uGlow', 'uBack']), i: U(this.pi, ['uRot', 'uCenter', 'uSize', 'uRes', 'uSq', 'uZ', 'uQ', 'uTex', 'uA']), q: U(this.pq, ['uC', 'uS', 'uRes', 'uTex', 'uA']) };
        // texture d'ombre (dégradé radial)
        const sc = document.createElement('canvas'); sc.width = sc.height = 64; const x = sc.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
        g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
        this.shadow = this.mkTex(sc); this.ok = true;
      } catch (e) { console.warn('WebGL indisponible, repli 2D', e); this.gl = null; }
    }
    if (!this.gl) { this.ctx = canvas.getContext('2d'); this.ok = !!this.ctx; this.flat = true; }
    this.loadIcons(icons || {});
  }
  mkTex(src) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
  }
  loadIcons(map) {
    for (const [k, svg] of Object.entries(map)) {
      const img = new Image();
      img.onload = () => {
        this.imgs[k] = img;
        if (this.gl) { const c = document.createElement('canvas'); c.width = c.height = 192; c.getContext('2d').drawImage(img, 0, 0, 192, 192); this.tex[k] = this.mkTex(c); }
        this.onReady();
      };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }
  }
  resize() {
    let dpr = Math.min(2, window.devicePixelRatio || 1) * this.q; const cw = this.c.clientWidth, ch = this.c.clientHeight;
    if (cw * ch * dpr * dpr > this.maxPx) dpr = Math.sqrt(this.maxPx / (cw * ch)); // plafond de pixels (petits GPU)
    const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
    if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; }
    return w / (cw || 1);
  }
  // items : [{icon, tint:[r,g,b], x, y, size (px CSS), rx, ry (rad), alpha, glow, sq:[sx,sy], lift}]  (ordre = arrière → avant)
  draw(items) {
    if (!this.ok) return; const dpr = this.resize(), W = this.c.width, H = this.c.height; if (!this.c.clientWidth || !this.c.clientHeight) return;
    if (this.flat) return this.draw2d(items, dpr, W, H);
    const gl = this.gl;
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
    for (const it of items) {
      const R = rotM(it.rx, it.ry), size = it.size * dpr, ctr = [it.x * dpr, it.y * dpr], al = it.alpha ?? 1;
      gl.disable(gl.CULL_FACE); this.drawShadow(it, size, ctr, W, H, al);
      gl.useProgram(this.pc); const u = this.u.c;
      gl.uniformMatrix3fv(u.uRot, false, R); gl.uniform2f(u.uCenter, ctr[0], ctr[1]); gl.uniform1f(u.uSize, size); gl.uniform2f(u.uRes, W, H); gl.uniform2f(u.uSq, ...(it.sq || [1, 1]));
      gl.uniform3f(u.uTint, ...it.tint); gl.uniform1f(u.uAlpha, al); gl.uniform1f(u.uGlow, it.glow || 0);
      if (!(this.noBack || document.body.dataset.ui === 'ds')) { this.bindCube(); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.uniform1f(u.uBack, 1); gl.drawElements(gl.TRIANGLES, this.n, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.CULL_FACE); this.icon(it, R, size, ctr, W, H, -1, 0.2 * al); }
      gl.useProgram(this.pc); this.bindCube(); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.uniform1f(u.uBack, 0); gl.drawElements(gl.TRIANGLES, this.n, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.CULL_FACE); this.icon(it, R, size, ctr, W, H, 1, al);
    }
  }
  bindCube() {
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.bp); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bn); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bi);
  }
  bindQuad() { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.bq); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8); }
  drawShadow(it, size, ctr, W, H, al) {
    const gl = this.gl, lift = (it.lift || 0) * size; gl.useProgram(this.pq); const u = this.u.q; this.bindQuad();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadow); gl.uniform1i(u.uTex, 0);
    gl.uniform2f(u.uC, ctr[0], ctr[1] + size * 0.62 + Math.max(0, lift) * 0.5); gl.uniform2f(u.uS, size * 0.62, size * 0.15); gl.uniform2f(u.uRes, W, H);
    gl.uniform1f(u.uA, 0.5 * al * (1 - Math.min(0.6, Math.max(0, lift) / size)));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  icon(it, R, size, ctr, W, H, z, a) {
    const gl = this.gl, t = this.tex[it.icon]; if (!t) return;
    gl.useProgram(this.pi); const u = this.u.i; this.bindQuad();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u.uTex, 0);
    gl.uniformMatrix3fv(u.uRot, false, R); gl.uniform2f(u.uCenter, ctr[0], ctr[1]); gl.uniform1f(u.uSize, size); gl.uniform2f(u.uRes, W, H); gl.uniform2f(u.uSq, ...(it.sq || [1, 1]));
    gl.uniform1f(u.uZ, z * 1.012); gl.uniform1f(u.uQ, 0.56); gl.uniform1f(u.uA, a);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // Repli sans WebGL : carré de verre arrondi + icône (sans rotation)
  draw2d(items, dpr, W, H) {
    const x = this.ctx; x.clearRect(0, 0, W, H);
    for (const it of items) {
      const s = it.size * dpr * 0.9, cx = it.x * dpr, cy = it.y * dpr, r = s * 0.24, [R, G, B] = it.tint.map(v => Math.round(v * 255));
      x.save(); x.globalAlpha = it.alpha ?? 1; x.translate(cx, cy);
      x.fillStyle = 'rgba(0,0,0,.25)'; x.beginPath(); x.ellipse(0, s * 0.62, s * 0.5, s * 0.1, 0, 0, 7); x.fill();
      const g = x.createLinearGradient(0, -s / 2, 0, s / 2); g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(1, `rgba(${R},${G},${B},.55)`);
      x.fillStyle = g; x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = Math.max(1, s * 0.03); x.beginPath(); x.roundRect(-s / 2, -s / 2, s, s, r); x.fill(); x.stroke();
      const im = this.imgs[it.icon]; if (im) x.drawImage(im, -s * 0.3, -s * 0.3, s * 0.6, s * 0.6);
      x.restore();
    }
  }
}
