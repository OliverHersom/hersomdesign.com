/**
 * Chromatic smear on hover (vividmotion-style), raw WebGL2, no library.
 *
 * A small float "flow map" stores pointer velocity: every frame it fades a
 * little and the pointer stamps its current velocity in a soft blob. The image
 * is then sampled along that flow several times, red, green and blue each
 * stretched a different length, so moving the pointer drags the picture into
 * RGB-fringed streaks that settle back. At rest the flow is zero and the
 * canvas draws the exact image, so swapping it in over the <img> is invisible.
 *
 * Fine pointers only; skipped for reduced motion or without float render
 * targets (the plain image stays).
 */
import { gsap, prefersReducedMotion } from './motion';

const TUNE = {
  flowWidth: 96, // flow map resolution (height follows aspect)
  radius: 0.2, // pointer blob radius, in card heights
  decay: 0.925, // flow kept per 60fps frame
  push: 7, // pointer velocity → flow
  strength: 0.095, // flow → uv displacement
  spread: [1, 1.6, 2.2], // r, g, b smear lengths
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
void main() {
  vec2 prev = texture(uPrev, vUv).xy * uDecay;
  vec2 d = vUv - uMouse;
  d.x *= uAspect;
  float f = exp(-dot(d, d) / (uRadius * uRadius));
  o = vec4(clamp(prev + uVel * f, -1.0, 1.0), 0.0, 1.0);
}`;

const DRAW = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uImage;
uniform sampler2D uFlow;
uniform float uStrength;
uniform vec3 uSpread;
const int N = 9;
void main() {
  vec2 f = texture(uFlow, vUv).xy * uStrength;
  vec3 c = vec3(0.0);
  for (int i = 0; i < N; i++) {
    float t = float(i) / float(N - 1);
    c.r += texture(uImage, vUv - f * t * uSpread.r).r;
    c.g += texture(uImage, vUv - f * t * uSpread.g).g;
    c.b += texture(uImage, vUv - f * t * uSpread.b).b;
  }
  o = vec4(c / float(N), 1.0);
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
    const fw = TUNE.flowWidth;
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
    const decay = Math.pow(TUNE.decay, k);

    // pointer velocity this frame (normalised to 60fps), eased a touch
    const vx = fresh ? 0 : (mouse.x - last.x) / k;
    const vy = fresh ? 0 : (mouse.y - last.y) / k;
    fresh = false;
    last.x = mouse.x;
    last.y = mouse.y;
    vel.x += (vx * TUNE.push - vel.x) * 0.6;
    vel.y += (vy * TUNE.push - vel.y) * 0.6;
    if (!hovering) vel.x = vel.y = 0;

    heat = Math.max(heat * decay, Math.hypot(vel.x, vel.y));

    // flow pass: A → B
    gl.bindFramebuffer(gl.FRAMEBUFFER, flowB.fbo);
    gl.viewport(0, 0, flowW, flowH);
    gl.useProgram(flowProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, flowA.tex);
    gl.uniform1i(flowProg.loc('uPrev'), 0);
    gl.uniform2f(flowProg.loc('uMouse'), mouse.x, mouse.y);
    gl.uniform2f(flowProg.loc('uVel'), vel.x, vel.y);
    gl.uniform1f(flowProg.loc('uAspect'), canvas.width / canvas.height);
    gl.uniform1f(flowProg.loc('uDecay'), decay);
    gl.uniform1f(flowProg.loc('uRadius'), TUNE.radius);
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
    gl.uniform1f(drawProg.loc('uStrength'), TUNE.strength);
    gl.uniform3f(drawProg.loc('uSpread'), TUNE.spread[0], TUNE.spread[1], TUNE.spread[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.classList.add('is-live');

    // settled after leaving: hand back to the <img>
    if (!hovering && heat < 0.0004) stop();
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
    heat = 1;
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
