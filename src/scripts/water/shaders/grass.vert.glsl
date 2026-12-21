// Instanced grass blades. terrain.glsl is prepended by grass.js.
//
// The blades form a patch that travels with the camera: each blade's z is
// wrapped into [camZ - (patchLength - behind), camZ + behind], so a fixed
// number of blades covers an endless path.

attribute vec4 aOffset;   // x, (unused), z, rotation
attribute vec2 aScale;    // height, width
attribute float aRand;

uniform float uTime;
uniform float uCamZ;
uniform float uPatchLength;
uniform float uBehind;
uniform vec2  uWindDir;
uniform float uWindStrength;

// cursor push waves (wave simulation, see trail.frag.glsl)
uniform sampler2D uPush;
uniform vec2  uPushCenter;
uniform float uPushSize;
uniform float uPushTexel;
uniform float uPushStrength;

varying float vH;
varying float vWave;
varying float vPush;
varying float vRand;
varying vec3  vWorld;

// slope of the push simulation at world xz (zero outside its grid)
vec2 pushGradient(vec2 p) {
  vec2 uv = (p - uPushCenter) / uPushSize + 0.5;
  vec2 fade = smoothstep(0.0, 0.05, uv) * smoothstep(1.0, 0.95, uv);
  float f = fade.x * fade.y;
  if (f <= 0.0) return vec2(0.0);
  float e = uPushTexel;
  float hl = texture2D(uPush, uv - vec2(e, 0.0)).r;
  float hr = texture2D(uPush, uv + vec2(e, 0.0)).r;
  float hd = texture2D(uPush, uv - vec2(0.0, e)).r;
  float hu = texture2D(uPush, uv + vec2(0.0, e)).r;
  return vec2(hr - hl, hu - hd) * f;
}

void main() {
  float zMin = uCamZ + uBehind - uPatchLength;
  float z = zMin + mod(aOffset.z - zMin, uPatchLength);
  vec2 base = vec2(aOffset.x, z);
  float ground = sampleHeight(base);

  // no grass under water or on the beach (it tops out at 0.32). Up from
  // the sand it starts sparse, in clumps, short, and thickens up the slope:
  // each blade has its own height at which it appears
  float clump = tNoise(base * 0.45) * 0.5 + tNoise(base * 1.7) * 0.25;
  float from = 0.36 + aRand * aRand * 0.55 + clump * 0.35;
  float grow = smoothstep(from, from + 0.25, ground) * smoothstep(zMin, zMin + 25.0, z);

  float h = uv.y;
  vec3 p = position;
  p.x *= aScale.y * grow; // shrink width with height so growing-in blades stay slender
  p.y *= aScale.x * grow;
  float c = cos(aOffset.w), s = sin(aOffset.w);
  p.xz = mat2(c, -s, s, c) * p.xz;

  // wind: long bands rolling across the field in the wind direction (warped so
  // they are not perfectly straight), on top of broad gusts and per-blade flutter
  float along = dot(base, uWindDir);
  float warp = tNoise(base * 0.025 + 3.0) * 5.0;
  float band = sin(along * 0.22 - uTime * 1.6 + warp) * 0.5 + 0.5;
  float wave = smoothstep(0.45, 1.0, band);
  float gust = tNoise(base * 0.07 - uWindDir * uTime * 0.9);
  gust = gust * gust;
  float flutter = sin(uTime * 3.2 + aRand * 40.0 + base.x * 0.4) * 0.12;
  float bend = (0.2 + gust * 0.9 + wave * 1.1 + flutter) * uWindStrength * h * h * aScale.x * grow;

  vec3 world = vec3(base.x, ground, base.y) + p;
  world.xz += uWindDir * bend;

  // cursor push: blades lean down the slope of the travelling push wave
  vec2 push = (h > 0.0 && uPushStrength > 0.0) ? pushGradient(base) * uPushStrength : vec2(0.0);
  float pl = length(push);
  if (pl > 1.4) push *= 1.4 / pl;
  world.xz += push * h * h * aScale.x * grow;

  float total = bend * bend + dot(push, push) * h * h * h * h * aScale.x * aScale.x;
  world.y -= total * 0.45; // keep blade length roughly constant

  vH = h;
  vWave = wave * 0.7 + gust * 0.3;
  vPush = min(pl, 1.0);
  vRand = aRand;
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
