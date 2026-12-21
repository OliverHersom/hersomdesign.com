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
import { OPEN_END, CLOSE_START, MISSION, clamp01, type PortalState } from './portal';
import { createWaterScene } from './water/scene.js';
import { render as RENDER, palette, path, finale as FINALE } from './water/config.js';
import { createStatement } from './portal-statement';

/** How sharp it renders: the pixel ratio is capped at maxDpr, and if frames
 *  take longer than slowMs on average it drops in steps of `step` down to
 *  minDpr. */
const QUALITY = {
  maxDpr: RENDER.maxPixelRatio,
  minDpr: RENDER.minPixelRatio,
  slowMs: 22,
  step: 0.25,
};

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
  uniform sampler2D tExit; // the way out: white where its disc shows
  uniform float uExitOn;   // 0 before it starts
  uniform float uExitSoft; // how soft its rim is, of the screen height
  uniform float uSoft;   // sets how wide the blurred zone around the rim is
  uniform float uSpread; // blur length along the radius at the rim
  uniform float uFog;    // the fog bank: 0 thick … 1 broken through
  uniform float uFogFly; // how far through it the camera has flown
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
    for (int i = 0; i < 4; i++) {
      v += a * noise(q);
      q = q * 2.03 + 7.1;
      a *= 0.5;
    }
    return v;
  }

  // the fog bank in front of the camera: three layers of billows that swell
  // towards the viewer as it flies, parting from the middle as it clears
  float fogAt(vec2 p, float d) {
    if (uFog >= 1.0) return 0.0;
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
    if (band < 0.002) {
      sc = texture2D(tScene, vUv).rgb;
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
    vec3 col = sc * m * alpha + vec3(0.8, 0.84, 1.0) * glow * (1.0 - alpha);
    float outA = alpha + glow * (1.0 - alpha);

    // the way out: a hole where its disc shows, with the same rim as the
    // portal (white → lavender-pink → purple → blue) fading into the page
    if (uExitOn > 0.0) {
      float hole = 0.0;
      for (int i = 0; i < 24; i++) {
        float ang = float(i) * 2.39996 + hash(vUv * 731.0) * 6.2832;
        float rad = uExitSoft * sqrt((float(i) + 0.5) / 24.0);
        vec2 o = vec2(cos(ang), sin(ang)) * rad / uAsp;
        hole += texture2D(tExit, vUv + o).r;
      }
      hole /= 24.0;
      float te = hole;
      float aE = 1.0 - smoothstep(0.35, 1.0, te);
      aE *= aE * (3.0 - 2.0 * aE);
      vec3 mE = mix(vec3(1.0), uRimA, smoothstep(0.0, 0.3, te) * uRainbow);
      mE = mix(mE, uRimB, smoothstep(0.25, 0.6, te) * uRainbow);
      mE = mix(mE, uRimC, smoothstep(0.55, 0.95, te) * uRainbow);
      col *= mE * aE;
      outA *= aE;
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
  let dpr = Math.min(window.devicePixelRatio || 1, QUALITY.maxDpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);

  const water = await createWaterScene(renderer, { width: w, height: h, pixelRatio: dpr });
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
    above.copy(centre).y += statement.fontSize;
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
    tExit: { value: null as THREE.Texture | null },
    uExitOn: { value: 0 },
    uExitSoft: { value: 0.01 },
    uMax: { value: 1 },
    uTime: { value: 0 },
    uFog: { value: 0 },
    uFogFly: { value: 0 },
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
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    water.setSize(w, h, dpr);
    uniforms.uAsp.value.set(w / h, 1);
    uniforms.uMax.value = Math.hypot(w / h, 1) / 2 + 0.06;
  };
  new ResizeObserver(resize).observe(stage);
  resize();

  // the mouse, -1..1 (y up), for the wake on the water and the push in the grass
  let pointer: { x: number; y: number } | null = null;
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

  // slow-frame watch: if frames stay slow, step the resolution down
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
    if (avg > QUALITY.slowMs && dpr > QUALITY.minDpr) {
      dpr = Math.max(QUALITY.minDpr, dpr - QUALITY.step);
      resize();
    }
  };

  // ---- each frame ----
  const start = performance.now();
  let prev = start;
  let fast = 0; // smoothed scroll speed, 0..1

  const frame = () => {
    const p = state.p;
    const now = performance.now();
    const dt = Math.min((now - prev) / 1000, 1 / 20);
    prev = now;
    const t = reduced ? 0 : (now - start) / 1000;

    const opening = easeInOut(clamp01(p / OPEN_END));
    // after the finale the portal no longer closes: a way out opens behind the
    // platforms and grows at the camera (water/config.js: finale.exit)
    const exitK = clamp01((p - CLOSE_START) / (1 - CLOSE_START));
    const open = exitK >= 0.999 ? 0 : opening;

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
      return;
    }

    // down the channel as far as the page has scrolled
    // the fog bank: thick until the statement has gone, then parting
    const clear = clamp01((p - FOG.clear[0]) / (FOG.clear[1] - FOG.clear[0]));
    const steer = STATEMENT.steer + (1 - STATEMENT.steer) * clear;
    // the wake follows the real cursor; only the camera's sway is damped
    water.update(travelAt(p) / path.length, pointer, t, reduced ? 1 : dt, steer);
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
    const mask = water.exit(exitK);
    uniforms.tExit.value = mask;
    uniforms.uExitOn.value = mask ? 1 : 0;
    uniforms.uExitSoft.value = FINALE.exit.soft + FINALE.exit.softGrow * exitK;

    renderer.setRenderTarget(null);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.render(post, postCam);
    renderer.outputColorSpace = outputSpace;

    watch(now);
  };

  let running = false;

  return {
    run(on: boolean) {
      if (on === running) return;
      running = on;
      lastAt = 0;
      prev = performance.now();
      if (on) gsap.ticker.add(frame);
      else gsap.ticker.remove(frame);
    },
  };
}
