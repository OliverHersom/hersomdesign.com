/**
 * The mission statement as a thing in the water world (portal-world.ts):
 * its lines, set in the site's font on a plane hanging in the air over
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
 *  unfilled part shows; weight: the font's (400 regular, 500 medium: the
 *  site loads those two); px: the size the text is drawn at (sharpness).
 *  under: the ring's part below the water surface (y 0), seen through the
 *  water: light is how far its ink lifts towards color, alpha how strongly
 *  it shows, blur its softness at the surface and blurDepth how much
 *  softer it gets per world unit deeper. */
export const STATEMENT_LOOK = {
  radius: 1.65,
  line: 0.014,
  textWidth: 0.88,
  ink: '#16161a',
  track: 0.3,
  weight: 500,
  px: 120,
  under: {
    color: '#e4ebf7',
    light: 0.45,
    alpha: 0.75,
    blur: 0.007,
    blurDepth: 0.12,
  },
};

const ringFrag = /* glsl */ `
  uniform float uR;
  uniform float uLine;
  uniform float uFill;   // 0 empty … 1 full, from the top, clockwise
  uniform float uTrack;
  uniform float uOpacity;
  uniform vec3 uInk;     // linear: the scene's output pass encodes it
  uniform float uSize;   // the plane's width, world units
  uniform float uUnder;  // 0: the part above the water, 1: the part below
  uniform vec3 uUnderColor;
  uniform vec4 uUnderLook; // light, alpha, blur, blurDepth
  varying vec2 vUv;
  varying float vWorldY;
  void main() {
    // each half draws only its own side of the water surface (y 0)
    if (uUnder < 0.5 ? vWorldY < 0.0 : vWorldY >= 0.0) discard;
    vec2 q = (vUv - 0.5) * uSize;
    float r = length(q);
    float aa = fwidth(r);
    // below the water: softer the deeper it goes
    float soft = aa + uUnder * (uUnderLook.z + -vWorldY * uUnderLook.w);
    float line = 1.0 - smoothstep(uLine * 0.5 - soft, uLine * 0.5 + soft, abs(r - uR));
    line *= mix(1.0, uUnderLook.y * clamp((uLine + 2.0 * aa) / (uLine + soft), 0.6, 1.0), uUnder);
    float a = atan(q.x, q.y); // 0 at the top, growing clockwise
    float at = (a < 0.0 ? a + 6.2831853 : a) / 6.2831853;
    float filled = 1.0 - smoothstep(uFill - 0.002, uFill, at);
    float alpha = line * mix(uTrack, 1.0, filled * step(0.0005, uFill)) * uOpacity;
    vec3 ink = mix(uInk, uUnderColor, uUnder * uUnderLook.x);
    gl_FragColor = vec4(ink, alpha);
  }
`;

const ringVert = /* glsl */ `
  varying vec2 vUv;
  varying float vWorldY;
  void main() {
    vUv = uv;
    vWorldY = (modelMatrix * vec4(position, 1.0)).y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export async function createStatement(renderer: THREE.WebGLRenderer, lines: string[], fontFamily: string) {
  const L = STATEMENT_LOOK;

  // ---- the text, drawn once onto a canvas ----
  const font = `${L.weight} ${L.px}px ${fontFamily}`;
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
  const underColor = new THREE.Color(L.under.color);
  const makeRingMat = (under: boolean) => new THREE.ShaderMaterial({
    uniforms: {
      uUnder: { value: under ? 1 : 0 },
      uUnderColor: { value: new THREE.Vector3(underColor.r, underColor.g, underColor.b) },
      uUnderLook: { value: new THREE.Vector4(L.under.light, L.under.alpha, L.under.blur, L.under.blurDepth) },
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
    // the part below the surface shows through the water, so the water
    // (opaque, drawn first) must not hide it
    depthTest: !under,
    toneMapped: false,
  });
  const ringMat = makeRingMat(false);
  const underMat = makeRingMat(true);
  const ringGeo = new THREE.PlaneGeometry(size, size);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 1;
  const ringUnder = new THREE.Mesh(ringGeo, underMat);
  ringUnder.renderOrder = 1;
  ring.add(ringUnder);

  const group = new THREE.Group();
  group.add(ring, text);

  return {
    group,
    /** fill: the ring, 0..1; textAlpha, ringAlpha: how much each shows */
    update(fill: number, textAlpha: number, ringAlpha: number) {
      for (const m of [ringMat, underMat]) {
        m.uniforms.uFill.value = fill;
        m.uniforms.uOpacity.value = ringAlpha;
      }
      textMat.opacity = textAlpha;
      text.visible = textAlpha > 0.002;
      ring.visible = ringAlpha > 0.002;
      return text.visible || ring.visible;
    },
  };
}
