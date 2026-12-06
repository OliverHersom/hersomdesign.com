/**
 * Chromatic smear on hover (vividmotion-style), raw WebGL2, no library.
 *
 * 1. Warp grid: a coarse float texture holds a displacement field. Each frame
 *    it relaxes towards zero, and the moving pointer pushes the cells around
 *    it along its velocity (strongest at the cursor, falling off ~1/distance).
 * 2. Draw: the image is shifted once by a softened (5-tap) read of that warp,
 *    so it bends like jelly instead of ghosting.
 * 3. Chroma: where the warp is strong, 32 jittered samples fan out along the
 *    direction away from the cursor; red, green and blue weight different ends
 *    of the fan (gaussians), giving a smooth rainbow smear with no visible
 *    steps. Per-pixel jitter (interleaved gradient noise) hides the sampling.
 *
 * At rest the warp is zero and the canvas draws the exact image, so swapping
 * it in over the <img> is invisible. Fine pointers only; skipped for reduced
 * motion or without float render targets (the plain image stays).
 */
import { gsap, prefersReducedMotion } from './motion';

const TUNE = {
  grid: 64, // warp grid cells across (rows follow aspect)
  radius: 0.15, // pointer reach, in card heights
  relax: 0.87, // warp kept per 60fps frame
  force: 15, // pointer velocity (uv/frame) → warp
  falloffCap: 10, // max 1/distance boost at the cursor
  warp: 0.02, // warp → uv displacement
  aberration: 0.15, // width of the RGB fan, uv
  velLerp: 0.5, // pointer velocity smoothing
  velIdle: 0.85, // velocity kept per frame when the pointer stops
  maxDpr: 1.5,
};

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
uniform sampler2D uImage;
uniform sampler2D uFlow;
uniform vec2 uTexel;
uniform vec2 uMouse;
uniform float uAspect;
uniform float uWarp;
uniform float uAberration;
const int N = 32;
void main() {
  // softened warp: centre + 4 neighbours
  vec2 s = uTexel * 1.5;
  vec2 raw = texture(uFlow, vUv).xy * 0.5
    + (texture(uFlow, vUv + vec2(s.x, 0.0)).xy + texture(uFlow, vUv - vec2(s.x, 0.0)).xy
     + texture(uFlow, vUv + vec2(0.0, s.y)).xy + texture(uFlow, vUv - vec2(0.0, s.y)).xy) * 0.125;
  vec2 warp = raw * uWarp;
  float amount = clamp(length(warp) * 8.0, 0.0, 1.0);

  // fan direction: away from the cursor (aspect-true)
  vec2 away = vUv - uMouse;
  away.x *= uAspect;
  away = length(away) > 1e-3 ? normalize(away) : vec2(1.0, 0.0);
  away.x /= uAspect;

  vec2 uv = vUv - warp;
  // interleaved gradient noise: per-pixel offset so the 32 taps never band
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) / float(N);

  vec3 col = vec3(0.0);
  vec3 wsum = vec3(0.0);
  for (int i = 0; i < N; i++) {
    float t = clamp(float(i) / float(N - 1) + jitter, 0.0, 1.0);
    vec3 c = texture(uImage, uv + away * uAberration * amount * (t - 0.5)).rgb;
    vec3 w = exp(-pow((vec3(t) - vec3(0.0, 0.5, 1.0)) * 2.5, vec3(2.0)));
    col += c * w;
    wsum += w;
  }
  o = vec4(col / wsum, 1.0);
}`;

type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer };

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
  const loc = (n: string) => gl.getUniformLocation(prog, n);
  return { prog, loc };
}

export function initWorkSmear(card: HTMLElement) {
  if (prefersReducedMotion()) return;
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const inner = card.querySelector<HTMLElement>('[data-work-inner]');
  const img = card.querySelector<HTMLImageElement>('img');
  if (!inner || !img) return;

  let ready = false;
  let dead = false;
  let setup: (() => void) | null = null;

  // Build the GL side shortly before the card can be hovered, off the hot path.
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      const run = () => setup?.();
      ('requestIdleCallback' in window ? requestIdleCallback : setTimeout)(run as () => void);
    },
    { rootMargin: '200px 0px' },
  );
  io.observe(card);

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');

  let gl: WebGL2RenderingContext;
  let flowProg: ReturnType<typeof compile>;
  let drawProg: ReturnType<typeof compile>;
  let image: WebGLTexture;
  let flowA: Target, flowB: Target;
  let flowW = 0, flowH = 0;

  const makeTarget = (w: number, h: number): Target => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo };
  };

  const size = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, TUNE.maxDpr);
    const w = Math.max(1, Math.round(inner.clientWidth * dpr));
    const h = Math.max(1, Math.round(inner.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const fw = TUNE.grid;
    const fh = Math.max(8, Math.round((fw * inner.clientHeight) / Math.max(1, inner.clientWidth)));
    if (fw !== flowW || fh !== flowH) {
      flowW = fw;
      flowH = fh;
      if (flowA) [flowA, flowB].forEach((t) => (gl.deleteTexture(t.tex), gl.deleteFramebuffer(t.fbo)));
      flowA = makeTarget(fw, fh);
      flowB = makeTarget(fw, fh);
    }
  };

  setup = () => {
    setup = null;
    const ctx = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false });
    if (!ctx || !ctx.getExtension('EXT_color_buffer_float')) return void (dead = true);
    gl = ctx;
    try {
      flowProg = compile(gl, FLOW);
      drawProg = compile(gl, DRAW);
    } catch {
      return void (dead = true);
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    image = gl.createTexture()!;
    const upload = () => {
      gl.bindTexture(gl.TEXTURE_2D, image);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      ready = true;
    };
    // the <picture> may still swap sources; take whatever it settles on
    img.decode().then(upload, () => img.addEventListener('load', upload, { once: true }));
    img.addEventListener('load', () => ready && upload());

    size();
    new ResizeObserver(() => size()).observe(inner);
    inner.appendChild(canvas);

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      dead = true;
      stop();
    });
  };

  // ---- interaction ----
  const mouse = { x: 0.5, y: 0.5 };
  const last = { x: 0.5, y: 0.5 };
  const vel = { x: 0, y: 0 };
  let hovering = false;
  let running = false;
  let heat = 0;
  let fresh = true;

  const client = { x: 0, y: 0 };
  const toUv = (e?: PointerEvent) => {
    if (e) {
      client.x = e.clientX;
      client.y = e.clientY;
    }
    // the inner box carries the parallax transform; the rect accounts for it
    const r = (canvas.isConnected ? canvas : inner).getBoundingClientRect();
    mouse.x = (client.x - r.left) / r.width;
    mouse.y = 1 - (client.y - r.top) / r.height;
  };

  const tick = (_t: number, dt: number) => {
    if (!ready || dead) return;
    const k = Math.min(dt, 50) / (1000 / 60);
    const decay = Math.pow(TUNE.relax, k);

    // pointer velocity (uv per 60fps frame), smoothed; coasts out when it stops
    const dx = fresh ? 0 : (mouse.x - last.x) / k;
    const dy = fresh ? 0 : (mouse.y - last.y) / k;
    fresh = false;
    last.x = mouse.x;
    last.y = mouse.y;
    if (dx || dy) {
      vel.x += (dx - vel.x) * TUNE.velLerp;
      vel.y += (dy - vel.y) * TUNE.velLerp;
    } else {
      const idle = Math.pow(TUNE.velIdle, k);
      vel.x *= idle;
      vel.y *= idle;
    }
    if (!hovering) vel.x = vel.y = 0;

    // rough size of the warp still on screen, to know when it has settled
    heat = heat * decay + Math.hypot(vel.x, vel.y);

    // flow pass: A → B
    gl.bindFramebuffer(gl.FRAMEBUFFER, flowB.fbo);
    gl.viewport(0, 0, flowW, flowH);
    gl.useProgram(flowProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, flowA.tex);
    gl.uniform1i(flowProg.loc('uPrev'), 0);
    gl.uniform2f(flowProg.loc('uMouse'), mouse.x, mouse.y);
    gl.uniform2f(flowProg.loc('uVel'), vel.x * TUNE.force, vel.y * TUNE.force);
    gl.uniform1f(flowProg.loc('uAspect'), canvas.width / canvas.height);
    gl.uniform1f(flowProg.loc('uDecay'), decay);
    gl.uniform1f(flowProg.loc('uRadius'), TUNE.radius);
    gl.uniform1f(flowProg.loc('uCap'), TUNE.falloffCap);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    [flowA, flowB] = [flowB, flowA];

    // draw pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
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
    gl.uniform1f(drawProg.loc('uWarp'), TUNE.warp);
    gl.uniform1f(drawProg.loc('uAberration'), TUNE.aberration);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.classList.add('is-live');

    // settled after leaving: hand back to the <img>
    if (!hovering && heat < 1.5e-4) stop();
  };

  function start() {
    if (running || dead) return;
    setup?.();
    if (dead) return;
    running = true;
    fresh = true;
    gsap.ticker.add(tick);
  }

  function stop() {
    if (!running) return;
    running = false;
    gsap.ticker.remove(tick);
    canvas.classList.remove('is-live');
    if (!dead && flowA) {
      // clear the flow so the next hover starts from a still image
      for (const t of [flowA, flowB]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    }
  }

  card.addEventListener('pointerenter', (e) => {
    hovering = true;
    heat = Math.max(heat, 1e-3);
    toUv(e);
    start();
  });
  card.addEventListener('pointermove', (e) => toUv(e), { passive: true });
  card.addEventListener('pointerleave', () => {
    hovering = false;
  });
  // content scrolls under a still pointer: re-map it, so scrolling drags the smear too
  window.addEventListener('scroll', () => hovering && toUv(), { passive: true });
}
