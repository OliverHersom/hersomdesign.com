// Water fragment shader.
// Planar reflection (three's Reflector) perturbed by a spectrum of
// directional waves that follow deep-water dispersion (w = sqrt(g k)),
// so long swells travel slower than short ripples like real water.
// Plus: per-distance wave LOD (no shimmering), vertical reflection smear,
// Schlick Fresnel, sun glitter path, pointer ripples and fog.

uniform vec3 color;           // required by Reflector (unused)
uniform sampler2D tDiffuse;   // reflection render target (from Reflector)

uniform float uTime;
uniform vec3  uDeep;          // colour of the water body
uniform vec3  uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3  uSunDir;
uniform vec3  uSunColor;
uniform vec2  uWindDir;

uniform float uWaveScale;
uniform float uWaveSpeed;
uniform float uNormalStrength;
uniform float uDistortion;
uniform float uBlur;
uniform float uChroma;
uniform float uIridescence;
uniform float uMinReflect;

// mouse wake simulation (see trail.frag.glsl)
uniform sampler2D uTrail;
uniform vec2  uTrailCenter;   // world xz of the grid centre
uniform float uTrailSize;     // world size of the grid
uniform float uTrailTexel;    // 1 / resolution
uniform float uTrailStrength;

// caustics
uniform float uCausticStrength;
uniform float uCausticScale;
uniform float uCausticSpeed;
uniform vec3  uCausticColor;

// rising platforms: round footprints (centre xz, radius; 0 = still under water), contact line, travelling swells
uniform vec3  uStairDiscs[8];
uniform float uStairContact;
uniform vec4  uSwells[4];     // x = start time, y = amplitude
uniform float uSwellSpeed;
uniform float uSwellK;

varying vec4 vReflUv;
varying vec3 vWorld;

#define WAVES 20
#define G 9.81

// Gradient of the height field (dh/dx, dh/dz)
vec2 waveGradient(vec2 p, float dist) {
  vec2 grad = vec2(0.0);
  float amp = 1.0;
  float k = 0.32 * uWaveScale;         // wavenumber of the longest wave
  float t = uTime * uWaveSpeed;
  float total = 0.0;

  for (int i = 0; i < WAVES; i++) {
    float fi = float(i);
    // golden-angle spread of directions, pulled towards the wind
    float a = fi * 2.39996;
    vec2 dir = normalize(mix(vec2(cos(a), sin(a)), uWindDir, 0.55));
    float omega = sqrt(G * k);
    float phase = dot(dir, p) * k - omega * t + fi * 1.618;

    // fade waves that are smaller than a pixel at this distance
    float lod = 1.0 - smoothstep(250.0, 900.0, k * dist);
    if (lod <= 0.0) break; // every following wave is shorter still

    grad += dir * cos(phase) * amp * k * lod;
    total += amp;
    amp *= 0.78;
    k *= 1.24;
  }
  grad /= total;
  return grad;
}

// Slope of the mouse wake height field at world position p
vec2 trailGradient(vec2 p) {
  if (uTrailStrength <= 0.0) return vec2(0.0); // wake switched off
  vec2 uv = (p - uTrailCenter) / uTrailSize + 0.5;
  vec2 fade = smoothstep(0.0, 0.06, uv) * smoothstep(1.0, 0.94, uv);
  float f = fade.x * fade.y;
  if (f <= 0.0) return vec2(0.0);
  float e = uTrailTexel;
  float hl = texture2D(uTrail, uv - vec2(e, 0.0)).r;
  float hr = texture2D(uTrail, uv + vec2(e, 0.0)).r;
  float hd = texture2D(uTrail, uv - vec2(0.0, e)).r;
  float hu = texture2D(uTrail, uv + vec2(0.0, e)).r;
  return vec2(hr - hl, hu - hd) * uTrailStrength * f;
}

// Animated Voronoi edges: thin bright lines where light focuses (F2 - F1 close to 0)
vec2 cHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
// Distance to the nearest platform above the water, and the outward direction
float stairDist(vec2 p, out vec2 dir) {
  float best = 1e4;
  dir = vec2(0.0, 1.0);
  for (int i = 0; i < 8; i++) {
    vec3 c = uStairDiscs[i];
    if (c.z <= 0.0) continue;
    vec2 d = p - c.xy;
    float l = length(d);
    float s = l - c.z;
    if (s < best) {
      best = s;
      dir = l > 1e-4 ? d / l : vec2(0.0, 1.0);
    }
  }
  return best;
}

// Swells pushed out by the stairs: rings expanding from the footprint
vec2 swellGradient(vec2 p, out float crest) {
  vec2 grad = vec2(0.0);
  crest = 0.0;
  vec2 dir;
  float d = stairDist(p, dir);
  if (d < 0.0) return grad;
  for (int i = 0; i < 4; i++) {
    float amp = uSwells[i].y;
    float age = uTime - uSwells[i].x;
    if (amp <= 0.0 || age < 0.0 || age > 14.0) continue;
    float R = age * uSwellSpeed;
    float x = d - R;
    float w = 1.6 + R * 0.06;                          // the packet spreads as it travels
    float env = exp(-x * x / (w * w));
    float fade = amp * exp(-age * 0.22) * smoothstep(0.0, 0.6, age);
    float c = cos(x * uSwellK), s = sin(x * uSwellK);
    float dh = fade * env * (-2.0 * x / (w * w) * c - uSwellK * s);
    grad += dir * dh;
    crest += fade * env * max(c, 0.0);
  }
  return grad;
}

float causticLayer(vec2 p, float t) {
  vec2 i = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = cHash2(i + g);
      o = 0.5 + 0.4 * sin(t + 6.2831 * o);   // cells drift
      float d = length(g + o - f);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return 1.0 - smoothstep(0.0, 0.12, f2 - f1);
}
// One Voronoi layer, its brightness broken up by a cheap interference pattern
float caustics(vec2 p, vec2 warp) {
  float t = uTime * uCausticSpeed;
  p = p * uCausticScale + warp;
  float a = causticLayer(p, t);
  float m = 0.65 + 0.35 * sin(p.x * 0.9 + t * 1.3) * sin(p.y * 0.7 - t);
  return a * a * m;
}

vec3 rainbow(float t) {
  return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;

  vec2 g = waveGradient(vWorld.xz, dist);
  // flatten slightly with distance: far water reads as a calm mirror
  float strength = uNormalStrength * mix(1.0, 0.45, smoothstep(10.0, 120.0, dist)) * 6.0;
  g *= strength;
  g += trailGradient(vWorld.xz);
  float crest = 0.0;
  if (uStairContact > 0.0) g += swellGradient(vWorld.xz, crest);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

  // Schlick Fresnel (F0 of water ~ 0.02), lifted by uMinReflect for the stylised mirror look
  float cosT = clamp(dot(V, n), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
  fresnel = mix(fresnel, 1.0, uMinReflect);

  // Reflection lookup, distorted mostly vertically (reflections stretch towards the viewer)
  vec2 uv = vReflUv.xy / vReflUv.w;
  vec2 offset = vec2(n.x * 0.5, n.z) * uDistortion / (1.0 + dist * 0.025);
  float split = uChroma * (0.3 + length(n.xz) * 8.0);

  vec3 refl = vec3(0.0);
  float blur = uBlur * (1.0 + dist * 0.02);
  for (int i = -1; i <= 1; i++) {
    vec2 o = uv + offset + vec2(0.0, float(i) * blur * 1.6);
    refl.r += texture2D(tDiffuse, o + offset * split).r;
    refl.g += texture2D(tDiffuse, o).g;
    refl.b += texture2D(tDiffuse, o - offset * split).b;
  }
  refl /= 3.0;

  // Body colour: deep tint, lit a little by the sky from above
  vec3 body = uDeep * (0.6 + 0.4 * n.y);

  vec3 col = mix(body, refl, fresnel);

  // Subtle iridescent sheen on steeper ripples
  float slope = length(n.xz);
  vec3 irid = rainbow(slope * 5.0 + dist * 0.01 + uTime * 0.02);
  col = mix(col, col * irid * 1.4, uIridescence * smoothstep(0.02, 0.2, slope));

  // Caustic light network, bent by the waves; fades out with distance to avoid shimmer.
  // Adds bright lines and slightly deepens the gaps for extra tonality.
  float cFade = 1.0 - smoothstep(6.0, 38.0, dist);
  if (cFade > 0.0 && uCausticStrength > 0.0) {
    float c = caustics(vWorld.xz, n.xz * 2.5);
    col = mix(col, col * (1.0 - 0.12 * uCausticStrength * 2.0), (1.0 - c) * cFade * 0.5);
    col += uCausticColor * c * uCausticStrength * cFade * (1.0 - fresnel * 0.5);
  }

  // Sun glitter path: sharp sparkles + a broad sheen
  vec3 R = reflect(-V, n);
  float s = max(dot(R, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(s, 900.0) * 2.0 + pow(s, 60.0) * 0.08);

  // Swell crests catch a little light; a soft bright line where water meets the stairs
  col += vec3(1.0) * crest * 0.9;
  if (uStairContact > 0.0) {
    vec2 sd;
    float sdist = stairDist(vWorld.xz, sd);
    col = mix(col, vec3(1.0), uStairContact * 0.35 * (1.0 - smoothstep(0.0, 0.45, abs(sdist))));
  }

  // Fog into the horizon
  col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));

  gl_FragColor = vec4(col, 1.0);
}
