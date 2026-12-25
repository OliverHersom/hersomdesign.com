import * as THREE from 'three';

/**
 * Every knob for the scene lives here.
 * Colours are sRGB hex; three converts them to linear for you.
 */
export const palette = {
  // super clean daylight sky: soft sky-blue zenith → near-white horizon
  skyTop: new THREE.Color('#a9c8ec'),
  skyMid: new THREE.Color('#dbe7f4'),
  horizon: new THREE.Color('#f7f8fa'),
  sun: new THREE.Color('#fffdfa'),
  cloudLit: new THREE.Color('#ffffff'),
  cloudShadow: new THREE.Color('#e3e8f0'),
  fog: new THREE.Color('#f4f5f8'),
  // water
  waterDeep: new THREE.Color('#a8bde1'),
  caustic: new THREE.Color('#ffffff'),
  grassWind: new THREE.Color('#fffafc'), // the light sheen of wind waves rolling over the grass
  // land: pastel pink
  grassBase: new THREE.Color('#e0b2ca'),
  grassTip: new THREE.Color('#f9dfea'),
  terrainLow: new THREE.Color('#e6c0d3'), // close to the grass, so gaps between blades don't sparkle
  terrainHigh: new THREE.Color('#f6e6ee'),
  shore: new THREE.Color('#efe6e4'), // dry sand along the water
  shoreWet: new THREE.Color('#c8bcc5'), // the wet sand at the water's edge
  // architecture
  wall: new THREE.Color('#f6f6f8'),
  riser: new THREE.Color('#d3d9e5'), // shaded vertical faces of the steps
  wallGlow: new THREE.Color('#f6bfc4'), // warm pink on the arch reveals
};

/** Sun sits low, straight ahead behind the arches (drives sky glow + water glitter). */
export const sunDirection = new THREE.Vector3(0.05, 0.1, -1).normalize();

/** Soft key light from over the viewer's left shoulder, so front faces read clean and bright. */
export const keyLightDirection = new THREE.Vector3(-0.5, 0.8, 0.6).normalize();

export const wind = {
  direction: new THREE.Vector2(0.55, -0.85).normalize(),
};

export const fog = { near: 30, far: 190 };

export const clouds = {
  cloudCover: 0.36, // 0..1
  cloudScale: 4.75, // larger = smaller clouds
};

export const water = {
  waveScale: 0.77, // larger = shorter waves
  waveSpeed: 0.63,
  normalStrength: 0.095, // ripple steepness
  distortion: 0.098, // how much ripples bend the reflection
  blur: 0.0012, // vertical smear of the reflection
  chroma: 0.17, // rainbow split in the reflection
  iridescence: 0.12,
  minReflect: 0.38, // 0 = physically correct Fresnel, 1 = perfect mirror
  resolutionScale: 0.8, // reflection render target vs. screen size
  caustics: {
    strength: 0.18, // brightness of the caustic light network (0 = off)
    scale: 2.35, // larger = smaller cells
    speed: 0.35,
  },
};

/**
 * Mouse wake: a small wave simulation around the camera that the pointer drags through.
 * The brush follows the cursor with a lag, so the wake trails behind softly.
 */
export const trail = {
  resolution: 384, // simulation grid (cells per side)
  size: 44, // world units covered by the grid, centred ahead of the camera
  ahead: 20, // how far ahead of the camera the grid is centred
  radius: 0.25, // brush radius in world units
  force: 0.3, // how hard the pointer pushes the water
  damping: 0.982, // per step; 1 = ripples never die out
  simRate: 30, // simulation steps per second (lower = slower, calmer ripples)
  lag: 0, // 0 = wake follows the cursor instantly; e.g. 3.5 = trails softly behind it
  strength: 0.55, // how strongly the wake bends the water's surface
};

/** Same idea for the grass: the cursor pushes a wave that rolls out through the blades. */
export const grassPush = {
  resolution: 256,
  size: 100, // covers both banks
  ahead: 40,
  radius: 1.4,
  force: 0.5,
  damping: 0.975,
  simRate: 30,
  lag: 1.7,
  strength: 4.4, // how far blades bend away from the wave
};

export const terrain = {
  hillHeight: 0.7, // 1 = original height; lower = gentler hills
  channel: 5, // half-width of the water channel (smaller = hills closer together)
  beach: 6, // how far from the shore the hills start, on average: a sandy shelf runs along the water before them
  beachVary: 1, // how much that changes along the river (0 = a straight band; 1 = bays of sand and grass reaching nearly to the water)
  width: 280,
  zStart: 60,
  zEnd: -620,
  segmentsPerUnit: 1,
};

export const grass = {
  count: 220000,
  patchLength: 120, // grass is a patch that travels with the camera
  behind: 10, // how much of the patch stays behind the camera
  spread: 40, // how far from the shore blades are scattered
  height: [0.6, 1.4],
  width: [0.024, 0.046], // width scales with height, so short blades are never stubby
  nearSoftness: 0.6, // evens out blade colours close to the camera so the grass doesn't look stripy
  softness: 0.57, // 0 = crisp individual blades, 1 = blends into a soft velvet surface with distance
  windStrength: 1.51,
  windWaves: 1.02, // how much the rolling wind waves lighten the grass
};

export const path = {
  startZ: 20,
  length: 330, // how far scrolling can travel (camera stops in front of the stairs)
  height: 1.45, // camera height above the water
  endLift: 2.8, // camera rises this much over the last stretch to look down onto the stairs
  endLook: 2.6, // ...and looks up this much more there, so the stairs sit low and the way out is in the middle
  lookAhead: 30,
  scrollSpeed: 0.035, // world units per wheel delta pixel
};

/** The stairs waiting at the end of the path. */
export const finale = {
  z: -325, // front edge of the bottom step
  riseFromWater: true, // emerges from the water as you approach
  riseDistance: 75, // the stairs rise over the last N units of travel, where they are close enough to see
  stagger: 0.9, // 0 = all steps rise together, 1 = top steps lead the most (each step still rises gradually)
  // Round platforms stacked on one centre like a tiered cake: each one smaller
  // and a step higher than the one below. The top one is the landing.
  steps: {
    scale: 1.16, // size of the whole stack (radii and step height); the front edge stays put
    rise: 0.43,
    startY: -0.3,
    center: [-0.5, -19], // x, z (back from the front edge of the bottom platform)
    tiers: 6, // how many platforms
    radius: 19, // radius of the bottom platform
    shrink: 1.1, // each platform is this much smaller in radius than the one below
  },
  /** Arcades from Arch.svg, extruded, one each side behind the landing. */
  arches: {
    scale: 0.99, // size multiplier on top of height (the inner leg stays where it is)
    rotation: -19, // degrees; turns each arcade around its inner leg. + swings the outer ends toward you (a V that opens to the camera), − away
    height: 21.5, // world height of the whole shape (legs included)
    depth: 2.3, // extrusion thickness
    inner: 14.7, // distance from the river's centre line to the end that faces the river
    z: -30.5, // front face, measured from the front of the first step
    sink: 1.1, // how far the legs reach below the water
    lowerRight: 3.5, // the right arcade only: how much lower it stands (its ball rides along)
    texture: { amount: 2, bump: 1.5 }, // weathered plaster: 0 = plain, 1 = as designed; bump: how raised it looks
    flip: true, // true = the open half arch faces the river, the solid end leg is on the outside
  },
  /** Damage to the platforms and arcades, in their shape (world/stone.js); 0 = none. */
  stone: {
    chips: 1.3, // how many pieces are broken off the edges
    size: 0.5, // how large those and the dents are
    dents: 1, // how many shallow hollows are in the faces
    wear: 1, // rounded edges and slightly wavering outlines
  },
  /** The silver ball at the river end of the right arcade (world/finale.js). */
  orb: {
    top: true, // true = resting on top of the arcade's end; false = floating over the water in front of it
    radius: 1.6,
    along: 1.65, // along the arcade from its river end (+ = outwards, − = towards the river)
    out: 0, // in front of the arcade's face (+ = towards the camera); only when floating
    lift: 0, // extra height (on top: above the arcade; floating: above the water)
    bob: 0.08, // how much it rises and falls
    roughness: 0.06, // 0 = perfect mirror
    oil: 1, // the oily rainbow sheen (0 = plain silver)
    reflect: 30, // refresh its reflections every N frames while the finale shows (higher = cheaper)
  },
  /** The origami cat standing on the steps (world/cat.js). */
  cat: {
    tier: 5, // which platform it stands on (0 = the bottom one, 5 = the top)
    angle: 35, // degrees round the stack from the front; + = to the right
    size: 2.2, // its height
    facing: -20, // degrees: 0 = looking straight at the camera, − = turned towards the middle, + = towards the right
    tail: 1.5, // how much the tail sways (0 = still)
    head: 1.5, // how much the head looks around (0 = still)
    body: 1, // how much it shifts its weight and stretches (0 = still)
  },
  /** The way out: a glass door floating just over the middle of the top platform,
   *  turning for ever; it rises out of the water with the stairs. At the end it
   *  stops, faces the viewer, tints dark and grows to the full screen, and the
   *  page behind shows through (portal-world.ts draws it). */
  exit: {
    height: 9, // in world units (a platform is about 0.5 high)
    width: 0.47, // of its height
    thick: 0.055, // of its height
    float: 0.55, // how far over the step it hovers
    bob: 0.12, // how much it rises and sinks there
    rise: [58, 14], // it comes up between these distances from the end of the path
    turn: 14, // seconds for a full turn
    lens: 0.1, // how much its faces bend the world (0 = flat, like a window)
    color: '#4080b3', // the glass's own tint...
    tint: 1, // ...and how strong it is (0 = clear)
    white: 0.16, // a breath of white in it (0 = none, 1 = solid white)
    reflect: 0.13, // how much its faces mirror the world, seen straight on
    rainbow: 1, // how far the colours split in it (0 = not at all)
    edges: 1, // the light along its edges
    night: '#1f305c', // the colour it darkens through on the way out
    ripple: 0.09, // the waves the mouse leaves on its surface (0 = none)
    rippleSize: 1, // how wide those waves are
    rippleSpeed: 0.42, // how fast they run (half door heights a second)
    air: 0.42, // how strongly the scene is bent round it (0 = not at all)
    airReach: 0.95, // how far out that goes, of half its height
    airWaves: 1, // the slow waves running outwards through it (0 = still)
    shadow: 0.8, // the soft shadow at its foot (0 = none)
    full: 0.6, // half its height once it fills the screen (0.5 = just touching top and bottom)
    film: 1, // the film look as it grows: a soft vignette and colour fringing at the edges (0 = off)
  },
  openSeaAfter: 30, // the hills start to fall away this far behind the platforms' centre (negative = in front) → open horizon
  wave: {
    amplitude: 0.5, // slope of the swells the rising stairs push forward
    speed: 6, // world units per second
    wavelength: 3.2,
    every: 0.14, // send a new swell each time the rise progresses this much (0..1)
  },
};

/**
 * Resolution. Rendering above 1.5x pixel density costs a lot for little visible gain
 * with the soft look. If frames run slow, the pixel ratio steps down automatically.
 */
export const render = {
  maxPixelRatio: 1.5,
  minPixelRatio: 0.75,
  adaptive: true,
  reflectionGrass: 0.2, // share of grass blades drawn in the (blurred) water reflection
};

/** Blossom petals drifting through the air from top-left to bottom-right. */
export const petals = {
  count: 380,
  size: [0.07, 0.14],
  area: [44, 9, 56], // box around the camera (x, y, z) the petals wrap around in
  drift: new THREE.Vector3(1.15, -0.42, 0.3), // world units per second
  sway: 0.5, // side-to-side flutter
  spin: 2.2, // tumbling speed
  colorA: new THREE.Color('#ffffff'),
  colorB: new THREE.Color('#f7cddd'),
  opacity: 0.9,
};

/** Developer tools */
export const debug = {
  panel: true, // live settings panel + FPS meter (press H to hide). Set false for production.
};

export const post = {
  msaa: 4, // anti-aliasing samples (0 = off; 4 keeps the grass smooth)
  aberration: 0.064, // colour fringing, grows towards the edges
  edgeBlur: 0.006, // blur radius at the screen corners (in screen UV)
  edgeStart: 0.28, // how far from the centre the blur/fringing begins (0 = centre, 0.7 = corner)
  aberrationCentre: 0.03, // the fringing everywhere, even in the centre (share of aberration)
  grain: 0,
  vignette: 0,
  // the grade, in display space: saturation 1 = as rendered; depth > 1
  // deepens the mid and light tones (a gamma), keeping white white
  saturation: 1.3,
  depth: 1.18,
};
