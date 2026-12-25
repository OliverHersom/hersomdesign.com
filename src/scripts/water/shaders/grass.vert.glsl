// Instanced grass blades. terrain.glsl is prepended by grass.js.
//
// The blades form a patch that travels with the camera: each blade's z is
// wrapped into [camZ - (patchLength - behind), camZ + behind], so a fixed
// number of blades covers an endless path.

attribute vec3 aOffset;   // x from the river's middle, z, rotation
attribute vec2 aScale;    // height, width
attribute float aRand;

uniform float uTime;
uniform float uCamZ;
uniform float uPatchLength;
uniform float uBehind;
uniform vec2  uWindDir;
uniform float uWindStrength;

uniform float uTufts;
uniform float uBroad; // blades drawn wider, when there are fewer of them
uniform sampler2D uTuftMap; // baked (world/heightmap.js): how tall the tufts are, which way they lean
uniform float uTuftSize;    // world units it covers

// which way the cursor's brush has blades leaning (see trail.frag.glsl)
uniform sampler2D uPush;
uniform vec2  uPushCenter;
uniform float uPushSize;
uniform float uPushStrength;

varying float vH;
varying float vWave;
varying float vPush;
varying float vRand;
varying float vTuft;
varying vec3  vWorld;

vec2 brushed(vec2 p) {
  vec2 uv = (p - uPushCenter) / uPushSize + 0.5;
  vec2 fade = smoothstep(0.0, 0.05, uv) * smoothstep(1.0, 0.95, uv);
  float f = fade.x * fade.y;
  return f > 0.0 ? texture2D(uPush, uv).rg * f : vec2(0.0);
}

void main() {
  float zMin = uCamZ + uBehind - uPatchLength;
  float z = zMin + mod(aOffset.y - zMin, uPatchLength);
  vec2 base = vec2(aOffset.x + riverX(z), z);
  vec2 land = texture2D(uHeightMap, clamp((base - uHeightMin) / uHeightSize, 0.0, 1.0)).rg;
  float ground = land.x;

  // blades out of view, or under the water, take no further work
  vec4 seen = projectionMatrix * viewMatrix * vec4(base.x, ground, base.y, 1.0);
  vec2 room = vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * 3.0; // three units more, for the blade itself
  if (ground < -0.18 || seen.w < -3.0 || abs(seen.x) > max(seen.w, 0.0) + room.x || abs(seen.y) > max(seen.w, 0.0) + room.y) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  // it grows right down to the water; short at the edge, and shorter towards
  // the far end of its patch
  float grow = mix(0.45, 1.0, smoothstep(0.0, 0.5, ground)) * smoothstep(-0.18, 0.0, ground) * smoothstep(zMin, zMin + uPatchLength * 0.3, z);

  // tufts: blades near each other share a height and a direction to lean in
  vec2 baked = texture2D(uTuftMap, base / uTuftSize + 0.5).rg;
  float tuft = baked.x;
  grow *= mix(1.0, 0.35 + 1.25 * tuft, uTufts);
  float ta = baked.y * 12.0;
  vec2 lean = vec2(cos(ta), sin(ta)) * 0.45 * uTufts;

  float h = uv.y;
  vec3 p = position;
  p.x *= aScale.y * uBroad * min(grow, 1.0); // shrink width with height so growing-in blades stay slender
  p.y *= aScale.x * grow;
  float c = cos(aOffset.z), s = sin(aOffset.z);
  p.xz = mat2(c, -s, s, c) * p.xz;

  // wind: long bands rolling across the field in the wind direction (warped so
  // they are not perfectly straight), on top of broad gusts and per-blade flutter
  float along = dot(base, uWindDir);
  float warp = land.y * 5.0;
  float band = sin(along * 0.22 - uTime * 1.6 + warp) * 0.5 + 0.5;
  float wave = smoothstep(0.45, 1.0, band);
  float gust = tNoise(base * 0.07 - uWindDir * uTime * 0.9);
  gust = gust * gust;
  float flutter = sin(uTime * 3.2 + aRand * 40.0 + base.x * 0.4) * 0.12;
  float bend = (0.2 + gust * 0.9 + wave * 1.1 + flutter) * uWindStrength * h * h * aScale.x * grow;

  vec3 world = vec3(base.x, ground, base.y) + p;
  world.xz += uWindDir * bend + lean * h * h * aScale.x * grow;

  // brushed by the cursor
  vec2 push = h > 0.0 ? brushed(base) * uPushStrength : vec2(0.0);
  float pl = length(push);
  world.xz += push * h * h * aScale.x * grow * 1.3;

  float total = (bend * bend + dot(push, push) * h * h * aScale.x * aScale.x);
  world.y -= total * 0.45; // keep blade length roughly constant

  vH = h;
  vWave = wave * 0.7 + gust * 0.3;
  vPush = min(pl, 1.0);
  vRand = aRand;
  vTuft = tuft;
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
