/**
 * Case page visuals bend away at the top and bottom of the screen while
 * scrolling, as if the page ran over a drum, and split a little into colour
 * where they bend. The faster the scroll, the stronger; flat again at rest.
 *
 * One WebGL canvas over the page draws the case images and videos while they
 * bend; at rest it is hidden and the real <img>s and <video>s show, so the page stays crisp,
 * selectable and transition-friendly (the hero's flight uses the real one).
 *
 * A video's current frame is copied over as it plays, only while it is on
 * screen and the page moves.
 *
 * Only pictures the canvas may read (same origin, or served with CORS) bend;
 * others stay flat. Off with reduced motion, without WebGL2, and on touch
 * screens: there the canvas would trail behind the scrolling page.
 */
import { prefersReducedMotion, touchScroll } from './motion';
import { SHEEN } from './glass';

/** bend at full speed: 0 flat, 1 a quarter turn at the screen's edge */
const STRENGTH = 0.55;
/** share of the screen's height that bends, at the top and at the bottom */
const REACH = 0.2;
/** scroll speed (px/s) that gives the full bend */
const FULL_SPEED = 1500;
/** how quickly the bend follows the scroll speed, s (rising, settling) */
const RISE = 0.12;
const SETTLE = 0.45;
/** colour split at the strongest bend, px */
const SPLIT = 7;
/** the home page cards' warm and cool sheen over the bends (glass.ts),
 *  softer here: `amount` of the sheen, `shine` the band of reflected light
 *  (split a little into colour at its edges) */
const GLOSS = {
  amount: SHEEN.amount * 0.55,
  shine: 0.06,
  /** where across the bending zone the tones start and peak (0: where the
   *  bend begins, 1: the screen's edge): kept towards the edge */
  from: 0.4,
  to: 0.8,
  /** the warm tone's strength, of the cool one's */
  warm: 0.75,
};
/** rows in each picture's mesh */
const ROWS = 96;
/** below this the canvas hides and the page shows the real images */
const REST = 0.004;

const VERT = /* glsl */ `#version 300 es
in vec2 aPos;            // 0..1 over the picture's frame
uniform vec4 uRect;      // frame on screen: x, y, w, h (px, from top left)
uniform vec2 uView;      // screen size, px
uniform float uBend;     // 0..1
uniform float uReach;
out vec2 vPos;
out float vEdge;         // how far into the bend, 0..1
out float vSide;         // -1 at the top, 1 at the bottom
out float vZone;         // position across the bending zone, 0..1 (any strength)
out float vAcross;       // -1 at the screen's left, 1 at its right
void main() {
  vPos = aPos;
  vec2 p = uRect.xy + aPos * uRect.zw - uView * 0.5;
  float zone = uView.y * uReach;
  float mid = uView.y * 0.5 - zone;
  float over = max(0.0, abs(p.y) - mid);
  float depth = 0.0;
  vEdge = 0.0;
  vZone = 0.0;
  vSide = sign(p.y);
  vAcross = p.x / (uView.x * 0.5);
  if (uBend > 0.0001 && over > 0.0) {
    // rolled onto a drum that meets the flat middle at the zone's start
    float maxA = uBend * 1.5707963;
    float r = zone / maxA;
    float a = min(over / r, maxA);
    float rest = max(0.0, over - zone);
    float y = r * sin(a) + rest * cos(a);
    depth = r * (1.0 - cos(a)) + rest * sin(a);
    p.y = sign(p.y) * (mid + y);
    vEdge = (a / 1.5707963) * uBend;
    vZone = a / maxA;
  }
  float w = max(0.25, 1.0 - depth / (uView.y * 2.0));
  vec2 clip = p / (uView * 0.5);
  gl_Position = vec4(clip.x, -clip.y, 0.0, w);
}`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uFrame;     // frame size, px
uniform vec4 uImg;       // the <img> box inside the frame: x, y, w, h (px)
uniform vec2 uCover;     // object-fit: cover, as uv scale
uniform float uRadius;   // frame's corner radius, px
uniform float uSplit;    // colour split at full bend, px
uniform vec4 uGloss;     // sheen amount, sheen bands, shine, bend now (0..1)
uniform vec3 uWarm;
uniform vec3 uCool;
uniform vec2 uGlossAt;   // the tones start and peak here across the zone
in vec2 vPos;
in float vEdge;
in float vSide;
in float vZone;
in float vAcross;
out vec4 color;
// warm on one side of each band, cool on the other, a neutral gap between
vec3 sheenAt(float ph) {
  float w = sin(ph);
  return uWarm * pow(max(w, 0.0), 1.4) + uCool * pow(max(-w, 0.0), 1.4);
}
vec2 uvAt(vec2 px) {
  vec2 uv = (px - uImg.xy) / uImg.zw;
  return (uv - 0.5) * uCover + 0.5;
}
void main() {
  vec2 px = vPos * uFrame;
  // the frame's rounded corners
  vec2 q = abs(px - uFrame * 0.5) - (uFrame * 0.5 - uRadius);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
  float a = clamp(0.5 - d, 0.0, 1.0);
  // red and blue drift apart along the bend, towards and away from the edge
  vec2 off = vec2(0.0, vSide * uSplit * vEdge * vEdge);
  float r = texture(uTex, uvAt(px + off)).r;
  vec4 g = texture(uTex, uvAt(px));
  float b = texture(uTex, uvAt(px - off)).b;
  vec3 col = vec3(r, g.g, b);

  // as on the home page cards, softer: warm and cool bands arch across the
  // bend, and a band of light lies over it, fringed red and blue
  if (vZone > 0.002 && uGloss.w > 0.0) {
    float side = vAcross * vAcross;
    // kept towards the edge: nothing until uGlossAt.x, full by uGlossAt.y
    float z = clamp((vZone - uGlossAt.x) / (1.0 - uGlossAt.x), 0.0, 1.0);
    float amt = smoothstep(0.0, (uGlossAt.y - uGlossAt.x) / (1.0 - uGlossAt.x), z) * uGloss.w;
    vec3 tint = sheenAt((z * 2.4 + side * 0.5) * uGloss.y * 1.6 - 0.8) * amt;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float k = clamp(max(tint.r, max(tint.g, tint.b)) * uGloss.x, 0.0, 1.0);
    vec3 hue = tint / max(max(tint.r, max(tint.g, tint.b)), 1e-3);
    col *= mix(vec3(1.0), hue, k * (0.4 + 0.6 * lum));
    col += tint * uGloss.x * 0.3 * (1.0 - lum);
    float at = 0.85 + 0.05 * side;
    float wd = 0.16;
    vec3 band = exp(-pow((vec3(vZone) - (at + vec3(0.18, 0.0, -0.18) * wd)) / wd, vec3(2.0)));
    col += band * uGloss.z * uGloss.w;
    col = min(col, vec3(1.0));
  }
  color = vec4(col, 1.0) * a;
}`;

interface Item {
  frame: HTMLElement;
  img: HTMLImageElement | HTMLVideoElement;
  tex: WebGLTexture | null;
  /** video: the moment (s) the texture shows */
  at?: number;
}

const isVideo = (el: Element): el is HTMLVideoElement => el instanceof HTMLVideoElement;

function readable(img: HTMLImageElement | HTMLVideoElement) {
  try {
    return new URL(img.currentSrc || img.src, location.href).origin === location.origin || img.crossOrigin !== null;
  } catch {
    return false;
  }
}

export function initCaseBend(root: HTMLElement) {
  if (prefersReducedMotion() || touchScroll()) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'case_bend';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) return;

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const prog = gl.createProgram()!;
  try {
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
  } catch (err) {
    console.warn('[case-bend]', err);
    return;
  }
  gl.useProgram(prog);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  const loc = {
    rect: u('uRect'),
    view: u('uView'),
    bend: u('uBend'),
    reach: u('uReach'),
    frame: u('uFrame'),
    img: u('uImg'),
    cover: u('uCover'),
    radius: u('uRadius'),
    split: u('uSplit'),
    gloss: u('uGloss'),
    glossAt: u('uGlossAt'),
    warm: u('uWarm'),
    cool: u('uCool'),
  };

  // a strip of rows: the bend only depends on height
  const verts: number[] = [];
  for (let i = 0; i < ROWS; i++) {
    const a = i / ROWS;
    const b = (i + 1) / ROWS;
    verts.push(0, a, 1, a, 0, b, 0, b, 1, a, 1, b);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  const items: Item[] = [...root.querySelectorAll<HTMLElement>('.case_media:not(.case_media--placeholder)')].flatMap((frame) => {
    const img = frame.querySelector<HTMLImageElement | HTMLVideoElement>('img, video');
    return img && readable(img) ? [{ frame, img, tex: null }] : [];
  });
  if (!items.length) return;
  document.body.append(canvas);

  const upload = (it: Item) => {
    if (isVideo(it.img) || it.tex || !it.img.complete || !it.img.naturalWidth) return;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, it.img);
    } catch {
      gl.deleteTexture(tex);
      return; // not readable after all: this one stays flat
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    it.tex = tex;
    // drawn by the canvas while bending (hidden then: see CaseStudy.astro)
    it.img.setAttribute('data-bend', '');
  };
  /** copies a video's current frame; without one yet it stays flat */
  const uploadFrame = (it: Item, video: HTMLVideoElement) => {
    if (video.readyState < 2 || (it.tex && it.at === video.currentTime)) return;
    const tex = it.tex ?? gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); // opaque anyway
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    } catch {
      if (!it.tex) gl.deleteTexture(tex);
      return;
    }
    it.at = video.currentTime;
    if (it.tex) return;
    // no mipmaps: they would have to be made again for every frame
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    it.tex = tex;
    video.setAttribute('data-bend', '');
  };
  items.forEach((it) => {
    if (isVideo(it.img)) return;
    upload(it);
    // the srcset may swap in a sharper file: take that one
    it.img.addEventListener('load', () => {
      if (it.tex) gl.deleteTexture(it.tex);
      it.tex = null;
      upload(it);
    });
  });

  let bend = 0;
  let lastY = window.scrollY;
  let lastT = 0;
  let raf = 0;
  let showing = false;

  const show = (on: boolean) => {
    if (on === showing) return;
    showing = on;
    root.toggleAttribute('data-bending', on);
    canvas.style.visibility = on ? 'visible' : 'hidden';
  };

  const draw = (t: number) => {
    raf = 0;
    const dt = lastT ? Math.min((t - lastT) / 1000, 0.05) : 1 / 60;
    lastT = t;
    const y = window.scrollY;
    const target = Math.min(1, Math.abs(y - lastY) / Math.max(dt, 0.001) / FULL_SPEED);
    lastY = y;
    bend += (target - bend) * (1 - Math.exp(-dt / (target > bend ? RISE : SETTLE)));
    if (bend < REST && target === 0) bend = 0;

    if (bend < REST) {
      show(false);
      lastT = 0;
      return; // asleep until the next scroll
    }

    const w = innerWidth;
    const h = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc.view, w, h);
    gl.uniform1f(loc.bend, bend * Math.min(1, STRENGTH * (h > w ? 1.4 : 1)));
    gl.uniform1f(loc.reach, REACH);
    gl.uniform1f(loc.split, SPLIT);
    gl.uniform4f(loc.gloss, GLOSS.amount, SHEEN.bands, GLOSS.shine, bend);
    gl.uniform3f(loc.warm, ...(SHEEN.warm.map((c) => c * GLOSS.warm) as [number, number, number]));
    gl.uniform2f(loc.glossAt, GLOSS.from, GLOSS.to);
    gl.uniform3f(loc.cool, ...SHEEN.cool);

    for (const it of items) {
      const video = isVideo(it.img) ? it.img : null;
      if (!it.tex && !video) continue;
      const f = it.frame.getBoundingClientRect();
      if (f.bottom < -h * 0.5 || f.top > h * 1.5 || !f.width || !f.height) continue;
      if (video) uploadFrame(it, video);
      if (!it.tex) continue;
      const i = it.img.getBoundingClientRect();
      const box = i.width / i.height;
      const src = isVideo(it.img) ? it.img.videoWidth / it.img.videoHeight : it.img.naturalWidth / it.img.naturalHeight;
      gl.uniform4f(loc.rect, f.left, f.top, f.width, f.height);
      gl.uniform2f(loc.frame, f.width, f.height);
      gl.uniform4f(loc.img, i.left - f.left, i.top - f.top, i.width, i.height);
      gl.uniform2f(loc.cover, Math.min(1, box / src), Math.min(1, src / box));
      gl.uniform1f(loc.radius, parseFloat(getComputedStyle(it.frame).borderTopLeftRadius) || 0);
      gl.bindTexture(gl.TEXTURE_2D, it.tex);
      gl.drawArrays(gl.TRIANGLES, 0, ROWS * 6);
    }
    show(true);
    raf = requestAnimationFrame(draw);
  };

  const wake = () => {
    if (!raf) raf = requestAnimationFrame(draw);
  };
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('resize', () => {
    lastY = window.scrollY;
    wake();
  });
  canvas.addEventListener('webglcontextlost', () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('scroll', wake);
    show(false);
    canvas.remove();
  });
}
