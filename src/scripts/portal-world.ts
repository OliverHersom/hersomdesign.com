/**
 * The portal section's WebGL world, loaded on demand by portal.ts.
 *
 * One WebGL canvas fills the sticky stage. Each frame:
 *  1. the light 3D scene renders into a texture: a hand rises to the slim
 *     glass hersom mark (fingers flexing, then curling round it) and holds
 *     it over its palm, and the mark fills with colour from the bottom up;
 *     pastel colour and caustic light flow over the hand, caustics over the
 *     glass;
 *  2. a full-screen shader shows that texture through a round portal in the
 *     centre. Its rim comes apart into layers of colour like a lens edge,
 *     rippling more while the page scrolls fast; towards the screen's edges
 *     the world blurs and splits into colour like the CTA's cards. Outside
 *     the portal the canvas is clear, so the dark page shows.
 *
 * Kept light on purpose:
 *  - the hand is baked ahead of time (scripts/bake-hand.mjs → hand.bin):
 *    thinned, with normals, so loading it is a copy, not a parse;
 *  - building is split over several frames, and the shaders compile before
 *    the first frame needs them, so scrolling towards the section stays smooth;
 *  - the 3D scene renders at a capped resolution (QUALITY), and lower still
 *    if frames run slow; the soft pastel scene doesn't need full sharpness.
 */
import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import logoSvg from '@/assets/icons/logo.svg?raw';
import { gsap, getLenis } from './motion';
import { OPEN_END, CLOSE_START, clamp01 } from './portal';

const HAND_URL = '/models/hand.bin';

/** How sharp the 3D scene renders. Its pixel count is capped at `budget`
 *  (megapixels; a 1440p screen at 1x is 3.7); the portal's rim pass on top
 *  uses up to `maxDpr`. If frames take longer than `slowMs` on average, the
 *  scene drops in steps of `step` down to `minScale` of that. */
const QUALITY = {
  budget: 2.4,
  maxDpr: 1.5,
  slowMs: 22,
  step: 0.85,
  minScale: 0.55,
};

/** the light world inside the portal */
const LOOK = {
  bg: '#f3f3f1',
  mark: '#ececf0',
  exposure: 1.05,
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

/** Towards the screen's edges the world blurs along the radius and splits
 *  into colour, fading into the light, like the cards at the CTA. start: where
 *  it begins (share of the half-diagonal); blur, split: how much at the
 *  corners; fade: how far it melts into the background there. */
const EDGE = {
  start: 0.42,
  blur: 0.09,
  split: 0.07,
  fade: 0.35,
};

/** the glass mark */
const GLASS = {
  depth: 2.6, // extrusion, in the logo SVG's units (the mark is ~39 wide)
  bevel: 0.9, // the rounded edge, same units
  thickness: 0.35, // how far light travels inside: more bends more
  ior: 1.5,
  dispersion: 5, // rainbow split of what it bends
  roughness: 0.03,
  tint: '#e9ecff', // a faint cool glass colour, deepest where it is thick
  tintDistance: 3,
  iridescence: 0.35,
};

/** Caustics: the network of light rippling water throws, laid faintly over
 *  the glass, as on the cards at the CTA.
 *  scale: cells per world unit; light: strength of the bright threads;
 *  shade: how much the cells between them darken; sharp: line thinness. */
const CAUSTIC = {
  hand: { scale: 0.85, light: 0.65, shade: 0.04, sharp: 10 },
  mark: { scale: 0.85, light: 0.25, shade: 0, sharp: 12 },
  speed: 0.35,
};

/** The hand rises from below the screen in one unbroken move, turning as it
 *  comes, and ends palm up just below the mark, so the mark floats over it.
 *  Positions are where the palm's centre is (world units). `rest` is relative
 *  to the mark (x its size); `from` is relative to the rest point. `spin` is
 *  how far it turns about the vertical on the way up (radians), `arc` how far
 *  the path bows sideways. Phones (portrait) start from more directly below. */
const HAND = {
  scale: 12.5,
  palm: new THREE.Vector3(0, 0.07, -0.012), // the palm's centre in the model, before scale
  from: new THREE.Vector3(-0.5, -2.3, 0.4),
  rise: new THREE.Euler(0.1, -0.6, 0.35), // turned on the way up: fingers leading, towards the mark
  rest: { below: new THREE.Vector3(0.3, -0.88, 0.25), rot: new THREE.Euler(1.45, -1.4, 0.12, 'YXZ') },
  spin: 1.4,
  arc: new THREE.Vector3(-0.45, 0, 0.4),
};
const HAND_PHONE = {
  from: new THREE.Vector3(-0.1, -2.8, 0.4),
  arc: new THREE.Vector3(-0.2, 0, 0.3),
};

/** The fingers, bent in the shader (the model has no bones). Measures are in
 *  the model's own units (the hand is ~0.21 long): knuckle is the height the
 *  fingers start bending at, axis the depth of the bend's centre line,
 *  thumbX where the thumb begins (it stays still).
 *  open / cradle: the curl on the way up (below 0 stretches the fingers out)
 *  and once the mark rests over the palm (radians, bent at the knuckles);
 *  breathe: a slow idle flex. */
const FINGERS = {
  knuckle: 0.092,
  axis: 0.005,
  bendLength: 0.035, // how much of each finger bends (the knuckle joints); the rest stays straight
  thumbX: 0.028,
  open: -0.35,
  cradle: 0.75,
  breathe: 0.12,
  scrollFlex: 0.25, // how far they flex open and closed with scroll on the way up
  scrollWaves: 3, // how many flexes over the rise
};

/** The hand turns a little towards the mouse (not on touch screens): yaw and
 *  pitch are the most it turns (radians) at the screen's edges, ease how
 *  quickly it follows (share per frame). */
const POINTER = { yaw: 0.28, pitch: 0.18, ease: 0.05 };

/** the mark it reaches for */
/** At the end of the white part the hand and the mark fly up out of the
 *  screen (start → end of the section's progress, rise in world units), then
 *  the CTA's cards come in and the portal closes round them. The hand
 *  arrives under the mark by start - hold. */
const EXIT = { start: 0.79, end: 0.87, rise: 6, hold: 0.03 };

const MARK = { pos: new THREE.Vector3(0.2, 0.5, 0), size: 1.05, turn: -0.6 };
const MARK_PHONE = { pos: new THREE.Vector3(0.1, 0.35, 0), size: 0.85 };

type CausticLook = (typeof CAUSTIC)['mark'];

/** The hand's look (after the reference): no hard shading, but soft pastel
 *  colours — lavender, sky blue, pink, peach, butter — flowing slowly over
 *  it, the whole hand airy and light, melting to white at its edges.
 *  scale: how large the colour patches are (per world unit); flow: how fast
 *  they drift; shade: how much the light models the form (0 flat, 1 full);
 *  rim: how strongly the edges fade to white and thin out. */
const PASTEL = {
  colors: ['#a99ce8', '#93b6ec', '#e6a9c9', '#efb98e', '#ecd497'],
  scale: 0.95,
  flow: 0.6,
  shade: 0.65,
  rim: 0.4,
  milk: 0.06, // how far every colour is washed toward white
  alpha: 1, // below 1 the hand turns a little see-through
};

function pastelHand(time: { value: number }, curl: { value: number }) {
  const cols = PASTEL.colors.map((c) => new THREE.Color(c)); // linear
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: time,
      uC0: { value: cols[0] },
      uC1: { value: cols[1] },
      uC2: { value: cols[2] },
      uC3: { value: cols[3] },
      uC4: { value: cols[4] },
      uLook: { value: new THREE.Vector4(PASTEL.scale, PASTEL.flow, PASTEL.shade, PASTEL.rim) },
      uAlpha: { value: PASTEL.alpha },
      uMilk: { value: PASTEL.milk },
      uCurl: curl,
      uFinger: { value: new THREE.Vector4(FINGERS.knuckle, FINGERS.axis, FINGERS.bendLength, FINGERS.thumbX) },
      uCaus: { value: new THREE.Vector4(CAUSTIC.hand.scale, CAUSTIC.hand.light, CAUSTIC.hand.shade, CAUSTIC.hand.sharp) },
    },
    vertexShader: /* glsl */ `
      uniform float uCurl;
      uniform vec4 uFinger; // knuckle height, bend axis depth, bend length, thumb x
      varying vec3 vPos;
      varying vec3 vNormal;
      void main() {
        // The model has no bones, so the fingers bend as one: just above the
        // knuckle line they wrap onto an arc curling towards the palm (-z),
        // and beyond that short bend they are carried along rigidly, so the
        // fingers keep their shape and their tips aren't squeezed. The curl
        // is even across each finger (no twist); the thumb doesn't move.
        vec3 p = position;
        vec3 n = normal;
        float h = p.y - uFinger.x;
        float thumb = smoothstep(uFinger.w - 0.004, uFinger.w + 0.004, p.x);
        float k = uCurl * (1.0 - thumb) / uFinger.z; // curvature: uCurl is the angle over the bend
        if (h > 0.0 && abs(k) > 1e-4) {
          // ease into the bend over the first few mm, so the knuckles don't crease
          float hb = h - 0.01 + 0.01 * exp(-h / 0.01);
          float sb = min(hb, uFinger.z);  // along the arc
          float rest = hb - sb;           // straight on beyond it
          float R = 1.0 / k;
          float r = R + (p.z - uFinger.y);
          float a = sb * k;
          float s = sin(a), c = cos(a);
          p.y = uFinger.x + (h - hb) + r * s + rest * c;
          p.z = uFinger.y - R + r * c - rest * s;
          n = vec3(n.x, n.y * c + n.z * s, -n.y * s + n.z * c);
        }
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uC0, uC1, uC2, uC3, uC4;
      uniform vec4 uLook; // scale, flow, shade, rim
      uniform float uAlpha;
      uniform float uMilk;
      uniform vec4 uCaus; // caustic scale, light, shade, sharpness
      varying vec3 vPos;
      varying vec3 vNormal;

      ${CAUSTIC_GLSL}

      // smooth drifting fields: sines folded into each other
      float field(vec3 p, float t, vec3 k) {
        return 0.5 + 0.5 * sin(dot(p, k) + t + 1.7 * sin(dot(p.yzx, k.zxy) * 0.8 - t * 0.7));
      }

      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vPos);
        float t = uTime * uLook.y;
        vec3 p = vPos * uLook.x;

        // four soft fields blend the five colours, so patches flow over the hand
        float a = field(p, t, vec3(1.3, 0.9, 0.6));
        float b = field(p + 3.1, t * 0.8, vec3(-0.7, 1.4, 0.9));
        float c = field(p - 1.7, t * 1.1, vec3(1.1, -0.6, 1.3));
        float d = field(p * 1.3 + 5.0, t * 0.6, vec3(0.5, 1.1, -1.2));
        vec3 col = mix(uC0, uC1, smoothstep(0.2, 0.8, a));
        col = mix(col, uC2, smoothstep(0.45, 0.95, b) * 0.85);
        col = mix(col, uC3, smoothstep(0.5, 1.0, c) * 0.8);
        col = mix(col, uC4, smoothstep(0.6, 1.0, d) * 0.75);
        col = mix(col, vec3(1.0), uMilk);

        // a soft light that only hints at the form (wrapped, never dark)
        vec3 L = normalize(vec3(-0.5, 0.7, 0.6));
        float wrap = clamp((dot(n, L) + 0.6) / 1.6, 0.0, 1.0);
        col *= mix(1.0, 0.72 + 0.4 * wrap, uLook.z);

        // caustic light rippling over it, brightest where it faces the light
        vec3 cp = vPos * uCaus.x;
        float cs = clamp(causticN(vec2(cp.x + cp.z * 0.5, cp.y - cp.z * 0.35), uTime, uCaus.w), 0.0, 1.6);
        col *= 1.0 - uCaus.z;
        col += causticTint(cp, uTime) * cs * uCaus.y * (0.35 + 0.65 * wrap);

        // edges melt into white and thin out, like breath on glass
        float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.2);
        col = mix(col, vec3(1.0), fres * uLook.w);
        gl_FragColor = vec4(col, uAlpha * (1.0 - fres * uLook.w * 0.55));
      }`,
  });
}

/** the backdrop: the world's off-white with a few soft lavender, blue and
 *  peach glows; it fades to the plain off-white at its edges */
function pastelWash() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const g = c.getContext('2d')!;
  g.fillStyle = LOOK.bg;
  g.fillRect(0, 0, c.width, c.height);
  const glows: [number, number, number, string][] = [
    [0.62, 0.38, 0.22, 'rgba(196, 188, 246, 0.55)'],
    [0.74, 0.58, 0.18, 'rgba(170, 200, 255, 0.5)'],
    [0.5, 0.62, 0.2, 'rgba(255, 214, 196, 0.45)'],
    [0.82, 0.3, 0.12, 'rgba(255, 255, 255, 0.9)'],
  ];
  for (const [x, y, r, col] of glows) {
    const grad = g.createRadialGradient(x * c.width, y * c.height, 0, x * c.width, y * c.height, r * c.width);
    grad.addColorStop(0, col);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** How the mark fills with colour: cells: how many particle cells across
 *  its width; flow: how far the drifting noise pushes the front; stagger:
 *  how far each cell's moment is scattered; glint: how bright the cells at
 *  the front flash. */
const FILL = {
  cells: 60,
  flow: 0.35,
  stagger: 0.3,
  glint: 0.9,
};

/** The classic iterated-sine water caustic (as spiral.js): bright threads of
 *  light; `sharp` thins them. Shared by the glass and the hand. */
const CAUSTIC_GLSL = /* glsl */ `
  float causticN(vec2 uv, float time, float sharp) {
    vec2 p = uv * 6.28318530718 - 250.0;
    vec2 i = p;
    float c = 1.0;
    const float inten = 0.005;
    for (int n = 0; n < 5; n++) {
      float t = time * (1.0 - (3.5 / float(n + 1)));
      i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
      c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten)));
    }
    c /= 5.0;
    c = 1.17 - pow(c, 1.4);
    return pow(abs(c), sharp);
  }
  // cool light drifting into warm, like the CTA's
  vec3 causticTint(vec3 cp, float time) {
    float w = 0.5 + 0.5 * sin(cp.x * 0.45 + cp.y * 0.3 - time * 0.25);
    return mix(vec3(0.62, 0.8, 1.0), vec3(1.0, 0.82, 0.66), smoothstep(0.35, 0.95, w));
  }
`;

/** Make the glass mark's material: caustic light over it, and a pastel colour
 *  that fills it from the bottom up (fill 0 → 1) once the hand holds it.
 *  yRange: the mark's lowest and highest point, in its own units. */
function glassMark(
  mat: THREE.MeshPhysicalMaterial,
  shared: { uCTime: { value: number } },
  look: CausticLook,
  fill: { value: number },
  yRange: THREE.Vector2,
) {
  const uC = { value: new THREE.Vector4(look.scale, look.light, look.shade, look.sharp) };
  const cols = PASTEL.colors.map((c) => new THREE.Color(c));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCTime = shared.uCTime;
    sh.uniforms.uC = uC;
    sh.uniforms.uFill = fill;
    sh.uniforms.uFillLook = { value: new THREE.Vector4(FILL.cells, FILL.flow, FILL.stagger, FILL.glint) };
    sh.uniforms.uYRange = { value: yRange };
    sh.uniforms.uF0 = { value: cols[0] };
    sh.uniforms.uF1 = { value: cols[2] };
    sh.uniforms.uF2 = { value: cols[3] };
    sh.uniforms.uF3 = { value: cols[1] };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCPos;\nvarying vec3 vOPos;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvCPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvOPos = transformed;',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vCPos;
        varying vec3 vOPos;
        uniform float uCTime;
        uniform vec4 uC; // scale, light, shade, sharpness
        uniform float uFill;
        uniform vec4 uFillLook; // particle cells across, flow, stagger, glint
        uniform vec2 uYRange;
        uniform vec3 uF0, uF1, uF2, uF3;
        ${CAUSTIC_GLSL}
        float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          // The fill rises from the bottom, but not as a clean line: the front
          // is pushed around by drifting noise (fluid), and the glass is made
          // of tiny cells that each take on colour at their own moment
          // (staggered, like particles), the ones at the front glinting.
          // The colour drifts from lavender at the bottom through pink and
          // peach to blue at the top.
          float y = (vOPos.y - uYRange.x) / (uYRange.y - uYRange.x);
          vec2 q = vOPos.xy;
          float flow = pNoise(q * 6.0 + vec2(0.0, -uCTime * 1.5)) * 0.6 + pNoise(q * 14.0 + vec2(uCTime, 0.0)) * 0.4;
          float own = pHash(floor(q * uFillLook.x));
          float line = uFill * (1.0 + uFillLook.y + uFillLook.z) - uFillLook.y * 0.5 - uFillLook.z * 0.5;
          float reach = y + (flow - 0.5) * uFillLook.y + (own - 0.5) * uFillLook.z;
          float below = 1.0 - smoothstep(line - 0.04, line + 0.04, reach);
          float glint = exp(-abs(reach - line) * 30.0) * step(0.7, own) * step(0.001, uFill) * (1.0 - step(0.999, uFill));
          float k = clamp(y + 0.15 * sin(vOPos.x * 4.0 - uCTime * 1.5), 0.0, 1.0);
          vec3 tint = mix(uF0, uF1, smoothstep(0.0, 0.4, k));
          tint = mix(tint, uF2, smoothstep(0.35, 0.7, k));
          tint = mix(tint, uF3, smoothstep(0.65, 1.0, k));
          diffuseColor.rgb = mix(diffuseColor.rgb, tint, below * 0.85);
          totalEmissiveRadiance += tint * below * 0.22 + mix(tint, vec3(1.0), 0.5) * glint * uFillLook.w;

          vec3 cp = vCPos * uC.x;
          float cs = clamp(causticN(vec2(cp.x + cp.z * 0.5, cp.y - cp.z * 0.35), uCTime, uC.w), 0.0, 1.6);
          diffuseColor.rgb *= 1.0 - uC.z;
          totalEmissiveRadiance += causticTint(cp, uCTime) * cs * uC.y;
        }`,
      );
  };
}

const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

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
  uniform float uSoft;   // sets how wide the blurred zone around the rim is
  uniform float uSpread; // blur length along the radius at the rim
  uniform vec4 uEdge;    // screen-edge lens: start, blur, split, fade
  uniform vec3 uBg;      // the world's background (linear), what the edges fade to
  varying vec2 vUv;

  const int TAPS = 12;

  void main() {
    vec2 p = (vUv - 0.5) * uAsp;
    float d = length(p);
    vec2 dir = p / max(d, 1e-4);
    float a = atan(p.y, p.x);
    float on = smoothstep(0.0, 0.06, uR);

    float wob = (sin(a * 5.0 + uTime * 1.3) * 0.6 + sin(a * 9.0 - uTime * 2.1) * 0.4) * uWobble * uWave * on;
    float edge = uR + wob;
    float e = d - edge;
    // the blurred zone around the rim: wide outside it, tight inside so the
    // world in the middle stays sharp, and gone once the portal fills the
    // screen (then only the screen edges blur)
    float wIn = uSoft * 2.0 + uLayers * min(edge, 0.6) * 0.3;
    float wOut = uSoft * 2.5 + uLayers * edge * 0.8;
    float band = exp(-abs(e) / max(e < 0.0 ? wIn : wOut, 1e-3)) * on;
    band = max(band - 0.03, 0.0) / 0.97;
    band *= 1.0 - smoothstep(0.95, 1.25, uR / uMax);
    float ripple = sin(e * 60.0 - uTime * 5.0) * band * uRipple * uWave;

    // towards the screen's edges, like the CTA: blur along the radius and
    // split into colour, growing to the corners
    float diag = length(uAsp) * 0.5;
    float ke = smoothstep(diag * uEdge.x, diag, d);
    ke *= ke;

    // Blur and colour split: the scene is smeared along the radius and each
    // channel zoomed a little differently, near the rim and at the edges.
    vec3 sc;
    float amt = band + ke;
    if (amt < 0.002) {
      sc = texture2D(tScene, vUv).rgb;
    } else {
      float spread = uSpread * band + uEdge.y * ke;
      float split = uSplit * band + uEdge.z * ke;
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
    // and at the very edges it melts into the light
    sc = mix(sc, uBg, ke * uEdge.w);

    // The rim: a deep, fuzzy lens edge. Across its width (t: 0 inside →
    // 1 outside) the light turns from white through a soft lavender-pink to
    // purple and a deep blue, fading slowly into the dark. Just inside it the
    // world sinks into a faint violet shade, so the opening reads as deep.
    float W = max(uLayers * edge, 1e-3);
    float t = clamp((d - (edge - W * 0.7)) / W, 0.0, 1.0);
    float alpha = 1.0 - smoothstep(0.35, 1.0, t);
    alpha *= alpha * (3.0 - 2.0 * alpha);
    vec3 m = mix(vec3(1.0), uRimA, smoothstep(0.0, 0.3, t) * uRainbow);
    m = mix(m, uRimB, smoothstep(0.25, 0.6, t) * uRainbow);
    m = mix(m, uRimC, smoothstep(0.55, 0.95, t) * uRainbow);
    float shade = smoothstep(edge - W * (0.7 + uDepth.y), edge - W * 0.7, d) * (1.0 - t * 0.5) * on
      * (1.0 - smoothstep(0.9, 1.3, uR / uMax)); // gone once it fills the screen
    m *= mix(vec3(1.0), uRimShade, shade * uDepth.x);

    gl_FragColor = vec4(sc, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>

    // a pale light just outside the rim, gone once the portal fills the screen
    float glow = exp(-max(e, 0.0) * 18.0) * smoothstep(-uSoft, uSoft, e) * uGlow * on * (1.0 - smoothstep(0.85, 1.0, uR / uMax));
    vec3 col = gl_FragColor.rgb * m * alpha + vec3(0.8, 0.84, 1.0) * glow * (1.0 - alpha);
    gl_FragColor = vec4(col, alpha + glow * (1.0 - alpha));
  }
`;

/** let the browser draw a frame before the next chunk of work */
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** the baked hand (see scripts/bake-hand.mjs for the layout) */
async function loadHand(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const buf = await res.arrayBuffer();
  const [vCount, iCount] = new Uint32Array(buf, 0, 2);
  let o = 8;
  const pos = new Float32Array(buf, o, vCount * 3);
  o += pos.byteLength;
  const nLen = vCount * 3 + ((vCount * 3) % 2);
  const nrm = new Int16Array(buf, o, nLen);
  o += nrm.byteLength;
  const idx = vCount < 65536 ? new Uint16Array(buf, o, iCount) : new Uint32Array(buf, o, iCount);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm.subarray(0, vCount * 3), 3, true));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

export async function buildWorld(stage: HTMLElement, canvas: HTMLCanvasElement, state: { p: number }, reduced: boolean) {
  // the hand downloads while the rest is built
  const handGeo = loadHand(HAND_URL).catch((err) => {
    console.warn('[portal] hand failed to load', err);
    return null;
  });

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = LOOK.exposure;

  // ---- the light world ----
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(LOOK.bg);
  scene.fog = new THREE.Fog(LOOK.bg, 9, 18);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  await nextFrame();

  // a low soft fill, a strong key from the upper left that models the hand,
  // and a cool light back from the right
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9dbe6, 0.35));
  const key = new THREE.DirectionalLight(0xffffff, 3);
  key.position.set(-5, 3, 2.5);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe6ff, 0.6);
  fill.position.set(4, -1, 3);
  scene.add(fill);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);

  // caustic light over the surfaces, shared clock
  const caustic = { uCTime: { value: 0 } };
  // how far the fingers are curled (radians at the tip; below 0 they open)
  const fingerCurl = { value: 0 };

  // a faint pastel wash far behind the mark: barely there on its own, but it
  // gives the glass something to bend, so its refraction shows
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), new THREE.MeshBasicMaterial({ map: pastelWash(), fog: false }));
  wash.position.set(0.6, 0.2, -4);
  scene.add(wash);

  // the hersom mark: a slim slab of glass in the logo's own outline, with
  // only a fine rounded edge, that bends what is behind it (the light) and
  // fills with colour from the bottom once the hand holds it
  const markFill = { value: 0 };
  const mark = new THREE.Group();
  {
    const data = new SVGLoader().parse(logoSvg);
    const shapes = data.paths.flatMap((p) => SVGLoader.createShapes(p));
    // in the SVG's units: the mark is ~39 wide
    const geo = new THREE.ExtrudeGeometry(shapes, {
      depth: GLASS.depth,
      bevelEnabled: true,
      bevelThickness: GLASS.bevel,
      bevelSize: GLASS.bevel * 0.6,
      bevelSegments: 5,
      curveSegments: 40,
    });
    geo.center();
    geo.rotateX(Math.PI); // SVG y runs down
    geo.computeBoundingBox();
    const w = geo.boundingBox!.max.x - geo.boundingBox!.min.x;
    geo.scale(1 / w, 1 / w, 1 / w); // 1 unit wide; the layout sets its size
    geo.computeBoundingBox();
    const yRange = new THREE.Vector2(geo.boundingBox!.min.y, geo.boundingBox!.max.y);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0,
      roughness: GLASS.roughness,
      transmission: 1,
      thickness: GLASS.thickness,
      ior: GLASS.ior,
      dispersion: GLASS.dispersion,
      attenuationColor: new THREE.Color(GLASS.tint),
      attenuationDistance: GLASS.tintDistance,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      iridescence: GLASS.iridescence,
      iridescenceIOR: 1.3,
      iridescenceThicknessRange: [200, 600],
      envMapIntensity: 1.5,
    });
    glassMark(mat, caustic, CAUSTIC.mark, markFill, yRange);
    mark.add(new THREE.Mesh(geo, mat));
    scene.add(mark);
  }
  await nextFrame();

  // the hand
  const hand = new THREE.Group();
  scene.add(hand);
  {
    const geo = await handGeo;
    if (geo) {
      const mesh = new THREE.Mesh(geo, pastelHand(caustic.uCTime, fingerCurl));
      mesh.scale.setScalar(HAND.scale);
      hand.add(mesh);
    }
  }

  const target = new THREE.WebGLRenderTarget(2, 2, { samples: 4 });

  // ---- the portal pass ----
  const uniforms = {
    tScene: { value: target.texture },
    uAsp: { value: new THREE.Vector2(1, 1) },
    uR: { value: 0 },
    uMax: { value: 1 },
    uTime: { value: 0 },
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
    uEdge: { value: new THREE.Vector4(EDGE.start, EDGE.blur, EDGE.split, EDGE.fade) },
    uBg: { value: new THREE.Color(LOOK.bg) },
  };
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, depthTest: false, depthWrite: false }),
  );
  quad.frustumCulled = false;
  const post = new THREE.Scene();
  post.add(quad);
  const postCam = new THREE.Camera();

  // ---- size ----
  let w = 0;
  let h = 0;
  let scale = 1; // lowered if frames run slow
  const resize = () => {
    w = stage.clientWidth;
    h = stage.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, QUALITY.maxDpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    // the 3D scene: no more than the budget, then the slow-frame scale
    const sceneDpr = Math.min(dpr, Math.sqrt((QUALITY.budget * 1e6) / Math.max(1, w * h))) * scale;
    target.setSize(Math.max(2, Math.round(w * sceneDpr)), Math.max(2, Math.round(h * sceneDpr)));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    uniforms.uAsp.value.set(w / h, 1);
    uniforms.uMax.value = Math.hypot(w / h, 1) / 2 + 0.06;
  };
  new ResizeObserver(resize).observe(stage);
  resize();

  // ---- each frame ----
  const start = performance.now();
  let fast = 0; // smoothed scroll speed, 0..1
  const qRise = new THREE.Quaternion().setFromEuler(HAND.rise);
  const qRest = new THREE.Quaternion().setFromEuler(HAND.rest.rot);
  const qSpin = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const aStart = new THREE.Vector3();
  const aRest = new THREE.Vector3();
  const bow = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const palm = new THREE.Vector3();
  const markPos = new THREE.Vector3();
  // the mouse, -1..1 across the screen, and where the hand has turned to
  const aim = { x: 0, y: 0, sx: 0, sy: 0 };
  const qAim = new THREE.Quaternion();
  const eAim = new THREE.Euler();
  if (!reduced) {
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType !== 'mouse') return;
        aim.x = (e.clientX / window.innerWidth) * 2 - 1;
        aim.y = (e.clientY / window.innerHeight) * 2 - 1;
      },
      { passive: true },
    );
  }

  // slow-frame watch: average the time between drawn frames over ~1 s and
  // drop the scene's resolution a step if it stays above QUALITY.slowMs
  let lastAt = 0;
  let sum = 0;
  let count = 0;
  const watch = (now: number) => {
    const dt = now - lastAt;
    lastAt = now;
    if (dt <= 0 || dt > 250) return; // first frame back, or a hidden tab
    sum += dt;
    count++;
    if (count < 60) return;
    const avg = sum / count;
    sum = 0;
    count = 0;
    if (avg > QUALITY.slowMs && scale > QUALITY.minScale) {
      scale = Math.max(QUALITY.minScale, scale * QUALITY.step);
      resize();
    }
  };

  const frame = () => {
    const p = state.p;
    const now = performance.now();
    const t = reduced ? 0 : (now - start) / 1000;

    const opening = easeInOut(clamp01(p / OPEN_END));
    const closing = 1 - easeInOut(clamp01((p - CLOSE_START) / (1 - CLOSE_START)));
    const open = Math.min(opening, closing);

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
      return;
    }

    // fly in as it opens, on through it as it closes
    const fly = easeOut(clamp01(p / OPEN_END)) * 0.85 + smooth(CLOSE_START, 1, p) * 0.12;
    camera.position.set(0.15 + Math.sin(t * 0.25) * 0.08, 0.05 + Math.cos(t * 0.2) * 0.05, 10.5 - fly * 4.3);
    camera.lookAt(0, 0, 0);

    // 0 on a phone held upright, 1 on a wide screen
    const wide = smooth(0.6, 1.25, camera.aspect);

    // the mark floats, turning slowly
    markPos.lerpVectors(MARK_PHONE.pos, MARK.pos, wide);
    const size = MARK_PHONE.size + (MARK.size - MARK_PHONE.size) * wide;
    const bob = Math.sin(t * 0.8) * 0.06;
    mark.scale.setScalar(size);
    mark.position.set(markPos.x, markPos.y + bob, markPos.z);

    // the hand: one unbroken rise from below the screen to just under the
    // mark, turning as it comes; u runs over the white part and m eases it,
    // arriving gently but never pausing on the way
    const u = smooth(OPEN_END * 0.5, EXIT.start - EXIT.hold, p);
    const m = 1 - Math.pow(1 - u, 1.5);
    aRest.copy(HAND.rest.below).multiplyScalar(size).add(markPos);
    aStart.lerpVectors(HAND_PHONE.from, HAND.from, wide).add(aRest);
    bow.lerpVectors(HAND_PHONE.arc, HAND.arc, wide).multiplyScalar(Math.sin(Math.PI * m));
    anchor.lerpVectors(aStart, aRest, m).add(bow);
    anchor.y += Math.sin(t * 0.9) * 0.03 + bob * m * 0.6; // the palm carries the mark's float
    // turn from fingers-first to palm-up, spinning about the vertical on the way
    qSpin.setFromAxisAngle(UP, HAND.spin * (1 - m));
    hand.quaternion.slerpQuaternions(qRise, qRest, smooth(0.15, 1, m)).premultiply(qSpin);
    // and a little towards the mouse, turning about the palm
    aim.sx += (aim.x - aim.sx) * POINTER.ease;
    aim.sy += (aim.y - aim.sy) * POINTER.ease;
    qAim.setFromEuler(eAim.set(aim.sy * POINTER.pitch, aim.sx * POINTER.yaw, 0));
    hand.quaternion.premultiply(qAim);
    // place the hand so its palm's centre is at the anchor
    palm.copy(HAND.palm).multiplyScalar(HAND.scale).applyQuaternion(hand.quaternion);
    hand.position.copy(anchor).sub(palm);

    const held = smooth(0.6, 1, m); // the hand has arrived under the mark
    mark.rotation.set(Math.sin(t * 0.6) * 0.08, MARK.turn + Math.sin(t * 0.4) * 0.25 + held * 0.4, Math.sin(t * 0.5) * 0.04);
    caustic.uCTime.value = t * CAUSTIC.speed;
    // as the hand arrives under it, the mark fills with colour from the bottom
    markFill.value = smooth(0.7, 0.99, m);
    // the fingers: stretched open on the way up and flexing as you scroll,
    // then curling round under the mark, breathing there
    const flex = Math.sin(u * FINGERS.scrollWaves * Math.PI * 2) * FINGERS.scrollFlex * (1 - held);
    const breathe = Math.sin(t * 0.8) * FINGERS.breathe * (0.4 + 0.6 * held);
    fingerCurl.value = FINGERS.open + (FINGERS.cradle - FINGERS.open) * held + flex + breathe;

    // at the end both fly up and out, gathering speed, the hand a beat behind
    const out = smooth(EXIT.start, EXIT.end, p);
    const outHand = smooth(EXIT.start + 0.01, EXIT.end, p);
    mark.position.y += out * out * EXIT.rise;
    hand.position.y += outHand * outHand * EXIT.rise;
    const gone = out >= 1 && outHand >= 1;
    mark.visible = !gone;
    hand.visible = !gone;

    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(post, postCam);
    watch(now);
  };

  // compile every shader now, in the background where the browser can, so
  // the first frame inside the portal doesn't stall
  camera.position.set(0, 0, 8);
  camera.lookAt(0, 0, 0);
  try {
    await renderer.compileAsync(scene, camera, scene);
    await renderer.compileAsync(post, postCam, post);
  } catch {
    // not fatal: they compile on first use instead
  }

  let running = false;

  return {
    run(on: boolean) {
      if (on === running) return;
      running = on;
      lastAt = 0;
      if (on) gsap.ticker.add(frame);
      else gsap.ticker.remove(frame);
    },
  };
}
