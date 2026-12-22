/**
 * Liquid glass for the docked nav pill.
 *
 * The page's glass (glass.ts) refracts an image in WebGL; the nav has to bend
 * whatever scrolls by underneath it, so this is the same lens done with
 * `backdrop-filter: url(#nav-glass)`: an SVG filter whose displacement map is
 * the pill's bevel. Inside a band along the rim the backdrop is pulled in from
 * further inside (strongest at the lip, same circular/soft profile), and red,
 * green and blue are displaced by different amounts, so the rim splits into a
 * rainbow fringe while the middle stays clear.
 *
 * Only Chromium renders SVG filters in backdrop-filter; elsewhere (and for
 * reduced motion) the frosted pill stays as it was.
 */
export const NAV_GLASS = {
  bevel: 0.205, // rim band, of the pill height (clamped below)
  bevelMin: 25, // px
  bevelMax: 27, // px
  depth: 0.6, // inward pull at the very edge, of the band width
  dispersion: 0.78, // red bends (1 - d) as far as green, blue (1 + d)
  soft: 0.43, // 0: circular bevel, 1: even ramp
  blur: 2.6, // px: a light frosting on what is behind, before it is bent
};

export function supportsNavGlass() {
  // dev only: ?noglass shows what Safari and Firefox get
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('noglass')) return false;
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands;
  if (brands) return brands.some((b) => b.brand === 'Chromium');
  return /Chrome\/|Edg\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent);
}

const sdRound = (px: number, py: number, bx: number, by: number, r: number) => {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

/** radius: corner radius in px, for a lens on a card; leave out for a pill */
export type GlassParams = typeof NAV_GLASS & { radius?: number };

/** The map is drawn at the screen's pixel density (up to this), so on a
 *  high-DPI screen the bend changes in fine steps, not CSS-pixel ones. */
const MAP_MAX_DPR = 2;

/** feDisplacementMap doesn't smooth its samples: a sharp backdrop comes out
 *  stair-stepped along the rim. It is always softened at least this much
 *  (px) before it is bent; lenses with frosting of their own use theirs. */
export const MIN_SOFT = 0.6;

/** colours are a little richer through the glass */
export const SATURATE = 1.3;

/** displacement map for a w × h pill (css px): R/G = 0.5 ± pull along x/y */
function buildMap(w: number, h: number, band: number, P: GlassParams) {
  const s = Math.min(MAP_MAX_DPR, Math.max(1, window.devicePixelRatio || 1));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(c.width, c.height);
  const hx = w / 2;
  const hy = h / 2;
  // a pill is rounded all the way; a card (P.radius) only at its corners. The
  // bevel is measured on a shape rounded at least as wide as the band, so the
  // contours don't crease along the diagonals.
  const rb = Math.min(hx, hy, Math.max(P.radius ?? Infinity, band));
  const e = 0.75;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      // css px from the centre (the map's pixels are 1/s of one)
      const px = (x + 0.5) / s - hx;
      const py = (y + 0.5) / s - hy;
      const db = sdRound(px, py, hx, hy, rb);
      let nx = sdRound(px + e, py, hx, hy, rb) - sdRound(px - e, py, hx, hy, rb);
      let ny = sdRound(px, py + e, hx, hy, rb) - sdRound(px, py - e, hx, hy, rb);
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl;
      ny /= nl;
      const rim = 1 - Math.min(1, Math.max(0, -db / band));
      const circ = 1 - Math.sqrt(Math.max(1 - rim * rim, 0));
      const even = rim * rim * (3 - 2 * rim);
      const bend = circ + (even - circ) * P.soft;
      const i = (y * c.width + x) * 4;
      // sample further inside: offset = -n · bend (scale carries the px)
      img.data[i] = Math.round(255 * (0.5 - 0.5 * nx * bend));
      img.data[i + 1] = Math.round(255 * (0.5 - 0.5 * ny * bend));
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

/** a lens shape at its own size: what a filter blends from or to */
export type GlassShapeAt = { w: number; h: number; P: GlassParams };

/** build a filter's two lens shapes, each at its own size (the nav: the pill
 *  and the open menu card); stretchGlassMaps lays both over the size between */
export function fitGlassShapes(filter: SVGFilterElement, A: GlassShapeAt, B: GlassShapeAt) {
  const imgs = filter.querySelectorAll('feImage');
  [A, B].forEach((s, i) => {
    const W = Math.max(2, Math.round(s.w));
    const H = Math.max(2, Math.round(s.h));
    imgs[i]?.setAttribute('href', buildMap(W, H, bandOf(s.P, H), s.P));
  });
}

/** lay a filter's lens shapes over a W × H box (stretched between their sizes) */
export function stretchGlassMaps(filter: SVGFilterElement, W: number, H: number) {
  filter.querySelectorAll('feImage').forEach((img) => {
    img.setAttribute('width', String(Math.max(2, Math.round(W))));
    img.setAttribute('height', String(Math.max(2, Math.round(H))));
  });
}

/** the lens filter markup the nav and the buttons share; scales are set by fitGlassFilter */
export function glassFilterMarkup(id: string) {
  const ch = (c: string) =>
    `<feDisplacementMap data-ch="${c}" in="soft" in2="map" scale="0" xChannelSelector="R" yChannelSelector="G" result="d${c}"/>`;
  const keep = (m: string, c: string) => `<feColorMatrix in="d${c}" type="matrix" values="${m}" result="${c}"/>`;
  return (
    `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
    `<feGaussianBlur in="SourceGraphic" stdDeviation="1" result="soft"/>` +
    // two lens shapes, blended (mixGlass): the buttons' rest and hover lenses
    `<feImage x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="mapA"/>` +
    `<feImage x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="mapB"/>` +
    `<feComposite in="mapA" in2="mapB" operator="arithmetic" k1="0" k2="1" k3="0" k4="0" result="map"/>` +
    ch('r') + ch('g') + ch('b') +
    keep('1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', 'r') +
    keep('0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', 'g') +
    keep('0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', 'b') +
    `<feBlend in="r" in2="g" mode="screen" result="rg"/>` +
    `<feBlend in="rg" in2="b" mode="screen" result="rgb"/>` +
    `<feColorMatrix in="rgb" type="saturate" values="${SATURATE}"/>` +
    `</filter>`
  );
}

export const bandOf = (P: GlassParams, H: number) => Math.min(P.bevelMax, Math.max(P.bevelMin, H * P.bevel), H / 2);

/** size a lens filter's displacement map and strengths to a W × H pill */
export function fitGlassFilter(filter: SVGFilterElement, W: number, H: number, P: GlassParams) {
  fitGlassMaps(filter, W, H, P, P);
  mixGlass(filter, 0, P, P, H);
}

/** build both lens shapes of a filter: A (t = 0) and B (t = 1) */
export function fitGlassMaps(filter: SVGFilterElement, W: number, H: number, A: GlassParams, B: GlassParams) {
  // (fitGlassShapes builds them at sizes of their own)
  const mapA = buildMap(W, H, bandOf(A, H), A);
  filter.querySelectorAll('feImage').forEach((img, i) => {
    img.setAttribute('href', i === 0 || A === B ? mapA : buildMap(W, H, bandOf(B, H), B));
    img.setAttribute('width', String(W));
    img.setAttribute('height', String(H));
  });
}

/** blend a filter between lens A (t = 0) and B (t = 1): shape, strength,
 *  colour split and frosting */
export function mixGlass(filter: SVGFilterElement, t: number, A: GlassParams, B: GlassParams, H: number) {
  const mix = (a: number, b: number) => a + (b - a) * t;
  const mixComp = filter.querySelector('feComposite');
  mixComp?.setAttribute('k2', String(1 - t));
  mixComp?.setAttribute('k3', String(t));
  filter.querySelector('feGaussianBlur')?.setAttribute('stdDeviation', String(Math.max(MIN_SOFT, mix(A.blur, B.blur))));
  const depth = mix(bandOf(A, H) * A.depth, bandOf(B, H) * B.depth);
  const disp = mix(A.dispersion, B.dispersion);
  const k = { r: 1 - disp, g: 1, b: 1 + disp };
  filter.querySelectorAll<SVGFEDisplacementMapElement>('feDisplacementMap').forEach((d) => {
    const ch = d.dataset.ch as keyof typeof k;
    d.setAttribute('scale', String(2 * depth * k[ch]));
  });
}
