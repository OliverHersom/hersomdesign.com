/**
 * The portal section (Portal.astro).
 *
 * One WebGL canvas fills the sticky stage. Each frame:
 *  1. the light 3D scene renders into a texture: a hand reaches for the glass
 *     hersom mark (fingers stretching, then curling round it) and holds it
 *     floating over its palm; pastel colour flows over the hand, caustic
 *     light over the glass;
 *  2. a full-screen shader shows that texture through a round portal in the
 *     centre. Its rim is a soft lens edge, blurred and split into colour like
 *     the CTA's, rippling more while the page scrolls fast. Outside the
 *     portal the canvas is clear, so the dark page shows.
 *
 * Scroll drives everything (progress 0 → 1 over the section):
 *   0 – OPEN_END      the portal opens and the camera flies in
 *   OPEN_END – CLOSE  white: the hand rises to the mark, the copy scrolls
 *   CLOSE – 1         the portal closes, the page is dark again
 *
 * The hand (public/models/hand.fbx) is a static mesh without normals; they
 * are computed on load. Everything loads when the section is ~2 screens away.
 */
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import logoSvg from '@/assets/icons/logo.svg?raw';
import { gsap, ScrollTrigger, getLenis, prefersReducedMotion } from './motion';

const HAND_URL = '/models/hand.fbx';

/** where in the section's scroll the portal is fully open, and starts closing */
const OPEN_END = 0.16;
const CLOSE_START = 0.86;

/** the light world inside the portal */
const LOOK = {
  bg: '#f3f3f1',
  mark: '#ececf0',
  exposure: 1.05,
};

/** the portal's rim */
const RIM = {
  soft: 0.03, // how soft the rim is, of the screen height
  spread: 0.08, // blur along the radius at the rim
  wobble: 0.009, // how far the rim's outline waves
  ripple: 0.006, // rings travelling out from the rim
  split: 0.035, // colours apart at rest (a zoom amount)
  splitFast: 0.05, // added while scrolling fast
  glow: 0.22, // a pale light just outside the rim
};

/** the glass mark */
const GLASS = {
  thickness: 0.8, // how far light travels inside: more bends more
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
 *  fingers start bending at, axis the depth of the bend's centre line, length
 *  how long the fingers are, thumbX where the thumb begins (it stays still).
 *  open / cradle: the curl on the way up (below 0 stretches the fingers out)
 *  and once the mark rests over the palm (radians at the tip); breathe: a
 *  slow idle flex. */
const FINGERS = {
  knuckle: 0.092,
  axis: 0.005,
  length: 0.08,
  thumbX: 0.028,
  open: -0.6,
  cradle: 1.05,
  breathe: 0.2,
  scrollFlex: 0.35, // how far they flex open and closed with scroll on the way up
  scrollWaves: 3, // how many flexes over the rise
};

/** the mark it reaches for */
const MARK = { pos: new THREE.Vector3(1.3, 0.55, 0), size: 1.3, turn: -0.6 };
const MARK_PHONE = { pos: new THREE.Vector3(0.1, 0.35, 0), size: 1 };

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
      uFinger: { value: new THREE.Vector4(FINGERS.knuckle, FINGERS.axis, FINGERS.length, FINGERS.thumbX) },
    },
    vertexShader: /* glsl */ `
      uniform float uCurl;
      uniform vec4 uFinger; // knuckle height, bend axis depth, finger length, thumb x
      varying vec3 vPos;
      varying vec3 vNormal;
      void main() {
        // The model has no bones, so the fingers bend as one: everything
        // above the knuckle line is wrapped onto an arc curling towards the
        // palm (-z). The pinky side curls a little more, the thumb not at all.
        vec3 p = position;
        vec3 n = normal;
        float h = p.y - uFinger.x;
        float thumb = smoothstep(uFinger.w - 0.006, uFinger.w + 0.006, p.x);
        float side = mix(1.25, 0.8, smoothstep(-0.045, 0.02, p.x));
        float k = uCurl * side * (1.0 - thumb) / uFinger.z; // curvature
        if (h > 0.0 && abs(k) > 1e-4) {
          // ease into the bend over the first few mm, so the knuckles don't crease
          float hb = h - 0.012 + 0.012 * exp(-h / 0.012);
          float R = 1.0 / k;
          float r = R + (p.z - uFinger.y);
          float a = hb * k;
          float s = sin(a), c = cos(a);
          p.y = uFinger.x + (h - hb) + r * s;
          p.z = uFinger.y - R + r * c;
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
      varying vec3 vPos;
      varying vec3 vNormal;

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

/** lay caustic light over a standard material: bright threads added as
 *  emissive light, the cells between them a little darker */
function addCaustics(mat: THREE.MeshPhysicalMaterial, shared: { uCTime: { value: number } }, look: CausticLook) {
  const uC = { value: new THREE.Vector4(look.scale, look.light, look.shade, look.sharp) };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCTime = shared.uCTime;
    sh.uniforms.uC = uC;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vCPos;
        uniform float uCTime;
        uniform vec4 uC; // scale, light, shade, sharpness
        // the classic iterated-sine water caustic (as spiral.js)
        float causticN(vec2 uv, float time) {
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
          return pow(abs(c), uC.w);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          vec3 cp = vCPos * uC.x;
          float cs = clamp(causticN(vec2(cp.x + cp.z * 0.5, cp.y - cp.z * 0.35), uCTime), 0.0, 1.6);
          // cool light drifting into warm, like the CTA's
          float w = 0.5 + 0.5 * sin(cp.x * 0.45 + cp.y * 0.3 - uCTime * 0.25);
          vec3 tint = mix(vec3(0.62, 0.8, 1.0), vec3(1.0, 0.82, 0.66), smoothstep(0.35, 0.95, w));
          diffuseColor.rgb *= 1.0 - uC.z;
          totalEmissiveRadiance += tint * cs * uC.y;
        }`,
      );
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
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
  uniform float uSplit;  // chromatic split
  uniform float uWobble;
  uniform float uRipple;
  uniform float uGlow;
  uniform float uSoft;   // how soft the rim is, of the screen height
  uniform float uSpread; // blur length along the radius at the rim
  varying vec2 vUv;

  const int TAPS = 14;

  void main() {
    vec2 p = (vUv - 0.5) * uAsp;
    float d = length(p);
    vec2 dir = p / max(d, 1e-4);
    float a = atan(p.y, p.x);
    float on = smoothstep(0.0, 0.06, uR);

    float wob = (sin(a * 5.0 + uTime * 1.3) * 0.6 + sin(a * 9.0 - uTime * 2.1) * 0.4) * uWobble * uWave * on;
    float edge = uR + wob;
    float e = d - edge;
    float band = exp(-abs(e) / max(uSoft * 2.5, 1e-3)) * on;
    float ripple = sin(e * 60.0 - uTime * 5.0) * band * uRipple * uWave;

    // Near the rim, like the lens at the CTA: the scene is smeared along the
    // radius and pulled apart into red / green / blue (each channel zoomed a
    // little differently), and the rim itself is soft: blue reaches furthest
    // out, then red, green stays in, so it fades blue → violet → white.
    vec3 sc;
    vec3 m;
    if (band < 0.002) {
      sc = texture2D(tScene, vUv).rgb;
      m = vec3(1.0 - step(edge, d));
    } else {
      float spread = uSpread * band;
      float split = uSplit * band;
      vec3 acc = vec3(0.0);
      vec3 macc = vec3(0.0);
      for (int i = 0; i < TAPS; i++) {
        float t = float(i) / float(TAPS - 1) - 0.5;
        vec2 q = p + dir * (t * spread + ripple);
        float dq = length(q);
        acc.r += texture2D(tScene, q * (1.0 - split) / uAsp + 0.5).r;
        acc.g += texture2D(tScene, q / uAsp + 0.5).g;
        acc.b += texture2D(tScene, q * (1.0 + split) / uAsp + 0.5).b;
        macc.r += 1.0 - smoothstep(edge - uSoft, edge + uSoft, dq * (1.0 - split * 0.7));
        macc.g += 1.0 - smoothstep(edge - uSoft, edge + uSoft, dq * (1.0 + split * 0.6));
        macc.b += 1.0 - smoothstep(edge - uSoft, edge + uSoft, dq * (1.0 - split * 1.6));
      }
      sc = acc / float(TAPS);
      m = macc / float(TAPS);
    }

    gl_FragColor = vec4(sc, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>

    float alpha = max(max(m.r, m.g), m.b);
    // a pale light just outside the rim, gone once the portal fills the screen
    float glow = exp(-max(e, 0.0) * 18.0) * smoothstep(-uSoft, uSoft, e) * uGlow * on * (1.0 - smoothstep(0.85, 1.0, uR / uMax));
    vec3 col = gl_FragColor.rgb * m + vec3(0.8, 0.84, 1.0) * glow * (1.0 - alpha);
    gl_FragColor = vec4(col, alpha + glow * (1.0 - alpha));
  }
`;

export function initPortal(section: HTMLElement) {
  const stage = section.querySelector<HTMLElement>('[data-portal-stage]');
  const canvas = section.querySelector<HTMLCanvasElement>('[data-portal-canvas]');
  const copy = section.querySelector<HTMLElement>('[data-portal-copy]');
  if (!stage || !canvas || !copy) return;

  const reduced = prefersReducedMotion();
  const state = { p: 0 };

  // the copy climbs the screen over the white part, whatever happens to WebGL
  const placeCopy = () => {
    const travel = copy.offsetHeight - stage.clientHeight;
    const t = clamp01((state.p - OPEN_END) / (CLOSE_START - OPEN_END));
    copy.style.transform = `translate3d(0, ${(-travel * t).toFixed(1)}px, 0)`;
  };

  let world: ReturnType<typeof buildWorld> | null = null;

  ScrollTrigger.create({
    trigger: section,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (st) => {
      state.p = st.progress;
      placeCopy();
    },
    onRefresh: (st) => {
      state.p = st.progress;
      placeCopy();
    },
  });

  // build the world when the section is about two screens away
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      try {
        world = buildWorld(stage, canvas, state, reduced);
      } catch (err) {
        console.warn('[portal] no WebGL', err);
        section.classList.add('is-flat');
        return;
      }
      // draw only while the section is on screen
      ScrollTrigger.create({
        trigger: section,
        start: 'top bottom',
        end: 'bottom top',
        onToggle: (st) => world?.run(st.isActive),
      });
      world.run(ScrollTrigger.isInViewport(section));
    },
    { rootMargin: '200% 0px' },
  );
  io.observe(section);
}

function buildWorld(stage: HTMLElement, canvas: HTMLCanvasElement, state: { p: number }, reduced: boolean) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true });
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

  // the hersom mark: thick, rounded glass that bends what is behind it
  // (the hand, the light) and splits it into colour at its edges
  const mark = new THREE.Group();
  {
    const data = new SVGLoader().parse(logoSvg);
    const shapes = data.paths.flatMap((p) => SVGLoader.createShapes(p));
    const geo = new THREE.ExtrudeGeometry(shapes, {
      depth: 9,
      bevelEnabled: true,
      bevelThickness: 2.6,
      bevelSize: 1.9,
      bevelSegments: 10,
      curveSegments: 40,
    });
    geo.center();
    geo.rotateX(Math.PI); // SVG y runs down
    geo.computeBoundingBox();
    const w = geo.boundingBox!.max.x - geo.boundingBox!.min.x;
    geo.scale(1 / w, 1 / w, 1 / w); // 1 unit wide; the layout sets its size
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
    addCaustics(mat, caustic, CAUSTIC.mark);
    mark.add(new THREE.Mesh(geo, mat));
    scene.add(mark);
  }

  // the hand, loaded in the background
  const hand = new THREE.Group();
  scene.add(hand);
  new FBXLoader().load(
    HAND_URL,
    (obj) => {
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // the file has no normals: weld the vertices and smooth them
        m.geometry = mergeVertices(m.geometry, 1e-5);
        m.geometry.computeVertexNormals();
        m.material = pastelHand(caustic.uCTime, fingerCurl);
      });
      obj.scale.setScalar(HAND.scale);
      hand.add(obj);
    },
    undefined,
    (err) => console.warn('[portal] hand failed to load', err),
  );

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
  const resize = () => {
    w = stage.clientWidth;
    h = stage.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    target.setSize(Math.round(w * dpr), Math.round(h * dpr));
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

  const frame = () => {
    const p = state.p;
    const t = reduced ? 0 : (performance.now() - start) / 1000;

    const opening = easeInOut(clamp01(p / OPEN_END));
    const closing = 1 - easeInOut(clamp01((p - CLOSE_START) / (1 - CLOSE_START)));
    const open = Math.min(opening, closing);

    const speed = Math.abs(getLenis()?.velocity ?? 0);
    fast += (Math.min(1, speed / 40) - fast) * 0.08;

    uniforms.uR.value = open * uniforms.uMax.value * 1.02;
    uniforms.uTime.value = t;
    if (!reduced) uniforms.uWave.value = 1 + fast * 2.2;
    uniforms.uSplit.value = RIM.split + (reduced ? 0 : fast * RIM.splitFast);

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
    const u = smooth(OPEN_END * 0.5, CLOSE_START - 0.04, p);
    const m = 1 - Math.pow(1 - u, 1.5);
    aRest.copy(HAND.rest.below).multiplyScalar(size).add(markPos);
    aStart.lerpVectors(HAND_PHONE.from, HAND.from, wide).add(aRest);
    bow.lerpVectors(HAND_PHONE.arc, HAND.arc, wide).multiplyScalar(Math.sin(Math.PI * m));
    anchor.lerpVectors(aStart, aRest, m).add(bow);
    anchor.y += Math.sin(t * 0.9) * 0.03 + bob * m * 0.6; // the palm carries the mark's float
    // turn from fingers-first to palm-up, spinning about the vertical on the way
    qSpin.setFromAxisAngle(UP, HAND.spin * (1 - m));
    hand.quaternion.slerpQuaternions(qRise, qRest, smooth(0.15, 1, m)).premultiply(qSpin);
    // place the hand so its palm's centre is at the anchor
    palm.copy(HAND.palm).multiplyScalar(HAND.scale).applyQuaternion(hand.quaternion);
    hand.position.copy(anchor).sub(palm);

    const held = smooth(0.6, 1, m); // the hand has arrived under the mark
    mark.rotation.set(Math.sin(t * 0.6) * 0.08, MARK.turn + Math.sin(t * 0.4) * 0.25 + held * 0.4, Math.sin(t * 0.5) * 0.04);
    caustic.uCTime.value = t * CAUSTIC.speed;
    // the fingers: stretched open on the way up and flexing as you scroll,
    // then curling round under the mark, breathing there
    const flex = Math.sin(u * FINGERS.scrollWaves * Math.PI * 2) * FINGERS.scrollFlex * (1 - held);
    const breathe = Math.sin(t * 0.8) * FINGERS.breathe * (0.4 + 0.6 * held);
    fingerCurl.value = FINGERS.open + (FINGERS.cradle - FINGERS.open) * held + flex + breathe;

    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(post, postCam);
  };

  let running = false;

  return {
    run(on: boolean) {
      if (on === running) return;
      running = on;
      if (on) gsap.ticker.add(frame);
      else gsap.ticker.remove(frame);
    },
  };
}
