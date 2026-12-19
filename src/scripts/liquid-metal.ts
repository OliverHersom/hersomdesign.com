/**
 * The hersom mark in liquid metal, flat, on a canvas of its own (the logo
 * that rises through the portal's mission statement: portal.ts).
 *
 * The mark's outline (logo.svg) is drawn once into a small mask, and from it
 * a depth: 0 at the outline, rising towards the middle of each stroke. A
 * WebGL2 shader then paints the mark as polished, flowing metal: soft bands
 * of light and shade run across it at an angle and drift, rippled by slow
 * noise; near the outline they bend round with the depth, as light does on
 * a rounded metal edge, and red and blue slip apart there a little.
 * Without WebGL2 the mark is drawn plain silver.
 */

/** The look. back: the metal's shade; tint: its light. scale: the size of
 *  the pattern (smaller is larger); repetition: bands across the mark;
 *  contour: how strongly the bands bend round the edges; distortion: how
 *  much the noise ripples them; softness: how wide the rounded edge is (of
 *  the stroke's half-width); angle: the bands' direction (degrees); shiftRed,
 *  shiftBlue: how far red and blue slip from the rest at the edges; speed:
 *  how fast it all flows. */
export const LIQUID = {
  back: '#aaaaac',
  tint: '#ffffff',
  scale: 0.6,
  repetition: 2,
  contour: 0.4,
  distortion: 0.07,
  softness: 0.5,
  angle: 70,
  shiftRed: 0.3,
  shiftBlue: 0.3,
  speed: 1,
};

/** the mask's size (px, square) and the room round the mark in it */
const MASK = 384;
const PAD = 0.08;

const VERT = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); // the mask's rows run down
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uMask; // r: coverage, g: depth (0 at the outline)
uniform vec2 uTexel;
uniform float uTime;
uniform vec3 uBack;
uniform vec3 uTint;
uniform vec4 uA; // scale, repetition, contour, distortion
uniform vec4 uB; // softness, angle (radians), shift red, shift blue

float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// the rounded edge: 0 at the outline, 1 where the stroke is flat
float rise(vec2 p) { return smoothstep(0.0, uB.x, texture(uMask, p).g); }
// one band of light: 1 at its crest, 0 between
float band(float s) { return 0.5 + 0.5 * cos(6.2831853 * s); }

void main() {
  vec4 m = texture(uMask, vUv);
  float a = m.r;
  if (a < 0.003) { o = vec4(0.0); return; }

  float h = rise(vUv);
  vec2 e = uTexel * 2.0;
  // which way the edge slopes, for the bands to bend round it
  vec2 slope = vec2(rise(vUv + vec2(e.x, 0.0)) - rise(vUv - vec2(e.x, 0.0)), rise(vUv + vec2(0.0, e.y)) - rise(vUv - vec2(0.0, e.y)));

  vec2 p = (vUv - 0.5) / uA.x;
  vec2 dir = vec2(cos(uB.y), -sin(uB.y));
  float t = uTime;
  float ripple = noise(p * 2.6 + vec2(t * 0.23, -t * 0.17)) + 0.5 * noise(p * 5.3 - vec2(t * 0.31, t * 0.11)) - 0.75;
  float s = dot(p, dir) * uA.y * 0.5
          - t * 0.12
          + ripple * uA.w * 6.0
          + (1.0 - h) * uA.z * 0.9
          + dot(slope, dir) * uA.z * 6.0;

  // red and blue slip apart where the edge rounds off
  float slip = (1.0 - h) * 0.12 + 0.015;
  vec3 v = vec3(band(s + uB.z * slip), band(s), band(s - uB.w * slip));
  v = smoothstep(0.1, 0.9, v);
  // a thin dark line, then a bright one, right at the outline: a polished lip
  float lip = smoothstep(0.0, 0.05, m.g);
  vec3 col = mix(uBack * 0.45, uTint, v) * mix(0.55, 1.0, lip);
  col += uTint * 0.25 * smoothstep(0.05, 0.1, m.g) * (1.0 - smoothstep(0.1, 0.2, m.g));
  o = vec4(col * a, a);
}`;

/** A canvas showing the mark in liquid metal: draw(seconds) paints a frame,
 *  resize() matches the canvas to its box. */
export function liquidLogo(canvas: HTMLCanvasElement, svg: string) {
  const mask = buildMask(svg);
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  if (!gl) return flat(canvas, mask.canvas);

  const prog = program(gl, VERT, FRAG);
  const loc = (n: string) => gl.getUniformLocation(prog, n);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, MASK, MASK, 0, gl.RG, gl.UNSIGNED_BYTE, mask.data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  gl.useProgram(prog);
  gl.uniform1i(loc('uMask'), 0);
  gl.uniform2f(loc('uTexel'), 1 / MASK, 1 / MASK);
  gl.uniform3f(loc('uBack'), ...rgb(LIQUID.back));
  gl.uniform3f(loc('uTint'), ...rgb(LIQUID.tint));
  gl.uniform4f(loc('uA'), LIQUID.scale, LIQUID.repetition, LIQUID.contour, LIQUID.distortion);
  gl.uniform4f(loc('uB'), LIQUID.softness, (LIQUID.angle * Math.PI) / 180, LIQUID.shiftRed, LIQUID.shiftBlue);
  const uTime = loc('uTime');

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  return {
    resize,
    draw(seconds: number) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1f(uTime, seconds * LIQUID.speed);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}

/** no WebGL2: the mark in plain silver, drawn once */
function flat(canvas: HTMLCanvasElement, maskCanvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  const resize = () => {
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    g.addColorStop(0, '#f4f4f6');
    g.addColorStop(0.5, LIQUID.back);
    g.addColorStop(1, '#e8e8ec');
    ctx.drawImage(maskCanvas, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  };
  return { resize, draw: () => {} };
}

/** The mark's coverage and depth, MASK px square: the outline drawn from the
 *  SVG's paths, then each inside pixel's distance to the outline (a two-pass
 *  chamfer distance), as a share of the deepest. */
function buildMask(svg: string) {
  const ds = [...svg.matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]);
  const paths = ds.map((d) => new Path2D(d));
  // the paths' extent, from the numbers in them (the mark's own box, not the viewBox)
  const nums = ds.join(' ').match(/-?\d*\.?\d+(?:e-?\d+)?/g)?.map(Number) ?? [0, 0, 1, 1];
  const xs = nums.filter((_, i) => i % 2 === 0);
  const ys = nums.filter((_, i) => i % 2 === 1);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const size = MASK * (1 - 2 * PAD);
  const k = size / Math.max(x1 - x0, y1 - y0);

  const c = document.createElement('canvas');
  c.width = c.height = MASK;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(MASK / 2 - ((x0 + x1) / 2) * k, MASK / 2 - ((y0 + y1) / 2) * k);
  ctx.scale(k, k);
  ctx.fillStyle = '#fff';
  paths.forEach((p) => ctx.fill(p));
  const px = ctx.getImageData(0, 0, MASK, MASK).data;

  // distance to the outline, inside the mark (3-4 chamfer: 3 a step, 4 a diagonal)
  const n = MASK * MASK;
  const dist = new Float32Array(n);
  for (let i = 0; i < n; i++) dist[i] = px[i * 4 + 3] > 127 ? 1e9 : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= MASK || y >= MASK ? 0 : dist[y * MASK + x]);
  for (let y = 0; y < MASK; y++)
    for (let x = 0; x < MASK; x++) {
      const i = y * MASK + x;
      if (!dist[i]) continue;
      dist[i] = Math.min(dist[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  for (let y = MASK - 1; y >= 0; y--)
    for (let x = MASK - 1; x >= 0; x--) {
      const i = y * MASK + x;
      if (!dist[i]) continue;
      dist[i] = Math.min(dist[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  let deepest = 1;
  for (let i = 0; i < n; i++) if (dist[i] > deepest) deepest = dist[i];

  const data = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    data[i * 2] = px[i * 4 + 3];
    data[i * 2 + 1] = Math.round((dist[i] / deepest) * 255);
  }
  return { data, canvas: c };
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program');
  return p;
}
