/*
 * Card spiral — a tunnel of cards. Each card lies curved on the inside wall
 * of a tube around the view axis, starts right in front of the camera (big,
 * past the screen's edges) and travels away into the distance along a helix,
 * so the wall slowly turns as it recedes. Far down the tube the cards darken
 * and fade into the dark. Warm and cool light leaks drift through the tunnel
 * and slide over the cards as they pass. Like the burst, a post pass adds
 * blur and colour split: at the screen's edges (near the lens) and towards
 * the vanishing point.
 * Autoplays; `enter` (0 → 1, set by the page as it scrolls in) brings the
 * tunnel in: the cards swirl up out of its depths into their places.
 *
 * Usage (same as burst.js):
 *   import { createSpiral } from "./spiral.js";
 *   const s = createSpiral(containerEl, { images: [...urls] });
 *   s.pause(); s.play(); s.destroy();
 *
 * Used by the CTA section (components/Cta.astro, scripts/cta.ts).
 */
import * as THREE from "three";

// Tuned with a slider panel, 9 Dec 2026.
const DEFAULTS = {
  images: [],
  background: "#070707",
  transparent: false,   // true = no background: cards fade in alpha, the page shows through
  dim: 0.69,            // card brightness (e.g. 0.6 = a 40% black shade on the cards only)
  tunnel: 0.56,         // tube radius at the screen plane, as a share of the viewport's short side
  cardSize: 0.52,       // card width at the screen plane (same unit)
  near: 0.7,            // cards start this far in front of the screen plane, in camera distances
  far: 3.4,             // ...and are gone this far behind it
  speed: 0.25,          // travel speed, camera distances per second
  spawnEvery: 0.39,     // seconds between cards
  spin: 0.19,           // helix: radians the wall turns per camera distance travelled
  drift: 0.055,         // radians per second the whole tunnel turns
  scrollSpin: 0,        // radians per second it turns on top, from the page's scroll
                        // (set with spin(); positive: the way it drifts)
  pitch: 0.65,          // radians cards lean along the helix (varied per card)
  flutter: 1,           // 0 = rigid cards, 1 = paper wave
  blur: 2.5,            // 0 = no blur / colour split
  leaks: 1.25,          // caustic light rippling over the cards (0 = off)
  rippleRound: 3,       // caustic tiles round the tube (whole number: higher = finer)
  rippleAlong: 1.3,     // caustic tiles per camera distance along it
  rippleSpeed: 0,       // how fast the ripples move (0: still; the cards carry them past)
  rippleSharp: 15,      // line sharpness: higher = thinner, harder lines
  rippleShadow: 0.67,   // how much the cells between the lines darken the card
  rippleWarm: 0.28,     // 0 = all cool blue light, 1 = all warm
  enter: 1,             // the way in: 0 = all down in the tunnel's depths, 1 = in place
  enterDepth: 1.3,      // how deep they start, in camera distances (deeper: a smaller ring)
  enterFade: 2.6,       // seconds a new card takes to fade in while they are still coming:
                        // pushed down the tube, it would show at once instead of
                        // arriving from in front of the lens
  enterTwist: 2.6,      // radians the tunnel turns as they come: always the way it drifts
                        // (counterclockwise), whether they come in or go back down
  enterEase: 0.9,       // seconds that turn takes to play out: the tunnel speeds up and
                        // slows down smoothly as scrolling moves the cards, never at once
  maxDpr: 2,
};

/** Options that can change while the scene runs (createSpiral(...).set). */
export const LIVE_OPTIONS = [
  "dim", "tunnel", "cardSize", "speed", "spawnEvery", "spin", "drift", "pitch", "flutter", "blur",
  "leaks", "rippleRound", "rippleAlong", "rippleSpeed", "rippleSharp", "rippleShadow", "rippleWarm", "enter",
];
export const SPIRAL_DEFAULTS = DEFAULTS;

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const WSEG = 24; // segments across the card's width (it bends around the tube)
const HSEG = 6;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export function createSpiral(container, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: o.transparent, premultipliedAlpha: true });
  renderer.setClearColor(new THREE.Color(o.background), o.transparent ? 0 : 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  Object.assign(renderer.domElement.style, { display: "block", width: "100%", height: "100%" });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 20000);

  // ---- textures --------------------------------------------------------
  const loader = new THREE.TextureLoader();
  const pictures = o.images.map((src) => {
    const p = { tex: null, aspect: 4 / 3 };
    p.tex = loader.load(src, (t) => { p.aspect = t.image.width / t.image.height; });
    p.tex.colorSpace = THREE.SRGBColorSpace;
    p.tex.anisotropy = 4;
    return p;
  });

  // ---- card material ---------------------------------------------------
  const bg = new THREE.Color(o.background);
  // one set for every card (three.js shares uniform objects by reference)
  const shared = {
    uTime: { value: 0 },
    uDepth: { value: 1 },
    uDim: { value: o.dim },
    uLeaks: { value: o.leaks },
    uRipple: { value: new THREE.Vector4() },  // round, along, speed, sharpness
    uRipple2: { value: new THREE.Vector2() }, // shadow, warm
  };
  const syncUniforms = () => {
    shared.uDim.value = o.dim;
    shared.uLeaks.value = o.leaks;
    shared.uRipple.value.set(Math.max(1, Math.round(o.rippleRound)), o.rippleAlong, o.rippleSpeed, o.rippleSharp);
    shared.uRipple2.value.set(o.rippleShadow, o.rippleWarm);
  };
  syncUniforms();
  const vert = /* glsl */ `
    attribute vec2 aLook;    // x = shading, y = fade
    varying vec2 vUv;
    varying float vShade;
    varying float vFade;
    varying vec3 vPos;
    void main() {
      vUv = uv;
      vShade = aLook.x;
      vFade = aLook.y;
      vPos = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const frag = /* glsl */ `
    uniform sampler2D uMap;
    uniform vec3 uBg;
    uniform float uAspect;   // image width / height
    uniform float uCard;     // card width / height
    uniform float uClear;    // 1: fade in alpha (premultiplied), not towards uBg
    uniform float uDim;
    uniform float uTime;
    uniform float uDepth;    // camera distance, px (tunnel depth unit)
    uniform float uLeaks;
    uniform vec4 uRipple;    // tiles round, tiles along, speed, sharpness
    uniform vec2 uRipple2;   // shadow between the lines, warm share
    varying vec2 vUv;
    varying float vShade;
    varying float vFade;
    varying vec3 vPos;

    // Caustics: the bright, sharp-edged network light makes through rippling
    // water (the classic iterated-sine pattern). Its threads tighten into
    // thin hot lines and the cells between go dark.
    const float TAU = 6.28318530718;
    float caustic(vec2 uv, float time) {
      vec2 p = mod(uv * TAU, TAU) - 250.0;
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
      return pow(abs(c), uRipple.w);
    }

    // The light lives in the tunnel, not on the cards: caustic ripples laid
    // round the tube (whole tiles, so the seam meets itself) and along it. Cards
    // pick them up as they pass, so the ripples slide over their surfaces.
    // (rippleRound tiles round the tube: a few ripple cells across each card.)
    // Broad warm / cool regions drift round the tube and tint them, and
    // decide where the water light is strong. rgb: light, w: where it falls.
    vec4 leaks(vec3 q) {
      float a = atan(q.y, q.x);                 // round the tube
      float z = q.z / uDepth;                   // along it
      float t = uTime;
      float cs = caustic(vec2(a / TAU * uRipple.x, z * uRipple.y - t * 0.18 * uRipple.z), t * uRipple.z);
      cs = clamp(cs, 0.0, 1.6);
      // where the light falls: two broad regions turning opposite ways
      float w1 = 0.5 + 0.5 * sin(a + z * 1.9 - t * 0.35);
      float w2 = 0.5 + 0.5 * sin(a * 2.0 - z * 1.3 + t * 0.22 + 1.7);
      float region = clamp(pow(w1, 2.0) + pow(w2, 3.0) * 0.7, 0.0, 1.0);
      vec3 warm = vec3(1.0, 0.68, 0.42);
      vec3 cool = vec3(0.55, 0.78, 1.0);
      // rippleWarm shifts where the cool / warm hand-over sits
      float edge = 1.0 - uRipple2.y;
      vec3 tint = mix(cool, warm, smoothstep(edge - 0.3, edge + 0.3, w1));
      return vec4(tint * cs * region * 1.5, region);
    }

    void main() {
      vec2 uv = vUv;
      float r = uCard / uAspect;           // object-fit: cover
      if (r < 1.0) uv.x = 0.5 + (uv.x - 0.5) * r; else uv.y = 0.5 + (uv.y - 0.5) / r;
      vec3 col = texture2D(uMap, uv).rgb;
      vec2 p = (vUv - 0.5) * vec2(uCard, 1.0);   // rounded corners
      vec2 h = vec2(uCard, 1.0) * 0.5 - 0.03;
      if (length(max(abs(p) - h, 0.0)) - 0.03 > 0.0) discard;
      col *= vShade * uDim;
      // hard light: the cells between the threads sink a little, the threads
      // are added on top (bright lines on the card, not a wash). It dies away
      // with the card's own darkening down the tube.
      vec4 l = leaks(vPos);
      float k = uLeaks * clamp(vShade, 0.0, 1.0);
      col *= 1.0 - uRipple2.x * l.w * min(k, 1.0);
      col += l.rgb * k;
      gl_FragColor = uClear > 0.5 ? vec4(col * vFade, vFade) : vec4(mix(uBg, col, vFade), 1.0);
    }`;

  // ---- post pass: lens blur + colour split at the edges, ring glow ------
  const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
  const post = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: target.texture },
        uRes: { value: new THREE.Vector2(1, 1) },
        uRing: { value: 1 },
        uAmount: { value: o.blur },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform vec2 uRes;
        uniform float uRing;
        uniform float uAmount;
        varying vec2 vUv;
        const int TAPS = 16;
        void main() {
          vec2 p = (vUv - 0.5) * uRes;            // px from centre
          float r = length(p);
          vec2 dir = p / max(r, 1.0);
          float diag = length(uRes) * 0.5;
          // near the lens (screen edges) and where the tube vanishes
          float ke = smoothstep(diag * 0.42, diag * 1.0, r);
          float kr = 1.0 - smoothstep(uRing * 0.6, uRing * 1.6, r);
          ke = ke * ke * uAmount;
          kr = kr * kr * uAmount;
          vec4 col;
          if (ke + kr < 0.002) {
            col = texture2D(tScene, vUv);
          } else {
            float spread = 30.0 * ke + 26.0 * kr;   // blur length (px), along the radius
            float split = 0.028 * ke + 0.05 * kr;   // colour split, as a zoom amount
            vec4 acc = vec4(0.0);
            for (int i = 0; i < TAPS; i++) {
              float t = float(i) / float(TAPS - 1) - 0.5;
              vec2 q = p + dir * t * spread;
              vec4 cr = texture2D(tScene, (q * (1.0 + split)) / uRes + 0.5);
              vec4 cg = texture2D(tScene, q / uRes + 0.5);
              vec4 cb = texture2D(tScene, (q * (1.0 - split)) / uRes + 0.5);
              acc += vec4(cr.r, cg.g, cb.b, max(cr.a, max(cg.a, cb.a)));
            }
            col = acc / float(TAPS);
          }
          gl_FragColor = col;
          #include <colorspace_fragment>
        }`,
    })
  );
  post.frustumCulled = false;
  const postScene = new THREE.Scene();
  postScene.add(post);
  const postCam = new THREE.Camera();

  function render() {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
  }

  // ---- layout ----------------------------------------------------------
  let W = 1, H = 1, D = 1;    // viewport and camera distance (px)
  let R = 0, cw = 0;          // tube radius, card width (px at the screen plane)
  let zNear = 0, zFar = 0;

  function layout() {
    const rect = container.getBoundingClientRect();
    W = Math.max(1, rect.width); H = Math.max(1, rect.height);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, o.maxDpr));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    // z = 0 maps 1 css px to 1 world unit
    D = (H / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.set(0, 0, D);
    camera.near = 1; camera.far = D * (o.far + 2);
    camera.updateProjectionMatrix();
    const m = Math.min(W, H);
    R = clamp(o.tunnel * m, 180, 640);
    cw = clamp(o.cardSize * m, 130, 420);
    zNear = o.near * D;
    zFar = -o.far * D;
    shared.uDepth.value = D;
    const dpr = renderer.getPixelRatio();
    target.setSize(Math.round(W * dpr), Math.round(H * dpr));
    post.material.uniforms.uRes.value.set(W, H);
    // where the tube's far end lands on screen
    post.material.uniforms.uRing.value = R * D / (D - zFar);
  }

  // ---- cards -------------------------------------------------------------
  const cards = [];
  let serial = 0;
  let clock = 0;
  let spun = 0; // turned so far by the page's scroll (scrollSpin)

  function spawn(age) {
    const n = serial++;
    const pic = pictures[n % pictures.length];
    const geo = new THREE.PlaneGeometry(1, 1, WSEG, HSEG);
    geo.setAttribute("aLook", new THREE.BufferAttribute(new Float32Array((WSEG + 1) * (HSEG + 1) * 2), 2));
    geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.DoubleSide,
      transparent: o.transparent,
      premultipliedAlpha: true,
      depthWrite: !o.transparent,
      uniforms: {
        uMap: { value: pic.tex },
        uBg: { value: bg },
        uClear: { value: o.transparent ? 1 : 0 },
        uAspect: { value: pic.aspect },
        uCard: { value: pic.aspect },
        ...shared,
      },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    cards.push({
      n, pic, mesh, age,
      dist: o.speed * age,                         // travelled, in camera distances
      angle: n * GOLDEN * 2.3 + (hash(n) * 2 - 1) * 0.25,
      radius: 0.9 + 0.2 * hash(n + 0.5),           // layered walls, not one sheet
      lean: hash(n + 0.75) * 2 - 1,                // times o.pitch
      size: 0.8 + 0.4 * hash(n + 0.33),
      phase: hash(n + 0.25) * Math.PI * 2,
      twist: 0,                                    // turned so far by the way in and out
      pending: 0,                                  // ...and still to turn (enterEase)
      away: null,                                  // how far down it was last frame
    });
  }

  function poseCard(c, dt = 0) {
    const { mesh, pic } = c;
    let z0 = zNear - c.dist * D;                     // card centre depth
    if (z0 < zFar) return true;                      // gone down the tube
    // the way in: pushed back down the tube and turned, nearer cards furthest
    const away = 1 - clamp(o.enter, 0, 1);
    const awayC = away * (0.75 + 0.5 * hash(c.n + 0.9)); // each at its own pace
    const fresh = 1 - smooth(0, o.enterFade, c.age);
    const fadeIn = 1 - Math.min(1, away * 2.5) * fresh;  // new ones fade in while it is away
    // every bit it moves in or out turns it on, the same way as the drift
    // (eased in over enterEase, so the tunnel never jumps between paces)
    if (c.away !== null) c.pending += Math.abs(awayC - c.away) * o.enterTwist;
    c.away = awayC;
    const turn = c.pending * (1 - Math.exp(-dt / Math.max(0.01, o.enterEase)));
    c.twist += turn;
    c.pending -= turn;
    z0 -= awayC * awayC * o.enterDepth * D * (0.6 + 0.4 * smooth(zFar, zNear, z0));
    const w = cw * c.size;
    const h = w / Math.min(Math.max(pic.aspect, 0.7), 1.8);
    mesh.material.uniforms.uAspect.value = pic.aspect;
    mesh.material.uniforms.uCard.value = w / h;
    mesh.renderOrder = Math.round(z0);               // far ones first

    const rad = R * c.radius;
    const theta = c.angle + o.spin * (zNear - z0) / D + o.drift * clock + spun + c.twist;
    const lean = o.pitch * c.lean;
    const cb = Math.cos(lean), sb = Math.sin(lean);
    const pos = mesh.geometry.attributes.position;
    const look = mesh.geometry.attributes.aLook;
    const wave = o.flutter * h * 0.09;
    const t = clock * 1.6 + c.phase;

    for (let row = 0; row <= HSEG; row++) {
      const b = (0.5 - row / HSEG) * h;              // along the image's up
      for (let col = 0; col <= WSEG; col++) {
        const u = col / WSEG - 0.5;
        const a = u * w;                             // along the image's right
        // image right runs round the tube, image up points down the tube (-z)
        const s = a * cb + b * sb;
        const dz = a * sb - b * cb;
        // paper: a travelling wave along the width, a slight curl at the ends
        const lift = wave * Math.sin(u * 4.2 + t) + wave * 0.6 * (4 * u * u - 1) * Math.sin(t * 0.7 + c.phase);
        const rr = rad - lift;
        const th = theta + s / rad;
        const z = z0 + dz;
        const k = row * (WSEG + 1) + col;
        pos.setXYZ(k, rr * Math.cos(th), rr * Math.sin(th), z);
        // fade in right in front of the lens, darken and fade far down the tube
        const fade = smooth(zNear, zNear - D * 0.22, z) * (1 - smooth(zFar * 0.3, zFar * 0.85, z)) * fadeIn;
        const shade = (0.88 + 0.22 * (lift / Math.max(1, wave))) * (1 - 0.7 * smooth(D * 0.1, zFar * 0.6, z));
        look.setXY(k, clamp(shade, 0.3, 1.1), fade);
      }
    }
    pos.needsUpdate = true;
    look.needsUpdate = true;
    return false;
  }

  // ---- loop --------------------------------------------------------------
  let sinceSpawn = 0, raf = 0, last = 0;
  let wanted = true, tabShown = !document.hidden, running = tabShown;
  const sync = () => { const next = wanted && tabShown; if (next && !running) last = 0; running = next; };

  function step(dt) {
    clock += dt;
    spun += o.scrollSpin * dt;
    shared.uTime.value = clock;
    sinceSpawn += dt;
    while (sinceSpawn >= o.spawnEvery) {
      sinceSpawn -= o.spawnEvery;
      spawn(sinceSpawn);
    }
    for (let i = cards.length - 1; i >= 0; i--) {
      const c = cards[i];
      c.age += dt;
      c.dist += o.speed * dt;
      if (poseCard(c, dt)) {
        scene.remove(c.mesh);
        c.mesh.geometry.dispose();
        c.mesh.material.dispose();
        cards.splice(i, 1);
      }
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (!running) return;
    step(dt);
    render();
  }

  layout();
  // fill the whole tube before the first frame
  const fill = (o.near + o.far) / o.speed;
  for (let t = 0; t < fill; t += 1 / 30) step(1 / 30);
  if (reduceMotion) {
    render();
    loader.manager.onLoad = render;
  } else {
    raf = requestAnimationFrame(frame);
  }

  // resizing wipes the canvas: redraw before it is shown
  const ro = new ResizeObserver(() => {
    layout();
    for (const c of cards) poseCard(c);
    render();
  });
  ro.observe(container);
  const onVis = () => { tabShown = !document.hidden; sync(); };
  document.addEventListener("visibilitychange", onVis);

  return {
    pause() { wanted = false; sync(); },
    play() { wanted = true; sync(); },
    /** how fast the scroll turns it, radians per second (cheap: every frame) */
    spin(v) { o.scrollSpin = v; },
    /** current settings (read only: change them with set) */
    options: o,
    /** change one of LIVE_OPTIONS while running */
    set(key, value) {
      if (!LIVE_OPTIONS.includes(key)) return;
      o[key] = value;
      syncUniforms();
      post.material.uniforms.uAmount.value = o.blur;
      if (key === "tunnel" || key === "cardSize") layout();
      for (const c of cards) poseCard(c);
      if (!running || reduceMotion) render();
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      for (const c of cards) { c.mesh.geometry.dispose(); c.mesh.material.dispose(); }
      for (const p of pictures) p.tex.dispose();
      target.dispose();
      post.geometry.dispose();
      post.material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
