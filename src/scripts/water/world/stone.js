import * as THREE from 'three';
import { clamp, seeded, smoothstep } from '../utils/math.js';

/**
 * The damage on the platforms and arcades (finale.js), all of it in the
 * shape itself: pieces broken off the edges, dents pressed into the faces,
 * rims worn a little round. The materials only learn how deep a spot lies in
 * the stone (aDeep), to shade it: the scene has no shadows of its own.
 *
 * How: each surface is a fine grid. A broken piece is an angular lump placed
 * over an edge; every point of the grid inside the lump is pushed out to its
 * surface, which leaves the lump's flat facets behind in the stone. A dent is
 * the same with a large ball that only just touches. The grid is fine where
 * something was cut and coarse everywhere else.
 *
 * How much: config.finale.stone.
 */

/** grid spacing at a cut, world units; coarser on touch screens */
const FINE = globalThis.matchMedia?.('(pointer: coarse)').matches ? 0.08 : 0.04;

/* ------------------------------------------------------------------ */
/* Cutting                                                             */
/* ------------------------------------------------------------------ */

const between = (rand, a, b) => a + (b - a) * rand();

/** directions all round a ball, none of them quite regular: the facets of a lump */
function facets(rand, n = 14) {
  const list = [];
  const turn = rand() * 6.28;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const a = i * 2.399963 + turn;
    const h = Math.sqrt(1 - y * y);
    const v = new THREE.Vector3(Math.cos(a) * h, y, Math.sin(a) * h);
    v.x += between(rand, -0.25, 0.25);
    v.y += between(rand, -0.25, 0.25);
    v.z += between(rand, -0.25, 0.25);
    v.normalize().divideScalar(between(rand, 0.72, 1));
    list.push(v.x, v.y, v.z);
  }
  return list;
}

/**
 * A piece broken off an edge. at: a point on the edge; along, a, b: the
 * edge's direction and the outward directions of the two faces that meet
 * there; reach: how far it eats into each of them. through: it goes right
 * through the wall in direction b, a notch in the outline.
 */
function bite(rand, { at, along, a, b, length, reachA, reachB, through = false }) {
  const out = 0.4;
  const c = at.clone().addScaledVector(a, reachA * out);
  if (!through) c.addScaledVector(b, reachB * out);
  const size = [length / 2, reachA * (1 + out), through ? 1e3 : reachB * (1 + out)];
  return { c, axes: [along, a, b], size, facets: facets(rand), through, radius: Math.hypot(size[0], size[1], through ? 2 : size[2]) * 1.3 };
}

/** A shallow hollow in a face with outward direction n. */
function dent(at, n, width, depth) {
  const r = (width * width + depth * depth) / (2 * depth);
  return { c: at.clone().addScaledVector(n, r - depth), n, ball: r, radius: r };
}

/**
 * Cut everything in cuts out of the grid pos (x, y, z, ...), which has columns
 * of n points; edge: the row that lies on the edge; first: leave the rows
 * before this one alone. Returns how deep each point now lies, 0..1.
 */
function carve(pos, cuts, rand, { n, edge, first = 0 }) {
  const REACH = 3.2; // no point further than this from its column's edge is ever cut
  const deep = new Float32Array(pos.length / 3);
  for (const cut of cuts) {
    const { c } = cut;
    const near = cut.radius * cut.radius;
    const reach = (cut.radius + REACH) ** 2;
    for (let i = 0; i < pos.length; i += 3) {
      const row = (i / 3) % n;
      if (row === 0) {
        const e = i + edge * 3;
        const far = (pos[e] - c.x) ** 2 + (pos[e + 1] - c.y) ** 2 + (pos[e + 2] - c.z) ** 2;
        if (far > reach) {
          i += (n - 1) * 3;
          continue;
        }
      }
      if (row < first) continue;
      const x = pos[i] - c.x;
      const y = pos[i + 1] - c.y;
      const z = pos[i + 2] - c.z;
      const d2 = x * x + y * y + z * z;
      if (d2 >= near) continue;
      if (cut.ball) {
        // straight in, or the face next to it would bulge
        const { n: into } = cut;
        const h = x * into.x + y * into.y + z * into.z;
        const by = -h - Math.sqrt(near - d2 + h * h);
        pos[i] += into.x * by;
        pos[i + 1] += into.y * by;
        pos[i + 2] += into.z * by;
        deep[i / 3] = Math.max(deep[i / 3], Math.abs(by) * 2);
        continue;
      }
      const q = cut.axes.map((e, k) => (x * e.x + y * e.y + z * e.z) / cut.size[k]);
      const f = cut.facets;
      let g = 1e-3;
      for (let k = 0; k < f.length; k += 3) g = Math.max(g, q[0] * f[k] + q[1] * f[k + 1] + q[2] * f[k + 2]);
      if (g >= 1) continue;
      // out to the facet, not perfectly: a fracture is a bit crumbly
      const s = (1 / g) * between(rand, 0.99, 1.01) - 1;
      let moved = 0;
      cut.axes.forEach((e, k) => {
        if (cut.through && k === 2) return;
        const by = k === 0 ? q[k] * cut.size[k] * s : Math.min(0, q[k]) * cut.size[k] * s; // never outwards
        moved += by * by;
        pos[i] += e.x * by;
        pos[i + 1] += e.y * by;
        pos[i + 2] += e.z * by;
      });
      deep[i / 3] = Math.max(deep[i / 3], clamp(0.25 + Math.sqrt(moved) * 1.6));
    }
  }
  return deep;
}

/** Where the grid's columns go: every `step`, at the points in `fixed`, and finely across the cuts. */
function columns(from, to, step, fixed, ranges) {
  const list = [...fixed, from, to];
  const n = Math.ceil((to - from) / step);
  for (let i = 1; i < n; i++) list.push(from + ((to - from) * i) / n);
  for (const [mid, half] of ranges) {
    const m = Math.ceil(half / FINE);
    for (let i = -m; i <= m; i++) list.push(mid + (half * i) / m);
  }
  list.sort((p, q) => p - q);
  const exact = new Set([...fixed, from, to]);
  const out = [];
  for (const s of list) {
    if (s < from || s > to) continue;
    const last = out[out.length - 1];
    if (out.length && s - last < FINE * 0.5) {
      if (exact.has(s) && s !== last) {
        if (exact.has(last)) out.push(s);
        else out[out.length - 1] = s;
      }
      continue;
    }
    out.push(s);
  }
  return out;
}

/** Smooth where the surface bends gently, a hard edge where it breaks. */
function finish(pos, index, deep, hard = 0.45) {
  const faces = index.length / 3;
  const fn = new Float32Array(index.length);
  const start = new Uint32Array(pos.length / 3 + 1);
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let f = 0; f < faces; f++) {
    p.forEach((v, k) => v.fromArray(pos, index[f * 3 + k] * 3));
    p[1].sub(p[0]);
    p[2].sub(p[0]);
    p[1].cross(p[2]).toArray(fn, f * 3); // its length is the area: large faces count more
    for (let k = 0; k < 3; k++) start[index[f * 3 + k] + 1]++;
  }
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const fill = start.slice();
  const touching = new Uint32Array(index.length);
  index.forEach((v, i) => (touching[fill[v]++] = Math.floor(i / 3)));

  const cos = Math.cos(hard);
  const P = [];
  const N = [];
  const D = [];
  for (let f = 0; f < faces; f++) {
    const x = fn[f * 3];
    const y = fn[f * 3 + 1];
    const z = fn[f * 3 + 2];
    const len = Math.hypot(x, y, z);
    if (len < 1e-7) continue;
    for (let k = 0; k < 3; k++) {
      const v = index[f * 3 + k];
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (let t = start[v]; t < start[v + 1]; t++) {
        const o = touching[t] * 3;
        const l = Math.hypot(fn[o], fn[o + 1], fn[o + 2]);
        if (l < 1e-7 || (fn[o] * x + fn[o + 1] * y + fn[o + 2] * z) / (l * len) < cos) continue;
        nx += fn[o];
        ny += fn[o + 1];
        nz += fn[o + 2];
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      N.push(nx / l, ny / l, nz / l);
      D.push(deep[v]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('aDeep', new THREE.Float32BufferAttribute(D, 1));
  return geo;
}

/** a slow, smooth wobble along a line, -1..1 */
const wobble = (s, seed) => (Math.sin(s * 0.83 + seed * 7) + Math.sin(s * 1.91 + seed * 13) * 0.6 + Math.sin(s * 4.3 + seed * 3) * 0.3) / 1.9;

/** how big the next broken piece is, 0..1: many small ones, few large */
const pick = (rand) => rand() ** 2.4;

/* ------------------------------------------------------------------ */
/* One round platform                                                  */
/* ------------------------------------------------------------------ */

/**
 * Centred like a CylinderGeometry. Worked out unrolled, as (distance along
 * the rim, outwards from the rim, height), and rolled up at the end.
 * tread: how much of the top shows in front of the next platform;
 * rise: how much of the side shows above the one below.
 */
export function stepGeometry(r, height, { seed, tread, rise, look }) {
  const rand = seeded(seed * 911 + 5);
  const X = new THREE.Vector3(1, 0, 0);
  const OUT = new THREE.Vector3(0, 1, 0);
  const UP = new THREE.Vector3(0, 0, 1);
  const front = r * 1.15; // the part of the rim that can be seen, either way from the middle
  const top = height / 2;

  const cuts = [];
  const ranges = [];
  const pieces = Math.round((front * 2 * look.chips) / 2.6);
  for (let i = 0; i < pieces; i++) {
    const s = -front + (front * 2 * (i + rand())) / pieces;
    const big = pick(rand);
    const length = (0.35 + big * 2.8) * between(rand, 0.75, 1.25) * look.size;
    const reachA = Math.min(tread * 0.62, (0.1 + big * 0.85) * between(rand, 0.7, 1.2) * look.size);
    const reachB = Math.min(rise * 1.15, (0.1 + big * 0.7) * between(rand, 0.7, 1.25) * look.size);
    cuts.push(bite(rand, { at: new THREE.Vector3(s, 0, top), along: X, a: OUT, b: UP, length, reachA, reachB }));
    ranges.push([s, length * 0.62]);
    // often a smaller piece went with it, right beside it
    if (big > 0.12 && rand() < 0.7) {
      const s2 = s + (rand() < 0.5 ? -1 : 1) * length * between(rand, 0.35, 0.6);
      const k = between(rand, 0.35, 0.6);
      cuts.push(bite(rand, { at: new THREE.Vector3(s2, 0, top), along: X, a: OUT, b: UP, length: length * k * 1.2, reachA: reachA * k, reachB: reachB * k }));
      ranges.push([s2, length * k * 0.75]);
    }
  }
  const dents = Math.round((front * 2 * look.dents) / 2.4);
  for (let i = 0; i < dents; i++) {
    const s = between(rand, -front, front);
    const onTop = rand() < 0.45;
    const width = between(rand, 0.18, onTop ? 0.6 : 0.4) * look.size;
    const at = onTop ? new THREE.Vector3(s, -between(rand, 0.2, tread * 0.85), top) : new THREE.Vector3(s, 0, top - between(rand, 0.15, 1) * rise);
    cuts.push(dent(at, onTop ? UP : OUT, width, width * between(rand, 0.12, 0.24)));
    ranges.push([s, width * 1.05]);
  }

  // the profile, from the middle of the top over the rim and down: (outwards, down)
  const b = 0.012 + 0.03 * look.wear;
  const rows = [[-r, 0]];
  for (const k of [2.2, 1.35, 1, 0.8, 0.68, 0.58, 0.49, 0.41, 0.33, 0.26, 0.2, 0.15, 0.11, 0.07, 0.035]) rows.push([-tread * k, 0]);
  rows.push([-b, 0], [-b * 0.3, -b * 0.3], [0, -b]);
  for (const k of [0.17, 0.27, 0.38, 0.5, 0.64, 0.8, 1, 1.3]) rows.push([0, -rise * k]);
  rows.push([0, -height]);

  const half = Math.PI * r;
  const cols = columns(-half, half, 0.6, [], ranges);
  const pos = [];
  for (const s of cols) {
    // rims are never quite true; around the back the two ends have to meet
    const calm = look.wear * (1 - smoothstep(front, half, Math.abs(s)));
    const o = wobble(s, seed) * 0.035 * calm;
    const h = (wobble(s * 0.7, seed + 0.4) - 1) * 0.018 * calm;
    for (const [out, down] of rows) {
      const rim = smoothstep(-tread, 0, out);
      pos.push(s, out + o * rim, top + down + (down > -height ? h * rim : 0));
    }
  }
  const deep = carve(pos, cuts, rand, { n: rows.length, edge: rows.length - 10 });
  for (let i = 0; i < pos.length; i += 3) {
    const a = pos[i] / r;
    const d = Math.max(0, r + pos[i + 1]);
    const y = pos[i + 2];
    pos[i] = Math.sin(a) * d;
    pos[i + 1] = y;
    pos[i + 2] = Math.cos(a) * d;
  }
  const index = [];
  const n = rows.length;
  for (let c = 0; c < cols.length - 1; c++) {
    for (let j = 0; j < n - 1; j++) {
      const p = c * n + j;
      index.push(p, p + 1, p + n, p + n, p + 1, p + n + 1);
    }
  }
  return finish(pos, index, deep);
}

/* ------------------------------------------------------------------ */
/* An arcade                                                           */
/* ------------------------------------------------------------------ */

/**
 * shape: the outline in Arch.svg's units, y down; unit: the world size of
 * one; height, depth: world size. Leg bottoms at y = 0, front face at z = 0.
 * mirror = true flips it left to right.
 */
export function arcadeGeometry(shape, { unit, height, depth, mirror, seed, look }) {
  const rand = seeded(seed * 577 + 3);
  const src = shape.getPoints(28).map((p) => new THREE.Vector2(p.x * unit, height - p.y * unit));
  const pts = src.filter((p, i) => p.distanceTo(src[(i + 1) % src.length]) > 1e-4);
  if (THREE.ShapeUtils.area(pts) < 0) pts.reverse(); // counterclockwise: the stone is on the left

  // walk round the outline
  const N = pts.length;
  const at = [0];
  const dir = pts.map((p, i) => {
    const d = pts[(i + 1) % N].clone().sub(p);
    at.push(at[i] + d.length());
    return d.normalize();
  });
  const total = at[N];
  const corner = pts.map((_, i) => dir[(i + N - 1) % N].dot(dir[i]) < 0.8);
  const corners = at.slice(0, N).filter((_, i) => corner[i]);
  const place = (s) => {
    // only when needed: rounding would slip a corner back onto the side before it
    if (s < 0) s += total;
    else if (s >= total) s -= total;
    let i = 0;
    let hi = N;
    while (hi - i > 1) {
      const mid = (i + hi) >> 1;
      if (at[mid] <= s) i = mid;
      else hi = mid;
    }
    const t = (s - at[i]) / (at[i + 1] - at[i]);
    const p = pts[i].clone().lerp(pts[(i + 1) % N], t);
    // the direction turns evenly round the curves
    const d0 = corner[i] ? dir[i] : dir[i].clone().add(dir[(i + N - 1) % N]).normalize();
    const d1 = corner[(i + 1) % N] ? dir[i] : dir[i].clone().add(dir[(i + 1) % N]).normalize();
    const d = d0.clone().lerp(d1, t).normalize();
    return { p, d };
  };

  const SEEN = 48; // beyond this the arcade is behind the hills: left whole
  const BAND = 0.92; // how far from the edge the front face is worked
  const Z = new THREE.Vector3(0, 0, 1);
  const cuts = [];
  const ranges = [];
  const add = (s, big, through) => {
    const { p, d } = place(s);
    if (p.y < 0.3 || p.x > SEEN) return; // under water, or out of sight
    const along = new THREE.Vector3(d.x, d.y, 0);
    const a = new THREE.Vector3(d.y, -d.x, 0);
    const length = (0.45 + big * 2.6) * between(rand, 0.75, 1.25) * look.size;
    const reachA = Math.min(0.62, (0.14 + big * 0.6) * between(rand, 0.7, 1.2) * look.size);
    const reachB = Math.min(1.2, (0.12 + big * 0.95) * between(rand, 0.7, 1.2) * look.size);
    cuts.push(bite(rand, { at: new THREE.Vector3(p.x, p.y, 0), along, a, b: Z, length, reachA: through ? reachA * 0.8 : reachA, reachB, through }));
    ranges.push([s, length * 0.65]);
  };
  const pieces = Math.round((total * look.chips) / 3.4);
  for (let i = 0; i < pieces; i++) {
    const s = (total * (i + rand())) / pieces;
    const big = pick(rand);
    add(s, big, false);
    if (big > 0.12 && rand() < 0.6) add(s + (rand() < 0.5 ? -1 : 1) * between(rand, 0.4, 1.1), big * 0.3, false);
    // now and then the break goes all the way through the wall
    if (big > 0.3 && rand() < 0.5) add(s + between(rand, -0.5, 0.5), big * 0.7, true);
  }
  // the open end over the river has suffered most
  for (let i = 0; i < N; i++) {
    const q = pts[(i + 1) % N];
    if (pts[i].x > 0.01 || q.x > 0.01) continue;
    if (!look.chips) break;
    // both of its corners are gone, right through the wall, and a piece of the face between them
    for (const [k, big] of [[i, 1.15], [(i + 1) % N, 0.8]]) {
      const into = dir[(k + N - 1) % N].clone().add(dir[k]).normalize();
      const along = new THREE.Vector3(into.x, into.y, 0);
      const a = new THREE.Vector3(into.y, -into.x, 0);
      const reachA = Math.min(0.85, big * 0.7 * look.size);
      cuts.push(bite(rand, { at: new THREE.Vector3(pts[k].x, pts[k].y, 0), along, a, b: Z, length: reachA * 3.4, reachA, reachB: 1, through: true }));
      ranges.push([at[k], reachA * 1.8]);
    }
    add(at[i] + (at[i + 1] - at[i]) * 0.5, 0.5, false);
  }
  const dents = Math.round((total * look.dents) / 4);
  for (let i = 0; i < dents; i++) {
    const s = rand() * total;
    const { p, d } = place(s);
    if (p.x > SEEN) continue;
    const width = between(rand, 0.25, 0.6) * look.size;
    const face = rand() < 0.6;
    const c = face ? new THREE.Vector3(p.x - d.y * 0.45, p.y + d.x * 0.45, 0) : new THREE.Vector3(p.x, p.y, -between(rand, 0.3, 1.2));
    cuts.push(dent(c, face ? Z : new THREE.Vector3(d.y, -d.x, 0), width, width * between(rand, 0.12, 0.22)));
    ranges.push([s, width * 1.05]);
  }

  // cuts near the seam count on both sides of it
  const wrapped = ranges.flatMap(([s, h]) => [[s, h], [s - total, h], [s + total, h]]);
  const cols = columns(0, total, 0.8, at.slice(0, N), wrapped);
  cols.pop(); // the same place as the first

  // the section, from inside the front face out to its edge and back along the reveal: (inwards, back)
  const b = 0.015 + 0.03 * look.wear;
  const rows = [];
  for (const k of [1, 0.78, 0.6, 0.46, 0.35, 0.26, 0.18, 0.11, 0.06]) rows.push([BAND * k, 0]);
  rows.push([b, 0], [b * 0.3, -b * 0.3], [0, -b]);
  for (const k of [0.06, 0.12, 0.19, 0.28, 0.38, 0.52, 0.7, 1]) rows.push([0, -depth * k]);
  const n = rows.length;
  const M = cols.length;
  const pos = [];
  for (const s of cols) {
    const { p, d } = place(s);
    // room to the corner before and after, so the bands meet on its diagonal
    let before = 1e3;
    let after = 1e3;
    for (const c of corners) {
      for (const k of [c - total, c, c + total]) {
        if (k <= s) before = Math.min(before, s - k);
        if (k >= s) after = Math.min(after, k - s);
      }
    }
    const w = (wobble(s, seed) - 1) * 0.03 * look.wear * smoothstep(0, 0.6, Math.min(before, after));
    for (const [inwards, back] of rows) {
      const shift = Math.max(0, inwards - before) - (before > 0 ? Math.max(0, inwards - after) : 0);
      const o = -inwards + w * (1 - clamp(inwards / BAND));
      pos.push(p.x + d.x * shift + d.y * o, p.y + d.y * shift - d.x * o, back);
    }
  }
  const deep = carve(pos, cuts, rand, { n, edge: 11, first: 1 });

  const index = [];
  for (let c = 0; c < M; c++) {
    const q = ((c + 1) % M) * n;
    for (let j = 0; j < n - 1; j++) {
      const p = c * n + j;
      index.push(p, p + 1, q + j, q + j, p + 1, q + j + 1);
    }
  }
  // the rest of the front face, and the back
  const cap = (row, flip) => {
    const ring = [];
    for (let c = 0; c < M; c++) {
      const i = c * n + row;
      const v = new THREE.Vector2(pos[i * 3], pos[i * 3 + 1]);
      if (!ring.length || v.distanceTo(ring[ring.length - 1].v) > 1e-4) ring.push({ i, v });
    }
    if (ring[0].v.distanceTo(ring[ring.length - 1].v) < 1e-4) ring.pop();
    for (const t of THREE.ShapeUtils.triangulateShape(ring.map((e) => e.v), [])) {
      const [x, y, z] = t.map((k) => ring[k].i);
      if (flip) index.push(x, z, y);
      else index.push(x, y, z);
    }
  };
  cap(0, false);
  cap(n - 1, true);

  if (mirror) {
    for (let i = 0; i < pos.length; i += 3) pos[i] = -pos[i];
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 2]] = [index[i + 2], index[i]];
  }
  return finish(pos, index, deep);
}
