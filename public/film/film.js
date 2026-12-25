import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { N, STRIDE, createUnits } from "./units.js";
import * as SC from "./scenes.js";
const { lin, clamp, mix, smooth, inOut, hash } = SC;

export const DURATION = 64;
/* start, layout, ground colour, how the previous object turns into this one */
export const SCENES = [
  { at: 0, fn: SC.keys, bg: 0xe4e4e0, env: 1 },
  { at: 8, fn: SC.terminal, bg: 0xff5416, env: 1, mode: "gather", dur: 1.25, spread: 0.9, wipe: [0, 2, 0] },
  { at: 16, fn: SC.floor, bg: 0x0b0c0d, env: 0.5, mode: "topple", dur: 1.15, spread: 0.55, wipe: [0, 17, 0] },
  { at: 24, fn: SC.dial, bg: 0xe4e4e0, env: 1, mode: "vortex", dur: 1.3, spread: 0.6, wipe: [0, 1, 0] },
  { at: 32, fn: SC.machine, bg: 0xc9ccce, env: 1, mode: "helix", dur: 1.25, spread: 0.7, wipe: [0, 4, 0] },
  { at: 40, fn: SC.belts, bg: 0xff5416, env: 1, mode: "unfold", dur: 1.1, spread: 0.7, wipe: [16, 8, 9] },
  { at: 46, fn: SC.plates, bg: 0x9be22d, env: 1, mode: "stream", dur: 1.0, spread: 0.3, wipe: [0, 8, 0] },
  { at: 52, fn: SC.mind, bg: 0x08090a, env: 0.55, mode: "spiral", dur: 1.3, spread: 0.7, wipe: [18, 20, 0] },
  { at: 57, fn: SC.mark, bg: 0xe9e9e6, env: 1, mode: "burst", dur: 1.25, spread: 0.55, wipe: [0, 14, 0] },
];
/* t, azimuth, elevation, distance, target xyz, aperture */
const CAM = [
  [0, 38, 12, 6.2, 0, 0.55, 0, 0.16], [1.5, 30, 18, 7, 0, 0.5, 0, 0.16], [2.7, 16, 30, 15, 0, 0.2, 0, 0.2], [4, -6, 40, 28, 0, 0, 0, 0.3], [6.4, -30, 46, 50, 0, 0, 0, 0.3], [8, -40, 36, 62, 0, 6, 0, 0.3],
  [9.8, -34, 7, 66, 0, 15.5, 0, 0.3], [11.6, -16, 4, 42, 0, 19, 1, 0.5], [13.2, 12, 3, 44, 0, 18, 1, 0.5], [14.6, 22, 7, 66, 0, 15.5, 0, 0.3], [16, 8, 14, 66, 0, 14, 0, 0.3],
  [17.6, 10, 44, 66, 0, 4, -3, 0.3], [19.6, 34, 26, 54, 0, 5, -2, 0.5], [21.6, 24, 21, 52, 0, 5, -2, 0.4], [23.4, 6, 30, 60, 0, 4, -3, 0.3],
  [24.9, 0, 66, 66, 0, 0, 0, 0.3], [26.6, -16, 40, 48, 0, 1.5, 4, 0.5], [28.6, 12, 21, 32, 0, 3, 6, 0.6], [30.4, 30, 38, 58, 0, 1, 0, 0.3], [32, 24, 46, 64, 0, 2, 0, 0.3],
  [33.6, 20, 9, 48, 0.5, 9.5, 0, 0.4], [35.2, -22, 7, 46, 1, 9, 0, 0.4], [37.2, -34, 15, 66, 1, 11, 0, 0.3], [39, 14, 8, 46, 10, 9.5, 5, 0.6], [40.2, 4, 17, 50, 6, 8, 3, 0.4],
  [41.8, -36, 24, 54, 0, 5, 0, 0.4], [43.6, 26, 17, 44, 2, 6, 5, 0.6], [45.6, 40, 26, 64, 0, 6, 0, 0.3],
  [47.5, 28, 12, 86, 0, 15, 0, 0.3], [49.4, -14, 8, 72, 0, 15, 0, 0.4], [51.4, -34, 22, 82, 0, 14, 0, 0.3],
  [53.4, -8, 6, 70, 0, 14, 0, 0.4], [55.6, 26, 4, 56, 0, 14, 0, 0.6], [57, 34, 3, 50, 0, 14.5, 0, 0.4], [59, 26, 5, 58, 0, 15.8, 0, 0.3], [61.2, 0, 0, 62, 0, 15.8, 0, 0.2], [64, 0, 0, 58, 0, 15.8, 0, 0.1],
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

  /* studio: softboxes, baked once into reflections */
  const studio = new THREE.Scene(); studio.background = new THREE.Color(0.34, 0.34, 0.35);
  const box = (x, y, z, w, h, v) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m); };
  box(0, 10, 0, 11, 7, 5); box(-10, 4, 4, 3, 11, 6); box(10, 3, -3, 2, 12, 4); box(0, 3, -11, 16, 1.4, 5); box(4, 2, 11, 7, 4, 1.4); box(0, -10, 0, 30, 30, 0.22);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(studio, 0.025).texture;

  const key = new THREE.DirectionalLight(0xffffff, 1.6), sky = new THREE.DirectionalLight(0xffffff, 0.8), hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0.35);
  for (const l of [key, sky]) { l.castShadow = true; l.shadow.mapSize.set(offline ? 1536 : 2048, offline ? 1536 : 2048); l.shadow.bias = -0.0006; l.shadow.normalBias = 0.05; l.shadow.radius = offline ? 2 : 3; scene.add(l, l.target); }
  scene.add(hemi);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.ShadowMaterial({ opacity: 0.3 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  /* seamless backdrop; colour changes grow out of the object as a keycap-shaped iris */
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
    uniforms: { a: { value: new THREE.Vector3() }, b: { value: new THREE.Vector3() }, c: { value: new THREE.Vector2() }, r: { value: 0 }, asp: { value: 1 }, rot: { value: 0 } },
    vertexShader: "varying vec2 p; void main(){ p=position.xy; gl_Position=vec4(position.xy,1.,1.); }",
    fragmentShader: `varying vec2 p; uniform vec3 a,b; uniform vec2 c; uniform float r,asp,rot;
      void main(){ vec2 q=(p-c)*vec2(asp,1.); float s=sin(rot),k=cos(rot); q=abs(mat2(k,-s,s,k)*q);
        float R=r*.45; float d=length(max(q-(r-R),0.))-R; float m=r<=0.?0.:1.-smoothstep(-.003,.003,d);
        vec3 col=mix(a,b,m); float v=length(p*vec2(.75,.9)-vec2(0.,.25)); col*=1.03-.13*v*v; gl_FragColor=vec4(col,1.); }` }));
  bg.renderOrder = -10; bg.frustumCulled = false; scene.add(bg);

  /* crisp logo that rises through the blocks */
  const logo = new THREE.Group(); scene.add(logo);
  const inside = {}; const ctx = document.createElement("canvas").getContext("2d");
  {
    const G = { A: "M0 10 L5.2 0 H7.2 L12.4 10 H9.8 L6.2 2.8 L2.6 10 Z", T: "M0 0 H10.3 V2 H6.2 V10 H4.1 V2 H0 Z", H: "M0 0 H2.1 V4 H8.6 V0 H10.7 V10 H8.6 V6 H2.1 V10 H0 Z", L: "M0 0 H2.1 V8 H8.5 V10 H0 Z", Y: "M0 0 H2.6 L5.75 4 L8.9 0 H11.5 L6.8 5.6 V10 H4.7 V5.6 Z", X: "M0 0 H2.7 L5.75 3.7 L8.8 0 H11.5 L7.1 5 L11.5 10 H8.8 L5.75 6.3 L2.7 10 H0 L4.4 5 Z" };
    const W = [["A", 0], ["A", 14.9], ["T", 28.4], ["H", 42.5], ["L", 58], ["Y", 67.6], ["T", 83], ["X", 96.3]];
    const p2 = Object.fromEntries(Object.entries(G).map(([k, d]) => [k, new Path2D(d)])), pm2 = new Path2D(SC.MARK), ps = new Path2D(SC.STRIDE_PATH);
    inside.f = (k, x, y) => k === "mark" ? ctx.isPointInPath(pm2, x, y) : k === "stride" ? ctx.isPointInPath(ps, x, y) : W.some(([g, o]) => ctx.isPointInPath(p2[g], x - o, y));
    const ink = new THREE.MeshStandardMaterial({ color: new THREE.Color(...SC.C.ink), roughness: 0.3, metalness: 0.1 }), lime = new THREE.MeshStandardMaterial({ color: new THREE.Color(...SC.C.lime), roughness: 0.32, emissive: new THREE.Color(...SC.C.lime), emissiveIntensity: 0.12 });
    const add = (d, mat, s, ox, oy, dx = 0, depth = 1.5) => { const L = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`);
      for (const p of L.paths) for (const sh of SVGLoader.createShapes(p)) { const g = new THREE.ExtrudeGeometry(sh, { depth: depth / s, curveSegments: 24, bevelEnabled: true, bevelSize: 0.07 / s, bevelThickness: 0.1 / s, bevelOffset: -0.07 / s, bevelSegments: 4 });
        g.scale(s, -s, s); const ix = g.index; if (ix) { for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 2)); ix.setX(i + 2, a); } } else { const q = g.attributes; for (const at of Object.values(q)) for (let i = 0; i < at.count; i += 3) for (let c = 0; c < at.itemSize; c++) { const j = i * at.itemSize + c, l = (i + 2) * at.itemSize + c, v = at.array[j]; at.array[j] = at.array[l]; at.array[l] = v; } g.computeVertexNormals(); }
        const m = new THREE.Mesh(g, mat); m.position.set(ox + dx * s, oy, -0.75); m.castShadow = m.receiveShadow = true; logo.add(m); } };
    add(SC.MARK, ink, SC.MS, SC.MO.x, SC.MO.y); add(SC.STRIDE_PATH, lime, SC.MS, SC.MO.x, SC.MO.y, 0, 1.75);
    for (const [g, o] of W) add(G[g], ink, SC.WS, SC.WO.x, SC.WO.y, o, 0.9);
  }
  SC.buildMark(inside.f);

  /* pair units between consecutive objects so each travels a sensible path */
  const mk = () => ({ p: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1], R: 0.1, e: 0.05, c: [1, 1, 1], rough: 0.5, metal: 0, em: 0 });
  const A = mk(), B = mk(), perm = [Int32Array.from({ length: N }, (_, i) => i)];
  const sorters = { gather: (p) => [p[2] - p[1], p[0]], topple: (p) => [p[2] - p[1], p[0]], vortex: (p) => [Math.hypot(p[0], p[2]), Math.atan2(p[0], p[2])], helix: (p) => [Math.atan2(p[0], p[2]), p[1]], unfold: (p) => [p[0], p[2]], stream: (p) => [p[0], p[1]], spiral: (p) => [p[1], Math.atan2(p[0], p[2])], burst: (p) => [p[1], p[0]] };
  const delays = [null];
  for (let s = 1; s < SCENES.length; s++) {
    const S = SCENES[s], prev = SCENES[s - 1], f = sorters[S.mode];
    const order = (fn, t, map) => { const v = []; for (let i = 0; i < N; i++) { fn(map ? map[i] : i, t, A); v.push([i, ...f(A.p)]); } v.sort((a, b) => a[1] - b[1]); const out = []; const step = 36; for (let k = 0; k < N; k += step) out.push(...v.slice(k, k + step).sort((a, b) => a[2] - b[2])); return out.map((x) => x[0]); };
    const pm3 = new Int32Array(N); let a = order(prev.fn, S.at - prev.at + 0.4, perm[s - 1]), b = order(S.fn, S.dur + S.spread, null);
    if (S.mode === "unfold") { // the treadmill belt *is* the conveyor
      const inv = new Int32Array(N); perm[s - 1].forEach((l, u) => (inv[l] = u)); for (let k = 0; k < 64; k++) pm3[inv[k]] = k;
      a = a.filter((u) => perm[s - 1][u] >= 64); b = b.filter((l) => l >= 64);
    }
    a.forEach((u, k) => (pm3[u] = b[k])); perm.push(pm3);
    const d = new Float32Array(N); let lo = 1e9, hi = -1e9;
    for (let i = 0; i < N; i++) { prev.fn(perm[s - 1][i], S.at - prev.at, A); S.fn(pm3[i], S.dur, B); const p = A.p, q = B.p;
      d[i] = { gather: Math.hypot(p[0], p[2]), topple: -p[1] * 1.0 + Math.abs(p[0]) * 0.3, vortex: -Math.hypot(p[0], p[2]), helix: Math.hypot(q[0], q[2]) * 0.4 + q[1], unfold: Math.abs(q[0]) + Math.abs(q[2]), stream: q[0], spiral: -p[1] + p[0] * 0.5, burst: hash(i, 7) * 10 + q[1] * 0.5 }[S.mode]; lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
    for (let i = 0; i < N; i++) d[i] = ((d[i] - lo) / (hi - lo)) * S.spread * 0.92 + hash(i, 13) * S.spread * 0.08;
    if (S.mode === "unfold") for (let i = 0; i < N; i++) if (pm3[i] < 64) d[i] *= 0.4;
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
        const k0 = clamp((lt - delays[s][i]) / S.dur), k = inOut(k0), hp = Math.sin(k * Math.PI), h = hash(i, 21);
        P0.fn(perm[s - 1][i], t - P0.at, A);
        const p = A.p, q = B.p; let x = mix(p[0], q[0], k), y = mix(p[1], q[1], k), z = mix(p[2], q[2], k), spin = 0;
        if (S.mode === "vortex" || S.mode === "helix" || S.mode === "spiral") {
          const r0 = Math.hypot(p[0], p[2]), r1 = Math.hypot(q[0], q[2]), a0 = Math.atan2(p[0], p[2]); let da = Math.atan2(q[0], q[2]) - a0; da = Math.atan2(Math.sin(da), Math.cos(da));
          const turn = S.mode === "vortex" ? Math.PI * 2 : S.mode === "helix" ? Math.PI : -Math.PI * 2, a = a0 + (da + turn) * k, r = mix(r0, r1, k) * (1 - hp * (S.mode === "vortex" ? 0.35 : 0.1));
          x = Math.sin(a) * r; z = Math.cos(a) * r; y += hp * (S.mode === "vortex" ? 5 + h * 5 : S.mode === "helix" ? 7 * (1 - r1 / 40) + h * 3 : 3); spin = S.mode === "vortex" ? 1 : 0;
        } else if (S.mode === "gather") { y += hp * (5 + h * 7); z += hp * 5; spin = 1; }
        else if (S.mode === "topple") { z += hp * (p[1] * 0.45); y += hp * 1.5; }
        else if (S.mode === "unfold") { y += hp * (3 + h * 4); }
        else if (S.mode === "stream") { y += hp * (10 + h * 8); spin = 1; }
        else if (S.mode === "burst") { const g = hp * (0.9 + h * 0.7); x += (x) * g; y += (y - 14) * g * 0.7; z += z * g + hp * 5; spin = 1; }
        o.p[0] = x; o.p[1] = y; o.p[2] = z;
        qv.fromArray(A.q); qw.fromArray(B.q); qv.slerp(qw, k);
        if (spin) { ax.set(h - 0.5, hash(i, 22) - 0.5, hash(i, 23) - 0.5).normalize(); qv.multiply(qs.setFromAxisAngle(ax, k * Math.PI * 2)); }
        qv.toArray(o.q);
        const big = Math.max(A.s[0], A.s[1], A.s[2]) > 6, sk = big ? smooth(0, 0.45, k) : smooth(0.1, 0.9, k); // solids keep their identity in flight, then settle into the new one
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
      const L = lods[rad < 9 ? 0 : rad < 45 ? 1 : 2], D = L.data, at = L.n++ * STRIDE;
      D[at] = o.p[0]; D[at + 1] = o.p[1]; D[at + 2] = o.p[2]; D[at + 3] = o.q[0]; D[at + 4] = o.q[1]; D[at + 5] = o.q[2]; D[at + 6] = o.q[3];
      D[at + 7] = o.s[0]; D[at + 8] = o.s[1]; D[at + 9] = o.s[2]; D[at + 10] = o.R; D[at + 11] = o.e; D[at + 12] = o.c[0]; D[at + 13] = o.c[1]; D[at + 14] = o.c[2]; D[at + 15] = o.em; D[at + 16] = o.rough; D[at + 17] = o.metal;
    }
    for (const l of lods) l.flush();
    const lk = t - 57; logo.visible = lk > 2; logo.scale.z = 0.02 + 0.98 * SC.spring(lk - 2.15, 1.1, 5);
    /* palette */
    const w = s > 0 ? clamp((lt - 0.25) / 1.05) : 0, u = bg.material.uniforms, ca = lin((P0 || S).bg), cb = lin(S.bg);
    u.a.value.set(...ca); u.b.value.set(...cb); u.r.value = s > 0 ? w * w * (3 - 2 * w) * 3.6 : 0; u.rot.value = (1 - w) * 1.1;
    const e = s > 0 ? mix(P0.env, S.env, w) : S.env; scene.environmentIntensity = 0.45 * e; key.intensity = 1.5 * mix(0.5, 1, e); sky.intensity = 0.75 * e; hemi.intensity = 0.3 * e;
    hemi.groundColor.setRGB(...[0, 1, 2].map((j) => mix(ca[j], cb[j], s > 0 ? w : 1)));
    return S;
  }

  /* post */
  const type = THREE.HalfFloatType, rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, ...o });
  let main, acc, b1, b2, W = 0, H = 0;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qsn = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; qsn.add(quad);
  const VS = "varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }", sm = (u, f, o = {}) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: "varying vec2 uv0; uniform sampler2D t;\n" + f, depthTest: false, depthWrite: false, ...o });
  const mAdd = sm({ t: { value: null }, w: { value: 1 } }, "uniform float w; void main(){ gl_FragColor=vec4(texture2D(t,uv0).rgb*w,w); }", { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const mBlur = sm({ t: { value: null }, d: { value: new THREE.Vector2() }, th: { value: 0 } }, "uniform vec2 d; uniform float th; void main(){ vec3 s=vec3(0.); float n=0.; for(int i=-8;i<=8;i++){ float w=exp(-float(i*i)/26.); s+=min(max(texture2D(t,uv0+d*float(i)).rgb-th,0.),vec3(3.))*w; n+=w; } gl_FragColor=vec4(s/n,1.); }");
  const mOut = sm({ t: { value: null }, b: { value: null }, seed: { value: 0 }, bl: { value: 0.5 } }, `uniform sampler2D b; uniform float seed,bl;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+seed)*43758.5453); }
    void main(){ vec3 c=texture2D(t,uv0).rgb+texture2D(b,uv0).rgb*bl; float s=.8, x=min(c.r,min(c.g,c.b)), o=x<.08?x-6.25*x*x:.04; c-=o*.5; float p=max(c.r,max(c.g,c.b)); if(p>=s){ float d=1.-s, n=1.-d*d/(p+d-s); c*=n/p; float g=1.-1./(.15*(p-n)+1.); c=mix(c,vec3(n),g); }
      c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c)); c+=(h(gl_FragCoord.xy)-.5)*.012; gl_FragColor=vec4(c,1.); }`);
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(qsn, qc); };
  function resize(w, h, dpr = 1) { renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); W = Math.round(w * dpr); H = Math.round(h * dpr); for (const r of [main, acc, b1, b2]) r?.dispose(); main = rt(W, H, { depthBuffer: true, samples: offline ? 0 : 4 }); acc = rt(W, H, { type: offline ? THREE.FloatType : type }); b1 = rt(W >> 2, H >> 2); b2 = rt(W >> 2, H >> 2); camera.aspect = w / h; }

  const view = { az: 0, el: 0, zoom: 1 }, tgt = new THREE.Vector3(), ld = new THREE.Vector3(), R1 = new THREE.Vector3(), U1 = new THREE.Vector3();
  function shoot(t, jx, jy, lens, lj) {
    const c = cam(t), az = ((c[0] + view.az) * Math.PI) / 180, el = (clamp(c[1] + view.el, 1, 86) * Math.PI) / 180, asp = camera.aspect, dist = c[2] * Math.max(1, 1.5 / asp) * view.zoom;
    tgt.set(c[3], c[4], c[5]); camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(tgt); if (camera.position.y < 0.9) camera.position.y = 0.9;
    camera.lookAt(tgt); camera.updateMatrixWorld();
    if (lens) { R1.setFromMatrixColumn(camera.matrixWorld, 0); U1.setFromMatrixColumn(camera.matrixWorld, 1); camera.position.addScaledVector(R1, lens[0] * c[6] * 0.55).addScaledVector(U1, lens[1] * c[6] * 0.55); camera.lookAt(tgt); }
    if (jx || jy) camera.setViewOffset(W, H, jx, jy, W, H); else camera.clearViewOffset(); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const ext = clamp(dist * 0.72, 9, 46);
    const place = (l, dx, dy, dz) => { ld.set(dx, dy, dz).normalize(); l.target.position.set(tgt.x, Math.min(tgt.y, 10), tgt.z); l.position.copy(l.target.position).addScaledVector(ld, 120); const s = l.shadow.camera; s.left = s.bottom = -ext; s.right = s.top = ext; s.near = 20; s.far = 230; s.updateProjectionMatrix(); l.target.updateMatrixWorld(); };
    place(key, -0.62 + lj[0] * 0.16, 1, 0.5 + lj[1] * 0.16);
    place(sky, lj[2] * 0.95 + (offline ? 0 : 0.15), 0.75, lj[3] * 0.95 + (offline ? 0 : -0.1));
  }
  function wipeCentre(S) { const u = bg.material.uniforms; u.asp.value = camera.aspect; if (S.wipe) { v3.set(...S.wipe).project(camera); u.c.value.set(v3.x, v3.y); } }
  function finish(tex, seed) { mBlur.uniforms.t.value = tex; mBlur.uniforms.th.value = 1.0; mBlur.uniforms.d.value.set(2.2 / (W >> 2), 0); pass(mBlur, b1); mBlur.uniforms.t.value = b1.texture; mBlur.uniforms.th.value = 0; mBlur.uniforms.d.value.set(0, 2.2 / (H >> 2)); pass(mBlur, b2); mOut.uniforms.t.value = tex; mOut.uniforms.b.value = b2.texture; mOut.uniforms.seed.value = seed; pass(mOut, null); }
  const ZERO = [0, 0, 0, 0];
  return {
    renderer, camera, view, field, resize, target: tgt,
    draw(t, dt) { shoot(t, 0, 0, null, ZERO); const S = layout(t, dt); wipeCentre(S); renderer.setRenderTarget(main); renderer.render(scene, camera); finish(main.texture, t % 1); },
    /* film quality: every sub-frame moves time, lens, pixel and lights a little,
     * giving true motion blur, depth of field, soft shadows and AA */
    still(t, n, shutter = 0.5 / 30) {
      renderer.setRenderTarget(acc); renderer.setClearColor(0, 0); renderer.clear(); mAdd.uniforms.w.value = 1 / n; renderer.autoClear = true;
      const g = (k, a, o) => (((k + 1) * a + o) % 1);
      for (let k = 0; k < n; k++) {
        const tt = clamp(t + ((k + 0.5) / n - 0.5) * shutter, 0, DURATION), r = Math.sqrt((k + 0.5) / n), a = k * 2.399963, sr = Math.sqrt(g(k, 0.7548777, 0.3)), sa = g(k, 0.5698403, 0.1) * Math.PI * 2;
        shoot(tt, g(k, 0.8191725, 0.5) - 0.5, g(k, 0.6710436, 0.5) - 0.5, [r * Math.cos(a), r * Math.sin(a)], [2 * g(k, 0.5545497, 0) - 1, 2 * g(k, 0.3075275, 0) - 1, sr * Math.cos(sa), sr * Math.sin(sa)]);
        const S = layout(tt, 0); wipeCentre(S); renderer.setRenderTarget(main); renderer.render(scene, camera);
        mAdd.uniforms.t.value = main.texture; renderer.autoClear = false; pass(mAdd, acc); renderer.autoClear = true;
      }
      finish(acc.texture, (t * 7.13) % 1);
    },
  };
}
