/* One form — the slanted blade from the AATHLYTX mark — 1,240 times over.
 * Every scene is a function (blade index, local time) -> a solid. */
import { N } from "./units.js";

export const lin = (hex) => [16, 8, 0].map((s) => { const c = ((hex >> s) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export const C = { black: lin(0x2b2d30), lime: lin(0x9be22d), white: lin(0xf2f3f0) };
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
export const inOut = (k) => (k < 0.5 ? 8 * k ** 4 : 1 - (-2 * k + 2) ** 4 / 2);
export const spring = (x, f = 1, d = 5) => (x <= 0 ? 0 : 1 - Math.exp(-d * x) * Math.cos(x * f * Math.PI * 2));
export const hash = (i, s = 0) => { const v = Math.sin(i * 127.1 + s * 311.7 + 17.3) * 43758.5453; return v - Math.floor(v); };
const TAU = Math.PI * 2;
export const SLANT = 0.57; // the lean of the lime stride in the mark

/* blade: w × h, thin; glow 0 = black, 1 = lit */
function blade(o, x, y, z, w, h, shear = 0, glow = 0, th = 0.09) {
  o.p[0] = x; o.p[1] = y; o.p[2] = z; o.s[0] = w; o.s[1] = Math.max(0.01, h); o.s[2] = th; o.R = th * 0.45; o.e = 0.03; o.sh = shear;
  for (let j = 0; j < 3; j++) o.c[j] = mix(C.black[j], C.lime[j], glow); o.em = glow * 0.85; o.rough = 0.4; o.metal = 0.55 * (1 - glow);
}
/* orientation from a right vector and an up vector */
function basis(o, r, u) {
  const f = [r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]], tr = r[0] + u[1] + f[2], q = o.q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q[3] = s / 4; q[0] = (u[2] - f[1]) / s; q[1] = (f[0] - r[2]) / s; q[2] = (r[1] - u[0]) / s; }
  else if (r[0] > u[1] && r[0] > f[2]) { const s = Math.sqrt(1 + r[0] - u[1] - f[2]) * 2; q[3] = (u[2] - f[1]) / s; q[0] = s / 4; q[1] = (u[0] + r[1]) / s; q[2] = (f[0] + r[2]) / s; }
  else if (u[1] > f[2]) { const s = Math.sqrt(1 + u[1] - r[0] - f[2]) * 2; q[3] = (f[0] - r[2]) / s; q[0] = (u[0] + r[1]) / s; q[1] = s / 4; q[2] = (f[1] + u[2]) / s; }
  else { const s = Math.sqrt(1 + f[2] - r[0] - u[1]) * 2; q[3] = (r[1] - u[0]) / s; q[0] = (f[0] + r[2]) / s; q[1] = (f[1] + u[2]) / s; q[2] = s / 4; }
}
const yaw = (o, a) => { o.q[0] = 0; o.q[1] = Math.sin(a / 2); o.q[2] = 0; o.q[3] = Math.cos(a / 2); };

/* 0 — PRESENCE: one lit blade; the dark around it stands up */
export function seed(i, t, o) {
  if (i === 0) { const on = smooth(0.15, 0.6, t); blade(o, 0, 1.75, 0, 1.5, 3.5, SLANT, on, 0.3); return yaw(o, 0); }
  const r = 1.55 + Math.sqrt(i) * 0.62, a = i * 2.399963, u = t - 0.75 - r * 0.05, up = spring(u, 0.75, 3.6), h = up * (1.5 + 0.9 * Math.sin(r * 0.55 - t * 2.4));
  blade(o, Math.sin(a) * r, h / 2, Math.cos(a) * r, 0.62, h, SLANT); yaw(o, 0);
}

/* 1 — IDENTITY: a head of scales, read by a plane of light */
const track = (pts) => (v) => { let k = 0; while (k < pts.length - 2 && v > pts[k + 1][0]) k++; const [a, x] = pts[k], [b, y] = pts[k + 1]; return mix(x, y, smooth(a, b, v) * 0.5 + clamp((v - a) / (b - a)) * 0.5); };
const front = track([[0, 0.2], [0.13, 0.19], [0.19, 0.4], [0.235, 0.53], [0.28, 0.52], [0.31, 0.505], [0.345, 0.545], [0.37, 0.52], [0.395, 0.55], [0.43, 0.535], [0.52, 0.53], [0.575, 0.5], [0.635, 0.575], [0.74, 0.56], [0.85, 0.46], [0.94, 0.27], [1, 0.02]]);
const back = track([[0, 0.36], [0.2, 0.35], [0.36, 0.48], [0.58, 0.68], [0.74, 0.66], [0.88, 0.47], [0.96, 0.24], [1, 0.02]]);
const side = track([[0, 0.29], [0.14, 0.27], [0.21, 0.33], [0.29, 0.41], [0.42, 0.46], [0.56, 0.485], [0.7, 0.485], [0.83, 0.41], [0.94, 0.24], [1, 0.02]]);
const g = (x, s) => Math.exp(-((x / s) ** 2));
function skin(th, v) {
  const c = Math.cos(th), s = Math.sin(th), a = Math.abs(th), d = c > 0 ? front(v) : back(v);
  let z = d * Math.sign(c) * Math.abs(c) ** 0.82, x = side(v) * Math.sign(s) * Math.abs(s) ** 0.9;
  if (c > 0) {
    z += g(th, 0.13) * 0.19 * smooth(0.6, 0.465, v) * smooth(0.425, 0.455, v) + g(a - 0.2, 0.1) * 0.05 * g(v - 0.455, 0.025);
    z -= 0.105 * g(a - 0.42, 0.2) * g(v - 0.553, 0.036); z += 0.045 * g(a - 0.42, 0.26) * g(v - 0.618, 0.024);
    z += 0.04 * g(a - 0.75, 0.25) * g(v - 0.48, 0.05); z -= 0.03 * g(a - 0.55, 0.2) * g(v - 0.36, 0.06);
  }
  return [x * 14, 1 + v * 25, z * 15];
}
export const scanY = (t) => mix(28, 0, smooth(1.25, 2.55, t));
const nor = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
export function head(i, t, o) {
  const ring = Math.floor(i / 31), k = i % 31, v = (ring + 0.5) / 40, u = ((k + (ring % 2) * 0.5) / 31) * TAU - Math.PI, th = u - 0.55 * Math.sin(u), dth = (TAU / 31) * (1 - 0.55 * Math.cos(u));
  const p = skin(th, v), q = skin(th + 0.03, v), r = skin(th, Math.min(1, v + 0.012)), R = nor([q[0] - p[0], q[1] - p[1], q[2] - p[2]]); let U = nor([r[0] - p[0], r[1] - p[1], r[2] - p[2]]);
  const dot = U[0] * R[0] + U[1] * R[1] + U[2] * R[2]; U = nor(U.map((x, j) => x - dot * R[j]));
  const w = Math.hypot(...skin(th + dth / 2, v).map((x, j) => x - skin(th - dth / 2, v)[j]));
  const near = g(p[1] - scanY(t), 0.55) * (t > 1.2 && t < 2.6 ? 1 : 0), lift = near * 0.5 + 0.12 * Math.sin(t * 2 + v * 9);
  const nx = R[1] * U[2] - R[2] * U[1], nz = R[0] * U[1] - R[1] * U[0];
  blade(o, p[0] + nx * lift, p[1], p[2] + nz * lift, w * 0.92, 0.86, 0.25, near, 0.08); basis(o, R, U);
}

/* 2 — FLOOR: a landscape of attendance; every lit blade is a person */
const HOT = Array.from({ length: 9 }, (_, k) => [mix(-15, 15, hash(k, 1)), mix(-13, 13, hash(k, 2)), 2.6 + hash(k, 3) * 2.4, 0.5 + hash(k, 4) * 0.6]);
export function floor(i, t, o) {
  const x = ((i % 40) - 19.5) * 0.98, z = (Math.floor(i / 40) - 15) * 1.12, full = smooth(0.2, 2.6, t); let q = 0;
  for (let k = 0; k < 9; k++) { const [a, b, r, m] = HOT[k]; q += m * Math.exp(-((x - a - Math.sin(t * 0.9 + k) * 2.6) ** 2 + (z - b - Math.cos(t * 0.8 + k * 2) * 2.2) ** 2) / (r * r)); }
  q *= 0.35 + full; const h = 0.35 + 5.2 * q ** 1.35 + 0.12 * Math.sin(x * 0.7 + z * 0.5 - t * 3), lit = smooth(0, 0.05, q * 0.13 - 0.02 - hash(i, 8));
  blade(o, x, h / 2, z, 0.86, h, SLANT * 0.6, lit); yaw(o, 0);
}

/* 3 — IRON: a barbell of fins, opened up and inspected */
const PL = [[5.6, 9, 130, 1.25], [7.5, 9, 130, 1.25], [9.1, 6.2, 90, 0.95]]; // x, radius, fins, thickness
export function iron(i, t, o) {
  const open = inOut(clamp((t - 0.95) / 0.8)) * (1 - inOut(clamp((t - 2.45) / 0.6))), rot = t * 0.9, y0 = 11.5;
  if (i < 300) { const k = i % 10, j = Math.floor(i / 10), a = (k / 10) * TAU + rot; blade(o, (j - 14.5) * 1.2 * (1 + open * 0.35), y0 + Math.cos(a) * 0.72, Math.sin(a) * 0.72, 1.08, 0.4, 0, 0, 0.1); return basis(o, [1, 0, 0], [0, -Math.sin(a), Math.cos(a)]); }
  let k = i - 300; const s = k < 470 ? 1 : -1; k %= 470; let p = 0, rim = false;
  if (k < 350) { while (k >= PL[p][2]) k -= PL[p++][2]; } else { k -= 350; rim = true; p = Math.floor(k / 60); k %= 60; }
  const [px, R, n, th] = PL[p], a = (k / (rim ? 60 : n)) * TAU + rot * (p % 2 ? -1 : 1) * (0.4 + open), x = s * (px + open * (1.5 + p * 3.2)), ca = Math.cos(a), sa = Math.sin(a);
  if (rim) { blade(o, x, y0 + ca * (R + 0.12), sa * (R + 0.12), th * 1.15, ((R * TAU) / 60) * 0.9, 0, 0, 0.16); return basis(o, [1, 0, 0], [0, -sa, ca]); }
  const r0 = 1.5, sweep = ((t - 1.2) / 1.1) * TAU, ph = ((a % TAU) + TAU) % TAU, lit = s > 0 && p === 1 && t > 1.2 && t < 2.35 ? Math.exp(-(((((sweep - ph) % TAU) + TAU) % TAU) / 0.55)) : 0;
  blade(o, x, y0 + (ca * (R + r0)) / 2, (sa * (R + r0)) / 2, th, R - r0, 0, lit, 0.1); basis(o, [1, 0, 0], [0, ca, sa]);
}

/* 4 — GROWTH: a rising wing with one line of light along its crest */
export function growth(i, t, o) {
  const c = i % 124, l = Math.floor(i / 124), u = c / 123, x = (u - 0.5) * 38, d = Math.max(0, l - 1);
  const grow = smooth(0.1, 1.5, t - u * 0.7), H = (1.6 + 17 * u ** 1.9 + 1.1 * Math.sin(u * 21) * (0.3 + u)) * (0.25 + 0.75 * grow);
  if (l === 0) { const on = smooth(0, 0.25, t - 0.7 - u * 0.9); blade(o, x, H + 0.55, 0, 0.32, 0.34, 0, on, 0.5); return yaw(o, 0); }
  const h = H * (1 - d * 0.085) * (1 + 0.04 * Math.sin(t * 3 + d + u * 6)); blade(o, x, h / 2, -d * 1.25, 1.05, h, 0, 0, 0.12); yaw(o, Math.PI / 2 - 0.5);
}

/* 5 — MARK */
export const MARK = "M0 82 L41 5.5 Q50.5 -5 60 5.5 L102 82 H80.5 L57 27 L23 82 Z";
export const STRIDE_PATH = "M40.5 82 L55 56.5 Q56.5 54 59.2 54 H77.5 L63.2 79.5 Q61.7 82 59 82 Z";
export const MS = 0.21, MO = { x: -51 * 0.21, y: 27.4 }, WS = 0.21, WO = { x: -53.9 * 0.21, y: 6.4 };
let cells = null;
export function buildMark(inside) {
  const fill = (p) => { const out = []; for (let y = -3; y < 83; y += p * 1.6) for (let x = 0; x < 103; x += p * 0.62) { const s = inside("stride", x, y), m = !s && inside("mark", x, y); if (s || m) out.push([MO.x + x * MS, MO.y - y * MS, s ? 1 : 0, p * MS]); } return out; };
  const w = []; for (let y = 0.5; y < 10; y += 1) for (let x = 0.5; x < 108; x += 1) if (inside("word", x, y)) w.push([WO.x + x * WS, WO.y - y * WS, 0, 0]);
  let p = 1.2, m; do { p += 0.01; m = fill(p); } while (m.length + w.length > N);
  cells = [...m, ...w]; const extra = N - cells.length; for (let k = 0; k < extra; k++) cells.push([...m[Math.floor(hash(k, 3) * m.length)]]);
}
export const ignite = (t) => smooth(1.55, 2.15, t);
export function mark(i, t, o) {
  const [x, y, s, p] = cells[i], gone = smooth(1.5, 2, t - (x + 11) * 0.015), wd = p ? p * 0.62 : WS, h = p ? p * 1.6 : WS;
  const turn = (1 - smooth(0.4, 1.5, t - (x + 11) * 0.02)) * 1.3, lit = s * smooth(0.9, 1.4, t);
  blade(o, x, y, -gone * 0.8, wd * (0.94 - gone * 0.7), h * (0.96 - gone * 0.7), 0, lit, p ? 0.6 : 0.3); yaw(o, turn);
}
