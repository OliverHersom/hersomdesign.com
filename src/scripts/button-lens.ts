/**
 * The primary button's lens for browsers without SVG filters in
 * backdrop-filter (Safari, every iPhone browser, Firefox): the same lens as
 * nav-glass.ts, drawn in WebGL over the button's own Unicorn scene.
 *
 * The scene's canvas is read right after the runtime has drawn a frame (its
 * picture is gone later), bent, and copied to a plain canvas above it. So the
 * lens runs exactly as often as the scene, and stops with it. All buttons
 * share one WebGL context: browsers only allow a few per page.
 */
import { gsap } from './motion';
import { BUTTON_GLASS, BUTTON_GLASS_HOVER, BUTTON_GLASS_MOTION, glassFor } from './button-glass';
import { MIN_SOFT, SATURATE, bandOf, supportsNavGlass, type GlassParams } from './nav-glass';

const MAX_DPR = 2;

const VERT = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// px are css px, y down
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uSize;     // the button
uniform float uDpr;
uniform vec2 uBand;     // rim band at rest, hovered
uniform vec2 uSoft;     // bevel profile at rest, hovered
uniform float uMix;     // 0 rest, 1 hovered
uniform float uDepth;   // pull at the edge
uniform float uSplit;   // red bends (1 - split) as far as green, blue (1 + split)
uniform float uBlur;
uniform float uSat;
out vec4 frag;

float sd(vec2 p) {
  vec2 h = uSize * 0.5;
  float r = min(h.x, h.y);
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float bend(float d, float band, float soft) {
  float rim = 1.0 - clamp(-d / band, 0.0, 1.0);
  float circ = 1.0 - sqrt(max(1.0 - rim * rim, 0.0));
  return mix(circ, rim * rim * (3.0 - 2.0 * rim), soft);
}
// a small gaussian, like the filter's softening
vec4 at(vec2 p) {
  vec4 c = vec4(0.0);
  float n = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y);
    float w = exp(-0.72 * dot(o, o));
    c += w * texture(uTex, (p + o * uBlur * 1.2) / uSize);
    n += w;
  }
  return c / n;
}
void main() {
  vec2 p = vec2(gl_FragCoord.x / uDpr, uSize.y - gl_FragCoord.y / uDpr);
  vec2 c = p - uSize * 0.5;
  float d = sd(c);
  const vec2 e = vec2(0.75, 0.0);
  vec2 n = vec2(sd(c + e.xy) - sd(c - e.xy), sd(c + e.yx) - sd(c - e.yx));
  n /= max(length(n), 1e-4);
  float b = mix(bend(d, uBand.x, uSoft.x), bend(d, uBand.y, uSoft.y), uMix);
  vec2 pull = -n * b * uDepth;
  vec4 g = at(p + pull);
  vec3 col = b < 0.002 ? g.rgb : vec3(at(p + pull * (1.0 - uSplit)).r, g.g, at(p + pull * (1.0 + uSplit)).b);
  float l = dot(col, vec3(0.213, 0.715, 0.072));
  frag = vec4(clamp(mix(vec3(l), col, uSat), 0.0, 1.0), g.a);
  frag.rgb = min(frag.rgb, vec3(frag.a)); // premultiplied
}`;

type GL = {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  u: (name: string) => WebGLUniformLocation | null;
};
let shared: GL | null | undefined;

function context(): GL | null {
  if (shared !== undefined) return shared;
  shared = null;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) return null;
  const prog = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, FRAG],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('[button-lens]', gl.getProgramInfoLog(prog));
    return null;
  }
  gl.useProgram(prog);
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const at = new Map<string, WebGLUniformLocation | null>();
  shared = {
    canvas,
    gl,
    u: (name) => {
      if (!at.has(name)) at.set(name, gl.getUniformLocation(prog, name));
      return at.get(name)!;
    },
  };
  return shared;
}

type Drawn = { renderFrame?: (...args: unknown[]) => unknown; rendering?: boolean };

/** put the lens over a button's scene, once the scene runs in `host` */
export function lensOverScene(btn: HTMLElement, host: HTMLElement, scene: Drawn) {
  if (supportsNavGlass()) return;
  const source = host.querySelector('canvas');
  const render = scene.renderFrame;
  const ctx = context();
  if (!source || !render || !ctx) return;
  const { gl, u, canvas } = ctx;

  const out = document.createElement('canvas');
  out.className = 'btn_lens';
  const paint = out.getContext('2d');
  if (!paint) return;
  host.append(out);

  const t = { v: 0 };
  let w = 0;
  let h = 0;
  let rest: GlassParams = BUTTON_GLASS;
  let hover: GlassParams = BUTTON_GLASS_HOVER;
  const ro = new ResizeObserver(() => {
    w = host.clientWidth;
    h = host.clientHeight;
    rest = glassFor(h, BUTTON_GLASS);
    hover = glassFor(h, BUTTON_GLASS_HOVER);
  });
  ro.observe(host);

  const draw = () => {
    if (w < 2 || h < 2 || !source.width || !source.height) return;
    if (gl.isContextLost()) {
      host.classList.remove('has-lens'); // the plain scene shows again
      return;
    }
    const dpr = Math.min(MAX_DPR, Math.max(1, window.devicePixelRatio || 1));
    const W = Math.round(w * dpr);
    const H = Math.round(h * dpr);
    if (out.width !== W || out.height !== H) {
      out.width = W;
      out.height = H;
    }
    // the shared canvas only grows; each button uses its bottom left corner
    if (canvas.width < W) canvas.width = W;
    if (canvas.height < H) canvas.height = H;
    gl.viewport(0, 0, W, H);

    const mix = (a: number, b: number) => a + (b - a) * t.v;
    const bandA = bandOf(rest, h);
    const bandB = bandOf(hover, h);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.uniform2f(u('uSize'), w, h);
    gl.uniform1f(u('uDpr'), dpr);
    gl.uniform2f(u('uBand'), bandA, bandB);
    gl.uniform2f(u('uSoft'), rest.soft, hover.soft);
    gl.uniform1f(u('uMix'), t.v);
    gl.uniform1f(u('uDepth'), mix(bandA * rest.depth, bandB * hover.depth));
    gl.uniform1f(u('uSplit'), mix(rest.dispersion, hover.dispersion));
    gl.uniform1f(u('uBlur'), Math.max(MIN_SOFT, mix(rest.blur, hover.blur)));
    gl.uniform1f(u('uSat'), SATURATE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    paint.clearRect(0, 0, W, H);
    paint.drawImage(canvas, 0, canvas.height - H, W, H, 0, 0, W, H);
    host.classList.add('has-lens');
  };

  scene.renderFrame = function (...args: unknown[]) {
    const r = render.apply(scene, args);
    draw();
    return r;
  };

  const to = (v: number) =>
    gsap.to(t, {
      v,
      duration: BUTTON_GLASS_MOTION.time,
      ease: 'power2.out',
      overwrite: true,
      // a scene that holds still draws no frames of its own
      onUpdate: () => void (scene.rendering || scene.renderFrame!()),
    });
  btn.addEventListener('pointerenter', () => to(1));
  btn.addEventListener('pointerleave', () => to(0));
  btn.addEventListener('focus', () => to(1));
  btn.addEventListener('blur', () => to(0));
}
