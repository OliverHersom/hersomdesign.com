/**
 * Sculpts the cat on the portal's steps and writes public/models/cat.bin
 * (read by src/scripts/water/world/cat.js). Run after changing it:
 *   node scripts/build-cat.mjs
 *
 * The body is one smooth surface: rounded limbs melted into each other (a
 * distance field), then meshed. Space: y up, standing on y = 0, looking
 * towards +z, about 38 units tall.
 */
import { writeFileSync } from 'node:fs';

const CELL = 0.6; // mesh fineness
const len = Math.hypot;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const step = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** two shapes melted together over k */
const melt = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * h * k) / 6;
};
/** a limb from a to b, its thickness going from r1 to r2; w: how wide it is across (x) */
const limb = (p, a, b, r1, r2, w = 1) => {
  const ax = a[0] / w, bx = b[0] / w, px = p[0] / w;
  const dx = bx - ax, dy = b[1] - a[1], dz = b[2] - a[2];
  const t = clamp(((px - ax) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / (dx * dx + dy * dy + dz * dz));
  return (len(px - ax - dx * t, p[1] - a[1] - dy * t, p[2] - a[2] - dz * t) - (r1 + (r2 - r1) * t)) * Math.min(1, w);
};
const ball = (p, c, r) => {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2];
  const k0 = len(x, y, z);
  const k1 = len(x / r[0], y / r[1], z / r[2]);
  return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
};

// the tail: back from the rump, then up in a soft S, its tip curling forward
const TAIL = [];
{
  const c = [[0, 21, -16], [0, 21.5, -22], [0.2, 23, -27.5], [0.5, 28, -31], [0.6, 34, -31], [0.4, 39, -28.6], [0, 41.6, -25.4]];
  const at = (i) => c[clamp(i, 0, c.length - 1)];
  for (let i = 0; i < c.length - 1; i++)
    for (let j = 0; j < 4; j++) {
      const t = j / 4;
      TAIL.push([0, 1, 2].map((k) => {
        const [a, b, d, e] = [at(i - 1)[k], at(i)[k], at(i + 1)[k], at(i + 2)[k]];
        return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
      }));
    }
  TAIL.push(c[c.length - 1]);
}
const tailR = (s) => 2.25 - 0.55 * step(0, 0.35, s) + 0.25 * step(0.4, 0.85, s) - 0.45 * step(0.85, 1, s);
const tailAt = (p) => {
  let d = 1e9, s = 0;
  const n = TAIL.length - 1;
  for (let i = 0; i < n; i++) {
    const a = TAIL[i], b = TAIL[i + 1];
    const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const t = clamp(((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1] + (p[2] - a[2]) * v[2]) / (v[0] ** 2 + v[1] ** 2 + v[2] ** 2));
    const e = len(p[0] - a[0] - v[0] * t, p[1] - a[1] - v[1] * t, p[2] - a[2] - v[2] * t) - tailR((i + t) / n);
    if (e < d) { d = e; s = (i + t) / n; }
  }
  return [d, s];
};

function cat(p) {
  const m = [Math.abs(p[0]), p[1], p[2]]; // both sides alike
  // trunk: deep chest, tucked belly, round rump
  let d = limb(p, [0, 18.6, 8.5], [0, 19.4, -2], 6.9, 6.4, 0.84);
  d = melt(d, limb(p, [0, 19.4, -2], [0, 19, -12], 6.4, 6.8, 0.86), 3);
  // neck and head
  d = melt(d, limb(p, [0, 21, 10.5], [0, 27, 16.6], 5.9, 4.7, 0.92), 4.5);
  let h = ball(p, [0, 29.4, 19], [5.35, 4.7, 5]);
  h = melt(h, ball(m, [2.5, 27.7, 20.6], [2.7, 2.5, 2.9]), 1.8); // cheeks
  h = melt(h, ball(p, [0, 27.5, 23.2], [2.3, 1.7, 2.1]), 1.8); // muzzle
  h = melt(h, ball(m, [0.95, 27, 24.3], [1.15, 1, 1.05]), 0.7); // the pads under the nose
  h = melt(h, limb(p, [0, 31.2, 21.6], [0, 28.9, 24.4], 1.5, 0.75), 1.4); // bridge of the nose
  h = Math.max(h, -ball(m, [2.15, 30.1, 24.4], [1.25, 1.05, 1.2]) - 0.25); // eye sockets
  // ears: thin upright cones, hollow in front
  {
    const t = clamp((m[1] - 32) / 5.4);
    const x = m[0] - (3 + 0.95 * t), z = m[2] - (18.3 - 0.5 * t);
    const r = (2.6 * Math.pow(1 - t, 0.75) + 0.42 - 0.2 * t) * (1 - 0.6 * step(32.6, 28.5, m[1])); // drawn in at its root
    const outer = Math.max((len(x, z * 1.6) - r) * 0.6, m[1] - 37.4, 28 - m[1]);
    const inner = (len(x, (z - 1.5) * 1.35) - r * 0.68) * 0.65;
    h = melt(h, Math.max(outer, -inner), 1.5);
  }
  d = melt(d, h, 2.2);
  // legs; one front and one hind paw a little ahead, as cats stand
  const s = p[0] > 0 ? 1 : -1;
  const f = s > 0 ? 1.7 : -0.5;
  const b = s > 0 ? -1.4 : 1;
  let front = limb(m, [3, 17.5, 9], [3.3, 11, 8 + f * 0.3], 3.7, 2.3);
  front = melt(front, limb(m, [3.3, 11, 8 + f * 0.3], [3, 3.2, 9.4 + f], 2.2, 1.55), 1.4);
  front = melt(front, ball(m, [3, 1.35, 10.5 + f], [1.95, 1.4, 2.5]), 1.3);
  let hind = limb(m, [2.9, 17.4, -12.2], [3.7, 11.4, -10.4 + b * 0.5], 5.4, 3.1);
  hind = melt(hind, limb(m, [3.7, 11.4, -10.6 + b * 0.5], [3.5, 6.2, -16 + b], 2.9, 1.65), 3);
  hind = melt(hind, limb(m, [3.5, 6.2, -16 + b], [3.5, 1.9, -14.8 + b], 1.65, 1.5), 1.6);
  hind = melt(hind, ball(m, [3.5, 1.3, -13.4 + b], [1.9, 1.35, 2.7]), 1.3);
  d = melt(d, front, 3.6);
  d = melt(d, hind, 4);
  d = melt(d, tailAt(p)[0], 1.8);
  return Math.max(d, -p[1]); // flat soles
}

const normal = (p, e = 0.08) => {
  const n = [0, 1, 2].map((k) => {
    const a = [...p], b = [...p];
    a[k] += e;
    b[k] -= e;
    return cat(a) - cat(b);
  });
  const l = len(...n) || 1;
  return n.map((v) => v / l);
};

// ---- the surface: one point for every cell it passes through ----
const lo = [-9, -1.2, -36], hi = [9, 45, 28];
const N = lo.map((v, k) => Math.ceil((hi[k] - v) / CELL) + 1);
const id = (i, j, k) => i + N[0] * (j + N[1] * k);
const field = new Float32Array(N[0] * N[1] * N[2]);
for (let k = 0; k < N[2]; k++) for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++)
  field[id(i, j, k)] = cat([lo[0] + i * CELL, lo[1] + j * CELL, lo[2] + k * CELL]);

const pos = [], nor = [], col = [], move = [], tri = [];
const cellVertex = new Int32Array(field.length).fill(-1);
const EDGES = [];
for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) EDGES.push([a, a | bit]);

const PINK = [0.93, 0.62, 0.66];
const headOf = (p) => step(12, 18, p[2]) * step(21, 26.5, p[1]);
for (let k = 0; k < N[2] - 1; k++) for (let j = 0; j < N[1] - 1; j++) for (let i = 0; i < N[0] - 1; i++) {
  const v = [];
  for (let c = 0; c < 8; c++) v.push(field[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]);
  let n = 0;
  const s = [0, 0, 0];
  for (const [a, b] of EDGES) {
    if (v[a] < 0 === v[b] < 0) continue;
    const t = v[a] / (v[a] - v[b]);
    for (let q = 0; q < 3; q++) s[q] += ((a >> q) & 1) + (((b >> q) & 1) - ((a >> q) & 1)) * t;
    n++;
  }
  if (!n) continue;
  let p = [i, j, k].map((c, q) => lo[q] + (c + s[q] / n) * CELL);
  // pull it onto the true surface
  for (let r = 0; r < 3; r++) {
    const g = normal(p);
    const d = clamp(cat(p), -0.2, 0.2);
    p = p.map((c, q) => c - g[q] * d * 0.9);
  }
  const g = normal(p, 0.16);
  // less light reaches the folds, the belly and between the legs
  let dark = 0;
  for (const a of [0.8, 1.8, 3.4]) dark += Math.max(0, a - cat(p.map((c, q) => c + g[q] * a))) / a;
  const light = clamp(1 - 0.42 * (dark / 3)) * (1 - 0.14 * (1 - step(0, 6, p[1])));
  // pink inside the ears
  const m = Math.abs(p[0]);
  const t = clamp((p[1] - 32) / 5.4);
  const ear = step(0.12, 0.3, dark / 3) * step(32, 33, p[1]) * step(0.25, 0.7, g[2]) * step(0.95, 0.5, Math.abs(m - (3 + 0.95 * t)) / (2.6 * Math.pow(1 - t, 0.75) + 0.42)) * step(20.4, 19.4, p[2]);
  const [td, ts] = tailAt(p);
  cellVertex[id(i, j, k)] = pos.length / 3;
  pos.push(...p);
  nor.push(...g);
  col.push(...[1, 1, 1].map((c, q) => (c + (PINK[q] - c) * ear * 0.75) * light));
  move.push(td < 1.2 && p[2] < -17 ? ts : 0, headOf(p), 0);
}
const quad = (a, b, c, d, flip) => (flip ? tri.push(a, c, b, a, d, c) : tri.push(a, b, c, a, c, d));
for (let k = 1; k < N[2] - 1; k++) for (let j = 1; j < N[1] - 1; j++) for (let i = 1; i < N[0] - 1; i++) {
  const here = field[id(i, j, k)] < 0;
  const V = (a, b, c) => cellVertex[id(i - a, j - b, k - c)];
  if (here !== field[id(i + 1, j, k)] < 0) quad(V(0, 1, 1), V(0, 0, 1), V(0, 0, 0), V(0, 1, 0), !here);
  if (here !== field[id(i, j + 1, k)] < 0) quad(V(1, 0, 1), V(1, 0, 0), V(0, 0, 0), V(0, 0, 1), !here);
  if (here !== field[id(i, j, k + 1)] < 0) quad(V(1, 1, 0), V(0, 1, 0), V(0, 0, 0), V(1, 0, 0), !here);
}

// ---- eyes and nose: small smooth pieces of their own ----
const piece = (c, r, tint, turn = 0) => {
  const base = pos.length / 3, U = 16, W = 10;
  for (let a = 0; a <= W; a++) for (let b = 0; b <= U; b++) {
    const th = (a / W) * Math.PI, ph = (b / U) * Math.PI * 2;
    const n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    const q = [n[0] * r[0], n[1] * r[1], n[2] * r[2]];
    const g = n.map((v, i) => v / r[i]);
    const l = len(...g);
    const cs = Math.cos(turn), sn = Math.sin(turn);
    const spin = (v) => [v[0] * cs + v[2] * sn, v[1], -v[0] * sn + v[2] * cs];
    pos.push(...spin(q).map((v, i) => v + c[i]));
    nor.push(...spin(g.map((v) => v / l)));
    col.push(...tint(n));
    move.push(0, 1, 1); // the last: keeps its own colour, whatever the coat's
  }
  for (let a = 0; a < W; a++) for (let b = 0; b < U; b++) {
    const o = base + a * (U + 1) + b;
    tri.push(o, o + 1, o + U + 1, o + 1, o + U + 2, o + U + 1);
  }
};
for (const side of [-1, 1]) piece([side * 2.1, 30.05, 22.75], [1.12, 1.0, 1.0], (n) => (n[2] > 0.93 ? [0.01, 0.008, 0.008] : [0.95, 0.27, 0.015]), side * 0.3);
piece([0, 28.15, 25.1], [0.72, 0.5, 0.5], () => [0.09, 0.055, 0.06]);

// ---- write: counts, then positions (1/512 unit), normals, colours, movement, triangles ----
const count = pos.length / 3;
if (count > 65535) throw new Error('too fine: ' + count);
const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
const bytes = (a) => pad(Buffer.from(a.buffer));
const four = (list, size, to) => {
  const out = [];
  for (let i = 0; i < count; i++) for (let q = 0; q < 4; q++) out.push(q < size ? to(list[i * size + q]) : 0);
  return out;
};
writeFileSync(new URL('../public/models/cat.bin', import.meta.url), Buffer.concat([
  bytes(new Uint32Array([count, tri.length])),
  bytes(new Int16Array(four(pos, 3, (v) => Math.round(v * 512)))),
  bytes(new Int8Array(four(nor, 3, (v) => Math.round(v * 127)))),
  bytes(new Uint8Array(four(col, 3, (v) => Math.round(clamp(v) * 255)))),
  bytes(new Uint8Array(four(move, 3, (v) => Math.round(clamp(v) * 255)))),
  bytes(new Uint16Array(tri)),
]));
console.log(count, 'points', tri.length / 3, 'triangles');
