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

export function terrainHeight(x, z, channel, openZ, hillHeight = 1, beach = 0, beachVary = 0) {
  const side = Math.sign(x);
  const wobble = (tNoise(z * 0.035, side * 7.0) - 0.5) * 5.0;
  const d = Math.abs(x) - (channel + wobble);
  const sand = -1.5 + 1.82 * smoothstep(0.5, 4.0, d);
  const bays = tNoise(z * 0.055, side * 3.1) + (tNoise(z * 0.19, side * 5.3) - 0.5) * 0.45;
  const wide = smoothstep(0.3, 0.75, bays);
  const dl = d - beach * (1 + (0.1 + 1.8 * wide - 1) * beachVary);
  const bank = smoothstep(-1.0, 5.0, dl);
  const hills = tFbm(x * 0.022 + side * 13.0, z * 0.022);
  const rise = smoothstep(0.0, 30.0, dl);
  const land = 0.3 + (hills * 2.5 + rise * (4.0 + hills * 22.0)) * hillHeight;
  const h = sand + (Math.max(land, sand) - sand) * bank;
  const open = smoothstep(openZ, openZ - 50.0, z);
  return h + (-2.0 - h) * open;
}

/**
 * March a ray over the terrain + water. Returns { point, onLand } or null (sky).
 */
export function pickSurface(ray, channel, openZ, hillHeight = 1, beach = 0, beachVary = 0, maxDist = 160) {
  const p = new THREE.Vector3();
  let prevT = 0;
  let step = 0.25;
  for (let t = 0.5; t < maxDist; t += step) {
    ray.at(t, p);
    const ground = Math.max(terrainHeight(p.x, p.z, channel, openZ, hillHeight, beach, beachVary), 0); // water surface at y = 0
    if (p.y <= ground) {
      // refine between the last two samples
      let lo = prevT, hi = t;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        ray.at(mid, p);
        if (p.y <= Math.max(terrainHeight(p.x, p.z, channel, openZ, hillHeight, beach, beachVary), 0)) hi = mid;
        else lo = mid;
      }
      ray.at(hi, p);
      const h = terrainHeight(p.x, p.z, channel, openZ, hillHeight, beach, beachVary);
      return { point: p, onLand: h > 0.05 }; // the beach counts as land
    }
    prevT = t;
    step = Math.min(1.0, step * 1.04); // coarser further away
  }
  return null;
}
