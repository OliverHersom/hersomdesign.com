// Fluid type: min at 375 → Figma size at 1440 → grows with the layout to 1920, then stops.
const VMIN = 375, VDES = 1440, VMAX = 1920;
const r = (n, d = 4) => +n.toFixed(d);
const steps = [
  ['display', 56, 140, 'Display — "Recent Work" 140'],
  ['h1', 40, 72, 'Heading/H1 72'],
  ['h2', 36, 56, 'Heading/H2 56'],
  ['h3', 28, 36, 'Heading/H3 36'],
  ['h4', 20, 24, 'Heading/H4 24'],
  ['label', 17, 20, 'Label / nav / cursor 20'],
  ['p-md', 16, 18, 'Paragraph/Medium 18'],
  ['p-sm', 16, 16, 'Paragraph/Small 16 (never below 16px)'],
  ['xs', 11, 12, 'Micro 12 (nav count)'],
];
for (const [name, min, max, note] of steps) {
  const slope = (max - min) / (VDES - VMIN); // px per px
  const icpt = min - slope * VMIN; // px
  const seg1 = slope ? `${r(icpt / 16)}rem + ${r(slope * 100)}vw` : `${r(min / 16)}rem`;
  const seg2 = `${r((max / VDES) * 100)}vw`;
  const cap = r((max * VMAX) / VDES / 16);
  console.log(`  /* ${note}: ${min}px @${VMIN} → ${max}px @${VDES} → ${r((max * VMAX) / VDES, 1)}px max */`);
  console.log(`  --text-${name}: clamp(${r(min / 16)}rem, max(${seg1}, ${seg2}), ${cap}rem);`);
}
