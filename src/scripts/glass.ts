/**
 * Liquid glass, drawn in raw WebGL2 (no library), for any image or video.
 *
 * Glass (after liquidGL's bevel / aberration): the media sits under a pane
 * whose edge is bevelled. Inside a band along the rounded rim the picture is
 * refracted inwards, stronger towards the edge, and dispersed: blue bends
 * further than red, so a rainbow fringe runs round the rim while the flat
 * centre stays clean. A soft specular catches the top-left edge.
 *
 * Used by: project images (+ hover smear), the showreel (video, rim follows
 * its scroll-driven clip-path) and the Core Impact Sectors card (transparent
 * renders, still or looping video) and the Tech Stack wall (one canvas, a
 * pane per tile, over a 2D canvas the shuffling marks are painted into).
 *
 * Optional smear (vividmotion-style, fine pointers only):
 * 1. Warp grid: a coarse float texture holds a displacement field. Each frame
 *    it relaxes towards zero, and the moving pointer pushes the cells around
 *    it along its velocity (strongest at the cursor, falling off ~1/distance).
 * 2. The picture is shifted once by a softened (5-tap) read of that warp.
 * 3. Where the warp is strong, 32 jittered samples fan out away from the
 *    cursor; red, green and blue weight different ends of the fan.
 *
 * Optional wave at the screen's bottom (`lens`, after orchestrated.nl's
 * cases): a band along the bottom of the screen that panes pass through, like
 * a lens lying there. Inside it a pane swells out sideways and is drawn down
 * into it, more the lower it is, and its picture splits into colour (red and
 * blue pulled apart along the swell, as on the CTA's spiral cards). It depends
 * only on where a point is on screen, so every pane goes through the same
 * wave and lies flat once it has risen above the band. The swell is glossy:
 * a band of light lies across it, where its surface turns to reflect a light
 * in front, arching with the swell towards the sides, in a softer sheen. To swell past its own
 * edges the pane needs room in the host: use `shape` with an inset. With `glassOnHover` the rim's refraction shows only
 * while the pane is hovered, easing in and out.
 *
 * The canvas covers a fixed host box, so the rim stays put while the media
 * moves under it (parallax, mouse follow): the media's live rect is mapped
 * into the shader. A frame is only drawn when something changed (a new video
 * frame, scroll, hover, resize). Skipped for reduced motion; without WebGL2
 * the plain media stays as it is.
 */
import { gsap, prefersReducedMotion } from './motion';

export const GLASS = {
  bevel: 0.125, // rim band width, of the shorter side on screen (clamped below)
  bevelMin: 42, // px on screen
  bevelMax: 44, // px on screen
  depth: 0.83, // inward refraction at the very edge, of the band width
  dispersion: 1.52, // blue bends this much further than red (relative)
  specular: 0.17, // rim highlight strength
  soft: 0, // 0: circular bevel (bends at the lip), 1: bends evenly across the whole band
  rimBlur: 0, // css px of blur at the very edge, easing to none on the flat
  maxDpr: 1.5,
};

export const SMEAR = {
  grid: 64, // warp grid cells across (rows follow aspect)
  radius: 0.15, // pointer reach, in card heights
  relax: 0.87, // warp kept per 60fps frame
  force: 15, // pointer velocity (uv/frame) → warp
  falloffCap: 10, // max 1/distance boost at the cursor
  warp: 0.021, // warp → uv displacement
  aberration: 0.15, // width of the RGB fan, uv
  velLerp: 0.5, // pointer velocity smoothing
  velIdle: 0.85, // velocity kept per frame when the pointer stops
  trail: false as boolean, // stamp fast moves along their path (see the flow pass)
};

/** the wave at the screen's bottom (option `lens`): `band`: how much of the
 *  screen's height it covers, from the bottom edge; there a pane is `swell`
 *  wider (share of its width), drawn down by `sink` px, split into colour by
 *  `split` px and smeared over `blur` px, easing to nothing at the band's top.
 *  `ease`: how fast the hover glass eases. */
export const LENS = {
  band: 0.42,
  swell: 0.1,
  sink: 48,
  split: 10,
  blur: 18,
  shine: 0.34, // the light band's strength
  shineAt: 0.84, // where it lies in the wave (0: its top, 1: the screen's bottom edge)
  shineWidth: 0.08, // its width, in the same terms
  sheen: 0.35, // the softer gloss round it, of the band's strength
  ease: 0.12,
};

/** a flag wave over the pane (option `flag`), read every frame: `amp` px
 *  the pane lifts and drops (0: flat), pinned at its left edge and free at
 *  its right; `length` px from crest to crest, running across; `phase`
 *  radians, moves the folds along; `shade`: light and shadow on the folds. */
/** a warm and a cool tone washing over the surface where it bends, like
 *  light on a holographic foil (option `sheen`): `amount` overall (0: off),
 *  `bands` how many warm/cool bands a bend shows, `lines` fine ridges along
 *  the folds (0: none, 1: strong), `warm` / `cool` the two tones (0-1 rgb) */
export const SHEEN = {
  amount: 0.62,
  bands: 1.6,
  lines: 0,
  warm: [1, 0.62, 0.34] as [number, number, number],
  cool: [0.42, 0.62, 1] as [number, number, number],
};

export type GlassFlag = { amp: number; length: number; phase: number; shade: number; warp?: number };
// `warp`: the top edge this much wider than the bottom (0.08: 8%), the rows
// in between eased from one to the other, as if the top half grew first

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FLOW = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uPrev;
uniform vec2 uMouse;
uniform vec2 uVel;
uniform float uAspect;
uniform float uDecay;
uniform float uRadius;
uniform float uCap;
void main() {
  vec2 prev = texture(uPrev, vUv).xy * uDecay;
  vec2 d = vUv - uMouse;
  d.x *= uAspect;
  float dist = length(d);
  // ~1/distance pull, capped at the cursor, eased to zero at the edge of reach
  float f = min(uRadius / max(dist, 1e-3), uCap) * (1.0 - smoothstep(uRadius * 0.6, uRadius, dist));
  o = vec4(prev + uVel * f, 0.0, 1.0);
}`;

const DRAW = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uImage;   // premultiplied
uniform sampler2D uFlow;
uniform vec2 uTexel;
uniform vec2 uMouse;
uniform float uAspect;
uniform float uWarp;
uniform float uAberration;
uniform vec4 uMap;      // media content box in host uv: left, top, width, height (y down)
uniform vec2 uSize;     // host size, css px
uniform vec4 uShape;    // glass pane: centre x, y and half size, css px (y down)
uniform float uRadius;  // corner radius, css px
uniform float uBevel;   // rim band, css px
uniform float uDepth;   // inward shift at the edge, css px
uniform float uDisperse;
uniform float uSpec;
uniform float uClear;   // 1: nothing outside the media (transparent renders)
uniform vec4 uCutout;   // rgb: a solid sheet, a: 1 to draw the media as holes in it
uniform vec4 uMatte;    // rgb: solid backdrop baked into the media, a: 1 to key it out
uniform float uSoft;    // bevel profile, see GLASS.soft
uniform float uRimBlur; // css px of blur at the very edge, see GLASS.rimBlur
uniform float uGlassAmt; // how much of the rim's refraction shows (0: none)
uniform vec4 uLens;     // host top on screen, screen height (host px), band (share of the screen), on
uniform vec4 uLensLook; // swell (share wider at the bottom edge), sink (px), split (px), blur (px)
uniform vec4 uLensShine; // strength, where in the wave (0-1), width, sheen
uniform vec4 uFlag;     // flag: amp px, crest-to-crest px, phase, shade
uniform vec4 uSheen;    // sheen: amount, bands, lines, on
uniform vec3 uSheenWarm;
uniform vec3 uSheenCool;
uniform float uKeystone;   // flag: the top edge this much wider than the bottom
const int N = 32;
const int LT = 10;
const int G = 12;

// host uv (y up) → media texture uv (uploaded flipped, so y up too)
vec2 toImg(vec2 uv) {
  return vec2((uv.x - uMap.x) / uMap.z, 1.0 - ((1.0 - uv.y) - uMap.y) / uMap.w);
}

// The mip level for every tap, taken once in main() where all pixels run
// together. A texture() inside the rim branch works its level out from
// neighbouring pixels, and where those took the other branch (along the
// band's inner edge) Apple GPUs pick a wrong one: a hard line on iPhones.
vec2 gdx;
vec2 gdy;

vec4 samp(vec2 uv) {
  vec2 t = toImg(uv);
  vec4 c = textureGrad(uImage, t, gdx, gdy);
  // a render flattened onto a dark matte (no alpha): take the matte back out.
  // What is left over it is the render's light, premultiplied; its brightest
  // channel is its cover. Bright parts stay solid, the matte goes clear, and
  // dark glass lets the card show through as it does with real alpha.
  if (uMatte.a > 0.5) {
    c.rgb = max(c.rgb - uMatte.rgb, 0.0) / (1.0 - uMatte.rgb);
    c.a = max(max(c.r, c.g), c.b);
  }
  if (uClear > 0.5) {
    vec2 inb = step(vec2(0.0), t) * step(t, vec2(1.0));
    c *= inb.x * inb.y;
  }
  return c;
}

float sdRound(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// how deep into the wave at the screen's bottom a point this far down the host is
float waveAt(float y) {
  float sy = uLens.x + y;
  return smoothstep(uLens.y * (1.0 - uLens.z), uLens.y, sy);
}

// the sheen's colour at a phase: warm on one side of each bend, cool on the
// other, with a neutral gap between them
vec3 sheenAt(float ph) {
  float w = sin(ph);
  return uSheenWarm * pow(max(w, 0.0), 1.4) + uSheenCool * pow(max(-w, 0.0), 1.4);
}

void main() {
  // ---- lens at the screen's bottom: the pane narrows up from the edge ----
  float kHere = 0.0;
  vec2 pos = vUv;
  vec2 splitDir = vec2(0.0, 1.0); // css px, y down
  float side = 0.0; // -1 at the pane's left edge, 1 at its right
  if (uLens.w > 0.0) {
    vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uSize;
    kHere = waveAt(px.y);
    float k2 = kHere * kHere; // eases in from the band's top
    // swells out sideways round the pane's middle, and is drawn down into the wave
    side = clamp((px.x - uShape.x) / max(uShape.z, 1.0), -1.4, 1.4);
    px.x = uShape.x + (px.x - uShape.x) / (1.0 + uLensLook.x * k2);
    px.y -= uLensLook.y * k2;
    pos = vec2(px.x / uSize.x, 1.0 - px.y / uSize.y);
    // colour splits along the swell: down, and out towards the sides
    splitDir = normalize(vec2(side * 0.8, 1.0));
  }

  // ---- warp: the top half leads as the pane grows ----
  if (uKeystone > 0.0) {
    vec2 px = vec2(pos.x, 1.0 - pos.y) * uSize;
    float v = clamp((px.y - uShape.y) / max(uShape.w, 1.0), -1.0, 1.0); // -1 top → 1 bottom
    float up = 0.5 - 0.5 * v; // 1 at the top, 0 at the bottom
    // wider towards the top, eased, so the top half does most of the growing
    float grow = 1.0 + uKeystone * (up * up * (3.0 - 2.0 * up) - 0.5);
    px.x = uShape.x + (px.x - uShape.x) / grow;
    // and the top half stretches a little taller than the bottom
    px.y = uShape.y + (px.y - uShape.y) / (1.0 + uKeystone * 0.5 * (up - 0.5));
    pos = vec2(px.x / uSize.x, 1.0 - px.y / uSize.y);
  }

  // ---- flag: the pane waves like cloth, pinned at its left edge ----
  float fold = 0.0; // the folds' slope, for their light and shadow
  float flagLift = 0.0; // how far the cloth is lifted here, -1 → 1
  if (uFlag.x > 0.0) {
    vec2 px = vec2(pos.x, 1.0 - pos.y) * uSize;
    float u = clamp((px.x - uShape.x + uShape.z) / max(2.0 * uShape.z, 1.0), 0.0, 1.0);
    float free = u * sqrt(u); // pinned on the left, loose on the right
    float v = (px.y - uShape.y) / max(uShape.w, 1.0); // -1 top → 1 bottom
    float k = 6.2831853 / max(uFlag.y, 1.0);
    // two waves running across, the second shorter and a little slanted, so
    // the folds twist instead of moving as one stiff sheet
    float a1 = px.x * k - uFlag.z;
    float a2 = px.x * k * 1.9 + v * 1.3 - uFlag.z * 1.6 + 1.7;
    float lift = (sin(a1) + 0.35 * sin(a2)) * free;
    px.y += uFlag.x * lift;
    flagLift = lift;
    // where it lifts, the cloth is drawn in a little from the free edge
    px.x += uFlag.x * 0.35 * free * (1.0 - cos(a1)) * 0.5;
    pos = vec2(px.x / uSize.x, 1.0 - px.y / uSize.y);
    fold = (cos(a1) + 0.66 * cos(a2)) * free;
  }

  vec2 t0 = toImg(pos);
  gdx = dFdx(t0);
  gdy = dFdy(t0);

  // ---- glass geometry (css px, y down) ----
  vec2 c = vec2(pos.x, 1.0 - pos.y) * uSize - uShape.xy;
  vec2 hs = uShape.zw;
  float d = sdRound(c, hs, uRadius);
  // Depth into the rim band. Its contours start on the pane's own corner
  // (so the bevel follows the card's radius) and round off evenly to a
  // point at the band's inner edge, instead of creasing along the
  // diagonals: the contour at depth t is the one of a pane rounded
  // mix(radius, rb, t / band), found in a few steps (it hardly moves).
  float rb = min(max(uRadius, uBevel), min(hs.x, hs.y));
  float into = -d;
  for (int k = 0; k < 3; k++) {
    float r = mix(uRadius, rb, clamp(into / uBevel, 0.0, 1.0));
    into = -sdRound(c, hs, r);
  }
  // the bend's direction: the band's mid contour, smooth round the corners
  float rn = mix(uRadius, rb, 0.5);
  vec2 e = vec2(0.75, 0.0);
  vec2 n = vec2(sdRound(c + e.xy, hs, rn) - sdRound(c - e.xy, hs, rn),
                sdRound(c + e.yx, hs, rn) - sdRound(c - e.yx, hs, rn));
  n = length(n) > 1e-5 ? normalize(n) : vec2(0.0); // outward
  float rim = 1.0 - clamp(into / uBevel, 0.0, 1.0);  // 1 at the edge → 0 on the flat
  // circular bevel profile: gentle at first, steep at the lip
  // (soft: eases towards an even ramp, so the bend reaches deep into the pane)
  float bend = mix(1.0 - sqrt(max(1.0 - rim * rim, 0.0)), rim * rim * (3.0 - 2.0 * rim), uSoft);
  bend *= uGlassAmt;
  vec2 shiftPx = -n * uDepth * bend;                // look inwards
  vec2 shift = vec2(shiftPx.x / uSize.x, -shiftPx.y / uSize.y);

  // ---- smear warp ----
  vec2 s = uTexel * 1.5;
  vec2 raw = texture(uFlow, pos).xy * 0.5
    + (texture(uFlow, vUv + vec2(s.x, 0.0)).xy + texture(uFlow, vUv - vec2(s.x, 0.0)).xy
     + texture(uFlow, vUv + vec2(0.0, s.y)).xy + texture(uFlow, vUv - vec2(0.0, s.y)).xy) * 0.125;
  vec2 warp = raw * uWarp;
  float amount = clamp(length(warp) * 8.0, 0.0, 1.0);
  vec2 uv = pos - warp;

  // interleaved gradient noise: per-pixel jitter so the taps never band
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

  // the wave's colour split (none outside it): every path below uses it, so
  // the hover rim fading in over a swollen pane leaves no seam
  vec2 dir = vec2(splitDir.x / uSize.x, -splitDir.y / uSize.y);
  float blur = uLens.w > 0.0 ? uLensLook.w * kHere : 0.0;
  float split = uLens.w > 0.0 ? uLensLook.z * kHere * kHere : 0.0;

  // ---- glass: dispersed refraction along the rim ----
  vec4 glass;
  if (bend < 1e-4 && kHere > 0.002) {
    // in the wave: red and blue pulled apart along the swell, a little soft
    vec4 acc = vec4(0.0);
    for (int i = 0; i < LT; i++) {
      float t = (float(i) + ign) / float(LT) - 0.5;
      vec2 q = uv + dir * t * blur;
      vec4 cr = samp(q - dir * split);
      vec4 cg = samp(q);
      vec4 cb = samp(q + dir * split);
      acc += vec4(cr.r, cg.g, cb.b, max(cr.a, max(cg.a, cb.a)));
    }
    glass = acc / float(LT);
  } else if (bend < 1e-4) {
    glass = samp(uv);
  } else {
    vec4 acc = vec4(0.0);
    vec3 wsum = vec3(0.0);
    // rim blur: each tap also lands on a disc (golden-angle spiral) that
    // grows with the bend, so the edge goes soft and the taps' grain averages out
    float blurPx = uRimBlur * bend;
    for (int i = 0; i < G; i++) {
      float t = clamp((float(i) + ign) / float(G), 0.0, 1.0);
      // red end bends least, blue end most
      float k = 1.0 + uDisperse * (t - 0.5) * 2.0;
      float ang = (float(i) + ign) * 2.39996;
      vec2 diskPx = vec2(cos(ang), sin(ang)) * sqrt((float(i) + 0.5) / float(G)) * blurPx;
      vec2 disk = vec2(diskPx.x / uSize.x, -diskPx.y / uSize.y);
      // and the wave's split: red end one way, blue the other, smeared a little
      vec2 lens = dir * ((t - 0.5) * 2.0 * split + (fract(t * 7.31 + ign) - 0.5) * blur);
      vec4 cs = samp(uv + shift * k + disk + lens);
      vec3 w = exp(-pow((vec3(t) - vec3(0.0, 0.5, 1.0)) * 2.2, vec3(2.0)));
      acc += vec4(cs.rgb * w, cs.a * w.g);
      wsum += w;
    }
    glass = vec4(acc.rgb / wsum, acc.a / wsum.g);
  }

  // ---- smear on top, while the pointer stirs it ----
  vec4 col = glass;
  if (amount > 1e-3) {
    vec2 away = vUv - uMouse;
    away.x *= uAspect;
    away = length(away) > 1e-3 ? normalize(away) : vec2(1.0, 0.0);
    away.x /= uAspect;
    float jitter = ign / float(N);
    vec4 acc = vec4(0.0);
    vec3 wsum = vec3(0.0);
    for (int i = 0; i < N; i++) {
      float t = clamp(float(i) / float(N - 1) + jitter, 0.0, 1.0);
      vec4 cs = samp(uv + shift + away * uAberration * amount * (t - 0.5));
      vec3 w = exp(-pow((vec3(t) - vec3(0.0, 0.5, 1.0)) * 2.5, vec3(2.0)));
      acc += vec4(cs.rgb * w, cs.a * w.g);
      wsum += w;
    }
    col = mix(glass, vec4(acc.rgb / wsum, acc.a / wsum.g), amount);
  }
  col.rgb = min(col.rgb, vec3(col.a)); // stay premultiplied

  // ---- gloss on the wave's swell: a band of reflected light ----
  if (uLens.w > 0.0 && kHere > 0.002 && uLensShine.x > 0.0) {
    // where the surface faces the light: at a set depth into the wave, lower
    // towards the sides where the swell rounds away (so the band arches)
    float at = uLensShine.y + 0.1 * side * side;
    float wd = uLensShine.z;
    // a little dispersion at the band's edges, as on the CTA's cards
    vec3 band = exp(-pow((vec3(kHere) - (at + vec3(0.18, 0.0, -0.18) * wd)) / wd, vec3(2.0)));
    float sheen = exp(-pow((kHere - at) / (wd * 3.5), 2.0)) * uLensShine.w;
    float fall = 1.0 - 0.45 * min(side * side, 1.0); // dimmer where it faces away
    vec3 light = (band * vec3(1.0, 0.97, 1.0) + sheen * vec3(0.92, 0.9, 1.0)) * uLensShine.x * fall;
    // over the picture only (alpha), added as light
    col.rgb += light * col.a;
  }

  // ---- flag: light on the folds facing up, shadow in the ones turned away ----
  if (uFlag.x > 0.0) {
    float sh = uFlag.w * clamp(uFlag.x / 40.0, 0.0, 1.0) * fold;
    col.rgb = max(col.rgb + col.a * sh * 0.22, 0.0) * (1.0 - max(-sh, 0.0) * 0.25);
  }

  // ---- sheen: warm and cool light washing over the bends ----
  if (uSheen.w > 0.0 && uSheen.x > 0.0) {
    vec2 hp = vec2(vUv.x, 1.0 - vUv.y) * uSize; // host px, y down
    float B = uSheen.y;
    vec3 tint = vec3(0.0);
    // the flag's folds: the bands roll over each crest; ridges run down the folds
    if (uFlag.x > 0.0) {
      float amt = clamp(uFlag.x / 30.0, 0.0, 1.0) * clamp(0.35 * abs(flagLift) + 0.75 * abs(fold), 0.0, 1.0);
      float ridge = 0.5 + 0.5 * sin(hp.x * 0.55 + flagLift * 9.0 + sin(hp.y * 0.013) * 3.0);
      tint += sheenAt((fold * 1.1 + flagLift * 0.8) * B + 0.6) * amt * mix(1.0, ridge, uSheen.z);
    }
    // the cards' wave at the screen's bottom: bands arch across the swell
    if (uLens.w > 0.0 && kHere > 0.002) {
      float amt = smoothstep(0.0, 0.3, kHere) * (1.0 - 0.4 * kHere);
      float ridge = 0.5 + 0.5 * sin(hp.y * 0.5 + kHere * 14.0 + side * 2.0);
      tint += sheenAt((kHere * 2.4 + side * side * 0.5) * B * 1.6 - 0.8) * amt * mix(1.0, ridge, uSheen.z);
    }
    // the hover smear: the stirred surface turns warm one way, cool the other
    if (amount > 1e-3) {
      vec2 wd = normalize(warp + 1e-6);
      tint += sheenAt((amount * 2.2 + dot(wd, vec2(0.8, -0.6)) * 1.4) * B) * amount;
    }
    // the lit parts take on the tone (as light on foil: white goes warm or
    // cool, not brighter); the dark parts catch a softer glow of it
    float a = max(col.a, 1e-3);
    float lum = dot(col.rgb / a, vec3(0.299, 0.587, 0.114));
    float k = clamp(max(tint.r, max(tint.g, tint.b)) * uSheen.x, 0.0, 1.0);
    vec3 hue = tint / max(max(tint.r, max(tint.g, tint.b)), 1e-3);
    col.rgb *= mix(vec3(1.0), hue * 1.2, k * (0.4 + 0.6 * lum));
    col.rgb += tint * uSheen.x * 0.45 * (1.0 - lum) * col.a;
    col.rgb = min(col.rgb, vec3(col.a));
  }

  // ---- light on the lip: brightest where the edge faces the top-left ----
  vec2 L = normalize(vec2(-0.6, -1.0));
  float facing = max(dot(n, L), 0.0);
  float lip = pow(rim, 5.0);
  vec3 spec = vec3(uSpec * uGlassAmt * lip * (0.35 + 0.65 * facing * facing));
  // a faint cooler sheen on the far side
  spec += uSpec * uGlassAmt * 0.35 * lip * pow(max(dot(n, -L), 0.0), 2.0) * vec3(0.75, 0.85, 1.0);
  col.rgb += spec;
  col.a = min(1.0, col.a + max(spec.r, max(spec.g, spec.b)));

  // anti-aliased pane edge
  o = col * clamp(0.5 - d, 0.0, 1.0);
  // cut-out: a solid sheet with the media's shape as holes in it, so what is
  // behind the canvas shows only through the media
  if (uCutout.a > 0.5) o = vec4(uCutout.rgb, 1.0) * (1.0 - o.a);
}`;

type Media = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement;
type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer };

/** the visible pane inside the host, in host css px (before the host's own scale) */
export type GlassShape = { inset: [number, number, number, number]; radius: number; scale: number };

export type GlassOptions = {
  /** the canvas covers this box */
  host: HTMLElement;
  /** put the canvas into the page (absolute, inset 0, pointer-events none) */
  mount: (canvas: HTMLCanvasElement) => void;
  /** the image or video to draw now (may change, e.g. still → loop) */
  source: () => Media | null;
  /** the box the media fills with its object-fit (default: the media itself) */
  box?: (media: Media) => HTMLElement;
  /** default: the whole host with its own border radius */
  shape?: () => GlassShape;
  /** several panes on one canvas (e.g. a grid of tiles), instead of `shape` */
  panes?: () => GlassShape[];
  /** a canvas source is uploaded again whenever this changes */
  version?: () => number;
  /** media with alpha that doesn't fill the host: transparent around it */
  transparent?: boolean;
  /** draw a solid sheet of this colour (0-1 rgb) with the media as holes in
   *  it, instead of the media: the page behind shows through its shape */
  cutout?: [number, number, number];
  /** the current media was flattened onto this solid colour (0-1 rgb):
   *  key it out so the render floats like one with alpha; null: none */
  matte?: () => [number, number, number] | null;
  /** skip drawing while this says no (e.g. a hidden slide) */
  active?: () => boolean;
  /** element that receives the hover smear (fine pointers only) */
  smear?: HTMLElement;
  /** runs only while this is near the viewport (default: host) */
  observe?: HTMLElement;
  /** per-use overrides of GLASS (e.g. a deeper rim) */
  tune?: Partial<typeof GLASS>;
  /** per-use overrides of the smear (read live; `grid` only at setup) */
  smearTune?: Partial<typeof SMEAR>;
  /** bend and colour split while crossing the screen's bottom (see top) */
  lens?: Partial<typeof LENS>;
  /** the rim's refraction only while `smear` is hovered (fine pointers) */
  glassOnHover?: boolean;
  /** waves the pane like a flag (see GlassFlag); null or amp 0: flat */
  flag?: () => GlassFlag | null;
  /** warm and cool light over the bends (see SHEEN); true: the defaults.
   *  Read every frame, so it can be tuned live */
  sheen?: true | Partial<typeof SHEEN>;
};

function compile(gl: WebGL2RenderingContext, frag: string) {
  const prog = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, frag],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'shader');
    gl.attachShader(prog, sh);
  }
  gl.bindAttribLocation(prog, 0, 'aPos');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
  const cache = new Map<string, WebGLUniformLocation | null>();
  const loc = (n: string) => {
    if (!cache.has(n)) cache.set(n, gl.getUniformLocation(prog, n));
    return cache.get(n)!;
  };
  return { prog, loc };
}

const isVideo = (m: Media): m is HTMLVideoElement => m instanceof HTMLVideoElement;
const isCanvas = (m: Media): m is HTMLCanvasElement => m instanceof HTMLCanvasElement;
const naturalSize = (m: Media) =>
  isVideo(m) ? [m.videoWidth, m.videoHeight] : isCanvas(m) ? [m.width, m.height] : [m.naturalWidth, m.naturalHeight];

export function createGlass(opts: GlassOptions) {
  if (prefersReducedMotion()) return;
  const { host } = opts;
  // read again on every draw, so a live `tune` object can be adjusted
  let P = { ...GLASS, ...opts.tune };
  const smearOn = !!opts.smear && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  let dead = false;
  let visible = false;
  let setup: (() => void) | null = null;

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');

  let gl: WebGL2RenderingContext;
  let flowProg: ReturnType<typeof compile>;
  let drawProg: ReturnType<typeof compile>;
  let image: WebGLTexture;
  let flowA: Target, flowB: Target;
  let flowW = 1, flowH = 1;
  let dirty = true; // something changed since the last drawn frame
  let flowClear = true; // the warp field is all zero
  let hostRadius = 0;

  // what is on the texture now
  let texEl: Media | null = null;
  let texKey = '';
  let texTime = -1;
  let hasTex = false;

  const makeTarget = (w: number, h: number, float: boolean): Target => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(w * h * 4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    if (float) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    return { tex, fbo };
  };

  const clearFlow = () => {
    gl.clearColor(0, 0, 0, 1);
    for (const t of [flowA, flowB]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    flowClear = true;
  };

  const size = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, P.maxDpr);
    const w = Math.max(1, Math.round(host.clientWidth * dpr));
    const h = Math.max(1, Math.round(host.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    hostRadius = parseFloat(getComputedStyle(host).borderTopLeftRadius) || 0;
    if (smearOn) {
      const fw = opts.smearTune?.grid ?? SMEAR.grid;
      const fh = Math.max(8, Math.round((fw * host.clientHeight) / Math.max(1, host.clientWidth)));
      if (fw !== flowW || fh !== flowH) {
        flowW = fw;
        flowH = fh;
        if (flowA) [flowA, flowB].forEach((t) => (gl.deleteTexture(t.tex), gl.deleteFramebuffer(t.fbo)));
        flowA = makeTarget(fw, fh, true);
        flowB = makeTarget(fw, fh, true);
      }
    }
    dirty = true;
  };

  const kill = () => {
    dead = true;
    gsap.ticker.remove(tick);
    canvas.classList.remove('is-live');
    host.classList.remove('is-glass');
  };

  setup = () => {
    setup = null;
    const ctx = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!ctx || (smearOn && !ctx.getExtension('EXT_color_buffer_float'))) return void (dead = true);
    gl = ctx;
    try {
      drawProg = compile(gl, DRAW);
      if (smearOn) flowProg = compile(gl, FLOW);
    } catch {
      return void (dead = true);
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    image = gl.createTexture()!;
    // without the smear the warp field is one still, zero texel
    if (!smearOn) flowA = flowB = makeTarget(1, 1, false);

    size();
    new ResizeObserver(() => size()).observe(host);
    opts.mount(canvas);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      kill();
    });
  };

  /** put the current frame of `el` on the texture; false if there is nothing (new) to show */
  const upload = (el: Media) => {
    if (isVideo(el)) {
      if (el.readyState < 2 || (el === texEl && el.currentTime === texTime)) return false;
    } else if (isCanvas(el)) {
      const v = opts.version?.() ?? 0;
      if (!el.width || !el.height || (el === texEl && v === texTime)) return false;
      texTime = v;
    } else {
      const key = el.currentSrc || el.src;
      if (!el.complete || !el.naturalWidth || (el === texEl && key === texKey)) return false;
      texKey = key;
    }
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
    } catch {
      kill(); // cross-origin media without CORS: leave the plain element
      return false;
    } finally {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    if (isVideo(el) || isCanvas(el)) {
      if (isVideo(el)) texTime = el.currentTime;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    } else {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    texEl = el;
    hasTex = true;
    return true;
  };

  // ---- interaction ----
  const mouse = { x: 0.5, y: 0.5 };
  const last = { x: 0.5, y: 0.5 };
  const vel = { x: 0, y: 0 };
  let hovering = false;
  let heat = 0;
  let glassK = opts.glassOnHover ? 0 : 1; // how much of the rim's refraction shows
  let lensTop = NaN; // the host's top on screen at the last drawn frame
  // `settle()`: the pane eases flat (no hover, smear or wave) and stops
  // taking the pointer, e.g. before it is lifted out for a page transition
  let settling = false;
  let lensK = 1; // how much of the wave shows
  let flagDrawn = 0; // the flag's amp at the last drawn frame
  let fresh = true;
  const map = [0, 0, 1, 1];
  // per pane: inset top, right, bottom, left, radius, scale
  let shapeNow: number[] = [];

  const client = { x: 0, y: 0 };
  const toUv = (e?: PointerEvent) => {
    if (e) {
      client.x = e.clientX;
      client.y = e.clientY;
    }
    const r = host.getBoundingClientRect();
    mouse.x = (client.x - r.left) / r.width;
    mouse.y = 1 - (client.y - r.top) / r.height;
  };

  // where the media's content box sits inside the host, in host uv
  const measure = (el: Media) => {
    const h = host.getBoundingClientRect();
    if (!h.width || !h.height) return false;
    const b = (opts.box?.(el) ?? el).getBoundingClientRect();
    let { left, top, width, height } = b;
    const [nw, nh] = naturalSize(el);
    if (nw && nh && width && height) {
      // object-fit: cover (a box with the media's own aspect is unchanged)
      const s = Math.max(width / nw, height / nh);
      left += (width - nw * s) / 2;
      top += (height - nh * s) / 2;
      width = nw * s;
      height = nh * s;
    }
    const next = [(left - h.left) / h.width, (top - h.top) / h.height, width / h.width, height / h.height];
    const moved = next.some((v, k) => Math.abs(v - map[k]) > 1e-5);
    if (moved) next.forEach((v, k) => (map[k] = v));
    return moved;
  };

  const readShape = () => {
    const list = opts.panes?.() ?? [
      opts.shape?.() ?? { inset: [0, 0, 0, 0] as GlassShape['inset'], radius: hostRadius, scale: 1 },
    ];
    const next = list.flatMap((s) => [...s.inset, s.radius, s.scale || 1]);
    const changed = next.length !== shapeNow.length || next.some((v, k) => Math.abs(v - shapeNow[k]) > 1e-3);
    if (changed) shapeNow = next;
    return changed;
  };

  const tick = (_t: number, dt: number) => {
    if (dead) return;
    if (opts.active && !opts.active()) return;
    const el = opts.source();
    if (!el) return;
    if (upload(el)) dirty = true;
    if (dead || !hasTex) return;

    const k = Math.min(dt, 50) / (1000 / 60);
    const S = { ...SMEAR, ...opts.smearTune }; // live, like `tune`
    const decay = Math.pow(settling ? Math.min(S.relax, 0.8) : S.relax, k);

    if (measure(el)) dirty = true;
    if (readShape()) dirty = true;
    // the hover glass eases in and out
    if (opts.glassOnHover) {
      const to = hovering ? 1 : 0;
      if (Math.abs(to - glassK) > 0.002) {
        glassK += (to - glassK) * (1 - Math.pow(1 - (opts.lens?.ease ?? LENS.ease), k));
        dirty = true;
      } else if (glassK !== to) {
        glassK = to;
        dirty = true;
      }
    }
    // settling: the wave eases away with the hover glass; and back in after
    if (opts.lens) {
      const to = settling ? 0 : 1;
      if (Math.abs(to - lensK) > 0.002) {
        lensK += (to - lensK) * (1 - Math.pow(1 - (opts.lens.ease ?? LENS.ease), k));
        dirty = true;
      } else if (lensK !== to) {
        lensK = to;
        dirty = true;
      }
    }
    // the wave depends on where the host is on screen
    if (opts.lens) {
      const top = host.getBoundingClientRect().top;
      if (Math.abs(top - lensTop) > 0.25) {
        lensTop = top;
        dirty = true;
      }
    }

    // a waving flag moves every frame; once more when it lies flat again
    const flagNow = opts.flag?.() ?? null;
    const flagAmp = flagNow?.amp ?? 0;
    if (flagAmp > 0.01 || flagDrawn > 0.01) dirty = true;

    let stirring = false;
    // where the pointer was last frame: a trail is stamped from there to here
    const from = { x: fresh ? mouse.x : last.x, y: fresh ? mouse.y : last.y };
    if (smearOn) {
      // pointer velocity (uv per 60fps frame), smoothed; coasts out when it stops
      const dx = fresh ? 0 : (mouse.x - last.x) / k;
      const dy = fresh ? 0 : (mouse.y - last.y) / k;
      fresh = false;
      last.x = mouse.x;
      last.y = mouse.y;
      if (dx || dy) {
        vel.x += (dx - vel.x) * S.velLerp;
        vel.y += (dy - vel.y) * S.velLerp;
      } else {
        const idle = Math.pow(S.velIdle, k);
        vel.x *= idle;
        vel.y *= idle;
      }
      if (!hovering) vel.x = vel.y = 0;
      heat = heat * decay + Math.hypot(vel.x, vel.y);

      stirring = hovering || heat >= 1.5e-4;
      if (!stirring && !flowClear) {
        clearFlow(); // settled: the next frame is the still glass image
        dirty = true;
      }
    }
    if (!stirring && !dirty) return; // nothing changed, keep the last frame

    // flow pass: A → B. With `trail`, a fast move is stamped in steps along
    // the pointer's path since the last frame (one push split between them),
    // so it leaves a continuous wake instead of a row of separate dents.
    if (stirring) {
      flowClear = false;
      const aspect = canvas.width / canvas.height;
      const span = Math.hypot((mouse.x - from.x) * aspect, mouse.y - from.y);
      const steps = S.trail ? Math.min(12, Math.max(1, Math.ceil(span / (S.radius * 0.2)))) : 1;
      gl.viewport(0, 0, flowW, flowH);
      gl.useProgram(flowProg.prog);
      gl.uniform1i(flowProg.loc('uPrev'), 0);
      gl.uniform2f(flowProg.loc('uVel'), (vel.x * S.force) / steps, (vel.y * S.force) / steps);
      gl.uniform1f(flowProg.loc('uAspect'), aspect);
      gl.uniform1f(flowProg.loc('uRadius'), S.radius);
      gl.uniform1f(flowProg.loc('uCap'), S.falloffCap);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        gl.bindFramebuffer(gl.FRAMEBUFFER, flowB.fbo);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, flowA.tex);
        gl.uniform2f(flowProg.loc('uMouse'), from.x + (mouse.x - from.x) * t, from.y + (mouse.y - from.y) * t);
        gl.uniform1f(flowProg.loc('uDecay'), i === 1 ? decay : 1); // relax once per frame
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        [flowA, flowB] = [flowB, flowA];
      }
    }

    // draw pass
    P = { ...GLASS, ...opts.tune };
    const w = host.clientWidth;
    const h = host.clientHeight;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(drawProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.uniform1i(drawProg.loc('uImage'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, flowA.tex);
    gl.uniform1i(drawProg.loc('uFlow'), 1);
    gl.uniform2f(drawProg.loc('uTexel'), 1 / flowW, 1 / flowH);
    gl.uniform2f(drawProg.loc('uMouse'), mouse.x, mouse.y);
    gl.uniform1f(drawProg.loc('uAspect'), canvas.width / canvas.height);
    gl.uniform1f(drawProg.loc('uWarp'), smearOn ? S.warp : 0);
    gl.uniform1f(drawProg.loc('uAberration'), S.aberration);
    gl.uniform4f(drawProg.loc('uMap'), map[0], map[1], map[2], map[3]);
    gl.uniform2f(drawProg.loc('uSize'), w, h);
    gl.uniform1f(drawProg.loc('uDisperse'), P.dispersion);
    gl.uniform1f(drawProg.loc('uSpec'), P.specular);
    gl.uniform1f(drawProg.loc('uSoft'), P.soft);
    gl.uniform1f(drawProg.loc('uRimBlur'), P.rimBlur);
    gl.uniform1f(drawProg.loc('uGlassAmt'), glassK);
    if (opts.lens) {
      const L = { ...LENS, ...opts.lens };
      // in the host's own px (the host may be scaled, e.g. the hover focus)
      const r = host.getBoundingClientRect();
      const s = r.height / Math.max(1, h);
      gl.uniform4f(drawProg.loc('uLens'), r.top / s, window.innerHeight / s, L.band * Math.max(lensK, 0.01), lensK > 0.002 ? 1 : 0);
      // The swell may not reach past the screen's sides or the host's box (both
      // clip it to a straight edge): less on panes near the edge.
      let swell = L.swell;
      const vw = document.documentElement.clientWidth;
      for (let p = 0; p < shapeNow.length; p += 6) {
        const [, ir, , il] = shapeNow.slice(p, p + 4);
        const half = ((w - il - ir) / 2) * s;
        const left = r.left + il * s;
        const right = r.right - ir * s;
        const room = Math.min(left, vw - right, il * s, ir * s) - 2;
        swell = Math.min(swell, Math.max(0, room / Math.max(1, half)));
      }
      gl.uniform4f(drawProg.loc('uLensLook'), swell, L.sink, L.split, L.blur);
      gl.uniform4f(drawProg.loc('uLensShine'), L.shine, L.shineAt, L.shineWidth, L.sheen);
    } else {
      gl.uniform4f(drawProg.loc('uLens'), 0, 1, 0, 0);
      gl.uniform4f(drawProg.loc('uLensShine'), 0, 0, 1, 0);
    }
    const fl = opts.flag?.() ?? null;
    flagDrawn = fl && fl.amp > 0.01 ? fl.amp : 0;
    gl.uniform4f(drawProg.loc('uFlag'), flagDrawn, fl?.length ?? 1, fl?.phase ?? 0, fl?.shade ?? 0);
    if (opts.sheen) {
      const H = opts.sheen === true ? SHEEN : { ...SHEEN, ...opts.sheen };
      gl.uniform4f(drawProg.loc('uSheen'), H.amount, H.bands, H.lines, 1);
      gl.uniform3f(drawProg.loc('uSheenWarm'), ...H.warm);
      gl.uniform3f(drawProg.loc('uSheenCool'), ...H.cool);
    } else gl.uniform4f(drawProg.loc('uSheen'), 0, 1, 0, 0);
    gl.uniform1f(drawProg.loc('uKeystone'), fl && fl.amp > 0.01 ? (fl.warp ?? 0) : 0);
    gl.uniform1f(drawProg.loc('uClear'), opts.transparent ? 1 : 0);
    const cut = opts.cutout;
    gl.uniform4f(drawProg.loc('uCutout'), cut?.[0] ?? 0, cut?.[1] ?? 0, cut?.[2] ?? 0, cut ? 1 : 0);
    const matte = opts.matte?.() ?? null;
    gl.uniform4f(drawProg.loc('uMatte'), matte?.[0] ?? 0, matte?.[1] ?? 0, matte?.[2] ?? 0, matte ? 1 : 0);
    // each pane draws only inside its own box (+ a px for the anti-aliased edge)
    const sx = canvas.width / w;
    const sy = canvas.height / h;
    gl.enable(gl.SCISSOR_TEST);
    for (let p = 0; p < shapeNow.length; p += 6) {
      const [it, ir, ib, il, radius, scale] = shapeNow.slice(p, p + 6);
      const pw = Math.max(1, w - il - ir);
      const ph = Math.max(1, h - it - ib);
      // the band is sized on screen, then taken back into the host's own px
      const onScreen = Math.min(pw, ph) * scale;
      const bevelScreen = Math.min(P.bevelMax, Math.max(P.bevelMin, onScreen * P.bevel), onScreen * 0.5);
      const bevel = Math.max(1, bevelScreen / scale);
      const x0 = Math.floor((il - 2) * sx);
      const y0 = Math.floor((h - it - ph - 2) * sy);
      if (opts.lens || opts.flag) gl.scissor(0, 0, canvas.width, canvas.height);
      else gl.scissor(x0, y0, Math.ceil((pw + 4) * sx), Math.ceil((ph + 4) * sy));
      gl.uniform4f(drawProg.loc('uShape'), il + pw / 2, it + ph / 2, pw / 2, ph / 2);
      gl.uniform1f(drawProg.loc('uRadius'), Math.min(radius, pw / 2, ph / 2));
      gl.uniform1f(drawProg.loc('uBevel'), bevel);
      gl.uniform1f(drawProg.loc('uDepth'), bevel * P.depth);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    if (!canvas.classList.contains('is-live')) {
      canvas.classList.add('is-live');
      host.classList.add('is-glass');
    }
    dirty = false;
  };

  // run only while near the viewport
  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        setup?.();
        if (dead) return;
        fresh = true;
        dirty = true;
        gsap.ticker.add(tick);
      } else {
        gsap.ticker.remove(tick);
      }
    },
    { rootMargin: '150px 0px' },
  ).observe(opts.observe ?? host);

  /** draw again on the next frame (e.g. after `tune` changed) */
  const handle = {
    redraw: () => void (dirty = true),
    /** `now`: flat at once (e.g. a page arriving with this card already flat) */
    settle: (now = false) => {
      settling = true;
      hovering = false;
      if (now) {
        lensK = 0;
        glassK = 0;
      }
      dirty = true;
    },
    /** the effects ease back in */
    unsettle: () => {
      settling = false;
      dirty = true;
    },
  };

  if (!smearOn) return handle;
  const target = opts.smear!;
  target.addEventListener('pointerenter', (e) => {
    if (settling) return;
    hovering = true;
    heat = Math.max(heat, 1e-3);
    toUv(e);
  });
  target.addEventListener('pointermove', (e) => !settling && toUv(e), { passive: true });
  target.addEventListener('pointerleave', () => {
    hovering = false;
  });
  // content scrolls under a still pointer: re-map it, so scrolling drags the smear too
  window.addEventListener('scroll', () => hovering && !settling && toUv(), { passive: true });
  return handle;
}
