import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, seeded, smoothstep } from '../utils/math.js';
import { riverX, terrainHeight } from '../utils/terrainHeight.js';

/**
 * Pale, weathered boulders along the river (config.rocks): small groups, each
 * a large rock with a few middling and small ones round it, sunk into the
 * bank or the shallows, and a few big ones under water with only the top out.
 *
 * No model files: a handful of stones are worked out here, and every rock is
 * one of them, turned and stretched. A stone is a ball cut by flat planes
 * (its broken faces), its edges worn round, then roughened by noise and by a
 * few cracks running through it. Each group is one mesh, so the ones out of
 * view cost nothing. The finer grain is drawn by the material.
 */

/* ------------------------------------------------------------------ */
/* Noise                                                               */
/* ------------------------------------------------------------------ */
const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const mix = (a, b, t) => a + (b - a) * t;
function noise(x, y, z) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (t) => t * t * (3 - 2 * t);
  const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  const row = (b, c) => mix(hash(i, j + b, k + c), hash(i + 1, j + b, k + c), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}
/** -1..1, in three sizes */
const rough = (x, y, z) =>
  (noise(x, y, z) * 0.57 + noise(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 5, z * 4.3) * 0.15) * 2 - 1;

/* ------------------------------------------------------------------ */
/* One stone, about 1 in radius                                        */
/* ------------------------------------------------------------------ */
function stone(seed, detail, rugged = 1) {
  const rand = seeded(seed * 733 + 17);
  const planes = [];
  const N = 13;
  const turn = rand() * 6.28;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N;
    const a = i * 2.399963 + turn;
    const h = Math.sqrt(1 - y * y);
    const n = new THREE.Vector3(Math.cos(a) * h, y, Math.sin(a) * h);
    n.x += (rand() - 0.5) * 0.7;
    n.y += (rand() - 0.5) * 0.7;
    n.z += (rand() - 0.5) * 0.7;
    planes.push({ n: n.normalize(), d: 0.62 + rand() * 0.36 });
  }
  const tilt = new THREE.Vector3(rand() - 0.5, 1.6, rand() - 0.5).normalize(); // across the cracks
  const o = seed * 19.7;

  /** the surface in direction v: writes it to `to`, returns how deep in a crack it lies */
  const surface = (v, to) => {
    let r = 1.25;
    for (const { n, d } of planes) {
      const c = v.dot(n);
      if (c < 0.2) continue;
      // the nearest plane wins, the edge between two worn round
      const q = d / c;
      const k = 0.09;
      const h = Math.max(k - Math.abs(r - q), 0) / k;
      r = Math.min(r, q) - (h * h * k) / 4;
    }
    to.copy(v).multiplyScalar(r);
    const big = rough(to.x * 1.7 + o, to.y * 1.7, to.z * 1.7);
    const small = rough(to.x * 5.5, to.y * 5.5 + o, to.z * 5.5);
    // cracks: thin lines where a wavering layer count passes a whole number
    const layer = to.dot(tilt) * 2.3 + big * 0.55 + o;
    const crack = (1 - smoothstep(0, 0.11, Math.abs(layer - Math.round(layer)))) * smoothstep(-0.1, 0.35, rough(to.x * 1.3, to.y * 1.3, to.z * 1.3 + o));
    to.addScaledVector(v, big * 0.075 + small * 0.035 * rugged - crack * 0.075 * rugged);
    return clamp(crack * 0.8 + Math.max(0, -small) * 0.7 + Math.max(0, -big) * 0.35);
  };

  let geo = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo, 1e-4);
  const pos = geo.getAttribute('position');
  const deep = new Float32Array(pos.count);
  const v = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    deep[i] = surface(v, p);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  return { geo, deep };
}

/* ------------------------------------------------------------------ */
/* The material                                                        */
/* ------------------------------------------------------------------ */
function rockMaterial(look, light) {
  const mat = new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShade = { value: new THREE.Color(look.shade) };
    shader.uniforms.uWarm = { value: new THREE.Color(look.warm) };
    shader.uniforms.uKey = { value: light };
    shader.uniforms.uGrain = { value: look.grain };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aDeep;\nvarying vec2 vDeep;\nvarying vec3 vWN;\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = aDeep;\nvWN = normal;\nvWP = position;'); // built in world space
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uShade;
        uniform vec3 uWarm;
        uniform vec3 uKey;
        uniform float uGrain;
        varying vec2 vDeep; // how deep in a crack; how high over the ground
        varying vec3 vWN;
        varying vec3 vWP;
        float rHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float rNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          vec2 o = vec2(0.0, 1.0);
          return mix(
            mix(mix(rHash(i), rHash(i + o.yxx), f.x), mix(rHash(i + o.xyx), rHash(i + o.yyx), f.x), f.y),
            mix(mix(rHash(i + o.xxy), rHash(i + o.yxy), f.x), mix(rHash(i + o.xyy), rHash(i + 1.0), f.x), f.y), f.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // layered grain, flattened like sediment, and finer pits
        float rGrain = rNoise(vWP * vec3(2.2, 6.5, 2.2)) * 0.6 + rNoise(vWP * 11.0) * 0.4;
        vec3 wn = normalize(vWN);
        float lit = dot(wn, uKey) * 0.5 + 0.5;
        // the faces turned away fall into a cool shade, the lit ones stay pale and warm
        diffuseColor.rgb = mix(uShade, diffuseColor.rgb, smoothstep(0.22, 0.78, lit + (rGrain - 0.5) * 0.18));
        diffuseColor.rgb *= 1.0 + (rGrain - 0.5) * 0.2 * uGrain;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.74, 0.71, 0.8), vDeep.x);
        // the pink of the meadow, thrown back onto their lower parts, and less light down there
        float low = 1.0 - smoothstep(0.0, 1.0, vDeep.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uWarm, low * 0.8);
        // damp just over the water
        float damp = 1.0 - smoothstep(0.05, 0.4 + rGrain * 0.25, vWP.y);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.78, 0.8, 0.88), damp);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.35, damp);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 grad = sign(det) * (dFdx(rGrain) * r1 + dFdy(rGrain) * r2);
          normal = normalize(abs(det) * normal - grad * 0.07 * uGrain);
        }`,
      );
  };
  return mat;
}

/* ------------------------------------------------------------------ */
/* The groups                                                          */
/* ------------------------------------------------------------------ */
export function createRocks({ settings, terrain, openZ, light }) {
  // the smaller they are, the fewer triangles they need
  const large = [1, 2, 3].map((s) => stone(s, 15));
  const medium = [1, 2, 3].map((s) => stone(s, 9));
  const small = [4, 5, 6].map((s) => stone(s, 5));
  const sunken = [7, 8].map((s) => stone(s, 21, 2)); // seen from close by, so rougher and finer
  const material = rockMaterial(settings, light);
  const group = new THREE.Group();

  for (const place of settings.places) {
    const rand = seeded(place.seed * 191 + 3);
    const { side, z } = place;
    const ground = (x, at) => terrainHeight(x, at, openZ, terrain);
    // where this bank comes out of the water
    const middle = riverX(z, terrain.river);
    let shore = 2;
    while (shore < 30 && ground(middle + side * shore, z) < 0) shore += 0.1;
    const cx = middle + side * (shore + place.out);

    const parts = [];
    const add = (from, x, at, size) => {
      const s = new THREE.Vector3(size * (0.9 + rand() * 0.45), size * (0.85 + rand() * 0.35), size * (0.8 + rand() * 0.4));
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler((rand() - 0.5) * 0.6, rand() * 6.28, (rand() - 0.5) * 0.6));
      if (place.top) s.y *= 1.35; // steeper, or the part that shows is a flat mound
      // its widest part goes under the lowest ground (or the water) all round
      // it: any higher and its underside shows, and it seems to float
      let foot = ground(x, at);
      for (let i = 0; i < 8; i++) foot = Math.min(foot, ground(x + Math.cos(i * 0.785) * size, at + Math.sin(i * 0.785) * size));
      foot = Math.max(foot, 0);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, foot - s.y * 0.18, at), turn, s);
      if (place.top) {
        // a sunken one: only its top, this high, is out of the water
        const g = from.geo.clone().applyMatrix4(m);
        g.computeBoundingBox();
        m.elements[13] += place.top * (size / place.size) - g.boundingBox.max.y;
        g.dispose();
      }
      parts.push({ from, foot, tall: place.top ? place.top * 0.3 : size * 0.9, m });
    };
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const S = place.size;
    add(pick(place.top ? sunken : large), cx, z, S);
    // the others lean round it, mostly on the side of the water, where they show
    const rest = place.count - 1;
    for (let i = 0; i < rest; i++) {
      const middling = i < Math.ceil(rest * 0.35);
      const size = S * (middling ? 0.42 + rand() * 0.2 : 0.13 + rand() * 0.16);
      const a = ((i + rand() * 0.7) / rest) * 4.2 - 0.6;
      const far = S * (middling ? 1.15 : 1.35 + rand() * 0.9);
      add(pick(place.top ? sunken : middling ? medium : small), cx - side * Math.sin(a) * far, z + Math.cos(a) * far, size);
    }

    const P = [], M = [], D = [], I = [];
    for (const { from, foot, tall, m } of parts) {
      const g = from.geo.clone().applyMatrix4(m);
      const p = g.getAttribute('position');
      const base = P.length / 3;
      P.push(...p.array);
      M.push(...g.getAttribute('normal').array);
      for (let i = 0; i < p.count; i++) D.push(from.deep[i], (p.getY(i) - foot) / tall);
      for (const i of g.index.array) I.push(base + i);
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(M, 3));
    geo.setAttribute('aDeep', new THREE.Float32BufferAttribute(D, 2));
    geo.setIndex(I);
    geo.computeBoundingSphere();
    group.add(new THREE.Mesh(geo, material));
  }
  [...large, ...medium, ...small, ...sunken].forEach((s) => s.geo.dispose());
  return { mesh: group };
}
