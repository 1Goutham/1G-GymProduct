import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { N, STRIDE, createUnits } from "./units.js";
import * as SC from "./scenes.js";
const { lin, clamp, mix, smooth, inOut } = SC;

export const DURATION = 18;
/* start, layout, and how the previous object flows into this one:
 * turn = orbit around the axis, lift = arc height, flip = half-turns of each blade */
export const SCENES = [
  { at: 0, fn: SC.seed },
  { at: 2.4, fn: SC.head, dur: 1.0, spread: 0.55, turn: 1, lift: 2, flip: 1, key: (p) => [p[1], Math.atan2(p[0], p[2])], from: (p) => [Math.hypot(p[0], p[2]), Math.atan2(p[0], p[2])], delay: (p, q) => q[1] },
  { at: 5.6, fn: SC.floor, dur: 1.0, spread: 0.6, turn: 0, lift: 3, flip: 1, key: (p) => [p[2], p[0]], from: (p) => [-p[1], p[0]], delay: (p) => -p[1] },
  { at: 8.4, fn: SC.iron, dur: 1.0, spread: 0.6, turn: 0, lift: 1.5, flip: 2, key: (p) => [p[0], Math.atan2(p[1] - 11.5, p[2])], delay: (p) => Math.abs(p[0]) + p[2] * 0.4 },
  { at: 11.6, fn: SC.growth, dur: 1.0, spread: 0.55, turn: 0, lift: 2, flip: 1, key: (p) => [p[0], p[2]], delay: (p, q) => q[0] },
  { at: 14.0, fn: SC.mark, dur: 1.1, spread: 0.55, turn: 0, lift: 0, flip: 1, key: (p) => [p[0], p[1]], delay: (p, q) => q[1] - q[0] * 0.6 },
];
/* t, azimuth, elevation, distance, target xyz, aperture */
const CAM = [
  [0, 32, 7, 9.5, 0, 1.7, 0, 0.1], [0.9, 26, 9, 11, 0, 1.7, 0, 0.12], [2.3, 4, 27, 40, 0, 1.5, 0, 0.2],
  [3.5, -28, 5, 56, 0, 13.5, 0, 0.2], [4.6, 24, 3, 47, 0, 14.5, 0, 0.25], [5.7, 48, 9, 54, 0, 12, 0, 0.2],
  [7, 34, 21, 47, 0, 2.5, 0, 0.3], [8.3, 12, 15, 45, 0, 3, 0, 0.3],
  [9.6, -30, 8, 56, 0, 11, 0, 0.2], [10.7, -52, 12, 62, 1, 11, 0, 0.3], [11.7, -26, 9, 58, 0, 10, 0, 0.2],
  [13, 20, 5, 54, 1, 8.5, -2, 0.25], [14, 32, 7, 56, 0, 10, 0, 0.2], [15.4, 16, 3, 60, 0, 15.8, 0, 0.2], [16.6, 0, 0, 62, 0, 15.8, 0, 0.1], [18, 0, 0, 59, 0, 15.8, 0, 0.1],
];
function cam(t) { // Catmull-Rom on uneven keys
  let i = 0; while (i < CAM.length - 2 && t >= CAM[i + 1][0]) i++;
  const a = CAM[i], b = CAM[i + 1], z = CAM[i - 1] || a, c = CAM[i + 2] || b, h = b[0] - a[0], u = clamp((t - a[0]) / h), u2 = u * u, u3 = u2 * u, out = [];
  for (let k = 1; k < 8; k++) {
    const slope = (p, q, r) => { const s0 = q === p ? 0 : (q[k] - p[k]) / (q[0] - p[0]), s1 = r === q ? 0 : (r[k] - q[k]) / (r[0] - q[0]); return s0 * s1 <= 0 ? 0 : (2 * s0 * s1) / (s0 + s1); };
    out.push((2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * h * slope(z, a, b) + (-2 * u3 + 3 * u2) * b[k] + (u3 - u2) * h * slope(a, b, c));
  }
  return out;
}

export function createFilm(canvas, { offline = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: offline, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = offline ? THREE.BasicShadowMap : THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
  const lods = [createUnits(3, 2), createUnits(6, 3), createUnits(16, 5)]; for (const l of lods) scene.add(l.mesh);

  /* a dark room with a few thin strips of light: black is drawn by what it reflects */
  const studio = new THREE.Scene(); studio.background = new THREE.Color(0.006, 0.006, 0.007);
  const strip = (x, y, z, w, h, v) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v * 1.04), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m); };
  strip(-10, 3, -2.5, 2, 14, 15); strip(10, 3, -4, 2.6, 14, 17); strip(0, 10, -2, 12, 2.4, 8); strip(-7, 5, 8, 2.2, 7, 3.2); strip(6, 1, 9, 0.6, 9, 3);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(studio, 0.012).texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.05; key.shadow.radius = 3; scene.add(key, key.target);
  const glow = new THREE.PointLight(new THREE.Color(...SC.C.lime), 0, 0, 1.7); scene.add(glow);

  /* polished floor: the scene drawn again, upside down, under dark glass */
  const mirror = lods.map((l) => { const m = new THREE.Mesh(l.mesh.geometry, l.mesh.material); m.scale.y = -1; m.frustumCulled = false; scene.add(m); return m; });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.ShaderMaterial({ transparent: true, uniforms: { bg: { value: new THREE.Vector3(...lin(0x060607)) }, res: { value: new THREE.Vector2(1, 1) } },
    vertexShader: "varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }",
    fragmentShader: "varying vec3 w; uniform vec3 bg; uniform vec2 res; void main(){ vec2 p=gl_FragCoord.xy/res*2.-1.; float d=length((p-vec2(0.,.12))*vec2(.95,.8)); gl_FragColor=vec4(bg+vec3(.0125,.013,.0145)*exp(-d*d*3.2), mix(.84,1.,smoothstep(14.,46.,length(w.xz)))); }" })); ground.rotation.x = -Math.PI / 2; ground.renderOrder = 5; scene.add(ground);
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { bg: { value: new THREE.Vector3(...lin(0x060607)) } },
    vertexShader: "varying vec2 p; void main(){ p=position.xy; gl_Position=vec4(position.xy,1.,1.); }", fragmentShader: "varying vec2 p; uniform vec3 bg; void main(){ float d=length((p-vec2(0.,.12))*vec2(.95,.8)); gl_FragColor=vec4(bg+vec3(.0125,.013,.0145)*exp(-d*d*3.2),1.); }" }));
  bg.renderOrder = -10; bg.frustumCulled = false; scene.add(bg);

  /* crisp logo that rises through the blocks */
  const logo = new THREE.Group(); scene.add(logo);
  const inside = {}; const ctx = document.createElement("canvas").getContext("2d");
  {
    const G = { A: "M0 10 L5.2 0 H7.2 L12.4 10 H9.8 L6.2 2.8 L2.6 10 Z", T: "M0 0 H10.3 V2 H6.2 V10 H4.1 V2 H0 Z", H: "M0 0 H2.1 V4 H8.6 V0 H10.7 V10 H8.6 V6 H2.1 V10 H0 Z", L: "M0 0 H2.1 V8 H8.5 V10 H0 Z", Y: "M0 0 H2.6 L5.75 4 L8.9 0 H11.5 L6.8 5.6 V10 H4.7 V5.6 Z", X: "M0 0 H2.7 L5.75 3.7 L8.8 0 H11.5 L7.1 5 L11.5 10 H8.8 L5.75 6.3 L2.7 10 H0 L4.4 5 Z" };
    const W = [["A", 0], ["A", 14.9], ["T", 28.4], ["H", 42.5], ["L", 58], ["Y", 67.6], ["T", 83], ["X", 96.3]];
    const p2 = Object.fromEntries(Object.entries(G).map(([k, d]) => [k, new Path2D(d)])), pm2 = new Path2D(SC.MARK), ps = new Path2D(SC.STRIDE_PATH);
    inside.f = (k, x, y) => k === "mark" ? ctx.isPointInPath(pm2, x, y) : k === "stride" ? ctx.isPointInPath(ps, x, y) : W.some(([g, o]) => ctx.isPointInPath(p2[g], x - o, y));
    const ink = new THREE.MeshStandardMaterial({ color: new THREE.Color(...SC.C.black), roughness: 0.3, metalness: 0.4, emissive: new THREE.Color(...SC.C.white), emissiveIntensity: 0 }), lime = new THREE.MeshStandardMaterial({ color: new THREE.Color(...SC.C.lime), roughness: 0.32, emissive: new THREE.Color(...SC.C.lime), emissiveIntensity: 0.12 });
    const add = (d, mat, s, ox, oy, dx = 0, depth = 1.5) => { const L = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`);
      for (const p of L.paths) for (const sh of SVGLoader.createShapes(p)) { const g = new THREE.ExtrudeGeometry(sh, { depth: depth / s, curveSegments: 24, bevelEnabled: true, bevelSize: 0.07 / s, bevelThickness: 0.1 / s, bevelOffset: -0.07 / s, bevelSegments: 4 });
        g.scale(s, -s, s); const ix = g.index; if (ix) { for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 2)); ix.setX(i + 2, a); } } else { const q = g.attributes; for (const at of Object.values(q)) for (let i = 0; i < at.count; i += 3) for (let c = 0; c < at.itemSize; c++) { const j = i * at.itemSize + c, l = (i + 2) * at.itemSize + c, v = at.array[j]; at.array[j] = at.array[l]; at.array[l] = v; } g.computeVertexNormals(); }
        const m = new THREE.Mesh(g, mat); m.position.set(ox + dx * s, oy, -0.75); logo.add(m); } }; logo.userData = { ink, lime };
    add(SC.MARK, ink, SC.MS, SC.MO.x, SC.MO.y); add(SC.STRIDE_PATH, lime, SC.MS, SC.MO.x, SC.MO.y, 0, 1.75);
    for (const [g, o] of W) add(G[g], ink, SC.WS, SC.WO.x, SC.WO.y, o, 0.9);
  }
  SC.buildMark(inside.f);

  /* pair blades between consecutive objects so each travels a short, laminar path */
  const mk = () => ({ p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1], R: 0.1, e: 0.05, c: [1, 1, 1], rough: 0.5, metal: 0, em: 0, sh: 0 });
  const A = mk(), B = mk(), perm = [Int32Array.from({ length: N }, (_, i) => i)], delays = [null];
  for (let s = 1; s < SCENES.length; s++) {
    const S = SCENES[s], prev = SCENES[s - 1];
    const order = (fn, t, map, f) => { const v = []; for (let i = 0; i < N; i++) { fn(map ? map[i] : i, t, A); v.push([i, ...f(A.p)]); } v.sort((a, b) => a[1] - b[1]); const out = []; for (let k = 0; k < N; k += 31) out.push(...v.slice(k, k + 31).sort((a, b) => a[2] - b[2])); return out.map((x) => x[0]); };
    const a = order(prev.fn, S.at - prev.at + 0.4, perm[s - 1], S.from || S.key), b = order(S.fn, S.dur + S.spread, null, S.key), pm3 = new Int32Array(N); a.forEach((u, k) => (pm3[u] = b[k])); perm.push(pm3);
    const d = new Float32Array(N); let lo = 1e9, hi = -1e9;
    for (let i = 0; i < N; i++) { prev.fn(perm[s - 1][i], S.at - prev.at, A); S.fn(pm3[i], S.dur, B); d[i] = S.delay(A.p, B.p); lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
    for (let i = 0; i < N; i++) d[i] = ((d[i] - lo) / (hi - lo)) * S.spread;
    delays.push(d);
  }

  const qv = new THREE.Quaternion(), qw = new THREE.Quaternion(), qs = new THREE.Quaternion(), ax = new THREE.Vector3(), v3 = new THREE.Vector3();
  const push = new Float32Array(N * 3), field = { on: false, o: new THREE.Vector3(), d: new THREE.Vector3(0, 0, 1), shocks: [] };
  function layout(t, dt) {
    let s = 0; while (s < SCENES.length - 1 && t >= SCENES[s + 1].at) s++;
    const S = SCENES[s], P0 = SCENES[s - 1], lt = t - S.at, px = H / (2 * Math.tan((camera.fov * Math.PI) / 360)), eye = camera.position,  moving = s > 0 && lt < S.dur + S.spread;
    for (const l of lods) l.n = 0;
    for (let i = 0; i < N; i++) {
      S.fn(perm[s][i], lt, B); const o = B;
      if (moving) {
        const k0 = clamp((lt - delays[s][i]) / S.dur), k = inOut(k0), hp = Math.sin(k * Math.PI);
        P0.fn(perm[s - 1][i], t - P0.at, A);
        const p = A.p, q = B.p; let x = mix(p[0], q[0], k), z = mix(p[2], q[2], k); const y = mix(p[1], q[1], k) + hp * S.lift;
        if (S.turn) { const r = mix(Math.hypot(p[0], p[2]), Math.hypot(q[0], q[2]), k), a0 = Math.atan2(p[0], p[2]); let da = Math.atan2(q[0], q[2]) - a0; da = Math.atan2(Math.sin(da), Math.cos(da)); const a = a0 + (da + S.turn * Math.PI * 2) * k; x = Math.sin(a) * r; z = Math.cos(a) * r; }
        o.p[0] = x; o.p[1] = y; o.p[2] = z;
        /* a blade is the same from both sides, so half-turns open and close like louvres */
        qv.fromArray(A.q); qw.fromArray(B.q); qv.slerp(qw, k); if (S.flip) qv.multiply(qs.setFromAxisAngle(ax.set(0, 1, 0), k * Math.PI * S.flip)); qv.toArray(o.q); o.sh = mix(A.sh, B.sh, k) + hp * SC.SLANT * 0.8;
        const sk = smooth(0.1, 0.9, k);
        for (let j = 0; j < 3; j++) { o.s[j] = Math.exp(mix(Math.log(A.s[j]), Math.log(B.s[j]), sk)); o.c[j] = mix(A.c[j], B.c[j], sk); }
        o.R = mix(A.R, B.R, sk); o.e = mix(A.e, B.e, sk); o.rough = mix(A.rough, B.rough, sk); o.metal = mix(A.metal, B.metal, sk); o.em = mix(A.em, B.em, sk);
      }
      if (!offline) { // the viewer's hand
        const small = Math.max(o.s[0], o.s[1], o.s[2]) < 5; let fx = 0, fy = 0, fz = 0;
        if (small) {
          if (field.on) { v3.set(o.p[0], o.p[1], o.p[2]).sub(field.o); const l = v3.dot(field.d); v3.addScaledVector(field.d, -l); const r = v3.length() || 1e-3, w = Math.exp(-((r / field.rad) ** 2)) * field.rad * 0.55; fx = (v3.x / r) * w - field.d.x * w * 0.5; fy = (v3.y / r) * w - field.d.y * w * 0.5; fz = (v3.z / r) * w - field.d.z * w * 0.5; }
          for (const sh of field.shocks) { v3.set(o.p[0], o.p[1], o.p[2]).sub(sh.p); const r = v3.length() || 1e-3, u = sh.age - r / 30; if (u > 0) { const w = Math.sin(u * 11) * Math.exp(-u * 4) * 3.2 * Math.exp(-r / 22); fx += (v3.x / r) * w; fy += (Math.abs(v3.y / r) + 0.5) * w; fz += (v3.z / r) * w; } }
        }
        const g = 1 - Math.exp(-dt * 11), j = i * 3; push[j] += (fx - push[j]) * g; push[j + 1] += (fy - push[j + 1]) * g; push[j + 2] += (fz - push[j + 2]) * g;
        o.p[0] += push[j]; o.p[1] += push[j + 1]; o.p[2] += push[j + 2];
      }
      const rad = (Math.min(o.R, o.s[0] / 2, o.s[2] / 2) * px) / Math.max(1, Math.hypot(o.p[0] - eye.x, o.p[1] - eye.y, o.p[2] - eye.z));
      const L = lods[rad < 7 ? 0 : rad < 30 ? 1 : 2], D = L.data, at = L.n++ * STRIDE;
      D[at] = o.p[0]; D[at + 1] = o.p[1]; D[at + 2] = o.p[2]; D[at + 3] = o.q[0]; D[at + 4] = o.q[1]; D[at + 5] = o.q[2]; D[at + 6] = o.q[3];
      D[at + 7] = o.s[0]; D[at + 8] = o.s[1]; D[at + 9] = o.s[2]; D[at + 10] = o.R; D[at + 11] = o.e; D[at + 12] = o.c[0]; D[at + 13] = o.c[1]; D[at + 14] = o.c[2]; D[at + 15] = o.em; D[at + 16] = o.rough; D[at + 17] = o.metal; D[at + 18] = o.sh;
    }
    for (const l of lods) l.flush();
    const lk = t - 14, ig = SC.ignite(lk); logo.visible = lk > 1.5; logo.scale.z = 0.02 + 0.98 * smooth(1.5, 2.1, lk); logo.userData.ink.emissiveIntensity = ig * 0.8; logo.userData.lime.emissiveIntensity = 0.45 + 0.4 * Math.exp(-(((lk - 2.1) / 0.3) ** 2));
    lods.forEach((l, k) => (mirror[k].visible = l.n > 0));
    /* the light itself travels: strips circle the object for the whole film */
    scene.environmentRotation.set(0, sun + Math.sin(t * 0.8) * 0.45, 0); scene.environmentIntensity = 1.15 * smooth(0.3, 1.8, t); key.intensity = 2.2 * smooth(0.6, 2, t);
    const G = [[0, 0.6, 2.4, 3.5, 5], [0.6, 0, 2.2, 1.2, 26], [2.4, 0, 6, 0, 30], [3.6, 0, 28, 9, 0], [3.8, 0, 26, 9, 170], [4.8, 0, 4, 9, 170], [5.1, 0, 2, 6, 0], [6.4, 0, 6, 0, 30], [8, 0, 8, 0, 90], [9, 0, 11, 0, 0], [9.9, 14, 12, 4, 130], [10.7, 14, 12, 4, 110], [11.1, 10, 12, 2, 0], [12.6, 6, 8, 3, 20], [13.8, 16, 17, 3, 110], [14.8, 4, 12, 5, 30], [16.2, 2, 13, 5, 50], [18, 2, 13, 5, 34]];
    let gi = 0; while (gi < G.length - 2 && t >= G[gi + 1][0]) gi++; const ga = G[gi], gb = G[gi + 1], gk = smooth(ga[0], gb[0], t); glow.position.set(mix(ga[1], gb[1], gk), mix(ga[2], gb[2], gk), mix(ga[3], gb[3], gk)); glow.intensity = mix(ga[4], gb[4], gk);
    return S;
  }

  /* post */
  const type = THREE.HalfFloatType, rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, ...o });
  let main, acc, b1, b2, W = 0, H = 0;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qsn = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; qsn.add(quad);
  const VS = "varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }", sm = (u, f, o = {}) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: "varying vec2 uv0; uniform sampler2D t;\n" + f, depthTest: false, depthWrite: false, ...o });
  const mAdd = sm({ t: { value: null }, w: { value: 1 } }, "uniform float w; void main(){ gl_FragColor=vec4(texture2D(t,uv0).rgb*w,w); }", { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const mBlur = sm({ t: { value: null }, d: { value: new THREE.Vector2() }, th: { value: 0 } }, "uniform vec2 d; uniform float th; void main(){ vec3 s=vec3(0.); float n=0.; for(int i=-8;i<=8;i++){ float w=exp(-float(i*i)/26.); vec3 q=texture2D(t,uv0+d*float(i)).rgb; float m=max(q.r,max(q.g,q.b)); s+=min(q*max(m-th,0.)/max(m,1e-4),vec3(2.))*w; n+=w; } gl_FragColor=vec4(s/n,1.); }");
  const mOut = sm({ t: { value: null }, b: { value: null }, seed: { value: 0 }, bl: { value: 0.3 } }, `uniform sampler2D b; uniform float seed,bl;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+seed)*43758.5453); }
    void main(){ vec3 c=texture2D(t,uv0).rgb+texture2D(b,uv0).rgb*bl; float s=.8, x=min(c.r,min(c.g,c.b)), o=x<.08?x-6.25*x*x:.04; c-=o*.5; float p=max(c.r,max(c.g,c.b)); if(p>=s){ float d=1.-s, n=1.-d*d/(p+d-s); c*=n/p; float g=1.-1./(.15*(p-n)+1.); c=mix(c,vec3(n),g); }
      c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c)); c+=(h(gl_FragCoord.xy)-.5)*.009; gl_FragColor=vec4(c,1.); }`);
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(qsn, qc); };
  function resize(w, h, dpr = 1) { renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); W = Math.round(w * dpr); H = Math.round(h * dpr); for (const r of [main, acc, b1, b2]) r?.dispose(); main = rt(W, H, { depthBuffer: true, samples: offline ? 0 : 4 }); acc = rt(W, H, { type: offline ? THREE.FloatType : type }); b1 = rt(W >> 2, H >> 2); b2 = rt(W >> 2, H >> 2); camera.aspect = w / h; ground.material.uniforms.res.value.set(W, H); }

  let sun = 0; const view = { az: 0, el: 0, zoom: 1 }, tgt = new THREE.Vector3(), ld = new THREE.Vector3(), R1 = new THREE.Vector3(), U1 = new THREE.Vector3();
  function shoot(t, jx, jy, lens, lj) {
    const c = cam(t), az = ((c[0] + view.az) * Math.PI) / 180, el = (clamp(c[1] + view.el, 1, 86) * Math.PI) / 180, asp = camera.aspect; sun = az; const dist = c[2] * Math.max(1, 1.5 / asp) * view.zoom;
    tgt.set(c[3], c[4], c[5]); camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(tgt); if (camera.position.y < 0.9) camera.position.y = 0.9;
    camera.lookAt(tgt); camera.updateMatrixWorld();
    if (lens) { R1.setFromMatrixColumn(camera.matrixWorld, 0); U1.setFromMatrixColumn(camera.matrixWorld, 1); camera.position.addScaledVector(R1, lens[0] * c[6] * 1).addScaledVector(U1, lens[1] * c[6]); camera.lookAt(tgt); }
    if (jx || jy) camera.setViewOffset(W, H, jx, jy, W, H); else camera.clearViewOffset(); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const ext = clamp(dist * 0.72, 9, 46);
    const place = (l, dx, dy, dz) => { ld.set(dx, dy, dz).normalize(); l.target.position.set(tgt.x, Math.min(tgt.y, 10), tgt.z); l.position.copy(l.target.position).addScaledVector(ld, 120); const s = l.shadow.camera; s.left = s.bottom = -ext; s.right = s.top = ext; s.near = 20; s.far = 230; s.updateProjectionMatrix(); l.target.updateMatrixWorld(); };
    { const a = az - 1.25 + lj[0] * 0.12; place(key, Math.sin(a), 0.85 + lj[1] * 0.12, Math.cos(a)); }
  }
  function finish(tex, seed) { mBlur.uniforms.t.value = tex; mBlur.uniforms.th.value = 0.6; mBlur.uniforms.d.value.set(2.2 / (W >> 2), 0); pass(mBlur, b1); mBlur.uniforms.t.value = b1.texture; mBlur.uniforms.th.value = 0; mBlur.uniforms.d.value.set(0, 2.2 / (H >> 2)); pass(mBlur, b2); mOut.uniforms.t.value = tex; mOut.uniforms.b.value = b2.texture; mOut.uniforms.seed.value = seed; pass(mOut, null); }
  const ZERO = [0, 0, 0, 0];
  return {
    renderer, camera, view, field, resize, target: tgt,
    draw(t, dt) { shoot(t, 0, 0, null, ZERO); layout(t, dt); renderer.setRenderTarget(main); renderer.render(scene, camera); finish(main.texture, t % 1); },
    /* film quality: every sub-frame moves time, lens, pixel and lights a little,
     * giving true motion blur, depth of field, soft shadows and AA */
    still(t, n, shutter = 0.5 / 30) {
      renderer.setRenderTarget(acc); renderer.setClearColor(0, 0); renderer.clear(); mAdd.uniforms.w.value = 1 / n; renderer.autoClear = true;
      const g = (k, a, o) => (((k + 1) * a + o) % 1);
      for (let k = 0; k < n; k++) {
        const tt = clamp(t + ((k + 0.5) / n - 0.5) * shutter, 0, DURATION), r = Math.sqrt((k + 0.5) / n), a = k * 2.399963, sr = Math.sqrt(g(k, 0.7548777, 0.3)), sa = g(k, 0.5698403, 0.1) * Math.PI * 2;
        shoot(tt, g(k, 0.8191725, 0.5) - 0.5, g(k, 0.6710436, 0.5) - 0.5, [r * Math.cos(a), r * Math.sin(a)], [2 * g(k, 0.5545497, 0) - 1, 2 * g(k, 0.3075275, 0) - 1, sr * Math.cos(sa), sr * Math.sin(sa)]);
        layout(tt, 0); renderer.setRenderTarget(main); renderer.render(scene, camera);
        mAdd.uniforms.t.value = main.texture; renderer.autoClear = false; pass(mAdd, acc); renderer.autoClear = true;
      }
      finish(acc.texture, (t * 7.13) % 1);
    },
  };
}
