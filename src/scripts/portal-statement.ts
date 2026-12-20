/**
 * The mission statement as a thing in the water world (portal-world.ts):
 * its six lines, set in the site's font on a plane hanging in the air over
 * the channel, inside a thin ring that fills as the page scrolls. The camera
 * flies towards it through the fog, then through the ring.
 *
 * It lives in the water scene itself, floating just above the surface, so
 * the water reflects it.
 */
import * as THREE from 'three';

/** How it looks. radius: the ring's, in world units; line: its width;
 *  textWidth: the longest line's width, as a share of the ring's diameter;
 *  ink: its colour (the page's dark ink); track: how strongly the ring's
 *  unfilled part shows; px: the size the text is drawn at (sharpness). */
export const STATEMENT_LOOK = {
  radius: 1.5,
  line: 0.014,
  textWidth: 0.8,
  ink: '#16161a',
  track: 0.3,
  px: 120,
};

const ringFrag = /* glsl */ `
  uniform float uR;
  uniform float uLine;
  uniform float uFill;   // 0 empty … 1 full, from the top, clockwise
  uniform float uTrack;
  uniform float uOpacity;
  uniform vec3 uInk;     // linear: the scene's output pass encodes it
  uniform float uSize;   // the plane's width, world units
  varying vec2 vUv;
  void main() {
    vec2 q = (vUv - 0.5) * uSize;
    float r = length(q);
    float aa = fwidth(r);
    float line = 1.0 - smoothstep(uLine * 0.5 - aa, uLine * 0.5 + aa, abs(r - uR));
    float a = atan(q.x, q.y); // 0 at the top, growing clockwise
    float at = (a < 0.0 ? a + 6.2831853 : a) / 6.2831853;
    float filled = 1.0 - smoothstep(uFill - 0.002, uFill, at);
    float alpha = line * mix(uTrack, 1.0, filled * step(0.0005, uFill)) * uOpacity;
    gl_FragColor = vec4(uInk, alpha);
  }
`;

const ringVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export async function createStatement(renderer: THREE.WebGLRenderer, lines: string[], fontFamily: string) {
  const L = STATEMENT_LOOK;

  // ---- the text, drawn once onto a canvas ----
  const font = `400 ${L.px}px ${fontFamily}`;
  try {
    await document.fonts.load(font, lines.join(' '));
  } catch {
    /* fall back to whatever font is there */
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const setFont = () => {
    ctx.font = font;
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${(-0.02 * L.px).toFixed(1)}px`;
  };
  setFont();
  const lineH = L.px * 1.12;
  const pad = Math.ceil(L.px * 0.2);
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  canvas.width = Math.ceil(widest + pad * 2);
  canvas.height = Math.ceil(lineH * lines.length + pad * 2);
  setFont(); // resizing the canvas resets it
  ctx.fillStyle = L.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, canvas.width / 2, pad + lineH * (i + 0.5)));

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const textMat = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  // the plane's width: the longest line spans textWidth of the ring
  const w = (2 * L.radius * L.textWidth * canvas.width) / (widest || 1);
  const text = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * canvas.height) / canvas.width), textMat);
  text.renderOrder = 2;

  // ---- the ring ----
  const ink = new THREE.Color(L.ink);
  const size = 2 * L.radius + L.line * 4;
  const ringMat = new THREE.ShaderMaterial({
    uniforms: {
      uR: { value: L.radius },
      uLine: { value: L.line },
      uFill: { value: 0 },
      uTrack: { value: L.track },
      uOpacity: { value: 0 },
      uInk: { value: new THREE.Vector3(ink.r, ink.g, ink.b) },
      uSize: { value: size },
    },
    vertexShader: ringVert,
    fragmentShader: ringFrag,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(size, size), ringMat);
  ring.renderOrder = 1;

  const group = new THREE.Group();
  group.add(ring, text);

  return {
    group,
    /** fill: the ring, 0..1; textAlpha, ringAlpha: how much each shows */
    update(fill: number, textAlpha: number, ringAlpha: number) {
      ringMat.uniforms.uFill.value = fill;
      ringMat.uniforms.uOpacity.value = ringAlpha;
      textMat.opacity = textAlpha;
      text.visible = textAlpha > 0.002;
      ring.visible = ringAlpha > 0.002;
      return text.visible || ring.visible;
    },
  };
}
