// Shared terrain height function, used by both the hill mesh and the grass
// so blades always sit exactly on the ground.
// Coordinates are world xz. The river runs along z, winding round x = 0.
// Keep in step with utils/terrainHeight.js.

uniform float uChannel; // half-width of the water channel
uniform float uWobble; // how much its shores wander in and out
uniform float uHillHeight; // overall height of the hills (1 = original)
uniform vec4 uRiver;       // its course: swing, length of a bend, from z, to z
uniform vec3 uBasin;       // it opens out for the stairs: extra half-width, from z, to z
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

// the river's middle at z
float riverX(float z) {
  float s = uRiver.z - z;
  float len = uRiver.z - uRiver.w;
  float on = smoothstep(0.0, len * 0.3, s) * (1.0 - smoothstep(len * 0.7, len, s));
  return uRiver.x * on * sin(s * 6.28318 / uRiver.y);
}

float terrainHeight(vec2 p) {
  vec2 q = vec2(p.x - riverX(p.y), p.y); // from the river's middle
  float side = sign(q.x);
  // gently wavy shoreline
  float wobble = (tNoise(vec2(q.y * 0.035, side * 7.0)) - 0.5) * uWobble;
  float wide = uChannel + uBasin.x * smoothstep(uBasin.y, uBasin.z, q.y);
  float d = abs(q.x) - (wide + wobble);  // distance from the shore (negative = in water)

  // the hills come straight up out of the water
  float hills = tFbm(q * 0.022 + vec2(side * 13.0, 0.0));
  float rise = smoothstep(-1.0, 32.0, d);
  float land = 0.45 + (hills * 1.6 + rise * (5.0 + hills * 22.0)) * uHillHeight;
  float h = mix(-1.5, land, smoothstep(-2.0, 2.6, d));

  // past the arch the land falls away into open water
  float open = smoothstep(uOpenZ, uOpenZ - 50.0, p.y);
  return mix(h, -2.0, open);
}
