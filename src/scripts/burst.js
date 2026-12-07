/*
 * Card burst — images rise out of a ring at the centre, roll over its rim
 * and fly outward past the camera. Autoplay only: no scroll or pointer input.
 *
 * Usage:
 *   import { createBurst } from "./burst.js";
 *   const burst = createBurst(containerEl, { images: [...urls] });
 *   burst.pause(); burst.play();   // e.g. while off screen
 *   burst.destroy();
 *
 * Ported from the standalone "card-burst" prototype (Desktop/card-burst).
 * Used by the CTA section (components/Cta.astro, scripts/cta.ts).
 */
import * as THREE from "three";

const DEFAULTS = {
  images: [],
  background: "#070707",
  cardSize: 0.24,       // card length as a share of the viewport's short side
  spawnEvery: 0.24,     // seconds between cards (steady state)
  speed: 0.33,          // full travel speed, in viewport-depths per second
  reverse: true,        // true = cards fly in from the edges and sink into the hole
  ring: 0.4,            // ring radius, as a share of the viewport's short side
  rim: 0.07,            // thickness of the rim the cards roll over (same unit)
  rampTime: 1.4,        // seconds a card takes to reach full speed
  introBoost: 1,        // time runs this many times faster at load (1 = off)...
  introTime: 2.6,       // ...easing back to 1x over this many seconds
  tubeDepth: 0.7,       // how deep (hidden) the cards start, in viewport-depths
  flutter: 1,           // 0 = rigid cards, 1 = default paper wobble
  blur: 1,              // 0 = no blur / colour split at the ring
  transparent: false,   // true = no background: cards fade in alpha, the page shows through
  dim: 1,               // card brightness (e.g. 0.6 = a 40% black shade on the cards only)
  maxDpr: 2,
};

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const ROWS = 28;   // segments along the card's length (the bending axis)
const COLS = 6;    // segments across

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export function createBurst(container, opts = {}) {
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
    const p = { tex: null, aspect: 0.72 };
    p.tex = loader.load(src, (t) => {
      p.aspect = t.image.width / t.image.height;
    });
    p.tex.colorSpace = THREE.SRGBColorSpace;
    p.tex.anisotropy = 4;
    return p;
  });

  // ---- shared material bits -------------------------------------------
  const bg = new THREE.Color(o.background);
  const vert = /* glsl */ `
    attribute vec2 aLook;    // x = shading, y = fade-in
    varying vec2 vUv;
    varying float vShade;
    varying float vFade;
    void main() {
      vUv = uv;
      vShade = aLook.x;
      vFade = aLook.y;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const frag = /* glsl */ `
    uniform sampler2D uMap;
    uniform vec3 uBg;
    uniform float uAspect;   // image width / height
    uniform float uCard;     // card width / height
    uniform float uClear;    // 1: fade in alpha (premultiplied), not towards uBg
    uniform float uDim;
    varying vec2 vUv;
    varying float vShade;
    varying float vFade;
    void main() {
      // object-fit: cover
      vec2 uv = vUv;
      float r = uCard / uAspect;
      if (r < 1.0) uv.x = 0.5 + (uv.x - 0.5) * r; else uv.y = 0.5 + (uv.y - 0.5) / r;
      vec3 col = texture2D(uMap, uv).rgb;
      // rounded corners
      vec2 p = (vUv - 0.5) * vec2(uCard, 1.0);
      vec2 h = vec2(uCard, 1.0) * 0.5 - 0.022;
      float d = length(max(abs(p) - h, 0.0)) - 0.022;
      if (d > 0.0) discard;
      col *= vShade * uDim;
      gl_FragColor = uClear > 0.5 ? vec4(col * vFade, vFade) : vec4(mix(uBg, col, vFade), 1.0);
    }`;

  // ---- post pass: radial blur + chromatic split, strongest at the ring ---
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
        const int TAPS = 18;
        void main() {
          vec2 p = (vUv - 0.5) * uRes;            // px from centre
          float r = length(p);
          vec2 dir = p / max(r, 1.0);
          float k = 1.0 - smoothstep(uRing * 0.8, uRing * 1.45, r);
          k = k * k * uAmount;
          if (k < 0.002) {
            gl_FragColor = texture2D(tScene, vUv);
          } else {
            float spread = 44.0 * k;              // blur length (px), along the radius
            float split = 0.045 * k;              // chromatic split, as a zoom amount
            vec4 acc = vec4(0.0);
            for (int i = 0; i < TAPS; i++) {
              float t = float(i) / float(TAPS - 1) - 0.5;
              vec2 q = p + dir * t * spread;
              vec4 cr = texture2D(tScene, (q * (1.0 + split)) / uRes + 0.5);
              vec4 cg = texture2D(tScene, q / uRes + 0.5);
              vec4 cb = texture2D(tScene, (q * (1.0 - split)) / uRes + 0.5);
              // premultiplied: each channel carries its own coverage
              acc += vec4(cr.r, cg.g, cb.b, max(cr.a, max(cg.a, cb.a)));
            }
            gl_FragColor = acc / float(TAPS);
          }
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
  let W = 1, H = 1, D = 1;      // viewport and camera distance (px)
  let R = 0, A = 0, cardH = 0;  // ring radius, rim radius, card length (px)

  function layout() {
    const rect = container.getBoundingClientRect();
    W = Math.max(1, rect.width); H = Math.max(1, rect.height);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, o.maxDpr));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    // place the camera so z = 0 maps 1 css px to 1 world unit
    D = (H / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.set(0, 0, D);
    camera.near = 1; camera.far = D * 6;
    camera.updateProjectionMatrix();
    const m = Math.min(W, H);
    R = clamp(o.ring * m, 120, 480);
    A = clamp(o.rim * m, 30, 90);
    cardH = clamp(o.cardSize * m, 100, 320);
    const dpr = renderer.getPixelRatio();
    target.setSize(Math.round(W * dpr), Math.round(H * dpr));
    post.material.uniforms.uRes.value.set(W, H);
    post.material.uniforms.uRing.value = R;
    for (const c of cards) {
      const done = c.age / c.life;             // keep each card's progress across resizes
      c.path = buildPath(c.angle, c.near);
      c.life = lifeFor(c.path);
      c.age = done * c.life;
    }
  }

  // A card's route in the (rho, z) plane, sampled by arc length:
  // straight up a tube, over the rim of a torus, then a free curve out
  // towards the camera and past the edge of the screen.
  function buildPath(angle, near) {
    const pts = [];
    const push = (r, z) => pts.push([r, z]);
    const zRim = -A;                 // torus centre height, rim top sits at z = 0
    const z0 = -o.tubeDepth * D;
    for (let i = 0; i <= 40; i++) push(R - A, z0 + (zRim - z0) * (i / 40));
    const iEnd = 0.42;               // where the card leaves the rim (rad)
    for (let k = 1; k <= 40; k++) {
      const th = Math.PI - (Math.PI - iEnd) * (k / 40);
      push(R + A * Math.cos(th), zRim + A * Math.sin(th));
    }
    // free flight: Hermite from the rim exit to a point beyond the screen edge
    const [r1, z1] = pts[pts.length - 1];
    const zEnd = D * (0.25 + 0.3 * near);
    const scale = (D - zEnd) / D;
    const edge = Math.min(W / 2 / Math.max(1e-6, Math.abs(Math.cos(angle))),
                          H / 2 / Math.max(1e-6, Math.abs(Math.sin(angle))));
    const r2 = Math.max((edge + cardH * 1.4) * scale, r1 + cardH);
    const L = Math.hypot(r2 - r1, zEnd - z1);
    const t1 = [Math.sin(iEnd) * L * 0.9, -Math.cos(iEnd) * L * 0.9];
    const t2 = [(r2 - r1) * 0.8, (zEnd - z1) * 1.4];
    for (let k = 1; k <= 80; k++) {
      const s = k / 80, s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
      push(h00 * r1 + h10 * t1[0] + h01 * r2 + h11 * t2[0],
           h00 * z1 + h10 * t1[1] + h01 * zEnd + h11 * t2[1]);
    }
    const len = [0];
    for (let i = 1; i < pts.length; i++) {
      len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    const tubeLen = zRim - z0;
    return { pts, len, total: len[len.length - 1], rimStart: tubeLen, freeAt: tubeLen + A * (Math.PI - iEnd) };
  }

  // position + tangent on the path at arc length s (extrapolates past the ends)
  function sample(path, s, out) {
    const { pts, len, total } = path;
    let i;
    if (s <= 0) i = 0;
    else if (s >= total) i = pts.length - 2;
    else { let lo = 0, hi = len.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (len[m] <= s) lo = m; else hi = m; } i = lo; }
    const a = pts[i], b = pts[i + 1];
    const seg = len[i + 1] - len[i] || 1;
    const t = (s - len[i]) / seg;
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    out[2] = (b[0] - a[0]) / seg;
    out[3] = (b[1] - a[1]) / seg;
    return out;
  }

  // distance travelled after t seconds: eases in, then constant speed
  const travel = (t, v) => v * (t - o.rampTime * (1 - Math.exp(-t / o.rampTime)));

  // seconds a card needs to cover its whole path (until it is fully off it)
  function lifeFor(path) {
    const goal = path.total + cardH, v = o.speed * D;
    let lo = 0, hi = 1;
    while (travel(hi, v) < goal) hi *= 2;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (travel(m, v) < goal) lo = m; else hi = m; }
    return hi;
  }

  // arc-length position of a card's outer edge. Forward: out of the hole,
  // easing in. Reverse: the same motion played backwards, so cards arrive
  // fast from the edges and slow down as they sink into the hole.
  const headOf = (c) => travel(o.reverse ? Math.max(0, c.life - c.age) : c.age, o.speed * D);

  // ---- cards -------------------------------------------------------------
  const cards = [];
  let serial = 0;

  function spawn(age) {
    const n = serial++;
    const pic = pictures[n % pictures.length];
    const angle = n * GOLDEN + (hash(n) * 2 - 1) * 0.1;
    const near = hash(n + 0.5);
    const geo = new THREE.PlaneGeometry(1, 1, COLS, ROWS);
    geo.setAttribute("aLook", new THREE.BufferAttribute(new Float32Array((COLS + 1) * (ROWS + 1) * 2), 2));
    geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.DoubleSide,
      transparent: o.transparent,
      premultipliedAlpha: true,
      uniforms: {
        uMap: { value: pic.tex },
        uBg: { value: bg },
        uClear: { value: o.transparent ? 1 : 0 },
        uDim: { value: o.dim },
        uAspect: { value: pic.aspect },
        uCard: { value: pic.aspect },
      },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const path = buildPath(angle, near);
    cards.push({ n, pic, angle, near, age, mesh, phase: hash(n + 0.25) * Math.PI * 2, path, life: lifeFor(path) });
  }

  const tmp = [0, 0, 0, 0];
  function poseCard(c) {
    const { path, angle, mesh, pic } = c;
    const head = headOf(c);
    const cw = cardH * Math.min(pic.aspect, 1.4);
    mesh.material.uniforms.uAspect.value = pic.aspect;
    mesh.material.uniforms.uCard.value = cw / cardH;

    const cos = Math.cos(angle), sin = Math.sin(angle);
    const tx = -sin, ty = cos;                 // across-card direction (tangential)
    const pos = mesh.geometry.attributes.position;
    const look = mesh.geometry.attributes.aLook;
    const free = smooth(path.freeAt - cardH * 0.2, path.freeAt + cardH * 1.2, head - cardH * 0.5);
    const wob = o.flutter * free;
    const tw = wob * 0.22 * Math.sin(c.phase + c.age * 3.1);        // twist about the length axis
    const cup = wob * cardH * 0.05 * Math.sin(c.phase * 1.7 + c.age * 4.3); // curl across the width

    // PlaneGeometry: rows from top (uv.y = 1) to bottom; top edge leads outward
    for (let row = 0; row <= ROWS; row++) {
      const fv = row / ROWS;                    // 0 = leading (outer) edge
      sample(path, head - fv * cardH, tmp);
      const [rho, z, dr, dz] = tmp;
      const ny = -dz, nz = dr;                  // normal in the (rho, z) plane
      const facing = clamp(nz, -1, 1);
      const light = 0.62 + 0.38 * Math.max(0, facing) + 0.06 * ny;
      // invisible down in the hole, fades in as it climbs onto the rim
      const fade = smooth(-A * 1.6, -A * 0.1, z);
      for (let col = 0; col <= COLS; col++) {
        const u = col / COLS - 0.5;
        const w = u * cw;
        const lift = w * Math.sin(tw) + cup * (4 * u * u - 1) * (0.4 + 0.6 * fv);
        // across offset uses cos(tw) shrink; lift pushes along the surface normal
        const across = w * Math.cos(tw);
        const rr = rho + ny * lift;
        const zz = z + nz * lift;
        const k = row * (COLS + 1) + col;
        pos.setXYZ(k, rr * cos + tx * across, rr * sin + ty * across, zz);
        look.setXY(k, clamp(light - lift / cardH * 0.6, 0.45, 1.05), fade);
      }
    }
    pos.needsUpdate = true;
    look.needsUpdate = true;
    return c.age >= c.life; // finished?
  }

  // ---- loop --------------------------------------------------------------
  let clock = 0, sinceSpawn = 0, raf = 0, last = 0;
  // runs only while wanted (on screen) and the tab is visible
  let wanted = true, tabShown = !document.hidden, running = tabShown;
  const sync = () => { const next = wanted && tabShown; if (next && !running) last = 0; running = next; };
  const intro = (t) => 1 + (o.introBoost - 1) * (1 - smooth(0, o.introTime, t));

  function step(dt) {
    const k = intro(clock);
    clock += dt;
    const sdt = dt * k;
    sinceSpawn += sdt;
    while (sinceSpawn >= o.spawnEvery) {
      sinceSpawn -= o.spawnEvery;
      spawn(sinceSpawn); // keep spacing exact even on long frames
    }
    for (let i = cards.length - 1; i >= 0; i--) {
      const c = cards[i];
      c.age += sdt;
      if (poseCard(c)) {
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
  // skip the dead time before the first card reaches the ring
  // (forward: still down in the hole; reverse: still flying in from off-screen)
  const atRing = (c) => o.reverse
    ? headOf(c) < c.path.freeAt + cardH * 0.5
    : headOf(c) > c.path.rimStart - cardH * 0.3;
  for (let i = 0; i < 1200 && !(cards[0] && atRing(cards[0])); i++) step(1 / 60);
  // without the intro speed-up, run on until the screen is in its steady state,
  // so the first frame already looks full
  if (o.introBoost <= 1) {
    const first = serial - cards.length;   // id of the oldest live card
    for (let i = 0; i < 1800 && cards.length && cards[0].n === first; i++) step(1 / 60);
  }
  clock = 0;
  if (reduceMotion) {
    // settle into a still frame of the running scene; redraw as pictures arrive
    for (let t = 0; t < 8; t += 1 / 30) step(1 / 30);
    render();
    loader.manager.onLoad = render;
  } else {
    raf = requestAnimationFrame(frame);
  }

  // Resizing the canvas wipes it, and this callback runs after the frame was
  // drawn but before it is shown, so redraw here or every resize step is black.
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
