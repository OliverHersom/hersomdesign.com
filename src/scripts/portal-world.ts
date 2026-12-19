/**
 * The portal section's WebGL world, loaded on demand by portal.ts.
 *
 * One WebGL canvas fills the sticky stage. Each frame:
 *  1. the light 3D scene renders into a texture: a rigged hand rises to the
 *     slim glass hersom mark (fingers flexing, then curling round it) and holds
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
 *  - the hand is baked ahead of time from its .blend (scripts/bake-hand.py →
 *    hand.glb): thinned, Draco-compressed, the decoder loaded with it;
 *  - building is split over several frames, and the shaders compile before
 *    the first frame needs them, so scrolling towards the section stays smooth;
 *  - the 3D scene renders at a capped resolution (QUALITY), and lower still
 *    if frames run slow; the soft pastel scene doesn't need full sharpness.
 */
import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { url } from '@/lib/url';
import logoSvg from '@/assets/icons/logo.svg?raw';
import { gsap, getLenis } from './motion';
import { OPEN_END, CLOSE_START, MISSION, clamp01, passEase, type PortalState } from './portal';
import { glassStudio } from './portal-atmos';
import type { TuneControl } from './portal-tune';

// through url(): on the GitHub Pages preview the site sits under a subfolder
const HAND_URL = url('/models/hand.glb');
const DRACO_PATH = url('/draco/'); // three's glTF Draco decoder, copied from three/examples/jsm/libs/draco/gltf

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
  // the glass reflects a studio of bright strips (portal-atmos.ts); false: three's plain room
  studio: true,
};

/** The background: plain off-white, and a slim trail of light that follows
 *  the mouse and drifts off like a nebula as it fades (after the "Hersom
 *  Portal Mouse" Unicorn scene). It is drawn in screen space into a small
 *  texture of its own, then laid on the backdrop plane far behind the mark,
 *  so the glass bends it too.
 *  width: the trail's half-width (fraction of the screen height); gain: how
 *  much a move of one screen height lays down; life: seconds a full trail
 *  takes to fade; drift: how far it flows on along its own direction;
 *  wobble: the nebula's swirl as it fades; glow: how bright it lifts the
 *  background; tint: its colour, from the direction of movement pulled
 *  toward `ink` by `pull`; fringe: the rainbow split at its edges near
 *  the cursor; res: the texture's size against the screen. */
const TRAIL = {
  width: 0.018,
  gain: 12,
  life: 1.6,
  drift: 0.0035,
  wobble: 0.0022,
  glow: 1.1,
  ink: '#6570fc',
  pull: 0.6,
  fringe: 0.012,
  res: 0.5,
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
  start: 0.3,
  blur: 0.2,
  split: 0.16,
  fade: 0.22,
};

/** The mark is polished metal: chrome, a touch cool, that mirrors the studio's
 *  bright strips (portal-atmos.ts) along its chamfered edges. roughness: 0
 *  a perfect mirror, higher softer; chroma (GLASS below): the faint rainbow
 *  left on its edges; bulge: how far the flat faces reflect as if gently
 *  domed (0 flat: facing the camera they would mirror one even grey). */
const METAL = { color: '#e4e6ee', roughness: 0.16, clearcoat: 0.6, env: 1.35, bulge: 1.1 };

/** While the statement is on screen the mark faces the camera, dead centre,
 *  and leans a little towards the mouse: pitch and yaw are the most it
 *  turns (radians) at the screen's edges. Once the hand rises it eases into
 *  its old place and turn above the hand. */
const MARK_FACE = { pitch: 0.22, yaw: 0.32 };

/** the glass mark: clear, colourless glass with crisp chamfered edges that
 *  split the light apart, like a prism (the bevel and the edge settings
 *  still shape the metal mark) */
const GLASS = {
  depth: 2.8, // extrusion, in the logo SVG's units (the mark is ~39 wide)
  bevel: 1.1, // the chamfered edge, same units
  facets: 2, // steps in that edge: few keep it crisp, so it catches the light in lines
  thickness: 1.63, // how far light travels inside: more bends more
  ior: 1.5,
  dispersion: 17.1, // rainbow split of what it bends
  roughness: 0,
  tint: '#f5f6f9', // the faintest cool glass colour, deepest where it is thick
  tintDistance: 6,
  iridescence: 0,
  chroma: 0.25, // the chromatic split along the edges: red, green and blue bend apart
  spread: 0.24, // how far apart the three colours fall at the edge
  shade: 0, // how much the edges darken (thick glass bends darker light in)
};

/** Live adjustments to the mark, for the tuning panel (add ?tune to the
 *  page address). size and width multiply its layout size; tilt, turn and
 *  roll add to its rotation (degrees). */
const MARK_TUNE = { size: 0.94, width: 1, tilt: 0, turn: -13, roll: 0 };

/** Caustics: the network of light rippling water throws, laid faintly over
 *  the glass, as on the cards at the CTA.
 *  scale: cells per world unit; light: strength of the bright threads;
 *  shade: how much the cells between them darken; sharp: line thinness. */
const CAUSTIC = {
  hand: { scale: 0.85, light: 0.65, shade: 0.04, sharp: 10 },
  mark: { scale: 0.85, light: 0.07, shade: 0, sharp: 14 },
  speed: 0.35,
};

/** The hand rises straight up from below the screen, calm and steady, and
 *  only near the end turns slowly onto its back (palm up) just below the
 *  mark, so the mark floats over it.
 *  Positions are where the palm's centre is (world units); `length` is the
 *  hand's size, wrist to middle fingertip (the forearm trails behind it).
 *  `rest` is relative to the mark (x its size); `from` is relative to the
 *  rest point. `spin` is how far it is turned about the vertical on the way
 *  up (radians), unwinding during the turn. Phones (portrait) start from
 *  more directly below. */
const HAND = {
  length: 2.35,
  from: new THREE.Vector3(-0.4, -1.75, 0.35),
  // on the way up: the back of the hand to the viewer, fingers up, leaning a
  // little to the left (identity is fingers up, palm away from the viewer)
  rise: new THREE.Euler(0, 0, 0.15),
  // where the palm rests under the mark (times the mark's size): close enough
  // that the thumb sits behind the glass and shows through it
  rest: { below: new THREE.Vector3(0.6, -0.66, 0.1), rot: new THREE.Euler(1.1, -1.4, 0.12, 'YXZ') },
  spin: 0, // radians about its own long axis that the start pose is turned by: 0 shows its back square on
  turn: 0.25, // the turn into the rest pose starts this far into the rise (0..1), so the start pose reads first
  // from the start pose to the rest pose it turns the long way round, which
  // reads as turning to the right; false takes the short way (to the left)
  longWay: true,
};
const HAND_PHONE = {
  from: new THREE.Vector3(-0.1, -2.2, 0.35),
};

/** The hand's two poses: `start` as it rises from the bottom of the screen
 *  (after the reference: the back of the hand, thumb relaxed out to the
 *  left, index stretched up, middle and ring curled a little, pinky up with
 *  a slight kink) and `end` once it holds the mark. As the hand turns it
 *  moves from one to the other.
 *
 *  All in radians, from the model's own rest pose (fingers straight):
 *  curl: at the knuckle, the middle joint and the tip, + towards the palm;
 *  side: the finger's fan at its knuckle, + towards the pinky side (for the
 *  thumb: + across the palm, - out to the side); kink (optional): a sideways
 *  bend at each joint, the same way as side, for a crook seen from behind;
 *  wrist: bend, + towards the
 *  palm (- tips the hand back), side, + towards the pinky. */
type FingerPose = { curl: [number, number, number]; side: number; kink?: [number, number, number] };
type HandPose = { wrist: { bend: number; side: number } } & Record<(typeof DIGITS)[number], FingerPose>;
const DIGITS = ['index', 'middle', 'ring', 'pinky', 'thumb'] as const;
const POSES: { start: HandPose; end: HandPose } = {
  start: {
    // relaxed (tuned in the ?tune panel, 17 Dec 2026)
    wrist: { bend: -0.04, side: -0.14 },
    index: { curl: [0.22, 0.31, 0.03], side: 0.04, kink: [0.02, -0.02, -0.03] },
    middle: { curl: [0.36, 0.64, 1.06], side: -0.01, kink: [0.02, -0.09, 0] },
    ring: { curl: [0.44, 0.5, 1.09], side: -0.04 },
    pinky: { curl: [-0.12, 0.74, 0.11], side: -0.08, kink: [-0.02, 0, 0] },
    thumb: { curl: [0.03, 0.02, 0.22], side: 0.18, kink: [-0.27, 0.18, 0.71] },
  },
  end: {
    // tuned in the ?tune panel, 17 Dec 2026
    wrist: { bend: -0.44, side: 0.18 },
    index: { curl: [0.48, 0.58, 0.72], side: -0.05, kink: [0, 0, -0.09] },
    middle: { curl: [0.96, 0.31, 0.53], side: 0.13, kink: [0.08, 0, 0] },
    ring: { curl: [0.88, 0.98, 0.35], side: 0.05, kink: [0, 0, 0.02] },
    pinky: { curl: [0.46, 0.54, 0.77], side: 0.12, kink: [-0.01, 0, -0.08] },
    thumb: { curl: [0.08, 0.25, 0.22], side: -0.71, kink: [0.96, 0.1, -0.09] },
  },
};

/** The fingers breathe: a slow flex, one finger after another, from about
 *  halfway up and on while the hand holds the mark. amount: radians of
 *  extra curl, shared along the finger by joints (knuckle, middle, tip);
 *  wave: radians of phase from one finger to the next; speed: radians a
 *  second; thumb: its own, smaller flex. */
const BREATHE = { amount: 0.21, joints: [1, 0.9, 0.6], wave: 1.27, speed: 0.47, thumb: 0.04 };

/** The ?tune panel's hand controls: which pose its sliders edit, and how the
 *  hand is shown: 0 as the scroll moves it, 1 held in the edited pose where
 *  the scroll puts it, 2 held upright with its back to the camera. */
const HAND_TUNE = { edit: 'start' as 'start' | 'end', view: 0 };

/** The hand turns a little towards the mouse (not on touch screens): yaw and
 *  pitch are the most it turns (radians) at the screen's edges, ease how
 *  quickly it follows (share per frame). */
const POINTER = { yaw: 0.28, pitch: 0.18, ease: 0.05 };

/** the mark it reaches for */
/** At the end of the white part the hand and the mark fly up out of the
 *  screen (start → end of the section's progress, rise in world units),
 *  easing out and gathering speed; they are gone before the CTA's cards
 *  come in (from ~0.85) and the portal closes round them. The hand
 *  arrives under the mark by start - hold. */
const EXIT = { start: 0.748, end: 0.866, rise: 6, hold: 0.025 };

/** the hand starts its rise here, once the mission statement has gone */
const HAND_FROM = MISSION.out[0] + 0.03;
/** how much lower (world units) it starts than HAND.from, so it comes up
 *  from out of frame with the camera already in close */
const HAND_DROP = 2.2;

/** While the mission statement holds the middle (portal.ts, MISSION), the
 *  mark rises through it from below the screen (start → end of the
 *  section's progress), up the middle, to where the hand will hold it;
 *  the statement's lines part round a circle on the same path (portal.ts). */
const MARK_PASS = { start: MISSION.pass[0], end: MISSION.pass[1] };

/** The mark isn't there at first: once the portal has opened it gathers
 *  out of glinting particles (start → end of the section's progress),
 *  rising and turning a little into place. */
const MARK_IN = { start: MISSION.in[1] - 0.01, end: MISSION.in[1] + 0.07, rise: 0.35, turn: 0.9, glint: 1.2 };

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

/** Light glowing through the fingers (subsurface scattering): a warm
 *  coral that gathers toward the fingertips, strongest at thin edges and
 *  where the light comes from behind them.
 *  color / deep: the glow, light and in its core; amount: how strongly it
 *  takes over the pastel; from, to: where it starts and is fullest, as a
 *  fraction of the hand's length above the wrist; edge: how much more the
 *  thin edges glow; back: the extra glow with the light behind. */
const GLOW = {
  color: '#ff8a5c',
  deep: '#f2522e',
  amount: 0.75,
  from: 0.55,
  to: 1.05,
  edge: 0.6,
  back: 0.5,
};

function pastelHand(time: { value: number }) {
  const cols = PASTEL.colors.map((c) => new THREE.Color(c)); // linear
  return new THREE.ShaderMaterial({
    // drawn with the opaque things, since only those show through the glass
    // mark (three.js renders them behind transmissive materials), but still
    // blended, so its soft see-through rim stays: custom blending is kept
    // where transparent: false would switch normal blending off
    transparent: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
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
      uCaus: { value: new THREE.Vector4(CAUSTIC.hand.scale, CAUSTIC.hand.light, CAUSTIC.hand.shade, CAUSTIC.hand.sharp) },
      uGlowA: { value: new THREE.Color(GLOW.color) },
      uGlowB: { value: new THREE.Color(GLOW.deep) },
      uGlow: { value: new THREE.Vector4(GLOW.amount, GLOW.from, GLOW.to, GLOW.edge) },
      uGlowBack: { value: GLOW.back },
      // set each frame from the rig: the wrist, the way the fingers point
      // (its length is the hand's scale) and the hand's length
      uWrist: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uLen: { value: 1 },
    },
    vertexShader: /* glsl */ `
      // skinned: the rig's bones bend the fingers
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vPos;
      varying vec3 vNormal;
      void main() {
        #include <skinbase_vertex>
        #include <beginnormal_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        vPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * objectNormal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uC0, uC1, uC2, uC3, uC4;
      uniform vec4 uLook; // scale, flow, shade, rim
      uniform float uAlpha;
      uniform float uMilk;
      uniform vec4 uCaus; // caustic scale, light, shade, sharpness
      uniform vec3 uGlowA, uGlowB;
      uniform vec4 uGlow; // amount, from, to, edge
      uniform float uGlowBack;
      uniform vec3 uWrist, uUp;
      uniform float uLen;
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

        // light glowing through the fingers: from the knuckles to the tips,
        // more at thin edges and with the light behind them
        float h = dot(vPos - uWrist, normalize(uUp)) / uLen;
        float tip = smoothstep(uGlow.y, uGlow.z, h);
        float thin = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        float back = pow(clamp(dot(v, -normalize(L + n * 0.35)), 0.0, 1.0), 2.0);
        float sss = tip * (1.0 - uGlow.w + uGlow.w * (0.4 + 0.6 * thin)) * (1.0 + back * uGlowBack);
        vec3 glow = mix(uGlowA, uGlowB, smoothstep(0.55, 1.0, tip) * (1.0 - thin * 0.5));
        col = mix(col, glow, clamp(sss * uGlow.x, 0.0, 1.0));

        // edges melt into white and thin out, like breath on glass
        float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.2);
        fres *= 1.0 - tip * 0.6; // the glowing fingers keep their colour to the edge
        col = mix(col, vec3(1.0), fres * uLook.w);
        gl_FragColor = vec4(col, uAlpha * (1.0 - fres * uLook.w * 0.55));
      }`,
  });
}

/** The cursor's light trail: a pair of small half-float textures, each frame
 *  read from one and written to the other. Each texel keeps the trail's
 *  direction (rg) and strength (b): old trail flows on along its direction,
 *  swirls, blurs and fades; the mouse's last move is drawn in as a soft
 *  capsule, stronger the faster it went. */
function lightTrail(renderer: THREE.WebGLRenderer) {
  const make = () =>
    new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  let read = make();
  let write = make();
  const step = new THREE.ShaderMaterial({
    uniforms: {
      uPrev: { value: read.texture },
      uPx: { value: new THREE.Vector2(0.5, 0.5) },
      uAsp: { value: 1 },
      uA: { value: new THREE.Vector2() },
      uB: { value: new THREE.Vector2() },
      uAdd: { value: 0 },
      uTime: { value: 0 },
      uFade: { value: 0 },
      uLook: { value: new THREE.Vector3(TRAIL.width, TRAIL.drift, TRAIL.wobble) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPrev;
      uniform vec2 uPx, uA, uB;
      uniform float uAsp, uAdd, uTime, uFade;
      uniform vec3 uLook; // width, drift, wobble
      varying vec2 vUv;
      void main() {
        vec4 here = texture2D(uPrev, vUv);
        float s0 = here.b;
        // flow on along its own direction, and swirl as it thins
        vec2 swirl = vec2(sin(vUv.y * 11.0 + uTime * 0.7), cos(vUv.x * 9.0 - uTime * 0.6));
        vec2 uv = vUv - here.rg * uLook.y * s0 + swirl * uLook.z * (1.0 - s0);
        vec4 c = texture2D(uPrev, uv) * 0.4
          + (texture2D(uPrev, uv + vec2(uPx.x, 0.0)) + texture2D(uPrev, uv - vec2(uPx.x, 0.0))
           + texture2D(uPrev, uv + vec2(0.0, uPx.y)) + texture2D(uPrev, uv - vec2(0.0, uPx.y))) * 0.15;
        c.b = max(c.b - uFade, 0.0) * 0.995;
        // the mouse's last move, a soft capsule from A to B
        if (uAdd > 0.0) {
          vec2 a = vec2(uA.x * uAsp, uA.y), b = vec2(uB.x * uAsp, uB.y), p = vec2(vUv.x * uAsp, vUv.y);
          vec2 ab = b - a;
          float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
          float d = length(p - a - ab * h);
          float k = exp(-d * d / (uLook.x * uLook.x)) * uAdd;
          vec2 dir = length(ab) > 1e-6 ? normalize(vec2(ab.x / uAsp, ab.y)) : vec2(0.0);
          c.rg = mix(c.rg, dir, clamp(k * 1.5, 0.0, 1.0));
          c.b = c.b + k * (1.0 - c.b);
        }
        gl_FragColor = vec4(c.rgb, 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), step);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.Camera();

  // the backdrop plane: off-white, lifted toward a light tint by the trail
  const material = new THREE.ShaderMaterial({
    fog: false,
    uniforms: {
      uBg: { value: new THREE.Color(LOOK.bg) },
      uTrail: { value: write.texture },
      uView: { value: new THREE.Vector2(1, 1) },
      uMouse: { value: new THREE.Vector2(0.5, 0.5) },
      uInk: { value: new THREE.Color(TRAIL.ink) },
      uLook: { value: new THREE.Vector3(TRAIL.glow, TRAIL.pull, TRAIL.fringe) },
    },
    vertexShader: /* glsl */ `
      void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBg, uInk, uLook; // glow, pull, fringe
      uniform sampler2D uTrail;
      uniform vec2 uView, uMouse;
      vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0, 1.0) / 3.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
      void main() {
        vec2 uv = gl_FragCoord.xy / uView;
        vec4 tr = texture2D(uTrail, uv);
        // the rainbow split: each channel read a little apart, outward from
        // the cursor, strongest near it
        vec2 away = uv - uMouse;
        float near = smoothstep(0.45, 0.0, length(away * vec2(uView.x / uView.y, 1.0)));
        vec2 o = normalize(away + 1e-5) * uLook.z * near;
        vec3 s = vec3(texture2D(uTrail, uv - o).b, tr.b, texture2D(uTrail, uv + o).b);
        float ang = atan(tr.g, tr.r) / 6.28318530718;
        vec3 tint = mix(hue(ang), uInk, uLook.y);
        // light: lift toward white, coloured faintly by the tint
        vec3 lift = mix(vec3(1.0), tint, 0.35);
        vec3 col = uBg + (lift - uBg * 0.6) * (1.0 - exp(-s * 2.2)) * uLook.x;
        gl_FragColor = vec4(min(col, vec3(1.0)), 1.0);
      }`,
  });

  const last = new THREE.Vector2();
  let has = false;
  return {
    material,
    resize(w: number, h: number, viewW: number, viewH: number) {
      const tw = Math.max(2, Math.round(w * TRAIL.res));
      const th = Math.max(2, Math.round(h * TRAIL.res));
      read.setSize(tw, th);
      write.setSize(tw, th);
      step.uniforms.uPx.value.set(1 / tw, 1 / th);
      step.uniforms.uAsp.value = w / h;
      material.uniforms.uView.value.set(viewW, viewH);
    },
    /** at: the mouse in screen uv (0..1, y up), or null; dt in seconds */
    update(at: THREE.Vector2 | null, t: number, dt: number) {
      const u = step.uniforms;
      u.uTime.value = t;
      u.uFade.value = dt / TRAIL.life;
      u.uAdd.value = 0;
      if (at) {
        if (has) {
          const moved = at.distanceTo(last);
          u.uA.value.copy(last);
          u.uB.value.copy(at);
          u.uAdd.value = Math.min(1, moved * TRAIL.gain);
        }
        last.copy(at);
        has = true;
      }
      u.uPrev.value = read.texture;
      renderer.setRenderTarget(write);
      renderer.render(scene, cam);
      material.uniforms.uTrail.value = write.texture;
      material.uniforms.uMouse.value.copy(last);
      [read, write] = [write, read];
    },
  };
}

/** How the mark fills with colour: cells: how many particle cells across
 *  its width; flow: how far the drifting noise pushes the front; stagger:
 *  how far each cell's moment is scattered; glint: how bright the cells at
 *  the front flash. */
const FILL = {
  amount: 0, // 0 keeps the glass clear; up to 1 for the full pastel fill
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
  appear: { value: number },
) {
  const uC = { value: new THREE.Vector4(look.scale, look.light, look.shade, look.sharp) };
  const cols = PASTEL.colors.map((c) => new THREE.Color(c));
  const chroma = { value: new THREE.Vector3(GLASS.chroma, GLASS.spread, GLASS.shade) };
  mat.userData.chroma = chroma.value;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCTime = shared.uCTime;
    sh.uniforms.uBulge = { value: METAL.bulge };
    sh.uniforms.uC = uC;
    sh.uniforms.uFill = fill;
    sh.uniforms.uAppear = appear;
    sh.uniforms.uAppearGlint = { value: MARK_IN.glint };
    sh.uniforms.uFillLook = { value: new THREE.Vector4(FILL.cells, FILL.flow, FILL.stagger, FILL.glint) };
    sh.uniforms.uYRange = { value: yRange };
    sh.uniforms.uFillAmt = { value: FILL.amount };
    sh.uniforms.uChroma = chroma;
    sh.uniforms.uF0 = { value: cols[0] };
    sh.uniforms.uF1 = { value: cols[2] };
    sh.uniforms.uF2 = { value: cols[3] };
    sh.uniforms.uF3 = { value: cols[1] };
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      // the edges: a soft grey shade, as thick glass bends darker light in,
      // carrying the rainbow, so the glass reads on the light world
      float edge = dot(gSplit, vec3(1.0 / 3.0));
      outgoingLight = outgoingLight * (1.0 - edge * uChroma.z) + (gSplit - edge) * uChroma.x * 2.0;
      #include <opaque_fragment>`,
    );
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCPos;\nvarying vec3 vOPos;\nvarying float vFront;\nvarying vec3 vDome;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvCPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvOPos = transformed;\nvFront = abs(objectNormal.z);\nvDome = mat3(modelViewMatrix) * vec3(transformed.xy, 0.0);',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vCPos;
        varying vec3 vOPos;
        varying float vFront; // 1 on the flat faces, 0 on the sides
        varying vec3 vDome; // the way out from the middle of the face, in view space
        uniform float uBulge;
        uniform float uCTime;
        uniform vec4 uC; // scale, light, shade, sharpness
        uniform float uFill;
        uniform float uAppear; // 0 not there, 1 whole
        uniform float uAppearGlint;
        uniform vec4 uFillLook; // particle cells across, flow, stagger, glint
        uniform vec2 uYRange;
        uniform vec3 uF0, uF1, uF2, uF3;
        uniform float uFillAmt;
        uniform vec3 uChroma; // strength, spread, shade
        vec3 gSplit; // each colour's share of the edge at this point
        ${CAUSTIC_GLSL}
        float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        // the flat faces reflect as if gently domed, so the metal shows a
        // sweep of light and dark across them rather than one even grey
        normal = normalize(normal + vDome * uBulge * smoothstep(0.85, 1.0, vFront));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          // Appearing: the glass gathers out of tiny cells, each at its own
          // moment, in soft drifting patches; the newest cells glint.
          float grain = pNoise(vOPos.xy * 7.0 + vec2(uCTime * 0.4, 0.0)) * 0.55 + pHash(floor(vOPos.xy * 70.0)) * 0.45;
          float edge = uAppear * 1.15 - 0.08;
          if (grain > edge) discard;
          totalEmissiveRadiance += vec3(1.0) * exp(-(edge - grain) * 40.0) * uAppearGlint * (1.0 - step(0.999, uAppear));
        }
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
          diffuseColor.rgb = mix(diffuseColor.rgb, tint, below * 0.85 * uFillAmt);
          totalEmissiveRadiance += (tint * below * 0.22 + mix(tint, vec3(1.0), 0.5) * glint * uFillLook.w) * uFillAmt;

          // chromatic refraction at the edges: red, green and blue bend by
          // different amounts, so each reaches a different way into the edge,
          // warm on one side, cool on the other (the side follows the edge's
          // direction on screen, so the fringes slide as the mark turns)
          vec3 vd = normalize(vViewPosition);
          float graze = 1.0 - abs(dot(normal, vd));
          float side = dot(normalize(normal.xy + 1e-4), vec2(0.6, 0.8));
          // each colour starts at its own point in a narrow band at the edge
          float at = 0.5;
          float off = uChroma.y * 0.2 * side;
          gSplit = smoothstep(vec3(at - off, at, at + off), vec3(at - off, at, at + off) + 0.3, vec3(graze));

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

/** the baked, rigged hand (scripts/bake-hand.py) */
async function loadHand(url: string) {
  const draco = new DRACOLoader().setDecoderPath(DRACO_PATH);
  const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(url);
  draco.dispose();
  return gltf.scene;
}

type HandRig = {
  root: THREE.Object3D;
  /** close: 0 the start pose → 1 the end pose; breathe: an extra curl per
   *  finger (index → pinky) and for the thumb, in radians */
  pose(close: number, breathe: number[], thumbBreathe: number): void;
  /** tell the material where the wrist is (after the hand has moved) */
  place(): void;
};

/**
 * Fit the loaded hand to the scene's conventions and wrap its finger bones.
 * The model comes in however it was built: this turns it so the fingers
 * point up (+y) and the palm faces -z, scales it to HAND.length (wrist to
 * middle fingertip) and centres it on the palm, all measured from the bones.
 */
function rigHand(model: THREE.Object3D, material: THREE.Material): HandRig | null {
  const bone = (name: string) => model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name)) as THREE.Bone | undefined;
  const names = ['index', 'middle', 'ring', 'pinky'];
  const fingers = names.map((n) => [1, 2, 3].map((i) => bone(`f_${n}.0${i}.R`)));
  const thumb = [1, 2, 3].map((i) => bone(`thumb.0${i}.R`));
  const wristBone = bone('hand.R');
  if (!wristBone || fingers.some((f) => f.some((b) => !b)) || thumb.some((b) => !b)) return null;

  model.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
      const m = o as THREE.SkinnedMesh;
      m.material = material;
      m.frustumCulled = false;
      m.renderOrder = 1; // after the backdrop, so its rim blends onto it
    }
  });
  model.updateMatrixWorld(true);
  const at = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());
  const wrist = at(wristBone);
  const mid = fingers[1].map((b) => at(b!));
  const tip = mid[2].clone().add(mid[2].clone().sub(mid[1]).multiplyScalar(0.7));
  const knuckles = fingers.map((f) => at(f[0]!));
  const centre = knuckles.reduce((a, k) => a.add(k), new THREE.Vector3()).multiplyScalar(1 / 4).lerp(wrist, 0.45);

  // the hand's own frame: up along the fingers, x across the knuckles from
  // the index to the pinky. For a right hand, fingers up and the back of the
  // hand to the viewer, the pinky is on the right, so the palm faces -z.
  // (Read from the knuckles, not from how the fingers curl: a rig whose rest
  // pose has straight fingers gives no curl to read.)
  const up = tip.clone().sub(wrist).normalize();
  const across = knuckles[3].clone().sub(knuckles[0]);
  const x = across.sub(up.clone().multiplyScalar(across.dot(up))).normalize();
  const z = new THREE.Vector3().crossVectors(x, up);
  const frame = new THREE.Matrix4().makeBasis(x, up, z);
  const turn = new THREE.Quaternion().setFromRotationMatrix(frame).invert();

  // each joint's axes, measured on the rest pose and kept in the bone's own
  // space: curl about the line across the finger (towards the palm), side
  // about the palm's normal
  const palmN = z.clone().negate();
  const qw = new THREE.Quaternion();
  const toLocal = (b: THREE.Object3D, v: THREE.Vector3) => v.clone().applyQuaternion(b.getWorldQuaternion(qw).invert()).normalize();
  type Joint = { b: THREE.Bone; rest: THREE.Quaternion; curl: THREE.Vector3; side: THREE.Vector3 };
  const joint = (b: THREE.Bone, dir: THREE.Vector3): Joint => ({
    b,
    rest: b.quaternion.clone(),
    curl: toLocal(b, new THREE.Vector3().crossVectors(dir, palmN)),
    side: toLocal(b, palmN),
  });
  const chain = (bones: THREE.Bone[]) =>
    bones.map((b, i) => {
      const dir = i < bones.length - 1 ? at(bones[i + 1]).sub(at(b)) : at(b).sub(at(bones[i - 1]));
      return joint(b, dir.normalize());
    });
  const digits = [...fingers, thumb].map((f) => chain(f.map((b) => b!)));
  const wristJoint = joint(wristBone, up.clone());
  const size = HAND.length / tip.distanceTo(wrist);

  model.quaternion.copy(turn);
  model.scale.setScalar(size);
  model.position.copy(centre).applyQuaternion(turn).multiplyScalar(-size);
  const root = new THREE.Group();
  root.add(model);
  root.updateMatrixWorld(true);
  const wristAt = at(wristBone); // in the root's own space (it has no parent yet)
  const uni = (material as THREE.ShaderMaterial).uniforms;

  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const setJoint = (J: Joint, curl: number, side: number) => {
    J.b.quaternion.copy(J.rest).multiply(qa.setFromAxisAngle(J.side, side)).multiply(qb.setFromAxisAngle(J.curl, curl));
  };

  return {
    root,
    place() {
      if (!uni?.uWrist) return;
      root.updateWorldMatrix(true, false);
      uni.uWrist.value.copy(wristAt).applyMatrix4(root.matrixWorld);
      uni.uUp.value.setFromMatrixColumn(root.matrixWorld, 1);
      uni.uLen.value = HAND.length * uni.uUp.value.length();
    },
    pose(close, breathe, thumbBreathe) {
      const S = POSES.start;
      const E = POSES.end;
      const mix = (a: number, b: number) => a + (b - a) * close;
      setJoint(wristJoint, mix(S.wrist.bend, E.wrist.bend), mix(S.wrist.side, E.wrist.side));
      DIGITS.forEach((name, j) =>
        digits[j].forEach((J, i) => {
          const flex = (j < 4 ? breathe[j] : thumbBreathe) * BREATHE.joints[i];
          const kink = mix(S[name].kink?.[i] ?? 0, E[name].kink?.[i] ?? 0);
          setJoint(J, mix(S[name].curl[i], E[name].curl[i]) + flex, (i === 0 ? mix(S[name].side, E[name].side) : 0) + kink);
        }),
      );
    },
  };
}

export async function buildWorld(stage: HTMLElement, canvas: HTMLCanvasElement, state: PortalState, reduced: boolean) {
  // the hand downloads while the rest is built
  const handModel = loadHand(HAND_URL).catch((err) => {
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
  scene.environment = LOOK.studio ? glassStudio(renderer) : pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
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

  // the plain backdrop far behind the mark, with the cursor's light trail
  // on it; the glass bends it, so its refraction shows
  const trail = lightTrail(renderer);
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), trail.material);
  wash.position.set(0.6, 0.2, -4);
  scene.add(wash);

  // the hersom mark: a slim slab of glass in the logo's own outline, with
  // only a fine rounded edge, that bends what is behind it (the light) and
  // fills with colour from the bottom once the hand holds it
  const markFill = { value: 0 };
  const markIn = { value: 0 }; // how far it has appeared
  const mark = new THREE.Group();
  let markMat: THREE.MeshPhysicalMaterial | null = null;
  {
    const data = new SVGLoader().parse(logoSvg);
    const shapes = data.paths.flatMap((p) => SVGLoader.createShapes(p));
    // in the SVG's units: the mark is ~39 wide
    const geo = new THREE.ExtrudeGeometry(shapes, {
      depth: GLASS.depth,
      bevelEnabled: true,
      bevelThickness: GLASS.bevel,
      bevelSize: GLASS.bevel * 0.6,
      bevelSegments: GLASS.facets,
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
      color: new THREE.Color(METAL.color),
      metalness: 1,
      roughness: METAL.roughness,
      clearcoat: METAL.clearcoat,
      clearcoatRoughness: 0.04,
      envMapIntensity: METAL.env,
    });
    glassMark(mat, caustic, CAUSTIC.mark, markFill, yRange, markIn);
    markMat = mat;
    mark.add(new THREE.Mesh(geo, mat));
    scene.add(mark);
  }
  await nextFrame();

  // the tuning panel for the mark (add ?tune to the page address)
  if (markMat && new URLSearchParams(location.search).has('tune')) {
    const m = markMat;
    const ch = m.userData.chroma as THREE.Vector3;
    import('./portal-tune').then(({ tunePanel }) =>
      tunePanel('Glass logo', [
        { label: 'Size', min: 0.4, max: 2, step: 0.01, get: () => MARK_TUNE.size, set: (v) => (MARK_TUNE.size = v), key: 'size' },
        { label: 'Width', min: 0.5, max: 1.8, step: 0.01, get: () => MARK_TUNE.width, set: (v) => (MARK_TUNE.width = v), key: 'width' },
        { label: 'Tilt °', min: -60, max: 60, step: 1, get: () => MARK_TUNE.tilt, set: (v) => (MARK_TUNE.tilt = v), key: 'tilt' },
        { label: 'Turn °', min: -90, max: 90, step: 1, get: () => MARK_TUNE.turn, set: (v) => (MARK_TUNE.turn = v), key: 'turn' },
        { label: 'Roll °', min: -45, max: 45, step: 1, get: () => MARK_TUNE.roll, set: (v) => (MARK_TUNE.roll = v), key: 'roll' },
        { label: 'Chroma', min: 0, max: 2, step: 0.01, get: () => ch.x, set: (v) => (ch.x = v), key: 'chroma' },
        { label: 'Split', min: 0, max: 1, step: 0.01, get: () => ch.y, set: (v) => (ch.y = v), key: 'spread' },
        { label: 'Edge shade', min: 0, max: 1, step: 0.01, get: () => ch.z, set: (v) => (ch.z = v), key: 'shade' },
        { label: 'Dispersion', min: 0, max: 20, step: 0.1, get: () => m.dispersion, set: (v) => (m.dispersion = v), key: 'dispersion' },
        { label: 'Refraction', min: 0, max: 2, step: 0.01, get: () => m.thickness, set: (v) => (m.thickness = v), key: 'thickness' },
        { label: 'Frost', min: 0, max: 0.6, step: 0.005, get: () => m.roughness, set: (v) => (m.roughness = v), key: 'roughness' },
        { label: 'Iridescence', min: 0, max: 1, step: 0.01, get: () => m.iridescence, set: (v) => (m.iridescence = v), key: 'iridescence' },
      ]),
    );
  }

  // the hand
  let handRig: HandRig | null = null;
  const hand = new THREE.Group();
  scene.add(hand);
  {
    const loaded = await handModel;
    const rig = loaded ? rigHand(loaded, pastelHand(caustic.uCTime)) : null;
    if (loaded && !rig) console.warn('[portal] hand rig not found');
    if (rig) hand.add(rig.root);
    handRig = rig;
  }

  // the tuning panel for the hand's poses (add ?tune to the page address)
  if (handRig && new URLSearchParams(location.search).has('tune')) {
    const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
    const saved = clone({ POSES, BREATHE });
    import('./portal-tune').then(({ tunePanel }) => {
      const P = () => POSES[HAND_TUNE.edit];
      const slider = (label: string, key: string, min: number, max: number, get: () => number, set: (v: number) => void): TuneControl => ({
        label,
        key,
        min,
        max,
        step: 0.01,
        get,
        set,
      });
      const controls: TuneControl[] = [
        {
          label: 'Edit pose',
          options: ['Start', 'End'],
          get: () => (HAND_TUNE.edit === 'start' ? 0 : 1),
          set: (i) => {
            HAND_TUNE.edit = i ? 'end' : 'start';
            panel.refresh();
          },
        },
        { label: 'Show', options: ['Scroll', 'Hold', 'Upright'], get: () => HAND_TUNE.view, set: (i) => (HAND_TUNE.view = i) },
        { heading: 'Wrist' },
        slider('Bend (+ to the palm)', 'wrist.bend', -1, 1, () => P().wrist.bend, (v) => (P().wrist.bend = v)),
        slider('Lean (+ to the pinky)', 'wrist.side', -1, 1, () => P().wrist.side, (v) => (P().wrist.side = v)),
      ];
      const joints = ['knuckle', 'middle', 'tip'];
      for (const d of DIGITS) {
        controls.push({ heading: d });
        joints.forEach((j, i) =>
          controls.push(slider(`Curl ${j}`, `${d}.curl${i}`, -0.5, 2, () => P()[d].curl[i], (v) => (P()[d].curl[i] = v))),
        );
        controls.push(slider('Side (+ to the pinky)', `${d}.side`, -1, 1, () => P()[d].side, (v) => (P()[d].side = v)));
        joints.forEach((j, i) =>
          controls.push(
            slider(`Kink ${j}`, `${d}.kink${i}`, -1, 1, () => P()[d].kink?.[i] ?? 0, (v) => ((P()[d].kink ??= [0, 0, 0])[i] = v)),
          ),
        );
      }
      controls.push(
        { heading: 'Breathing' },
        slider('Amount', 'breathe.amount', 0, 0.3, () => BREATHE.amount, (v) => (BREATHE.amount = v)),
        slider('Speed', 'breathe.speed', 0, 3, () => BREATHE.speed, (v) => (BREATHE.speed = v)),
        slider('Wave (finger to finger)', 'breathe.wave', 0, 2, () => BREATHE.wave, (v) => (BREATHE.wave = v)),
      );
      const round = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
      const panel = tunePanel('Hand', controls, {
        left: true,
        copy: () => JSON.stringify({ POSES, BREATHE }, round, 2),
        reset: () => {
          const o = clone(saved);
          POSES.start = o.POSES.start;
          POSES.end = o.POSES.end;
          Object.assign(BREATHE, o.BREATHE);
        },
      });
    });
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
    trail.resize(w, h, target.width, target.height);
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
  const UP = new THREE.Vector3(0, 1, 0);
  // the start pose, and the one turn (about a fixed axis) that takes it to the rest pose
  const qStart = qRise.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, HAND.spin));
  const qWay = qRest.clone().multiply(qStart.clone().invert());
  if (qWay.w < 0) qWay.set(-qWay.x, -qWay.y, -qWay.z, -qWay.w); // the short way
  const wayAngle = 2 * Math.acos(Math.min(1, qWay.w)) - (HAND.longWay ? Math.PI * 2 : 0);
  const wayAxis = new THREE.Vector3(qWay.x, qWay.y, qWay.z).normalize();
  const qTurn = new THREE.Quaternion();
  const aStart = new THREE.Vector3();
  const aRest = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const breathe = [0, 0, 0, 0];
  const markPos = new THREE.Vector3();
  // the mouse, -1..1 across the screen, and where the hand has turned to
  const aim = { x: 0, y: 0, sx: 0, sy: 0, seen: false };
  // the mouse in screen uv, for the light trail
  const trailAt = new THREE.Vector2();
  let trailT = 0;
  const qAim = new THREE.Quaternion();
  const eAim = new THREE.Euler();
  if (!reduced) {
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType !== 'mouse') return;
        aim.x = (e.clientX / window.innerWidth) * 2 - 1;
        aim.y = (e.clientY / window.innerHeight) * 2 - 1;
        aim.seen = true;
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

    // the mark floats, turning slowly: dead centre while the statement is on
    // screen, easing to its place above the hand as the hand comes up
    const placed = smooth(HAND_FROM, EXIT.start - EXIT.hold - 0.04, p);
    markPos.lerpVectors(MARK_PHONE.pos, MARK.pos, wide).multiplyScalar(placed);
    const size = MARK_PHONE.size + (MARK.size - MARK_PHONE.size) * wide;
    const bob = Math.sin(t * 0.8) * 0.06 * placed;
    // it gathers into being once the portal is open
    const appear = reduced ? 1 : smooth(MARK_IN.start, MARK_IN.end, p);
    markIn.value = appear;
    const come = 1 - appear;
    mark.scale.setScalar(size * MARK_TUNE.size * (1 - come * come * 0.25));
    mark.scale.x *= MARK_TUNE.width;
    mark.position.set(markPos.x, markPos.y + bob - come * come * MARK_IN.rise, markPos.z);
    // it rises from below the screen up through the statement, in the middle
    const pass = reduced ? 1 : passEase((p - MARK_PASS.start) / (MARK_PASS.end - MARK_PASS.start));
    if (pass < 1) {
      const dist = camera.position.z - markPos.z;
      const halfH = Math.tan((camera.fov * Math.PI) / 360) * dist;
      const below = halfH + markPos.y + size * 0.8; // from its rest to fully under the screen
      mark.position.y -= (1 - pass) * below;
    }

    // the hand: one straight, unbroken rise from below the screen to just
    // under the mark; u runs over the white part and m eases it, arriving
    // gently but never pausing on the way
    const u = smooth(HAND_FROM, EXIT.start - EXIT.hold, p);
    const m = 1 - Math.pow(1 - u, 1.5);
    aRest.copy(HAND.rest.below).multiplyScalar(size).add(markPos);
    aStart.lerpVectors(HAND_PHONE.from, HAND.from, wide).add(aRest);
    aStart.y -= HAND_DROP;
    anchor.lerpVectors(aStart, aRest, m);
    anchor.y += (Math.sin(t * 0.9) * 0.03 + bob * 0.6) * m; // the palm carries the mark's float
    // it turns slowly from the moment it shows, onto its back (palm up),
    const turn = smooth(HAND.turn, 1, m);
    // in one steady turn about a fixed axis
    hand.quaternion.copy(qTurn.setFromAxisAngle(wayAxis, wayAngle * turn)).multiply(qStart);
    // and a little towards the mouse, turning about the palm
    aim.sx += (aim.x - aim.sx) * POINTER.ease;
    aim.sy += (aim.y - aim.sy) * POINTER.ease;
    qAim.setFromEuler(eAim.set(aim.sy * POINTER.pitch, aim.sx * POINTER.yaw, 0));
    hand.quaternion.premultiply(qAim);
    // the model is centred on its palm, so the palm sits on the anchor
    hand.position.copy(anchor);
    if (HAND_TUNE.view === 2) {
      // (the ?tune panel) upright, its back to the camera, in front of it
      hand.quaternion.identity();
      hand.position.set(0, -0.2, -1.5);
    }

    const held = smooth(0.6, 1, m); // the hand has arrived under the mark
    const deg = Math.PI / 180;
    // facing the camera and leaning to the mouse, then into its old turn
    const face = 1 - placed;
    const lerp = (a: number, b: number) => a + (b - a) * face;
    mark.rotation.set(
      lerp(Math.sin(t * 0.6) * 0.08 + MARK_TUNE.tilt * deg, aim.sy * MARK_FACE.pitch),
      lerp(
        MARK.turn + Math.sin(t * 0.4) * 0.25 + held * 0.4 + MARK_TUNE.turn * deg,
        aim.sx * MARK_FACE.yaw,
      ) - come * come * MARK_IN.turn,
      lerp(Math.sin(t * 0.5) * 0.04 + MARK_TUNE.roll * deg, 0),
    );
    caustic.uCTime.value = t * CAUSTIC.speed;
    // as the hand arrives under it, the mark fills with colour from the bottom
    markFill.value = smooth(0.7, 0.99, m);
    // the fingers: the start pose on the way up, the end pose as the hand
    // turns under the mark, breathing one after another from halfway up
    // (the ?tune panel can hold the pose it edits, without breathing)
    const close = HAND_TUNE.view ? (HAND_TUNE.edit === 'end' ? 1 : 0) : smooth(0.35, 1, turn);
    const alive = HAND_TUNE.view ? 0 : smooth(0.25, 0.85, m);
    for (let j = 0; j < 4; j++) breathe[j] = Math.sin(t * BREATHE.speed - j * BREATHE.wave) * BREATHE.amount * alive;
    handRig?.pose(close, breathe, Math.sin(t * BREATHE.speed * 0.9) * BREATHE.thumb * alive);

    // at the end both fly up and out, gathering speed, the hand a beat behind
    const out = smooth(EXIT.start, EXIT.end, p);
    const outHand = smooth(EXIT.start + 0.015, EXIT.end, p);
    mark.position.y += Math.pow(out, 1.6) * EXIT.rise;
    hand.position.y += Math.pow(outHand, 1.6) * EXIT.rise;
    const gone = out >= 1 && outHand >= 1;
    mark.visible = !gone;
    hand.visible = !gone && u > 0;


    // the light trail follows the mouse
    handRig?.place();
    trail.update(aim.seen ? trailAt.set((aim.x + 1) / 2, (1 - aim.y) / 2) : null, t, Math.min(0.05, Math.max(0, t - trailT)));
    trailT = t;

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
