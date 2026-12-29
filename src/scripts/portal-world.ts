/**
 * The portal section's WebGL world, loaded on demand by portal.ts.
 *
 * One WebGL canvas fills the sticky stage. Each frame:
 *  1. the water channel (water/scene.js: a calm channel through pastel pink
 *     hills, stairs rising out of the water at its end) renders into a
 *     texture of its own, the camera as far down the channel as the page
 *     has scrolled;
 *  2. a full-screen shader shows that texture through a round portal in the
 *     centre. Its rim comes apart into layers of colour like a lens edge,
 *     rippling more while the page scrolls fast. Outside the portal the
 *     canvas is clear, so the dark page shows.
 *
 * The channel's own settings (colours, water, grass, path, the stairs, its
 * lens) are all in water/config.js.
 */
import * as THREE from 'three';
import { gsap, getLenis } from './motion';
import { OPEN_END, CLOSE_START, MISSION, clamp01, exitShift, setPortalCover, type PortalState } from './portal';
import { createWaterScene } from './water/scene.js';
import { render as RENDER, phoneLevels, usePortrait, palette, path, finale as FINALE } from './water/config.js';
import { createStatement, STATEMENT_LOOK } from './portal-statement';
import { createQuality, graphicsName } from './portal-quality';

/** ms between two pictures at least: 60 a second on a 120 Hz screen (75 and
 *  90 Hz screens keep theirs). How much each one draws: portal-quality.ts */
const MIN_GAP = 10.5;
/** pictures the graphics chip may still be working on when the next one starts.
 *  Browsers let them pile up on a slow chip: the scroll lags behind and nothing
 *  looks slow from here. So it waits, and the time between pictures is honest.
 *  But only once the oldest is lateMs later than this browser's quickest: some
 *  (Safari) report a finished picture several screen refreshes after it is
 *  done, which is no reason to wait. */
const AHEAD = { pictures: 3, lateMs: 45 };

/** The mission statement in the world (portal-statement.ts, which also
 *  holds its look). As the portal opens the camera glides `lead` world
 *  units into the channel, slowing as the statement appears; it hangs
 *  `ahead` world units in front of that point, always on the camera's resting
 *  line of sight, so it sits in the middle of the screen however close the
 *  camera is (the camera looks slightly up the channel). The camera drifts to
 *  `near` from it while the ring fills (MISSION.fill), then flies through
 *  the ring to `past` behind it (MISSION.out) and on down the channel,
 *  reaching the stairs as the portal starts closing.
 *  textGone, ringGone: how close each has faded out by as the camera
 *  passes through. */
const STATEMENT = {
  lead: 24,
  ahead: 6.2,
  near: 4.5,
  past: 0.8,
  textGone: [2.5, 1],
  ringGone: [0.7, 0.1],
  // how much the mouse turns the camera while it is up (1 as in the
  // channel), so the statement holds still enough to read
  steer: 0.15,
};

/** where the camera is down the channel (world units) at section progress p */
const travelAt = (p: number) => {
  const nearAt = STATEMENT.lead + STATEMENT.ahead - STATEMENT.near;
  const pastAt = STATEMENT.lead + STATEMENT.ahead + STATEMENT.past;
  const lin = (a: number, b: number) => clamp01((p - a) / (b - a));
  if (p <= MISSION.in[0]) {
    // the glide in: setting off as the portal opens, easing into the slow part
    const k = lin(OPEN_END * 0.4, MISSION.in[0]);
    return STATEMENT.lead * k * k * (3 - 2 * k);
  }
  if (p <= MISSION.fill[1]) return STATEMENT.lead + (nearAt - STATEMENT.lead) * lin(MISSION.in[0], MISSION.fill[1]);
  if (p <= MISSION.out[1]) return nearAt + (pastAt - nearAt) * lin(MISSION.fill[1], MISSION.out[1]);
  // on to the end: setting off at the same pace, gathering speed
  const k = lin(MISSION.out[1], CLOSE_START);
  return pastAt + (path.length - pastAt) * (0.3 * k + 0.7 * k * k * (3 - 2 * k));
};

/** A haze over the start of the channel, thickest towards the screen's
 *  edges (haze: its strength in the clearest and thickest wisps), the
 *  channel and the mission statement clear in the middle. Once the statement has gone, it
 *  parts from the middle outwards as the camera flies through, over
 *  `clear` of the section's progress (about two screens of scrolling),
 *  the last wisps lingering at the edges. scale: the size of its billows;
 *  drift: how fast they roll; fly: how quickly they rush past while
 *  breaking through; color: the scene's own fog. */
const FOG = {
  clear: [MISSION.out[0], MISSION.out[0] + 0.2],
  scale: 2.2,
  drift: 0.04,
  fly: 2.5,
  haze: [0.0, 0.3],
  color: palette.fog.clone().convertLinearToSRGB(),
};

/** The portal's rim: a deep, fuzzy lens edge in a few colours, white inside
 *  turning lavender-pink, purple and a deep blue as it fades into the dark,
 *  with a faint violet shade just inside it. */
const RIM = {
  colors: ['#f2c8f0', '#8f5cff', '#3d5bff'], // inside → out
  shade: '#c9b8ff', // the shade just inside
  depth: 0.35, // its strength
  depthReach: 1.6, // how far in it reaches (of the rim width)
  layers: 0.3, // the rim's width, as a share of the radius
  layersFast: 0.2, // added while scrolling fast
  rainbow: 0.9, // how strongly it is coloured (0 white)
  soft: 0.03, // how wide the blurred zone around it is (of the screen height)
  spread: 0.14, // blur along the radius at the rim
  wobble: 0.011, // how far the rim's outline waves
  ripple: 0.006, // rings travelling out from the rim
  split: 0.045, // the scene inside, pulled apart into colour at the rim
  glow: 0.22, // a pale light just outside the rim
};

const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// the scene's frame arrives tone mapped and in display colours already
const frag = /* glsl */ `
  uniform sampler2D tScene;
  uniform vec2 uAsp;     // (width / height, 1)
  uniform float uR;      // portal radius, of the screen height
  uniform float uMax;    // radius that covers the screen
  uniform float uTime;
  uniform float uWave;   // 0 still, 1 at rest, more while scrolling fast
  uniform float uSplit;  // the scene pulled apart into colour at the rim
  uniform float uLayers; // the rim's width, as a share of the radius
  uniform float uRainbow; // how strongly the rim is coloured
  uniform vec3 uRimA, uRimB, uRimC; // its colours, inside → out
  uniform vec3 uRimShade; // the shade just inside it
  uniform vec2 uDepth;    // that shade: strength, reach (of the rim width)
  uniform float uWobble;
  uniform float uRipple;
  uniform float uGlow;
  uniform float uExitOn;   // 0 before the glass appears
  uniform float uShift;    // the whole scene shifting up and away, 0 → 1
  uniform float uTravel;   // how far it moves by the end (of the screen height)
  uniform vec4 uLeave;     // its lower edge: how far it bows, how far the picture is drawn out there, colour split, glow
  uniform float uFilm;     // the film look on the way out
  uniform vec2 uGlassC;    // the glass slab: its centre on screen (0..1)
  uniform vec3 uGlassH;    // half its width, height and thickness (of the screen height)
  uniform mat3 uGlassTurn; // its rotation, as the camera sees it
  uniform mat3 uGlassView; // the camera's own rotation, for the reflections
  uniform vec2 uGlassFloor; // the step it stands on, from the camera: height, distance to its front edge (1 = as far as the glass)
  uniform vec4 uRipples[8]; // the mouse's waves: x, y, age, strength
  uniform vec2 uAir;       // the bent air round it: how strong, how far it reaches (of half its height)
  uniform vec2 uRippleLook; // their width, their speed
  uniform float uAirWaves; // the waves running through that air
  uniform vec3 uGlassTint; // what the glass takes out of the light
  uniform vec4 uGlassLook; // white in it, mirror, colour split, light on its edges
  uniform float uGlassRays; // 4 rays a pixel, or 1
  uniform float uGlassTan; // the screen's height at distance 1
  uniform float uGlassLens; // how much its faces bend the world
  uniform samplerCube tAround; // the world all round it
  uniform float uSoft;   // sets how wide the blurred zone around the rim is
  uniform float uSpread; // blur length along the radius at the rim
  uniform float uFog;    // the fog bank: 0 thick … 1 broken through
  uniform float uFogFly; // how far through it the camera has flown
  uniform float uFogFine; // how many sizes of billow it is made of, 4 at most
  uniform vec2 uFogLook; // its billows' size, rolling speed
  uniform vec3 uFogCol;
  uniform vec2 uFogHaze; // its strength: in the clearest wisps, in the thickest
  varying vec2 vUv;

  float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 q) {
    vec2 i = floor(q);
    vec2 f = fract(q);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
  }
  float fbm(vec2 q) {
    float v = 0.0;
    float a = 0.5;
    float all = 0.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uFogFine) break;
      all += a;
      v += a * noise(q);
      q = q * 2.03 + 7.1;
      a *= 0.5;
    }
    return v * 0.9375 / all; // as thick with fewer
  }

  // the fog bank in front of the camera: three layers of billows that swell
  // towards the viewer as it flies, parting from the middle as it clears
  float fogAt(vec2 p, float d) {
    if (uFog >= 1.0 || (d < 0.35 && uFogHaze.x <= 0.0)) return 0.0; // none in the middle
    float dens = 0.0;
    for (int i = 0; i < 3; i++) {
      float k = fract(uFogFly + float(i) / 3.0); // 0 far … 1 past the camera
      float zoom = mix(1.8, 0.35, k);
      float w = smoothstep(0.0, 0.3, k) * (1.0 - smoothstep(0.7, 1.0, k));
      vec2 q = p * zoom * uFogLook.x + float(i) * 13.7 + vec2(uTime * uFogLook.y, uTime * uFogLook.y * 0.4);
      dens += w * fbm(q);
    }
    dens = smoothstep(0.15, 0.85, dens * 0.9);
    // a haze, thickest towards the edges: the channel shows through from the start
    float thick = mix(uFogHaze.x, uFogHaze.y, dens) * smoothstep(0.35, 1.0, d);
    // breaking through: a hole opens in the middle and widens past the corners
    float hole = uFog * 1.6;
    float part = smoothstep(hole - 0.45, hole + 0.05, d + (dens - 0.5) * 0.35);
    return thick * mix(1.0, part, smoothstep(0.0, 0.05, uFog)) * (1.0 - smoothstep(0.75, 1.0, uFog) * (1.0 - dens * 0.4));
  }

  // ---- the glass slab, traced in its own space ----
  // a plain door shape with crisp edges (just a hairline of bevel, to catch
  // the light); h: its half sizes
  float slab(vec3 p, vec3 h) {
    float b = h.z * 0.07;
    vec3 a = abs(p) - h + b;
    return length(max(a, 0.0)) + min(max(a.x, max(a.y, a.z)), 0.0) - b;
  }
  // waves on its faces: rings running out from where the mouse came onto it, dying away (at: on the face, 1 = half the door's height)
  vec2 ripples(vec2 at) {
    vec2 sum = vec2(0.0);
    for (int i = 0; i < 8; i++) {
      vec4 q = uRipples[i]; // where, how long ago (s), how strong
      if (q.w <= 0.0 || q.z < 0.0 || q.z > 5.0) continue;
      vec2 away = at - q.xy;
      float r = length(away);
      float x = (r - q.z * uRippleLook.y) / uRippleLook.x; // from the ring's crest
      float wave = cos(x * 25.0) * exp(-x * x * 42.0) * exp(-q.z * 0.85) * smoothstep(0.0, 0.15, r) * smoothstep(0.0, 0.25, q.z);
      sum += away / max(r, 1e-3) * wave * q.w;
    }
    return sum;
  }
  // how the air round the door bends the view: an offset on screen (of its
  // height), strongest at the door's outline, gone a little way out; and the
  // trace of light its waves catch
  vec3 airAt(vec2 c0) {
    vec3 h = uGlassH * uGlassTan;
    float reach = h.y * uAir.y;
    vec3 mid = vec3((uGlassC - 0.5) * uAsp * uGlassTan, -1.0);
    vec3 o = -mid * uGlassTurn;
    vec3 v = normalize(vec3(c0 * uAsp * uGlassTan, -1.0)) * uGlassTurn;
    // where the ray passes closest (the distance has one low point: halve in on it)
    float mind = -dot(o, v);
    float size = length(h) + reach;
    if (length(o + v * mind) > size) return vec3(0.0);
    float a = mind - size;
    float b = mind + size;
    float e = h.z * 0.05;
    for (int i = 0; i < 11; i++) {
      float m = (a + b) * 0.5;
      if (slab(o + v * (m + e), h) > slab(o + v * (m - e), h)) b = m;
      else a = m;
    }
    vec3 p = o + v * (a + b) * 0.5;
    float d = max(slab(p, h), 0.0) / reach;
    if (d >= 1.0) return vec3(0.0);
    vec2 k = vec2(h.y * 0.02, 0.0);
    vec3 n = vec3(
      slab(p + k.xyy, h) - slab(p - k.xyy, h),
      slab(p + k.yxy, h) - slab(p - k.yxy, h),
      slab(p + k.yyx, h) - slab(p - k.yyx, h)
    );
    vec2 side = (uGlassTurn * n).xy / (2.0 * k.x);
    side.y *= side.y < 0.0 ? 0.22 : 1.0; // hardly below it, so the step stays a step
    float fall = (1.0 - d) * (1.0 - d) * mix(0.35, 1.0, smoothstep(-1.0, -0.6, p.y / h.y));
    // only above the step (or the water, while the door rises)
    fall *= smoothstep(-0.03, 0.02, (uGlassView * (uGlassTurn * p + mid)).y - uGlassFloor.x);
    // slow waves run outwards through it
    float loose = noise(c0 * uAsp * 14.0 + uTime * 0.25) - 0.5;
    float ring = sin(d * 17.0 + loose * 3.0 - uTime * 1.4);
    float swell = 1.0 + (0.5 * ring + 0.7 * loose) * uAirWaves;
    return vec3(-side * fall * swell * uAir.x * uGlassH.y, ring * fall * smoothstep(0.0, 0.12, d) * uAir.x * uAirWaves);
  }
  vec3 slabNormal(vec3 p, vec3 h) {
    vec2 e = vec2(h.z * 0.01, 0.0);
    vec3 n = normalize(vec3(
      slab(p + e.xyy, h) - slab(p - e.xyy, h),
      slab(p + e.yxy, h) - slab(p - e.yxy, h),
      slab(p + e.yyx, h) - slab(p - e.yyx, h)
    ));
    // the two faces are slightly hollow and not quite even, like cast glass
    vec2 u = p.xy / h.xy;
    vec2 wave = vec2(noise(u * 1.7 + 3.0 + uTime * 0.06), noise(u * 1.7 + 11.0 - uTime * 0.05)) - 0.5;
    n.xy += (ripples(p.xy / h.y) - u * uGlassLens + wave * uGlassLens * 0.25) * smoothstep(0.85, 1.0, abs(n.z));
    return normalize(n);
  }
  // the world all round, from its snapshot (linear → display)
  vec3 around(vec3 dir) {
    vec3 c = textureCubeLodEXT(tAround, uGlassView * dir, 0.0).rgb;
    return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  }
  // what a ray leaving the glass sees: the live picture where it lands on
  // screen, else the snapshot (pos, dir: as the camera sees them)
  vec3 beyond(vec3 pos, vec3 dir) {
    vec3 q = pos + dir * 1.6;
    vec2 s = q.xy / max(-q.z, 0.05) / uGlassTan / uAsp;
    float on = step(0.05, -q.z) * (1.0 - smoothstep(0.42, 0.5, max(abs(s.x), abs(s.y))));
    vec3 c = on < 1.0 ? around(dir) : vec3(0.0);
    return on > 0.0 ? mix(c, texture2D(tScene, s + 0.5).rgb, on) : c;
  }

  // the slab along the ray through c0 (from the screen's middle): its colour
  // and how much of the ray it covers
  vec3 glassAt(vec2 c0, float px, out float cover) {
    cover = 0.0;
    vec3 h = uGlassH * uGlassTan;
    vec3 mid = vec3((uGlassC - 0.5) * uAsp * uGlassTan, -1.0);
    vec3 rd = normalize(vec3(c0 * uAsp * uGlassTan, -1.0));
    vec3 o = -mid * uGlassTurn; // (vector × matrix: the inverse rotation)
    vec3 v = rd * uGlassTurn;
    vec3 inv = 1.0 / (v + vec3(equal(v, vec3(0.0))) * 1e-6);
    vec3 t1 = (-h - px * 2.0 - o) * inv;
    vec3 t2 = (h + px * 2.0 - o) * inv;
    vec3 lo = min(t1, t2);
    vec3 hi = max(t1, t2);
    float tIn = max(max(lo.x, lo.y), max(lo.z, 0.0));
    float tOut = min(hi.x, min(hi.y, hi.z));

    if (tIn < tOut) {
      float s = tIn;
      float best = 1e3;
      float at = s;
      for (int i = 0; i < 28; i++) {
        float g = slab(o + v * s, h);
        if (g < best) { best = g; at = s; }
        if (g < px * 0.05 || s > tOut) break;
        s += max(g, px * 0.1);
      }
      cover = 1.0 - smoothstep(0.0, px, best); // soft edge
      // it stands on the top step: whatever is below that floor, or behind
      // the step's front edge as seen from low over the water, is hidden
      vec3 wd = uGlassView * rd;
      float seen = min(wd.y * at, wd.y / max(-wd.z, 1e-3) * uGlassFloor.y) - uGlassFloor.x;
      cover *= smoothstep(-px * 0.5, px * 0.5, seen);
      if (cover > 0.0) {
        vec3 p1 = o + v * at;
        vec3 n1 = slabNormal(p1, h);
        float facing = clamp(-dot(v, n1), 0.0, 1.0);

        // in, through, and out
        vec3 d1 = refract(v, n1, 1.0 / 1.45);
        vec3 p = p1;
        vec3 n2 = -n1;
        float len = 0.0;
        for (int leg = 0; leg < 2; leg++) {
          float m = h.z * 0.06;
          for (int i = 0; i < 22; i++) {
            float g = -slab(p + d1 * m, h);
            if (g < px * 0.1) break;
            m += max(g, h.z * 0.02);
          }
          p += d1 * m;
          len += m;
          n2 = -slabNormal(p, h);
          if (leg == 1 || dot(refract(d1, n2, 1.45), vec3(1.0)) != 0.0) break;
          d1 = reflect(d1, n2); // trapped: once more across
          p += n2 * h.z * 0.04;
        }
        // red, green and blue leave at slightly different angles
        vec3 back = uGlassTurn * p + mid;
        vec3 outR = refract(d1, n2, 1.45 - 0.025 * uGlassLook.z);
        vec3 outG = refract(d1, n2, 1.45);
        vec3 outB = refract(d1, n2, 1.45 + 0.025 * uGlassLook.z);
        vec3 trapped = reflect(d1, n2);
        if (dot(outG, outG) < 0.5) outG = trapped;
        if (dot(outR, outR) < 0.5) outR = outG;
        if (dot(outB, outB) < 0.5) outB = outG;
        vec3 through = vec3(
          beyond(back, uGlassTurn * outR).r,
          beyond(back, uGlassTurn * outG).g,
          beyond(back, uGlassTurn * outB).b
        );
        // the longer its way through the glass, the more it takes on its tint
        vec3 clear = through * exp(-len / h.z * uGlassTint);
        clear = mix(clear, vec3(1.0), uGlassLook.x); // a breath of white in it

        // reflections on its skin, strongest where it is seen at a slant
        float fresnel = uGlassLook.y + (1.0 - uGlassLook.y) * pow(1.0 - facing, 4.0);
        vec3 mirrorDir = uGlassTurn * reflect(v, n1);
        vec3 mirror = around(mirrorDir);
        mirror = mix(mirror, vec3(dot(mirror, vec3(0.3, 0.5, 0.2)) * 1.08), 0.6); // paler than the sky it shows
        float glint = pow(max(dot(uGlassView * mirrorDir, normalize(vec3(-0.45, 0.65, 0.6))), 0.0), 90.0);

        vec3 body = clear;
        vec3 light = mirror * fresnel + vec3(1.0) * glint * 0.8;
        // light gathering along the edges of its faces
        vec2 rim2 = h.xy - abs(p1.xy);
        float rim = min(rim2.x, rim2.y) / h.z;
        float edge = (0.55 * exp(-rim * 9.0) + 0.2 * exp(-rim * 1.6)) * smoothstep(0.5, 0.9, abs(n1.z));
        light += vec3(0.5) * edge * uGlassLook.w;
        // the mouse's waves catch a little light on one side, shade on the other
        float crest = abs(n1.z) > 0.5 ? dot(ripples(p1.xy / h.y), vec2(-0.6, 0.8)) : 0.0;
        light += vec3(1.0) * max(crest, 0.0) * 1.3;
        body *= 1.0 - max(-crest, 0.0) * vec3(2.2, 1.7, 1.2);
        return body * (1.0 - fresnel) + light;
      }
    }
    return vec3(0.0);
  }

  const int TAPS = 12;

  void main() {
    // the way out: the scene slides up, the dark page rising from below it a
    // little faster. sUv: where in the scene this pixel looks; low: how far
    // above the scene's lower edge it is; near: 1 at that edge → 0 inside
    vec2 sUv = vUv;
    float low = 1.0;
    float near = 0.0;
    if (uShift > 0.0) {
      float mid = sin(3.14159 * uShift);
      float x = vUv.x - 0.5;
      float edge = mix(-0.02, 1.02, uShift)
        + uLeave.x * min(1.0, uAsp.x) * mid * (1.0 - 4.0 * x * x)
        + (sin(x * uAsp.x * 4.2 + uTime * 0.7) + 0.6 * sin(x * uAsp.x * 9.5 - uTime * 1.1)) * 0.009 * mid;
      low = vUv.y - edge;
      if (low < -0.4) { gl_FragColor = vec4(0.0); return; }
      near = exp(-max(low, 0.0) / 0.16) * smoothstep(0.0, 0.08, uShift);
      sUv.y += uLeave.y * near - uTravel * uShift;
    }
    vec2 p = (sUv - 0.5) * uAsp;
    float d = length(p);
    vec2 dir = p / max(d, 1e-4);
    vec3 col;
    float outA = 1.0;
    if (uShift <= 0.0 && uR >= uMax * 1.59) {
      // fully open the rim lies past the corners: the plain picture
      col = mix(texture2D(tScene, sUv).rgb, uFogCol, clamp(fogAt(p, d), 0.0, 1.0));
    } else {
    float a = atan(p.y, p.x);
    float on = smoothstep(0.0, 0.06, uR);

    float wob = (sin(a * 5.0 + uTime * 1.3) * 0.6 + sin(a * 9.0 - uTime * 2.1) * 0.4) * uWobble * uWave * on;
    float edge = uR + wob;
    float e = d - edge;
    // the blurred zone around the rim: wide outside it, tight inside so the
    // world in the middle stays sharp, and gone once the portal fills the screen
    float wIn = uSoft * 2.0 + uLayers * min(edge, 0.6) * 0.3;
    float wOut = uSoft * 2.5 + uLayers * edge * 0.8;
    float band = exp(-abs(e) / max(e < 0.0 ? wIn : wOut, 1e-3)) * on;
    band = max(band - 0.03, 0.0) / 0.97;
    band *= 1.0 - smoothstep(0.95, 1.25, uR / uMax);
    float ripple = sin(e * 60.0 - uTime * 5.0) * band * uRipple * uWave;

    // blur and colour split near the rim: smeared along the radius, each
    // channel zoomed a little differently
    vec3 sc;
    if (near > 0.01) {
      // at the leaving edge the picture is drawn out, smeared along its way
      // up, and its colours part
      vec3 acc = vec3(0.0);
      float smear = near * near * uLeave.y * 0.7;
      float part = near * near * uLeave.z * 0.03;
      float jit = hash(vUv * 917.0 + uTime) - 0.5;
      for (int i = 0; i < TAPS; i++) {
        float t = (float(i) + jit) / float(TAPS - 1) - 0.5;
        vec2 q = sUv + vec2(0.0, t * smear);
        acc.r += texture2D(tScene, q + vec2(0.0, part)).r;
        acc.g += texture2D(tScene, q).g;
        acc.b += texture2D(tScene, q - vec2(0.0, part)).b;
      }
      sc = acc / float(TAPS);
    } else if (band < 0.002) {
      sc = texture2D(tScene, sUv).rgb;
    } else {
      float spread = uSpread * band;
      float split = uSplit * band;
      vec3 acc = vec3(0.0);
      for (int i = 0; i < TAPS; i++) {
        float t = float(i) / float(TAPS - 1) - 0.5;
        vec2 q = p + dir * (t * spread + ripple);
        acc.r += texture2D(tScene, q * (1.0 + split) / uAsp + 0.5).r;
        acc.g += texture2D(tScene, q / uAsp + 0.5).g;
        acc.b += texture2D(tScene, q * (1.0 - split) / uAsp + 0.5).b;
      }
      sc = acc / float(TAPS);
    }
    sc = mix(sc, uFogCol, clamp(fogAt(p, d), 0.0, 1.0));

    // the rim: across its width (t: 0 inside → 1 outside) the light turns
    // from white through lavender-pink to purple and a deep blue, fading into
    // the dark; just inside it the world sinks into a faint violet shade
    float W = max(uLayers * edge, 1e-3);
    float t = clamp((d - (edge - W * 0.7)) / W, 0.0, 1.0);
    float alpha = 1.0 - smoothstep(0.35, 1.0, t);
    alpha *= alpha * (3.0 - 2.0 * alpha);
    vec3 m = mix(vec3(1.0), uRimA, smoothstep(0.0, 0.3, t) * uRainbow);
    m = mix(m, uRimB, smoothstep(0.25, 0.6, t) * uRainbow);
    m = mix(m, uRimC, smoothstep(0.55, 0.95, t) * uRainbow);
    float shade = smoothstep(edge - W * (0.7 + uDepth.y), edge - W * 0.7, d) * (1.0 - t * 0.5) * on
      * (1.0 - smoothstep(0.9, 1.3, uR / uMax));
    m *= mix(vec3(1.0), uRimShade, shade * uDepth.x);

    // a pale light just outside the rim, gone once the portal fills the screen
    float glow = exp(-max(e, 0.0) * 18.0) * smoothstep(-uSoft, uSoft, e) * uGlow * on * (1.0 - smoothstep(0.85, 1.0, uR / uMax));
    col = sc * m * alpha + vec3(0.8, 0.84, 1.0) * glow * (1.0 - alpha);
    outA = alpha + glow * (1.0 - alpha);
    }

    // the end: a door of glass, turning on the top step. Rays are
    // bent into it, carried through (bouncing once inside where they must) and
    // bent out again, so it refracts and reflects the world for real.
    if (uExitOn > 0.0) {
      vec2 c0 = sUv - 0.5;

      // the world round it: bent by the air near the door, and on the way out
      // the film look (colour fringing, a soft vignette)
      vec2 dx = dFdx(c0);
      vec2 dy = dFdy(c0);
      // only near the door is there anything to trace
      vec2 off = (c0 - uGlassC + 0.5) * uAsp;
      bool by = length(off) < (length(uGlassH) + uGlassH.y * uAir.y) * 1.5;
      float ff = uFilm * smoothstep(0.0, 0.35, uShift);
      vec2 v0 = vUv - 0.5;
      vec3 bent = by && uAir.x > 0.0 ? airAt(c0) : vec3(0.0);
      vec2 air = bent.xy / uAsp;
      if (ff > 0.0 || dot(air, air) > 1e-9) {
        float r2 = dot(v0 * uAsp, v0 * uAsp);
        vec2 fringe = v0 * r2 * 0.02 * ff;
        col = mix(vec3(
          texture2D(tScene, sUv + air * 1.12 + fringe).r,
          texture2D(tScene, sUv + air).g,
          texture2D(tScene, sUv + air * 0.88 - fringe).b
        ) * outA, col, smoothstep(0.01, 0.2, near));
        col *= 1.0 + bent.z * vec3(0.075, 0.065, 0.045);
        col *= 1.0 - ff * 0.12 * smoothstep(0.15, 0.75, r2);
      }

      // several rays a pixel, for smooth edges
      vec3 g = vec3(0.0);
      float covered = 0.0;
      float px = abs(dy.y) * uGlassTan;
      if (!by) {
        covered = 0.0;
      } else if (uGlassRays > 1.5) {
        for (int i = 0; i < 4; i++) {
          vec2 o4 = i == 0 ? vec2(-0.125, -0.375) : i == 1 ? vec2(0.375, -0.125) : i == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125);
          float one = 0.0;
          vec3 hit = glassAt(c0 + dx * o4.x + dy * o4.y, px, one);
          g += hit * one * 0.25;
          covered += one * 0.25;
        }
      } else {
        g = glassAt(c0, px, covered);
        g *= covered;
      }
      col = col * (1.0 - covered) + g;
      outA = outA * (1.0 - covered) + covered;
    }

    // the leaving edge dissolves through the portal's own rim colours, and its
    // light falls a little way into the dark below
    if (uShift > 0.0) {
      float reach = 0.14 * smoothstep(0.0, 0.15, uShift) + 0.001;
      float t2 = 1.0 - clamp(low / reach, 0.0, 1.0); // 0 inside → 1 at the edge
      vec3 m2 = mix(vec3(1.0), uRimA, smoothstep(0.0, 0.35, t2));
      m2 = mix(m2, uRimB, smoothstep(0.3, 0.7, t2));
      m2 = mix(m2, uRimC, smoothstep(0.75, 1.0, t2));
      m2 = mix(vec3(1.0), m2, 0.8);
      float keep = 1.0 - smoothstep(0.4, 1.0, t2);
      float fall = low > 0.0 ? t2 * t2 : exp(low * 14.0) * smoothstep(-0.4, -0.25, low);
      float lit = fall * 0.34 * uLeave.w * smoothstep(0.0, 0.12, uShift) * (1.0 - smoothstep(0.8, 1.0, uShift));
      vec3 tone = mix(uRimC, uRimB, clamp(1.0 + low * 7.0, 0.0, 1.0));
      col = col * m2 * keep + tone * lit * (1.0 - keep);
      outA = outA * keep + lit * (1.0 - keep);
    }
    gl_FragColor = vec4(col, outA);
  }
`;

export async function buildWorld(stage: HTMLElement, canvas: HTMLCanvasElement, state: PortalState, reduced: boolean) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // the scene has its own multisampling
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping; // used by the scene's output pass
  renderer.toneMappingExposure = 1;

  let w = Math.max(1, stage.clientWidth);
  let h = Math.max(1, stage.clientHeight);
  // upright screens get a tighter layout, phones quality levels of their own
  if (w / h < 0.8) usePortrait();
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(w, h) < 600;
  const levels = phone ? phoneLevels : RENDER.levels;
  let level = levels[0];
  const sharpness = () => Math.min(window.devicePixelRatio || 1, level.sharp, Math.max(0.5, Math.sqrt((level.pixels * 1e6) / (w * h))));
  let dpr = sharpness();
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);

  const water = await createWaterScene(renderer, { width: w, height: h, pixelRatio: dpr, light: phone });
  // dev only: live sliders for the platforms and arches at the end (never in the build)
  if (import.meta.env.DEV) import('./water/dev-panel.js').then((m) => m.mountFinalePanel(water));

  // the mission statement, from the lines in the page (Portal.astro)
  const lines = Array.from(stage.querySelectorAll<HTMLElement>('.pt_statement .pt_line'), (el) => el.textContent?.trim() ?? '');
  const statement = await createStatement(lines, getComputedStyle(stage).fontFamily);
  // the statement shown over the ring: page text, placed and sized each frame
  const floatText = stage.querySelector<HTMLElement>('[data-portal-float]');
  const centre = new THREE.Vector3();
  const above = new THREE.Vector3();
  let floatShown = false;
  const placeText = (alpha: number) => {
    if (!floatText) return;
    if (alpha <= 0.002) {
      if (floatShown) floatText.style.opacity = '0';
      floatShown = false;
      return;
    }
    // the ring's centre and a point one font size above it, on screen
    statement.group.getWorldPosition(centre);
    above.copy(centre).y += statement.fontSize * statement.group.scale.y;
    centre.project(water.camera);
    above.project(water.camera);
    const x = (centre.x * 0.5) * w;
    const y = (-centre.y * 0.5) * h;
    const size = ((above.y - centre.y) * 0.5) * h;
    floatText.style.fontSize = `${size.toFixed(2)}px`;
    floatText.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    floatText.style.opacity = alpha.toFixed(3);
    floatShown = true;
  };
  const statementZ = path.startZ - STATEMENT.lead - STATEMENT.ahead;
  statement.group.position.set(0, path.height, statementZ);
  // the camera's resting sightline rises this much over path.lookAhead
  // (water/scene.js: its look target sits 0.9 above the eye)
  const LOOK_RISE = 0.9;
  water.scene.add(statement.group);

  // ---- the portal pass ----
  const uniforms = {
    tScene: { value: water.output() },
    uAsp: { value: new THREE.Vector2(w / h, 1) },
    uR: { value: 0 },
    uExitOn: { value: 0 },
    uShift: { value: 0 },
    uTravel: { value: 0.86 },
    uLeave: { value: new THREE.Vector4() },
    uFilm: { value: 0 },
    uGlassC: { value: new THREE.Vector2(0.5, 0.5) },
    uGlassH: { value: new THREE.Vector3(0.1, 0.1, 0.02) },
    uGlassTurn: { value: new THREE.Matrix3() },
    uGlassView: { value: new THREE.Matrix3() },
    uGlassFloor: { value: new THREE.Vector2(-1, 1) },
    uRipples: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 99, 0)) },
    uAir: { value: new THREE.Vector2() },
    uRippleLook: { value: new THREE.Vector2(1, 0.42) },
    uAirWaves: { value: 1 },
    uGlassTint: { value: new THREE.Vector3() },
    uGlassLook: { value: new THREE.Vector4() },
    uGlassRays: { value: 4 },
    uGlassTan: { value: 1 },
    uGlassLens: { value: 0 },
    tAround: { value: water.around() },
    uMax: { value: 1 },
    uTime: { value: 0 },
    uFog: { value: 0 },
    uFogFly: { value: 0 },
    uFogFine: { value: 4 },
    uFogLook: { value: new THREE.Vector2(FOG.scale, reduced ? 0 : FOG.drift) },
    uFogHaze: { value: new THREE.Vector2(FOG.haze[0], FOG.haze[1]) },
    uFogCol: { value: new THREE.Vector3(FOG.color.r, FOG.color.g, FOG.color.b) },
    uWave: { value: reduced ? 0 : 1 },
    uSplit: { value: RIM.split },
    uWobble: { value: RIM.wobble },
    uRipple: { value: RIM.ripple },
    uGlow: { value: RIM.glow },
    uSoft: { value: RIM.soft },
    uSpread: { value: RIM.spread },
    uLayers: { value: RIM.layers },
    uRainbow: { value: RIM.rainbow },
    uRimA: { value: new THREE.Color(RIM.colors[0]) },
    uRimB: { value: new THREE.Color(RIM.colors[1]) },
    uRimC: { value: new THREE.Color(RIM.colors[2]) },
    uRimShade: { value: new THREE.Color(RIM.shade) },
    uDepth: { value: new THREE.Vector2(RIM.depth, RIM.depthReach) },
  };
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: vert,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  quad.frustumCulled = false;
  const post = new THREE.Scene();
  post.add(quad);
  const postCam = new THREE.Camera();
  // the rim pass writes display colours as they are
  const outputSpace = renderer.outputColorSpace;

  // ---- size ----
  const resize = () => {
    w = Math.max(1, stage.clientWidth);
    h = Math.max(1, stage.clientHeight);
    dpr = sharpness();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    water.setSize(w, h, dpr);
    uniforms.uAsp.value.set(w / h, 1);
    uniforms.uMax.value = Math.hypot(w / h, 1) / 2 + 0.06;
    // on narrow screens the statement is smaller, so its lines still fit when it is nearest
    const halfWide = Math.tan(THREE.MathUtils.degToRad(water.camera.fov / 2)) * STATEMENT.near * (w / h);
    statement.group.scale.setScalar(Math.min(1, (0.92 * halfWide) / (STATEMENT_LOOK.radius * STATEMENT_LOOK.textWidth)));
  };
  const setLevel = (i: number) => {
    level = levels[i];
    water.setQuality(level);
    uniforms.uGlassRays.value = level.rays;
    uniforms.uFogFine.value = level.fog;
    resize();
  };
  const gpu = graphicsName(renderer.getContext());
  const quality = createQuality(levels.length, gpu, setLevel, phone);
  setLevel(quality.level);
  new ResizeObserver(resize).observe(stage);
  const chip = { ms: 0, waits: 0, quickest: 100 }; // for ?perf: how long until it reports a picture, how often it was waited for
  let report: ((ms: number) => void) | null = null;
  if (new URLSearchParams(location.search).has('perf')) {
    const { connectPerf } = await import('./portal-perf');
    report = connectPerf({ quality, names: levels.map((l) => l.name), gpu, size: () => ({ w: canvas.width, h: canvas.height, dpr }), chip: () => chip });
  }

  // the mouse, -1..1 (y up), for the wake on the water and the push in the grass
  type Mouse = { x: number; y: number } | null;
  let pointer: Mouse = null;
  if (!reduced) {
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = stage.getBoundingClientRect();
        pointer = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
      },
      { passive: true },
    );
  }

  // which pictures the graphics chip has not finished yet
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let pending: { sync: WebGLSync; at: number }[] = [];
  const behind = (now: number) => {
    pending = pending.filter(({ sync, at }) => {
      // (one that never reports back, after a lost context, is let go)
      if (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED && now - at < 1500) return true;
      gl.deleteSync(sync);
      chip.ms += (now - at - chip.ms) * 0.1;
      chip.quickest = Math.min(chip.quickest, now - at);
      return false;
    });
    const wait = pending.length >= AHEAD.pictures && now - pending[0].at > chip.quickest + AHEAD.lateMs;
    if (wait) chip.waits++;
    return wait;
  };
  const sent = (now: number) => {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) pending.push({ sync, at: now });
  };

  // how long each picture took, for the quality level (and the ?perf readout)
  let lastAt = 0;
  const watch = (now: number) => {
    const ms = lastAt ? now - lastAt : 0;
    lastAt = now;
    quality.sample(ms);
    report?.(ms);
  };

  // ---- each frame ----
  const start = performance.now();
  let prev = start;
  let fast = 0; // smoothed scroll speed, 0..1

  // ---- the glass door at the end (water/config.js: finale.exit) ----
  const E = FINALE.exit;
  const upright = new THREE.Vector3(0, 1, 0);
  const pose = new THREE.Quaternion();
  const unturn = new THREE.Quaternion();
  const turned = new THREE.Matrix4();
  // '#rrggbb' → 0..1, as it is written (the glass is mixed in display colours)
  const plain = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  // read every frame, so the dev panel's sliders show at once
  const styleGlass = () => {
    const soak = (i: number) => (1 - plain(E.color, i)) * 0.04 * E.tint;
    uniforms.uGlassTint.value.set(soak(0), soak(1), soak(2));
    uniforms.uGlassLook.value.set(E.white, E.reflect, E.rainbow, E.edges);
    uniforms.uRippleLook.value.set(E.rippleSize, E.rippleSpeed);
    uniforms.uAirWaves.value = E.airWaves;
    uniforms.uGlassLens.value = E.lens;
  };
  let spin = 0.5; // how far it has turned, radians

  // the mouse on the door: one big wave (and its softer echo) from the point
  // where it comes onto the face; the next only after it has left
  const rayAt = new THREE.Vector3();
  const rayTo = new THREE.Vector3();
  const back = new THREE.Matrix3();
  const outside = new THREE.Vector2(9, 9); // where it last was beside the face
  let onDoor = false;
  let sinceWave = 99; // s
  let nextRipple = 0;
  const touchGlass = (mouse: Mouse, dt: number) => {
    const list = uniforms.uRipples.value;
    for (const q of list) q.z += dt;
    sinceWave += dt;
    if (!mouse) {
      onDoor = false;
      return;
    }
    const tan = uniforms.uGlassTan.value;
    const c = uniforms.uGlassC.value;
    const half = uniforms.uGlassH.value;
    back.copy(uniforms.uGlassTurn.value).transpose();
    rayAt.set((0.5 - c.x) * (w / h) * tan, (0.5 - c.y) * tan, 1).applyMatrix3(back);
    rayTo.set((mouse.x / 2) * (w / h) * tan, (mouse.y / 2) * tan, -1).applyMatrix3(back);
    if (Math.abs(rayTo.z) < 1e-3) return; // seen edge on
    const s = (Math.sign(rayAt.z) * half.z * tan - rayAt.z) / rayTo.z;
    const x = (rayAt.x + rayTo.x * s) / (half.y * tan);
    const y = (rayAt.y + rayTo.y * s) / (half.y * tan);
    const px = mouse.x + mouse.y * 1000; // the mouse itself moves, not the door turning under it
    const moved = px !== lastPointer;
    lastPointer = px;
    const wide = half.x / half.y;
    const beside = (u: number, v: number) => Math.abs(u) > wide || Math.abs(v) > 1;
    if (beside(x, y)) {
      outside.set(x, y);
      onDoor = false;
      return;
    }
    const enters = !onDoor && moved && sinceWave > 0.4;
    onDoor = true;
    if (!enters) return;
    sinceWave = 0;
    // a fast mouse is already well inside: go back to where it crossed the edge
    let a = 0;
    let b = 1;
    for (let i = 0; i < 12; i++) {
      const m = (a + b) / 2;
      if (beside(outside.x + (x - outside.x) * m, outside.y + (y - outside.y) * m)) a = m;
      else b = m;
    }
    const ex = outside.x + (x - outside.x) * b;
    const ey = outside.y + (y - outside.y) * b;
    for (const [late, k] of [[0, 1], [0.55, 0.5]]) {
      list[nextRipple].set(ex, ey, -late, E.ripple * k);
      nextRipple = (nextRipple + 1) % list.length;
    }
  };
  let lastPointer = 0;

  const placeGlass = (mouse: Mouse, dt: number) => {
    // it turns for ever on its spot
    spin += (dt * Math.PI * 2) / E.turn;
    const way = water.exit(spin, dt === 0 ? 0 : uniforms.uTime.value);
    uniforms.uExitOn.value = way ? 1 : 0;
    if (!way) return;
    // upright in the world, as the camera sees it
    pose.setFromAxisAngle(upright, spin).premultiply(unturn.copy(water.camera.quaternion).invert());
    uniforms.uGlassTurn.value.setFromMatrix4(turned.makeRotationFromQuaternion(pose));
    uniforms.uGlassView.value.setFromMatrix4(water.camera.matrixWorld);
    uniforms.uGlassTan.value = 2 * Math.tan(THREE.MathUtils.degToRad(water.camera.fov / 2));
    uniforms.uGlassH.value.set(way.r * E.width, way.r, way.r * E.thick);
    uniforms.uGlassC.value.set(way.x, way.y);
    uniforms.uGlassFloor.value.set(way.floor, way.edge);
    styleGlass();
    uniforms.uAir.value.set(E.air, E.airReach);
    touchGlass(mouse, dt);
    uniforms.uFilm.value = reduced ? 0 : E.film;
    if (reduced) uniforms.uLeave.value.set(0, 0, 0, E.glow);
    else uniforms.uLeave.value.set(E.bow, E.melt, E.split, E.glow);
  };

  const frame = () => {
    const p = state.p;
    const now = performance.now();
    if (now - prev < MIN_GAP) return; // the last picture stays up
    if (behind(now)) return;
    const dt = Math.min((now - prev) / 1000, 1 / 20);
    prev = now;
    const t = reduced ? 0 : (now - start) / 1000;

    const opening = easeInOut(clamp01(p / OPEN_END));
    // after the finale the portal does not close: the whole scene shifts up
    // and away, as it is, and the dark page rises from below it
    const shift = exitShift(p);
    const open = shift >= 0.999 ? 0 : opening;
    uniforms.uShift.value = shift;
    setPortalCover(opening >= 1 && shift <= 0);
    // the mouse, where it points in the shifted scene
    const mouse = pointer && { x: pointer.x, y: pointer.y - 2 * uniforms.uTravel.value * shift };

    const speed = Math.abs(getLenis()?.velocity ?? 0);
    fast += (Math.min(1, speed / 40) - fast) * 0.08;

    // fully open, the wide soft rim lies well past the corners
    uniforms.uR.value = open * uniforms.uMax.value * 1.6;
    uniforms.uTime.value = t;
    if (!reduced) uniforms.uWave.value = 1 + fast * 2.2;
    uniforms.uLayers.value = RIM.layers + (reduced ? 0 : fast * RIM.layersFast);

    if (open <= 0.001) {
      renderer.setRenderTarget(null);
      renderer.clear();
      placeText(0);
      lastAt = 0;
      return;
    }

    // down the channel as far as the page has scrolled
    // the fog bank: thick until the statement has gone, then parting
    const clear = clamp01((p - FOG.clear[0]) / (FOG.clear[1] - FOG.clear[0]));
    const steer = STATEMENT.steer + (1 - STATEMENT.steer) * clear;
    // the wake follows the real cursor; only the camera's sway is damped
    water.update(travelAt(p) / path.length, mouse, t, reduced ? 1 : dt, steer);
    uniforms.uFog.value = clear;
    uniforms.uFogFly.value = reduced ? 0 : clear * FOG.fly + t * 0.01;
    // the statement: there as the portal opens, gone as the camera passes
    // through the ring
    const D = water.camera.position.z - statementZ;
    // on the sightline: centred on screen at any distance
    statement.group.position.y = path.height + (LOOK_RISE * Math.max(0, D)) / path.lookAhead;
    const shown = smooth(MISSION.in[0], MISSION.in[1], p) * (D > 0 ? 1 : 0);
    statement.update(
      clamp01((p - MISSION.fill[0]) / (MISSION.fill[1] - MISSION.fill[0])),
      shown * smooth(STATEMENT.ringGone[1], STATEMENT.ringGone[0], D),
    );
    water.render(t);
    // after the render: the camera's matrices are this frame's
    placeText(shown * smooth(STATEMENT.textGone[1], STATEMENT.textGone[0], D));
    uniforms.tScene.value = water.output();
    placeGlass(mouse, reduced ? 0 : dt);

    renderer.setRenderTarget(null);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.render(post, postCam);
    renderer.outputColorSpace = outputSpace;

    sent(now);
    watch(now);
  };

  let running = false;

  return {
    run(on: boolean) {
      if (on === running) return;
      running = on;
      lastAt = 0;
      prev = performance.now();
      if (on) {
        quality.enter();
        gsap.ticker.add(frame);
      } else {
        gsap.ticker.remove(frame);
        setPortalCover(false);
      }
    },
  };
}
