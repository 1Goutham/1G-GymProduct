/* Every scene is a function (unit index, local time) -> a solid. No clips, no
 * cuts: the film only ever interpolates between two of these. */
import { N } from "./units.js";

export const lin = (hex) => [16, 8, 0].map((s) => { const c = ((hex >> s) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export const C = { white: lin(0xe9e9e5), alu: lin(0xc9cacc), grey: lin(0x9b9c9e), dark: lin(0x2a2b2d), ink: lin(0x121314), lime: lin(0x9be22d), orange: lin(0xff4f14), glass: lin(0x060607) };
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
export const inOut = (k) => (k < 0.5 ? 16 * k ** 5 : 1 - (-2 * k + 2) ** 5 / 2);
export const spring = (x, f = 2.2, d = 5) => (x <= 0 ? 0 : 1 - Math.exp(-d * x) * Math.cos(x * f * Math.PI * 2));
export const hash = (i, s = 0) => { const v = Math.sin(i * 127.1 + s * 311.7 + 17.3) * 43758.5453; return v - Math.floor(v); };
const TAU = Math.PI * 2;

/* setters */
const P = (o, x, y, z) => { o.p[0] = x; o.p[1] = y; o.p[2] = z; };
const S = (o, x, y, z, R = 0.1, e = 0.05) => { o.s[0] = x; o.s[1] = y; o.s[2] = z; o.R = R; o.e = e; };
const K = (o, c, rough = 0.45, metal = 0, em = 0) => { o.c[0] = c[0]; o.c[1] = c[1]; o.c[2] = c[2]; o.rough = rough; o.metal = metal; o.em = em; };
const mixC = (o, c, k) => { for (let j = 0; j < 3; j++) o.c[j] = mix(o.c[j], c[j], k); };
const Q = (o, ax, ay, az, a) => { const h = Math.sin(a / 2); o.q[0] = ax * h; o.q[1] = ay * h; o.q[2] = az * h; o.q[3] = Math.cos(a / 2); };
const mulQ = (o, ax, ay, az, a) => { // o.q = o.q * axisangle
  const h = Math.sin(a / 2), bx = ax * h, by = ay * h, bz = az * h, bw = Math.cos(a / 2), [x, y, z, w] = o.q;
  o.q[0] = w * bx + x * bw + y * bz - z * by; o.q[1] = w * by - x * bz + y * bw + z * bx;
  o.q[2] = w * bz + x * by - y * bx + z * bw; o.q[3] = w * bw - x * bx - y * by - z * bz;
};
const FRONT = (o) => Q(o, 1, 0, 0, Math.PI / 2); // local up -> +z
/* limb between two points, local y along the segment */
function limb(o, a, b, w) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-4;
  P(o, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  S(o, w, L + w * 0.9, w, w / 2, w / 2);
  const ax = dz / L, az = -dx / L, m = Math.hypot(ax, az);
  if (m < 1e-5) Q(o, 1, 0, 0, dy < 0 ? Math.PI : 0); else Q(o, ax / m, 0, az / m, Math.acos(clamp(dy / L, -1, 1)));
}
/* ground dots: the quiet unit used when a scene needs fewer parts */
function dot(o, x, z, h = 0, c = C.grey) { P(o, x, 0.06 + h / 2, z); S(o, 0.26, 0.12 + h, 0.26, 0.13, 0.05); K(o, c, 0.5); }

/* 0 ─ KEYS ─────────────────────────────────────────────────────────── */
const HERO = 15 * 40 + 20;
export function keys(i, t, o) {
  const x = (i % 40) - 20, z = Math.floor(i / 40) - 15, d = Math.hypot(x, z);
  const rip = (t0, amp) => { const u = t - t0 - d / 11; return u < 0 ? 0 : -amp * Math.sin(u * 9) * Math.exp(-u * 3.2) * Math.exp(-d * 0.035); };
  const kind = hash(i, 1);
  let y = 0.3 + rip(1.5, 0.75) + rip(4, 1.5);
  if (i === HERO) y -= 0.34 * (smooth(1.36, 1.5, t) - smooth(1.6, 1.78, t) + smooth(3.86, 4, t) - smooth(4.1, 4.3, t));
  P(o, x, y, z);
  const round = kind > 0.93;
  S(o, 0.9, 0.62, 0.9, round ? 0.45 : 0.2, 0.09);
  Q(o, 1, 0, 0, 0);
  const f = clamp((t - 4.05 - d / 12) / 0.62);
  if (i === HERO) K(o, C.lime, 0.38, 0, 0.12);
  else {
    const dir = Math.atan2(z, x);
    Q(o, Math.sin(dir), 0, -Math.cos(dir), inOut(f) * Math.PI);
    o.p[1] += Math.sin(f * Math.PI) * 1.15;
    if (f < 0.5) K(o, round ? C.dark : kind < 0.1 ? C.grey : kind < 0.11 ? C.orange : C.white, 0.42);
    else { K(o, C.ink, 0.34); if (kind > 0.965 || (kind > 0.5 && kind < 0.515)) K(o, C.lime, 0.38, 0, 0.25); }
  }
}

/* 1 ─ TERMINAL ──────────────────────────────────────────────────────── */
const G = (u, v, cu, cv, su, sv) => Math.exp(-(((u - cu) / su) ** 2) - ((v - cv) / sv) ** 2);
function relief(u, v, yaw) {
  const e = 1 - (u / 0.7) ** 2 - ((v - 0.12) / 0.98) ** 2;
  let h = 0;
  if (v < -0.62) h = Math.max(h, 0.42 * Math.sqrt(Math.max(0, 1 - (u / 0.34) ** 2)));
  if (v < -0.98) h = Math.max(h, 0.5 * Math.sqrt(Math.max(0, 1 - (u / 1.02) ** 2 - ((v + 1.5) / 0.52) ** 2)));
  if (e > 0) {
    h = Math.max(h, 0.3 + 0.62 * Math.sqrt(e));
    const w = u - yaw * 0.26;
    h += 0.42 * G(w, v, 0, -0.03, 0.12, 0.16) + 0.2 * G(w, v, 0, 0.17, 0.075, 0.2);
    h -= 0.26 * (G(w, v, -0.27, 0.22, 0.14, 0.085) + G(w, v, 0.27, 0.22, 0.14, 0.085));
    h += 0.12 * (G(w, v, -0.27, 0.39, 0.2, 0.07) + G(w, v, 0.27, 0.39, 0.2, 0.07));
    h += 0.17 * G(w, v, 0, -0.33, 0.17, 0.05) + 0.17 * G(w, v, 0, -0.45, 0.14, 0.05) - 0.08 * G(w, v, 0, -0.39, 0.2, 0.025);
    h += 0.13 * G(w, v, 0, -0.67, 0.18, 0.1);
  }
  return Math.max(0, h);
}
const seg = (px, py, ax, ay, bx, by) => { const k = clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)); return Math.hypot(px - ax - k * (bx - ax), py - ay - k * (by - ay)); };
export function terminal(i, t, o) {
  FRONT(o);
  if (i < 720) {
    const c = i % 24, r = Math.floor(i / 24), u = (c - 11.5) / 11.5, v = (r - 14.5) / 11.5;
    const scan = mix(-1.5, 1.5, smooth(2.2, 4.4, t)), up = smooth(0.7, 2.2, t - Math.abs(v) * 0.25);
    const ok = smooth(4.7, 5.2, t - Math.hypot(u, v) * 0.22);
    const yaw = Math.sin(t * 1.15) * 0.55, f0 = relief(u, v, yaw), face = f0 * 3.1 * up;
    // relief lighting: a raking key from the upper left keeps the features legible head-on
    const shade = clamp(0.6 + (relief(u + 0.07, v - 0.07, yaw) - relief(u - 0.07, v + 0.07, yaw)) * 1.5 - 1.5 * (G(u - yaw * 0.26, v, -0.27, 0.21, 0.13, 0.07) + G(u - yaw * 0.26, v, 0.27, 0.21, 0.13, 0.07)) * 0.42 - 0.5 * G(u - yaw * 0.26, v, 0, -0.39, 0.2, 0.035), 0.04, 1);
    const tick = smooth(0.2, 0.13, Math.min(seg(u, v, -0.55, 0, -0.14, -0.42), seg(u, v, -0.14, -0.42, 0.6, 0.45)));
    const pop = tick * 1.5 * spring(t - 4.9 - (u + 1) * 0.18, 1.8, 5);
    const h = mix(face, pop, ok) + 0.16;
    P(o, c * 0.6 - 6.9, 19.6 + (r - 14.5) * 0.6, 1.75 + h / 2);
    S(o, 0.5, h, 0.5, 0.25, 0.1);
    const lit = clamp(face / 0.5);
    K(o, C.dark, 0.4); mixC(o, C.white, lit * shade * (1 - ok)); mixC(o, C.lime, tick * ok);
    const s = Math.exp(-(((v - scan) / 0.09) ** 2)) * (t > 2.1 && t < 4.6 ? 1 : 0);
    mixC(o, C.lime, s); o.em = s * 1.5 + tick * ok * 0.35;
    return;
  }
  let k = i - 720;
  if (k === 0) { P(o, 0, 16, 0); S(o, 17.4, 2.6, 30.4, 3, 0.45); return K(o, C.white, 0.36, 0.05); }
  if (k === 1) { P(o, 0, 19.6, 1.25); S(o, 15.4, 0.7, 20, 1.7, 0.2); return K(o, C.glass, 0.12); }
  if (k === 2) { P(o, 5, 5.2, 2.1); S(o, 4.6, 2, 4.6, 2.3, 0.28); return K(o, C.alu, 0.25, 0.9); }
  if (k === 3) { const a = 0.7 - spring(t - 4.9, 1.6, 4) * 2.4; P(o, 5 + Math.sin(a) * 1.35, 5.2 + Math.cos(a) * 1.35, 3.12); S(o, 0.34, 0.14, 1.3, 0.16, 0.05); mulQ(o, 0, 1, 0, -a); return K(o, C.lime, 0.4, 0, 0.3); }
  if (k < 7) { const p = k === 4 ? smooth(4.6, 4.75, t) - smooth(4.95, 5.2, t) : 0; P(o, 1.1, 6.9 - (k - 4) * 1.75, 1.6 - p * 0.3); S(o, 1.35, 0.9, 1.35, 0.3, 0.12); return K(o, k === 4 ? C.orange : k === 5 ? C.dark : C.grey, 0.4); }
  if (k < 57) { k -= 7; P(o, -6.6 + (k % 10) * 0.62, 6.9 - Math.floor(k / 10) * 0.82, 1.32); S(o, 0.36, 0.1, 0.36, 0.18, 0.03); return K(o, C.ink, 0.7); }
  if (k === 57) { P(o, 0, 0.35, 0.4); Q(o, 0, 1, 0, 0); S(o, 12, 0.7, 7, 3, 0.2); return K(o, C.alu, 0.3, 0.85); }
  k -= 58; // 462 floor dots, rippling with the scan
  const a = k * 2.39996, r = 10.5 + Math.sqrt(k) * 1.02, w = Math.max(0, Math.sin(r * 0.8 - t * 5)) ** 6;
  dot(o, Math.cos(a) * r, Math.sin(a) * r, w * 1.1, C.dark); Q(o, 0, 1, 0, 0); mixC(o, C.lime, w * smooth(4.8, 5.4, t));
}

/* 2 ─ FLOOR ─────────────────────────────────────────────────────────── */
const ZONES = [[-15, -15, -2, -7, 0.24], [1, -15, 15, -5, 0.3], [-15, -4, -2, 4, 0.2], [1, -2, 9, 5, 0.12], [-15, 7, -2, 15, 0.14]];
const ZN = [...ZONES.slice(0, 4), [11, -2, 15, 5, 0.05], ZONES[4], [1, 8, 15, 15, 0.1]];
const zoneAt = (x, z) => ZN.findIndex((q) => x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3]);
const curve = (h) => 0.06 + 0.56 * Math.exp(-((h - 6.9) ** 2) / 3.6) + 0.14 * Math.exp(-((h - 12.6) ** 2) / 4) + 0.86 * Math.exp(-((h - 19.1) ** 2) / 3.6);
const PEOPLE = 87;
const crowd = { t: NaN, x: new Float32Array(PEOPLE), z: new Float32Array(PEOPLE), on: new Float32Array(PEOPLE), n: 0, heat: new Float32Array(961) };
export function floorCount(t) { return Math.round(clamp(curve(mix(5, 19.1, smooth(0.8, 6.6, t))) / 0.92) * PEOPLE); }
function runCrowd(t) {
  if (crowd.t === t) return; crowd.t = t;
  crowd.n = clamp(curve(mix(5, 19.1, smooth(0.8, 6.6, t))) / 0.92) * PEOPLE;
  for (let j = 0; j < PEOPLE; j++) {
    const spot = (n) => { let r = hash(j, 40 + n), k = 0; for (; k < ZN.length - 1; k++) { r -= ZN[k][4]; if (r < 0) break; } const q = ZN[k]; return [mix(q[0] + 0.7, q[2] - 0.7, hash(j, 60 + n)), mix(q[1] + 0.7, q[3] - 0.7, hash(j, 80 + n))]; };
    const ph = t / 2.6 + hash(j, 5), n = Math.floor(ph), k = smooth(0.35, 0.95, ph - n), a = spot(n), b = spot(n + 1);
    crowd.x[j] = mix(a[0], b[0], k); crowd.z[j] = mix(a[1], b[1], k); crowd.on[j] = clamp(crowd.n - j);
  }
  for (let i = 0; i < 961; i++) {
    const x = (i % 31) - 15, z = Math.floor(i / 31) - 15; let s = 0;
    for (let j = 0; j < PEOPLE; j++) if (crowd.on[j] > 0) { const d = (crowd.x[j] - x) ** 2 + (crowd.z[j] - z) ** 2; if (d < 14) s += crowd.on[j] * Math.exp(-d / 3); }
    crowd.heat[i] = s;
  }
}
const FONT = ["01110100011000110001100011000101110", "00100011000010000100001000010001110", "01110100010000100110010001000011111", "01110100010000100110000011000101110", "00010001100101010010111110001000010", "11111100001111000001000011000101110", "01110100001000011110100011000101110", "11111000010001000100010000100001000", "01110100011000101110100011000101110", "01110100011000101111000010000101110"];
const tileH = (x, z) => { const xi = clamp(Math.round(x), -15, 15) + 15, zi = clamp(Math.round(z), -15, 15) + 15; return 0.35 + Math.min(2.4, crowd.heat[zi * 31 + xi] * 0.62); };
export function floor(i, t, o) {
  runCrowd(t); Q(o, 0, 1, 0, 0);
  if (i < 961) {
    const x = (i % 31) - 15, z = Math.floor(i / 31) - 15, inside = zoneAt(x, z) >= 0, q = crowd.heat[i];
    const h = inside ? 0.35 + Math.min(2.4, q * 0.62) : 0.12;
    P(o, x, h / 2, z); S(o, 0.92, h, 0.92, 0.18, 0.06); K(o, inside ? C.dark : C.ink, 0.42, 0.1);
    if (inside) { const k = smooth(0.35, 2.6, q); mixC(o, C.lime, k); o.em = k * 0.32; }
    return;
  }
  let k = i - 961;
  if (k < 2 * PEOPLE) {
    const j = k >> 1, on = crowd.on[j], x = crowd.x[j], z = crowd.z[j], b = tileH(x, z) + (1 - on) * -2;
    const s = Math.max(0.02, on);
    if (k & 1) { P(o, x, b + 1.62, z); S(o, 0.56 * s, 0.56 * s, 0.56 * s, 0.28, 0.28); } else { P(o, x, b + 0.62, z); S(o, 0.74 * s, 1.25 * s, 0.74 * s, 0.37, 0.37); }
    return K(o, C.white, 0.4, 0, 0.08);
  }
  k -= 2 * PEOPLE; // counter, 3 digits of 5×7 pins
  const d = Math.floor(k / 35), c = (k % 35) % 5, r = Math.floor((k % 35) / 5), str = String(floorCount(t)).padStart(3, "0");
  const on = FONT[+str[d]][r * 5 + c] === "1" && !(d === 0 && str[0] === "0");
  FRONT(o); P(o, -10.4 + d * 8 + c * 1.2, 12.4 - r * 1.2, -18.5 + (on ? 0.5 : 0)); S(o, 1.02, on ? 1.2 : 0.3, 1.02, 0.3, 0.1);
  K(o, on ? C.white : C.dark, 0.4, 0, on ? 0.55 : 0);
}

/* 3 ─ DIAL ──────────────────────────────────────────────────────────── */
export const dialAngle = (t) => { let a = 0; for (let k = 0; k < 5; k++) a += spring(t - 1.5 - k, 2.4, 7); return a * (TAU / 12); };
export function dial(i, t, o) {
  const rot = dialAngle(t), sel = Math.round((dialAngle(t) / TAU) * 12) % 12;
  const at = (r, a, y) => P(o, Math.sin(a) * r, y, Math.cos(a) * r);
  Q(o, 0, 1, 0, 0);
  if (i === 0) { P(o, 0, 2.4, 0); S(o, 13, 3.6, 13, 6.5, 0.5); return K(o, C.white, 0.3, 0.1); }
  if (i === 1) { P(o, 0, 4.25, 0); S(o, 10.6, 0.5, 10.6, 5.3, 0.18); return K(o, C.alu, 0.22, 0.95); }
  if (i === 2) { at(3.6, 0, 4.62); S(o, 0.55, 0.3, 2.6, 0.27, 0.08); return K(o, C.lime, 0.4, 0, 0.35); }
  if (i === 3) { P(o, 0, 0.3, 0); S(o, 15, 0.6, 15, 7.5, 0.2); return K(o, C.ink, 0.4); }
  let k = i - 4;
  if (k < 90) { const a = (k / 90) * TAU + rot * 1; at(6.62, a, 2.3); Q(o, 0, 1, 0, a); S(o, 0.2, 2.7, 0.34, 0.09, 0.05); return K(o, C.grey, 0.4, 0.3); }
  k -= 90;
  if (k < 36) {
    const j = Math.floor(k / 3), a = (j / 12) * TAU - rot, s = j === sel ? smooth(1, 1.4, t) : 0, busy = hash(j, 9) > 0.55;
    const y = 0.45 + s * 1.5, c = j === sel ? C.lime : busy ? C.ink : C.white;
    if (k % 3 === 0) { at(10.4, a, y); S(o, 3.7, 0.9, 3.7, 1.85, 0.18); K(o, C.white, 0.36); mixC(o, C.lime, s); if (!s && busy) mixC(o, C.dark, 1); o.em = s * 0.15; }
    else if (k % 3 === 1) { at(10.4, a, y + 1.5); S(o, 1.9, 2.2, 1.3, 0.65, 0.65); Q(o, 0, 1, 0, a); K(o, busy && !s ? C.grey : C.ink, 0.4); }
    else { at(10.4, a, y + 3.25); S(o, 1.2, 1.3, 1.2, 0.6, 0.6); K(o, busy && !s ? C.grey : C.ink, 0.4); }
    return;
  }
  k -= 36;
  if (k < 720) { // 12 schedules, 12 × 5 slots each
    const j = Math.floor(k / 60), q = k % 60, c = q % 12, r = Math.floor(q / 12), a = ((j + (c - 5.5) / 12.8) / 12) * TAU - rot;
    const free = hash(Math.floor(c / 2) + j * 7, 20 + r) > 0.56, s = j === sel ? smooth(1, 1.5, t - c * 0.02) : 0, R = 13.6 + r * 1.15, w = (R * TAU) / 12 / 12.8;
    const h = 0.3 + (free ? s * (0.9 + 0.5 * Math.sin(t * 5 + c * 0.6)) : 0);
    at(R, a, h / 2); Q(o, 0, 1, 0, a); S(o, w * 0.8, h, 0.92, 0.12, 0.06);
    K(o, free ? C.white : C.dark, 0.42); if (free) { mixC(o, C.lime, s); o.em = s * 0.25; }
    return;
  }
  k -= 720;
  if (k < 240) { const a = (k / 240) * TAU, big = k % 20 === 0; at(20.4 + (big ? 0.4 : 0), a, 0.12); Q(o, 0, 1, 0, a); S(o, 0.14, 0.24, big ? 1.8 : 0.9, 0.06, 0.04); return K(o, big ? C.orange : C.ink, 0.5); }
  k -= 240; // concentric turned grooves on the cap
  const ring = k < 60 ? 0 : 1, m = ring ? 90 : 60, a = ((k - ring * 60) / m) * TAU + rot; at(ring ? 4.7 : 1.2 + 0.4, a, 4.52); S(o, 0.13, 0.1, 0.13, 0.06, 0.03); K(o, C.dark, 0.5);
}

/* 4 ─ MACHINE ───────────────────────────────────────────────────────── */
/* belt travel: runs, winds down to a stop at the fault, restarts for logistics */
export function beltTravel(t) { const v = 9, stop = 3.4, d = 0.9; let s = v * Math.min(t, stop); if (t > stop) { const u = Math.min(t - stop, d); s += v * (u - (u * u) / (2 * d)); } return s; }
const LOOP = { L: 18, r: 1.05 }; LOOP.len = 2 * LOOP.L + TAU * LOOP.r;
function loop(s) {
  const { L, r, len } = LOOP; s = ((s % len) + len) % len;
  if (s < L) return [L / 2 - s, r, 0];
  s -= L; if (s < Math.PI * r) { const a = s / r; return [-L / 2 - Math.sin(a) * r, Math.cos(a) * r, a]; }
  s -= Math.PI * r; if (s < L) return [-L / 2 + s, -r, Math.PI];
  s -= L; const a = s / r; return [L / 2 + Math.sin(a) * r, -Math.cos(a) * r, Math.PI + a];
}
const runner = { t: NaN, j: null };
function pose(t) {
  if (runner.t === t) return runner.j; runner.t = t;
  const w = Math.min(t, 3.4) * 8.6, bob = Math.abs(Math.sin(w)) * 0.7, hip = [-1.4, 11.2 + bob, 0], neck = [-0.4, 16.3 + bob, 0], J = [];
  J.push([hip, neck, 2.3], [[neck[0] + 0.35, neck[1] + 1.9, 0], [neck[0] + 0.4, neck[1] + 2.3, 0], 1.7]);
  for (const s of [1, -1]) {
    const p = w + (s > 0 ? 0 : Math.PI), th = Math.sin(p) * 0.85 + 0.2, kn = 0.35 + Math.max(0, Math.cos(p)) * 1.6;
    const h = [hip[0], hip[1] - 0.2, s * 0.85], k = [h[0] + Math.sin(th) * 3.5, h[1] - Math.cos(th) * 3.5, h[2]], f = [k[0] + Math.sin(th - kn) * 3.4, k[1] - Math.cos(th - kn) * 3.4, h[2]];
    J.push([h, k, 1.25], [k, f, 0.95], [f, [f[0] + 0.95, f[1] - 0.15, f[2]], 0.72]);
    const ar = -Math.sin(p) * 0.95, sh = [neck[0], neck[1] - 0.5, s * 1.55], el = [sh[0] + Math.sin(ar) * 2.3, sh[1] - Math.cos(ar) * 2.3, sh[2] + s * 0.2], ha = [el[0] + Math.sin(ar + 1.6) * 2.1, el[1] - Math.cos(ar + 1.6) * 2.1, sh[2] - s * 0.25];
    J.push([sh, el, 0.88], [el, ha, 0.7]);
  }
  const low = Math.min(J[4][1][1], J[9][1][1]) - 0.42, dy = 4.12 + Math.max(0, bob - 0.35) * 0.9 - low;
  for (const e of new Set(J.flatMap((q) => [q[0], q[1]]))) e[1] += dy; // joints are shared, lift each once
  return (runner.j = J);
}
export function machine(i, t, o) {
  Q(o, 0, 1, 0, 0);
  const X = inOut(clamp((t - 4) / 1.5)), X2 = inOut(clamp((t - 4.25) / 1.5)), by = 2.9, rail = by - 0.1;
  if (i < 64) { const [x, y, a] = loop(beltTravel(t) + (i / 64) * LOOP.len); P(o, x, by + y + X * 5.2, 0); Q(o, 0, 0, 1, a); S(o, 0.56, 0.2, 7.4, 0.08, 0.05); return K(o, i % 16 === 0 ? C.lime : C.ink, 0.55); }
  let k = i - 64;
  if (k < 2) { P(o, k ? 9 : -9, by + X * 1.6, 0); Q(o, 1, 0, 0, Math.PI / 2); S(o, 1.75, 8, 1.75, 0.87, 0.12); return K(o, C.alu, 0.22, 0.95); }
  k -= 2;
  if (k === 0) { P(o, 0, by + X * 8.6 - 0.05, 0); S(o, 16.4, 0.5, 7, 0.4, 0.1); return K(o, C.white, 0.5); }
  if (k < 3) { const s = k === 1 ? 1 : -1; P(o, 0.6, rail, s * (4.35 + X * 4)); S(o, 22.4, 1.5, 1.1, 0.5, 0.2); return K(o, C.white, 0.32, 0.1); }
  if (k === 3) { P(o, 12, by + 0.5 + X * 10.5, 0); S(o, 4, 2.6, 9.4, 1.1, 0.4); return K(o, C.white, 0.32, 0.1); }
  if (k === 4) { // the part that failed
    const f = smooth(3.3, 3.6, t), blink = f * (0.55 + 0.45 * Math.sin(t * 16)); P(o, 12 + X2 * 4.5, by + 0.4 + X2 * 5.2, X2 * 9); Q(o, 1, 0, 0, Math.PI / 2); mulQ(o, 0, 0, 1, X2 * 0.5 * Math.sin(t * 1.4)); S(o, 1.9, 5, 1.9, 0.95, 0.2); K(o, C.grey, 0.3, 0.6); mixC(o, C.orange, f); o.metal *= 1 - f; o.em = blink * 0.7; return; }
  k -= 5;
  if (k < 12) { P(o, 12 + X2 * 4.5, by + 0.4 + X2 * 5.2, X2 * 9 + mix((k - 5.5) * 0.34, -3.6 - k * 0.6, X2)); Q(o, 1, 0, 0, Math.PI / 2); S(o, 2.3, 0.16, 2.3, 1.15, 0.05); return K(o, k % 2 ? C.ink : C.alu, 0.3, 0.7); }
  k -= 12;
  if (k < 2) { const s = k ? 1 : -1, a = [11, 3.5, s * (4.4 + X * 5.5)], b = [8.8, 15.5, s * (4.4 + X * 5.5)]; limb(o, a, b, 1.1); return K(o, C.white, 0.32, 0.1); }
  k -= 2;
  if (k < 2) { const s = k ? 1 : -1; limb(o, [8.9, 14, s * (4.4 + X * 5.5)], [3.6, 12.6, s * (4.4 + X * 5.5)], 0.7); return K(o, C.ink, 0.6); }
  k -= 2;
  const tilt = 0.42, cx = 9 + X * 3, cy = 16.6 + X * 3.4;
  if (k === 0) { P(o, cx, cy, 0); Q(o, 0, 0, 1, Math.PI / 2 - tilt); S(o, 5, 0.9, 9.8, 0.9, 0.25); return K(o, C.glass, 0.16); }
  k -= 1;
  if (k < 160) { // console, facing the runner (-x)
    const c = k % 20, r = Math.floor(k / 20), u = (3.5 - r) * 0.5, z = (c - 9.5) * 0.44, ca = Math.sin(tilt), sa = Math.cos(tilt),
      bar = 1 + 6.5 * Math.abs(Math.sin(c * 0.9 + Math.sin(t * 3 + c)) * Math.sin(t * 4.3 + c * 0.45)), dead = smooth(3.3, 3.5, t), on = dead > 0.5 ? (Math.abs(c - 9.5) - Math.abs(r - 3.5) === 0 || Math.abs(Math.abs(c - 9.5) - Math.abs(r - 3.5)) < 0.1) : 7 - r < bar;
    const off = 0.52 + (on ? 0.12 : 0); P(o, cx + u * ca - sa * off, cy + u * sa + ca * off, z); Q(o, 0, 0, 1, Math.PI / 2 - tilt); S(o, 0.36, on ? 0.3 : 0.08, 0.36, 0.1, 0.04); K(o, on ? (dead > 0.5 ? C.orange : C.lime) : C.dark, 0.4, 0, on ? 0.9 : 0); return; }
  k -= 160;
  if (k < 4) { P(o, k & 1 ? 10 : -9.5, 0.7, (k & 2 ? 1 : -1) * (4.3 + X * 4)); S(o, 1.5, 1.4, 1.5, 0.75, 0.15); return K(o, C.ink, 0.6); }
  k -= 4;
  if (k < 40) { const s = k < 20 ? 1 : -1, u = spring(t - 3.7 - (k % 20) * 0.03, 1.2, 4); P(o, -9.6 + (k % 20) * 1.07, rail, s * (4.95 + X * 4 + u * 1.9)); Q(o, 1, 0, 0, Math.PI / 2); S(o, 0.34, 0.24 + u * 0.7, 0.34, 0.17, 0.05); return K(o, C.alu, 0.22, 0.95); }
  k -= 40;
  if (k < 8) { P(o, -7 + (k % 4) * 4.4, by - 0.45 + X * 7, k < 4 ? 2.6 : -2.6); S(o, 0.9, 0.4 + X * 0.8, 0.9, 0.45, 0.15); return K(o, C.orange, 0.5); }
  k -= 8;
  const J = pose(t);
  if (k < J.length) { // steps off the machine: every limb folds into a point
    const q = J[k], f = inOut(clamp((t - 3.7 - k * 0.03) / 0.7)), cx = -1, cy = 12 + f * 9, g = (e) => [mix(e[0], cx, f), mix(e[1], cy, f), mix(e[2], 0, f)];
    limb(o, g(q[0]), g(q[1]), Math.max(0.02, q[2] * (1 - f))); return K(o, k === 1 ? C.lime : k % 5 === 4 ? C.orange : C.ink, 0.38);
  }
  k -= J.length; // floor dots react to each stride
  const c = k % 42, r = Math.floor(k / 42), x = (c - 20.5) * 1.5, z = (r - 10.5) * 1.5, d = Math.hypot(x, z), e = 1 - smooth(3.2, 4, t);
  dot(o, x, z, e * Math.max(0, Math.sin(d * 0.55 - Math.min(t, 4) * 17.2)) ** 8 * 0.9 * Math.exp(-d * 0.03), C.dark);
}

/* 5 ─ LOGISTICS ─────────────────────────────────────────────────────── */
const lane = (l) => (l - 1) * 12;
export const beltMove = (t) => 7 * (t + 1.4) - 1.2 * Math.sin(t * Math.PI) / Math.PI;
export function belts(i, t, o) {
  Q(o, 0, 1, 0, 0);
  const wrap = (x, L) => ((((x + L / 2) % L) + L) % L) - L / 2;
  if (i < 192) { const l = i < 64 ? 1 : i < 128 ? 0 : 2, dir = l === 1 ? 1 : -1; P(o, wrap(i % 64 + dir * beltMove(t), 64), 2.9, lane(l)); S(o, 0.9, 0.26, 7.4, 0.1, 0.06); return K(o, i % 16 === 0 ? C.white : C.ink, 0.5); }
  let k = i - 192;
  if (k < 648) {
    const l = [1, 0, 2][Math.floor(k / 216)], b = Math.floor((k % 216) / 27), q = k % 27, dir = l === 1 ? 1 : -1, x = wrap(b * 8 + dir * beltMove(t) + l * 3, 64);
    const g = Math.exp(-((x / 3.4) ** 2)), gap = 1.5 + g * 0.75, lift = g * 2.2, ox = (q % 3) - 1, oy = Math.floor(q / 3) % 3, oz = Math.floor(q / 9) - 1;
    const a = g * dir * 0.0 + (b % 3 - 1) * 0.06, ca = Math.cos(a), sa = Math.sin(a), dx = ox * gap, dz = oz * gap;
    P(o, x + dx * ca - dz * sa, 3.05 + 0.75 + lift + oy * gap, lane(l) + dx * sa + dz * ca); Q(o, 0, 1, 0, -a);
    S(o, 1.46, 1.46, 1.46, 0.14 + g * 0.3, 0.1 + g * 0.3);
    const core = q === 13; K(o, core ? C.lime : b % 4 === 1 ? C.ink : oy === 2 && oz === 0 ? C.alu : C.white, 0.42, 0, core ? 0.6 * g : 0); return; }
  k -= 648;
  if (k < 57) { const l = Math.floor(k / 19), q = k % 19, z = lane(l);
    if (q < 2) { P(o, 0, 6.6, z + (q ? 4.9 : -4.9)); S(o, 1.5, 13.2, 0.9, 0.4, 0.2); return K(o, C.white, 0.32, 0.1); }
    if (q === 2) { P(o, 0, 13.4, z); S(o, 1.5, 0.9, 10.7, 0.4, 0.2); return K(o, C.white, 0.32, 0.1); }
    const f = Math.max(0, Math.sin(t * 9 - Math.abs(q - 10.5) * 0.6)); P(o, 0, 12.85, z + (q - 10.5) * 0.56); S(o, 0.8, 0.3, 0.4, 0.14, 0.08); return K(o, C.lime, 0.4, 0, 0.4 + f); }
  k -= 57;
  const side = k % 6, n = Math.floor(k / 6), l = side >> 1; P(o, (n - 28) * 1.12, 2.5, lane(l) + (side & 1 ? 4.15 : -4.15)); Q(o, 1, 0, 0, Math.PI / 2); S(o, 0.8, 0.5, 0.8, 0.4, 0.1); K(o, C.alu, 0.22, 0.95);
}

/* 6 ─ PLATES ────────────────────────────────────────────────────────── */
const REV = [74, 79, 77, 86, 92, 97, 95, 106, 114, 122, 136, 162], COLS = [], TH = 0.2;
{ let n = 0; REV.forEach((c, m) => { for (let k = 0; k < c; k++) COLS.push([m, k, c]); n += c; }); if (n !== N) throw new Error("plates " + n); }
export const plateLand = (m, k, c) => 0.1 + m * 0.09 + (k / c) * 1.9;
export function plates(i, t, o) {
  const [m, k, c] = COLS[i], land = plateLand(m, k, c), u = t - land, base = (k + 0.5) * TH;
  const drop = u < 0 ? 0 : 0.5 * Math.abs(Math.sin(u * 13)) * Math.exp(-u * 9);
  const tw = smooth(2.6, 5, t), a = tw * (k * 0.05 - 1), sw = Math.sin(k * 0.09 - t * 3) * 0.5 * tw;
  P(o, (m - 5.5) * 3.75 + sw * Math.cos(a), base + drop + Math.max(0, -u) * 16, sw);
  const big = k % 9 === 8; S(o, big ? 3.3 : 2.95, TH * 0.86, big ? 3.3 : 2.95, 1.7, 0.05); Q(o, 0, 1, 0, a);
  const cost = k < c * (0.66 - m * 0.016); K(o, cost ? C.ink : C.white, cost ? 0.35 : 0.3, 0.05);
  if (m === 11 && k > c - 12) K(o, C.orange, 0.4);
}

/* 7 ─ MIND ──────────────────────────────────────────────────────────── */
export const breath = (t) => 1 + 0.05 * Math.sin(t * 3) - 0.42 * smooth(4, 4.9, t);
export function mind(i, t, o) {
  const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963 + t * 0.35, nx = Math.cos(a) * r, nz = Math.sin(a) * r;
  const n = Math.sin(nx * 3.1 + t * 2.1) * Math.sin(y * 3.7 - t * 1.6) * Math.sin(nz * 2.9 + t * 1.3);
  const th = Math.acos(clamp(nx * 0.4 + y * 0.6 + nz * 0.69, -1, 1)), pulse = Math.exp(-(((th - ((t * 1.7) % 4.2)) / 0.22) ** 2));
  const L = 1.3 + Math.max(0, n) * 6 + pulse * 1.6, R = (8.2 + L / 2) * breath(t);
  P(o, nx * R, 14 + y * R, nz * R);
  const m = Math.hypot(nz, nx) || 1; Q(o, nz / m, 0, -nx / m, Math.acos(clamp(y, -1, 1)));
  S(o, 0.52, L, 0.52, 0.26, 0.24); K(o, C.dark, 0.3, 0.2); const k = clamp(Math.max(0, n) * 1.9 + pulse); mixC(o, C.lime, k); o.em = k * k * 0.55;
  if (i % 11 === 0) K(o, C.white, 0.35);
}

/* 8 ─ MARK ──────────────────────────────────────────────────────────── */
export const MARK = "M0 82 L41 5.5 Q50.5 -5 60 5.5 L102 82 H80.5 L57 27 L23 82 Z";
export const STRIDE_PATH = "M40.5 82 L55 56.5 Q56.5 54 59.2 54 H77.5 L63.2 79.5 Q61.7 82 59 82 Z";
export const MS = 0.21, MO = { x: -51 * 0.21, y: 27.4 }; // shape→world
export const WS = 0.21, WO = { x: -53.9 * 0.21, y: 6.4 };
let cells = null;
export function buildMark(inside) { // inside(kind,x,y)
  const fill = (pitch) => { const out = []; for (let y = -3; y < 83; y += pitch) for (let x = 0; x < 103; x += pitch) { const s = inside("stride", x, y), m = !s && inside("mark", x, y); if (s || m) out.push([MO.x + x * MS, MO.y - y * MS, s ? 1 : 0, pitch * MS]); } return out; };
  const w = []; for (let y = 0.5; y < 10; y += 1) for (let x = 0.5; x < 108; x += 1) if (inside("word", x, y)) w.push([WO.x + x * WS, WO.y - y * WS, 0, WS]);
  let p = 1.2, m; do { p += 0.01; m = fill(p); } while (m.length + w.length > N);
  cells = [...m, ...w]; const extra = N - cells.length; for (let k = 0; k < extra; k++) cells.push([...m[Math.floor(hash(k, 3) * m.length)]]);
  return cells;
}
export function mark(i, t, o) {
  const [x, y, s, p] = cells[i]; FRONT(o);
  const w = Math.max(0, Math.sin((x + y) * 0.35 - t * 6)) * 1.6 * (1 - smooth(1.4, 2.3, t)), gone = smooth(2.1, 2.9, t - (x + 11) * 0.02), small = p < 0.22, d = (1.1 + w) * (small ? 0.35 : 1);
  P(o, x, y, (small ? -0.35 : d / 2 - 0.55) - gone * (small ? 0.3 : 0.6)); S(o, p * (0.95 - gone * 0.75), d * (1 - gone * 0.6), p * (0.95 - gone * 0.75), 0.05, 0.03); K(o, s ? C.lime : C.ink, 0.36, 0, s ? 0.12 : 0);
}
