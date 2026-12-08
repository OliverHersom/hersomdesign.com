/**
 * How the Services list makes room for the scene's glass logo.
 *
 * The logo sits on the centre of the screen and its size follows the
 * viewport height (measured: ~0.24vh tall, ~0.3vh wide), so everything here
 * is in viewport-height units, not font units. Fitted to Figma at 1440 x 900:
 * the list starts just inside the logo's right edge, the row on the centre
 * line is pushed out 86px (0.096vh), its neighbours 69 / 51 / 17px, and the
 * text runs from 10% white to white across the logo's height.
 *
 *  - side: there is room beside the logo; rows bow out sideways around it.
 *  - part: no room beside it (portrait / phones); the list parts vertically
 *    around it, and the row crossing the gap fades while it sweeps through.
 */
// The logo now runs at scale 0.16 (was 0.22 when fitted to Figma), so the
// clearance values are the Figma fit x 0.73: logo ~0.22vh wide, ~0.175vh tall.
export const ARC = {
  indent: 0.07, // vh: sideways push at the centre line
  reach: 0.11, // vh: gaussian width of that push
  lightReach: 0.24, // vh: from the centre line to 10% white
  gap: 0.115, // vh: half the vertical gap in "part" mode (logo half-height ~0.09 + air)
};

const smooth = (t: number) => t * t * (3 - 2 * t);

/** `dy`: a row's centre minus the screen's centre, px; `vh`: viewport height, px */
export function arcAt(dy: number, vh: number, mode: 'side' | 'part', rowH: number) {
  const light = smooth(Math.max(0, 1 - Math.abs(dy) / (ARC.lightReach * vh)));
  if (mode === 'side') {
    return { x: ARC.indent * vh * Math.exp(-((dy / (ARC.reach * vh)) ** 2)), y: 0, fade: 1, light };
  }
  // part: y' = y + H·tanh(y / R). The half above the centre moves up by H,
  // the half below down by H, so rows only ever spread (never pile up); the
  // row crossing the centre sweeps through the gap and fades over the logo.
  const H = ARC.gap * vh;
  const shift = H * Math.tanh(dy / (0.6 * rowH));
  const at = Math.abs(dy + shift); // where the row lands, from the centre
  const fade = smooth(Math.min(1, Math.max(0, (at - 0.55 * H) / (0.45 * H))));
  return { x: 0, y: shift, fade, light };
}

/** the still for the markup (no JS): rows from the middle row, in em at the large list size */
export function stillAt(rows: number) {
  const d = Math.abs(rows);
  const x = 1.1 * Math.exp(-((d / 1.4) ** 2));
  const light = smooth(Math.max(0, 1 - d / 2.6));
  return { x, light };
}
