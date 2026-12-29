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
  grassBase: new THREE.Color('#c496bb'), // down between the blades
  grassTip: new THREE.Color('#faeaf3'),
  terrainLow: new THREE.Color('#b98fb0'), // the ground under the grass: close to it, so gaps between blades don't sparkle
  terrainHigh: new THREE.Color('#d3afc7'),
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

/** The cursor brushes through the grass: blades part and lean along its path, then spring back. */
export const grassPush = {
  resolution: 256,
  size: 100, // covers both banks
  ahead: 40,
  radius: 2.1, // how wide a path it brushes
  force: 2.6, // how hard it pushes
  stiffness: 26, // how quickly blades spring back
  drag: 3.4, // how soon they stop swaying (higher = calmer)
  simRate: 60,
  lag: 9, // how closely it follows the cursor
  jump: 30, // a cursor leaping further than this (world units) starts afresh
  strength: 1, // how far blades bend
};

export const terrain = {
  hillHeight: 0.7, // 1 = original height; lower = gentler hills
  channel: 7, // half-width of the water channel (smaller = hills closer together)
  wobble: 5, // how much its shores wander in and out
  /** the river's course: it winds left and right between two points (z), straight before and after */
  river: {
    sway: 9, // how far it swings to each side (0 = straight)
    bend: 100, // how long one left-and-right is
    from: -42, // where it starts to wind, just past the mission statement
    to: -178, // ...and runs straight again, towards the stairs
  },
  /** it opens out for the stairs: this much wider each side, between these two points (z) */
  basin: { width: 0, from: -165, to: -205 },
  width: 280,
  zStart: 60,
  zEnd: -520,
  segmentsPerUnit: 1,
};

export const grass = {
  /** blades come in two patches that travel with the camera: a dense one of
   *  fine blades close by, and a long one of broader blades out to the fog */
  near: { count: 230000, length: 46, behind: 5, spread: 24, segments: 3, broad: 1 },
  far: { count: 330000, length: 150, behind: 4, spread: 62, segments: 2, broad: 2.6 },
  touch: 0.55, // share of the blades drawn on phones and tablets
  height: [0.42, 0.95],
  width: [0.026, 0.05], // width scales with height, so short blades are never stubby
  tufts: 0.8, // how much blades gather in tufts, taller and shorter, leaning together (0 = an even lawn)
  nearSoftness: 0.35, // evens out blade colours close to the camera so the grass doesn't look stripy
  softness: 0.35, // 0 = crisp individual blades, 1 = blends into a soft velvet surface with distance
  windStrength: 1.1,
  windWaves: 0.7, // how much the rolling wind waves lighten the grass
};

/** Pale boulders along the river, in small groups (world/rocks.js). */
export const rocks = {
  color: '#ece6ea', // their lit faces...
  shade: '#c6c5e0', // ...and the ones turned away
  warm: '#f3cfe0', // the meadow's pink on their lower parts
  grain: 1, // how strong the fine grain is (0 = smooth)
  /** where: z along the river (it starts at 20 and ends at the stairs, -231);
   *  side: -1 left, 1 right; out: from the water's edge (− = into the river);
   *  size: radius of the largest; count: how many; seed: another arrangement;
   *  top: for big ones under water, how far the top looks out */
  places: [
    { z: -66, side: 1, out: 0.4, size: 2.1, count: 8, seed: 1 },
    { z: -101, side: -1, out: 0.6, size: 2.6, count: 9, seed: 2 },
    { z: -140, side: 1, out: 0.2, size: 1.9, count: 7, seed: 3 },
    { z: -176, side: -1, out: 0.5, size: 2.3, count: 8, seed: 4 },
    { z: -200, side: 1, out: -2.4, size: 2.6, count: 2, seed: 9, top: 1 },
    { z: -230.5, side: 1, out: 0.9, size: 1.5, count: 8, seed: 5 },
    { z: -229.5, side: -1, out: 0.7, size: 1.1, count: 6, seed: 6 },
  ],
};

export const path = {
  startZ: 20,
  length: 230, // how far scrolling can travel (camera stops in front of the stairs)
  height: 1.45, // camera height above the water
  endLift: 2.8, // camera rises this much over the last stretch to look down onto the stairs
  endLook: 2.6, // ...and looks up this much more there, so the stairs sit low and the way out is in the middle
  lookAhead: 30,
  fov: 45, // the lens, degrees from top to bottom
  /** how the camera takes the river's bends */
  bends: {
    cut: 20, // it evens out the course this far ahead and behind, so it cuts the corners a little (0 = exactly down the middle)
    turn: 0.6, // how far it turns into a bend (0 = always looks straight ahead, 1 = all the way)
    ease: 2.5, // how quickly it turns (lower = softer)
  },
  scrollSpeed: 0.035, // world units per wheel delta pixel
};

/** The stairs waiting at the end of the path. */
export const finale = {
  z: -231.4, // front edge of the bottom step
  riseFromWater: true, // emerges from the water as you approach
  riseDistance: 75, // the stairs rise over the last N units of travel, where they are close enough to see
  stagger: 0.9, // 0 = all steps rise together, 1 = top steps lead the most (each step still rises gradually)
  // Round platforms stacked on one centre like a tiered cake: each one smaller
  // and a step higher than the one below. The top one is the landing.
  steps: {
    scale: 1.16, // size of the whole stack (radii and step height); the front edge stays put
    rise: 0.43,
    startY: -0.3,
    center: [-0.5, -13.5], // x, z (back from the front edge of the bottom platform)
    tiers: 6, // how many platforms
    radius: 13.5, // radius of the bottom platform
    shrink: 0.9, // each platform is this much smaller in radius than the one below
  },
  /** Arcades from Arch.svg, extruded, one each side behind the landing. */
  arches: {
    scale: 0.99, // size multiplier on top of height (the inner leg stays where it is)
    rotation: -19, // degrees; turns each arcade around its inner leg. + swings the outer ends toward you (a V that opens to the camera), − away
    height: 21.5, // world height of the whole shape (legs included)
    depth: 2.3, // extrusion thickness
    inner: 10.5, // distance from the river's centre line to the end that faces the river
    z: -24.1, // front face, measured from the front of the first step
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
    roughness: 0.32, // 0 = perfect mirror
    oil: 0.66, // the oily rainbow sheen (0 = plain silver)
    reflect: 30, // refresh its reflections every N frames while the finale shows (higher = cheaper)
    detail: 256, // their size, pixels a side
  },
  /** The way out: a glass door floating just over the middle of the top platform,
   *  turning for ever; it rises out of the water with the stairs. Scrolling
   *  on, the whole scene shifts up with it, and the dark page rises from below
   *  (portal-world.ts draws both). */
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
    ripple: 0.08, // the big wave where the mouse comes onto it (0 = none)
    rippleSize: 1.8, // how wide that wave is
    rippleSpeed: 0.85, // how fast they run (half door heights a second)
    air: 0.54, // how strongly the scene is bent round it (0 = not at all)
    airReach: 0.95, // how far out that goes, of half its height
    airWaves: 1, // the slow waves running outwards through it (0 = still)
    shadow: 0.8, // the soft shadow at its foot (0 = none)
    // the scene shifting up and away:
    bow: 0.1, // how far its lower edge bows up in the middle (of the screen height)
    melt: 0.14, // how far the picture is drawn out along that edge
    split: 0.9, // how far the colours part there
    glow: 0.85, // the light along it, falling into the dark
    film: 1.2, // the film look meanwhile: a soft vignette and colour fringing at the edges (0 = off)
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
  /**
   * How much is drawn, from the full look to a light one; portal-quality.ts
   * picks the level that runs smoothly on the machine (?perf shows which).
   *  sharp            pixels to a CSS pixel at most
   *  pixels           ...and this many million in all (big screens)
   *  grass            share of the blades, close by and far; fewer are drawn wider
   *  msaa             edge smoothing samples
   *  reflection       the water's mirror picture, size against the screen
   *  reflectionGrass  share of the blades in it (it is blurred and rippled)
   *  reflectionEvery  draw it every how many pictures
   *  taps             samples of the lens blur at the screen's edges
   *  rays             rays a pixel through the glass door (4 or 1)
   *  fog              detail of the fog bank (sizes of billow in it, 4 to 1)
   */
  // (Medium's grass is as thin as it may get)
  levels: [
    { name: 'Full', sharp: 1.5, pixels: Infinity, grass: [1, 1], msaa: 4, reflection: 0.8, reflectionGrass: 0.2, reflectionEvery: 1, taps: 8, rays: 4, fog: 4 },
    { name: 'High', sharp: 1.25, pixels: 3, grass: [0.8, 0.65], msaa: 4, reflection: 0.65, reflectionGrass: 0.14, reflectionEvery: 2, taps: 6, rays: 4, fog: 3 },
    { name: 'Medium', sharp: 1, pixels: 1.7, grass: [0.6, 0.4], msaa: 2, reflection: 0.5, reflectionGrass: 0.09, reflectionEvery: 2, taps: 6, rays: 1, fog: 2 },
    { name: 'Light', sharp: 0.75, pixels: 0.9, grass: [0.6, 0.4], msaa: 2, reflection: 0.4, reflectionGrass: 0.05, reflectionEvery: 2, taps: 5, rays: 1, fog: 1 },
  ],
};

/**
 * Phones: the same scene with levels of their own. Their screens are small but
 * very fine, so the sharpness never goes below 1.5 (less looks pixelated, and
 * it is the blades and the land that cost there, not the pixels): a slower
 * phone gets less grass and simpler reflections instead.
 */
export const phoneLevels = [
  { name: 'Phone', sharp: 1.75, pixels: 1.6, grass: [1, 1], msaa: 4, reflection: 0.6, reflectionGrass: 0.14, reflectionEvery: 2, taps: 6, rays: 4, fog: 3 },
  { name: 'Phone light', sharp: 1.6, pixels: 1.4, grass: [0.75, 0.65], msaa: 2, reflection: 0.5, reflectionGrass: 0.09, reflectionEvery: 2, taps: 5, rays: 1, fog: 2 },
  { name: 'Phone lightest', sharp: 1.5, pixels: 1.2, grass: [0.55, 0.42], msaa: 2, reflection: 0.4, reflectionGrass: 0.05, reflectionEvery: 3, taps: 5, rays: 1, fog: 1 },
];

/**
 * Upright screens (phones, tablets held upright): the same world, tighter, so
 * river, banks, stairs and arcades fit the narrow picture. Only what differs
 * from the settings above; usePortrait() lays it over them before the scene is
 * built.
 */
const portrait = {
  terrain: {
    channel: 2.8,
    wobble: 1.8,
    river: { sway: 5 },
    basin: { width: 3.8, from: -170, to: -218 },
    // nothing further out is ever in the picture, or out of the water
    width: 170,
    zStart: 40,
    zEnd: -350,
  },
  grass: {
    // as dense as on wide screens, over the narrower strip that shows
    near: { count: 135000, spread: 14, behind: 1 },
    far: { count: 190000, spread: 36, behind: 1 },
  },
  rocks: {
    places: [
      { z: -66, side: 1, out: 0.3, size: 1.2, count: 8, seed: 1 },
      { z: -101, side: -1, out: 0.4, size: 1.5, count: 9, seed: 2 },
      { z: -140, side: 1, out: 0.2, size: 1.1, count: 7, seed: 3 },
      { z: -176, side: -1, out: 0.3, size: 1.3, count: 8, seed: 4 },
      { z: -226, side: 1, out: 0.3, size: 0.9, count: 8, seed: 5 },
      { z: -223, side: -1, out: 0.3, size: 0.7, count: 6, seed: 6 },
    ],
  },
  petals: { count: 200, area: [24, 12, 50] },
  path: { height: 2.5, fov: 52, endLift: 2.6, endLook: 1.8 },
  finale: {
    z: -234.5,
    steps: { scale: 0.44, rise: 0.9, center: [0, -13.5] },
    arches: { height: 17, inner: 5, depth: 1.8, z: -20, lowerRight: 2 },
    orb: { radius: 1.15, along: 1.25, reflect: 90, detail: 128 },
    exit: { air: 0.4, airReach: 0.55 }, // so it bends the air, not the arcades next to it
  },
};

const lay = (over, onto) => {
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) lay(v, onto[k]);
    else onto[k] = v;
  }
};
/** call once, before anything is built from the settings */
export function usePortrait() {
  lay(portrait, { terrain, grass, rocks, petals, path, finale });
}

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
