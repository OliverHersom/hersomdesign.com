// Shared terrain height function, used by both the hill mesh and the grass
// so blades always sit exactly on the ground.
// Coordinates are world xz. The water channel runs along z at x = 0.

uniform float uChannel; // half-width of the water channel
uniform float uHillHeight; // overall height of the hills (1 = original)
uniform float uBeach;      // the sandy shelf's width, on average: the hills start this far from the shore
uniform float uBeachVary;  // how much that width changes along the river
uniform float uOpenZ;   // beyond this z (further away) the hills sink → open water horizon

float tHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float tNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1, 0)), u.x),
             mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), u.x), u.y);
}

float tFbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * tNoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s;
}

float terrainHeight(vec2 p) {
  float side = sign(p.x);
  // gently wavy shoreline
  float wobble = (tNoise(vec2(p.y * 0.035, side * 7.0)) - 0.5) * 5.0;
  float d = abs(p.x) - (uChannel + wobble);  // distance from the shore (negative = in water)

  // a gently sloping beach out of the water, then the hills behind it
  float sand = mix(-1.5, 0.32, smoothstep(0.5, 4.0, d));
  // the beach widens into bays and narrows where the grass reaches the water
  float bays = tNoise(vec2(p.y * 0.055, side * 3.1)) + (tNoise(vec2(p.y * 0.19, side * 5.3)) - 0.5) * 0.45;
  bays = smoothstep(0.3, 0.75, bays); // the full range: grass at the water … wide bays
  float dl = d - uBeach * mix(1.0, 0.1 + 1.8 * bays, uBeachVary);
  float bank = smoothstep(-1.0, 5.0, dl);
  float hills = tFbm(p * 0.022 + vec2(side * 13.0, 0.0));
  float rise = smoothstep(0.0, 30.0, dl);

  float land = 0.3 + (hills * 2.5 + rise * (4.0 + hills * 22.0)) * uHillHeight;
  float h = mix(sand, max(land, sand), bank);

  // past the arch the land falls away into open water
  float open = smoothstep(uOpenZ, uOpenZ - 50.0, p.y);
  return mix(h, -2.0, open);
}
