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
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands;
  if (brands) return brands.some((b) => b.brand === 'Chromium');
  return /Chrome\/|Edg\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent);
}

const sdRound = (px: number, py: number, bx: number, by: number, r: number) => {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

export type GlassParams = typeof NAV_GLASS;

/** displacement map for a w × h pill (css px): R/G = 0.5 ± pull along x/y */
function buildMap(w: number, h: number, band: number, P: GlassParams) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const hx = w / 2;
  const hy = h / 2;
  // a pill is rounded all the way, so its corners are always wider than the band
  const rb = Math.min(hx, hy);
  const e = 0.75;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hx;
      const py = y + 0.5 - hy;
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
      const i = (y * w + x) * 4;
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

/** fit the filter and its layer to the docked pill */
export function placeNavGlass(layer: HTMLElement, filter: SVGFilterElement, x: number, y: number, w: number, h: number) {
  const W = Math.max(2, Math.round(w));
  const H = Math.max(2, Math.round(h));
  Object.assign(layer.style, { left: `${x}px`, top: `${y}px`, width: `${W}px`, height: `${H}px` });
  fitGlassFilter(filter, W, H, NAV_GLASS);
}

/** the lens filter markup the nav and the buttons share; scales are set by fitGlassFilter */
export function glassFilterMarkup(id: string) {
  const ch = (c: string) =>
    `<feDisplacementMap data-ch="${c}" in="soft" in2="map" scale="0" xChannelSelector="R" yChannelSelector="G" result="d${c}"/>`;
  const keep = (m: string, c: string) => `<feColorMatrix in="d${c}" type="matrix" values="${m}" result="${c}"/>`;
  return (
    `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
    `<feGaussianBlur in="SourceGraphic" stdDeviation="1" result="soft"/>` +
    `<feImage x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="map"/>` +
    ch('r') + ch('g') + ch('b') +
    keep('1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', 'r') +
    keep('0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', 'g') +
    keep('0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', 'b') +
    `<feBlend in="r" in2="g" mode="screen" result="rg"/>` +
    `<feBlend in="rg" in2="b" mode="screen" result="rgb"/>` +
    `<feColorMatrix in="rgb" type="saturate" values="1.3"/>` +
    `</filter>`
  );
}

/** size a lens filter's displacement map and strengths to a W × H pill */
export function fitGlassFilter(filter: SVGFilterElement, W: number, H: number, P: GlassParams) {
  const band = Math.min(P.bevelMax, Math.max(P.bevelMin, H * P.bevel), H / 2);
  const depth = band * P.depth;
  const map = filter.querySelector('feImage')!;
  map.setAttribute('href', buildMap(W, H, band, P));
  map.setAttribute('width', String(W));
  map.setAttribute('height', String(H));
  filter.querySelector('feGaussianBlur')?.setAttribute('stdDeviation', String(P.blur));
  const k = { r: 1 - P.dispersion, g: 1, b: 1 + P.dispersion };
  filter.querySelectorAll<SVGFEDisplacementMapElement>('feDisplacementMap').forEach((d) => {
    const ch = d.dataset.ch as keyof typeof k;
    d.setAttribute('scale', String(2 * depth * k[ch]));
  });
}
