import * as THREE from 'three';

/**
 * JavaScript twin of terrainHeight() in shaders/terrain.glsl.
 * Used to find what the cursor is pointing at (water or a grassy hill).
 * Keep the two in sync if you change the terrain shape.
 */
const fract = (x) => x - Math.floor(x);

function tHash(x, y) {
  let px = fract(x * 123.34);
  let py = fract(y * 456.21);
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d;
  py += d;
  return fract(px * py);
}

function tNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = tHash(ix, iy), b = tHash(ix + 1, iy), c = tHash(ix, iy + 1), d = tHash(ix + 1, iy + 1);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}

function tFbm(x, y) {
  let s = 0, a = 0.5;
  for (let i = 0; i < 5; i++) {
    s += a * tNoise(x, y);
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.2;
    a *= 0.5;
  }
  return s;
}

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** the river's middle at z (config.terrain.river) */
export function riverX(z, { sway, bend, from, to }) {
  const s = from - z;
  const len = from - to;
  const on = smoothstep(0, len * 0.3, s) * (1 - smoothstep(len * 0.7, len, s));
  return sway * on * Math.sin((s * Math.PI * 2) / bend);
}

/** the same course evened out over `cut` ahead and behind: the camera's path */
export function easedRiverX(z, river, cut) {
  let sum = 0;
  let weight = 0;
  for (let i = -6; i <= 6; i++) {
    const k = 1 + Math.cos((i / 7) * Math.PI); // most weight in the middle
    sum += riverX(z + (i / 6) * cut, river) * k;
    weight += k;
  }
  return sum / weight;
}

/** T: config.terrain */
export function terrainHeight(x, z, openZ, T) {
  const qx = x - riverX(z, T.river);
  const side = Math.sign(qx);
  const wobble = (tNoise(z * 0.035, side * 7.0) - 0.5) * T.wobble;
  const wide = T.channel + T.basin.width * smoothstep(T.basin.from, T.basin.to, z);
  const d = Math.abs(qx) - (wide + wobble);
  const hills = tFbm(qx * 0.022 + side * 13.0, z * 0.022);
  const rise = smoothstep(-1.0, 32.0, d);
  const land = 0.45 + (hills * 1.6 + rise * (5.0 + hills * 22.0)) * T.hillHeight;
  const h = -1.5 + (land + 1.5) * smoothstep(-2.0, 2.6, d);
  const open = smoothstep(openZ, openZ - 50.0, z);
  return h + (-2.0 - h) * open;
}

/**
 * March a ray over the terrain + water. Returns { point, onLand } or null (sky).
 */
export function pickSurface(ray, openZ, T, maxDist = 160) {
  const p = new THREE.Vector3();
  let prevT = 0;
  let step = 0.25;
  for (let t = 0.5; t < maxDist; t += step) {
    ray.at(t, p);
    const ground = Math.max(terrainHeight(p.x, p.z, openZ, T), 0); // water surface at y = 0
    if (p.y <= ground) {
      // refine between the last two samples
      let lo = prevT, hi = t;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        ray.at(mid, p);
        if (p.y <= Math.max(terrainHeight(p.x, p.z, openZ, T), 0)) hi = mid;
        else lo = mid;
      }
      ray.at(hi, p);
      const h = terrainHeight(p.x, p.z, openZ, T);
      return { point: p, onLand: h > 0.05 };
    }
    prevT = t;
    step = Math.min(1.0, step * 1.04); // coarser further away
  }
  return null;
}
