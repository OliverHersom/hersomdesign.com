/**
 * Slider panel for the secondary (outline) button: Button.astro's --btn-*
 * values on .btn--secondary, and its glass lens (button-glass.ts). A design
 * tool, not part of the site: it shows on the dev server, and on the live site
 * only with `?tune` in the URL.
 *
 * Two columns, base and hover, each with a live copy of the button (the hover
 * one held in its hover state). Changes apply to every secondary button on the
 * page and are kept in localStorage. "Copy values" puts the changed ones on the
 * clipboard, to paste back as the defaults; "Reset" drops them.
 */
import {
  SECONDARY_GLASS,
  SECONDARY_GLASS_HOVER,
  SECONDARY_GLASS_MOTION,
  retuneButtonGlass,
  addButtonGlass,
} from './button-glass';

type Kind = 'css' | 'glass' | 'glassHover' | 'glassMotion';
type Slider = { kind: Kind; key: string; label: string; unit: string; min: number; max: number; step: number };
type Side = 'base' | 'hover';

const s = (kind: Kind, key: string, label: string, unit: string, min: number, max: number, step: number): Slider => ({
  kind, key, label, unit, min, max, step,
});

const lens = (kind: 'glass' | 'glassHover') => [
  s(kind, 'bevel', 'Rim width (x button height)', '', 0, 0.6, 0.01),
  s(kind, 'bevelMin', 'Rim width at least', 'px', 0, 30, 0.5),
  s(kind, 'bevelMax', 'Rim width at most', 'px', 0, 40, 0.5),
  s(kind, 'depth', 'Refraction strength', '', 0, 3, 0.01),
  s(kind, 'dispersion', 'Colour split', '', 0, 1.5, 0.01),
  s(kind, 'soft', 'Bevel shape (round → even)', '', 0, 1, 0.01),
  s(kind, 'blur', 'Frosting', 'px', 0, 10, 0.1),
];

// the outline's look, at rest ('') or hovered ('-hover')
const ring = (h: string) => [
  s('css', `--btn-ring-w${h}`, 'Line width', 'px', 0, 4, 0.25),
  s('css', `--btn-ring-a${h}`, 'Line brightness', '', 0, 1, 0.01),
  s('css', `--btn-ring-soft${h}`, 'Line blur', 'px', 0, 4, 0.1),
  s('css', `--btn-ring-glow${h}`, 'Glow size', 'px', 0, 30, 0.5),
  s('css', `--btn-ring-glow-a${h}`, 'Glow strength', '', 0, 1, 0.01),
  s('css', `--btn-ring-in-w${h}`, 'Inner glow: depth (under the lens)', 'px', 0, 30, 0.5),
  s('css', `--btn-ring-in-blur${h}`, 'Inner glow: softness', 'px', 0, 20, 0.5),
  s('css', `--btn-ring-in-a${h}`, 'Inner glow: strength', '', 0, 1, 0.01),
];

const GROUPS:{ side: Side; title: string; sliders: Slider[] }[] = [
  {
    side: 'base',
    title: 'Fill, border & text',
    sliders: [
      s('css', '--btn-fill-a', 'White tint', '', 0, 1, 0.01),
      s('css', '--btn-border-a', 'Border strength', '', 0, 1, 0.01),
      s('css', '--btn-text-a', 'Text strength', '', 0, 1, 0.01),
    ],
  },
  {
    side: 'hover',
    title: 'Fill, border & text',
    sliders: [
      s('css', '--btn-fill-a-hover', 'White tint', '', 0, 1, 0.01),
      s('css', '--btn-border-a-hover', 'Border strength', '', 0, 1, 0.01),
      s('css', '--btn-text-a-hover', 'Text strength', '', 0, 1, 0.01),
    ],
  },
  {
    side: 'base',
    title: 'Light',
    sliders: [
      s('css', '--btn-rim', 'Top lip light: size', 'px', 0, 4, 0.5),
      s('css', '--btn-rim-a', 'Top lip light: strength', '', 0, 1, 0.01),
      s('css', '--btn-glow-y', 'Bottom glow: height', 'em', 0, 1.5, 0.005),
      s('css', '--btn-glow-blur', 'Bottom glow: softness', 'em', 0, 2, 0.005),
      s('css', '--btn-glow-a', 'Bottom glow: strength', '', 0, 1, 0.01),
    ],
  },
  {
    side: 'hover',
    title: 'Light & motion',
    sliders: [
      s('css', '--btn-glow-y-hover', 'Bottom glow: height', 'em', 0, 1.5, 0.005),
      s('css', '--btn-glow-blur-hover', 'Bottom glow: softness', 'em', 0, 2, 0.005),
      s('css', '--btn-glow-a-hover', 'Bottom glow: strength', '', 0, 1, 0.01),
      s('css', '--btn-nudge', 'Chevron moves (where there is one)', 'em', 0, 0.6, 0.005),
      s('css', '--btn-ease-t', 'Transition time', 's', 0, 1.5, 0.05),
    ],
  },
  {
    side: 'base',
    title: 'Rotating outline',
    sliders: [
      s('css', '--btn-ring-every', 'Every (the drift takes 2/3)', 's', 1, 10, 0.1),
      s('css', '--btn-ring-arc', 'Tail length (both)', 'deg', 10, 160, 1),
      s('css', '--btn-ring-head', 'Head softness (both)', 'deg', 0.5, 40, 0.5),
      s('css', '--btn-ring-in-tail', 'Inner glow trails the head (both)', 'deg', 5, 160, 1),
      s('css', '--btn-ring-taper', 'Line taper: tail width x head (both)', '', 0.05, 1, 0.01),
      ...ring(''),
    ],
  },
  { side: 'hover', title: 'Rotating outline', sliders: ring('-hover') },
  { side: 'base', title: 'Glass lens', sliders: lens('glass') },
  {
    side: 'hover',
    title: 'Glass lens',
    sliders: [s('glassMotion', 'time', 'Change time', 's', 0, 2, 0.05), ...lens('glassHover')],
  },
];

// where each kind's values live, and their name in "Copy values"
const OBJECTS: Partial<Record<Kind, [Record<string, number>, string]>> = {
  glass: [SECONDARY_GLASS, 'SECONDARY_GLASS'],
  glassHover: [SECONDARY_GLASS_HOVER, 'SECONDARY_GLASS_HOVER'],
  glassMotion: [SECONDARY_GLASS_MOTION, 'SECONDARY_GLASS_MOTION'],
};

const STORE = 'hd.button2.tune';
const id = (x: Slider) => `${x.kind}:${x.key}`;

export const secondaryTunerEnabled = () => import.meta.env.DEV || new URLSearchParams(location.search).has('tune');

/** a live copy of the page's first secondary button; held in its hover state when `hover` */
function previewButton(hover: boolean) {
  const src = document.querySelector<HTMLElement>('.btn--secondary');
  if (!src) return null;
  const btn = src.cloneNode(true) as HTMLElement;
  btn.removeAttribute('style');
  btn.removeAttribute('id');
  btn.setAttribute('tabindex', '-1');
  btn.addEventListener('click', (e) => e.preventDefault());
  btn.classList.toggle('is-hover', hover);
  const glass = btn.querySelector<HTMLElement>('[data-btn-glass]');
  glass?.removeAttribute('style');
  glass?.classList.remove('is-liquid');
  return { btn, ready: () => glass && addButtonGlass(glass) };
}

export function mountSecondaryTuner() {
  const all = GROUPS.flatMap((g) => g.sliders);
  const buttons = () => [...document.querySelectorAll<HTMLElement>('.btn--secondary')];
  const sample = buttons()[0];
  if (!sample) return;

  const defaults: Record<string, number> = Object.fromEntries(
    all.map((x) => [
      id(x),
      x.kind === 'css' ? parseFloat(getComputedStyle(sample).getPropertyValue(x.key)) || 0 : OBJECTS[x.kind]![0][x.key],
    ]),
  );

  const apply = (x: Slider, v: number | null) => {
    const val = v ?? defaults[id(x)];
    if (x.kind === 'css') {
      buttons().forEach((b) => (v === null ? b.style.removeProperty(x.key) : b.style.setProperty(x.key, `${v}${x.unit}`)));
    } else if (x.kind === 'glass' || x.kind === 'glassHover') {
      retuneButtonGlass('secondary', { [x.key]: val }, x.kind === 'glassHover');
    } else {
      OBJECTS[x.kind]![0][x.key] = val;
    }
  };

  let changed: Record<string, number> = {};
  try {
    changed = JSON.parse(localStorage.getItem(STORE) || '{}');
  } catch {
    changed = {};
  }

  const panel = document.createElement('div');
  panel.className = 'sb-tuner';
  panel.setAttribute('data-lenis-prevent', '');
  panel.innerHTML = `
    <style>
      .sb-tuner { position: fixed; left: 16px; bottom: 16px; z-index: 9999; width: min(600px, calc(100vw - 32px));
        font: 12px/1.3 system-ui, sans-serif; color: #e8e8e8; background: rgb(18 18 20 / 0.88);
        backdrop-filter: blur(12px); border: 1px solid rgb(255 255 255 / 0.12); border-radius: 12px;
        box-shadow: 0 12px 40px rgb(0 0 0 / 0.5); }
      .sb-tuner summary { padding: 10px 12px; cursor: pointer; font-weight: 600; list-style: none;
        display: flex; justify-content: space-between; }
      .sb-tuner summary::after { content: '+'; opacity: 0.6; }
      .sb-tuner details[open] > summary::after { content: '–'; }
      .sb-tuner .sb-body { max-height: 75vh; overflow: auto; padding: 0 12px 12px; }
      .sb-tuner .sb-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
      .sb-tuner .sb-col > h3 { margin: 4px 0 8px; font-size: 13px; font-weight: 600; }
      /* something behind the button for the glass to bend, like the page */
      .sb-tuner .sb-preview { position: sticky; top: 0; z-index: 1; display: flex; justify-content: center;
        align-items: center; height: 84px; margin-bottom: 4px; border-radius: 10px; font: 16px/1 var(--font-sans);
        background:
          repeating-linear-gradient(115deg, rgb(255 255 255 / 0.07) 0 2px, transparent 2px 14px),
          radial-gradient(60% 120% at 25% 20%, #6d4bd8, transparent 70%),
          radial-gradient(60% 120% at 80% 90%, #2c66d9, transparent 70%),
          #0b0b10; }
      .sb-tuner h4 { margin: 12px 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em;
        opacity: 0.55; font-weight: 600; }
      .sb-tuner label { display: block; margin: 0 0 8px; }
      .sb-tuner .sb-row { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 2px; }
      .sb-tuner output { font-variant-numeric: tabular-nums; opacity: 0.7; white-space: nowrap; }
      .sb-tuner .is-changed output { color: #9cc4ff; opacity: 1; }
      .sb-tuner input[type=range] { width: 100%; margin: 0; accent-color: #8fb6ff; }
      .sb-tuner .sb-actions { display: flex; gap: 8px; margin-top: 12px; }
      .sb-tuner .sb-actions button { flex: 1; padding: 7px 0; border-radius: 8px; border: 1px solid rgb(255 255 255 / 0.18);
        background: rgb(255 255 255 / 0.06); color: inherit; font: inherit; cursor: pointer; }
      .sb-tuner .sb-actions button:hover { background: rgb(255 255 255 / 0.14); }
    </style>
    <details>
      <summary>Secondary button settings</summary>
      <div class="sb-body"><div class="sb-cols"></div></div>
    </details>`;
  const body = panel.querySelector<HTMLElement>('.sb-body')!;
  const cols = panel.querySelector<HTMLElement>('.sb-cols')!;
  const previews: { ready: () => unknown }[] = [];
  const column = {} as Record<Side, HTMLElement>;
  (['base', 'hover'] as Side[]).forEach((side) => {
    const col = document.createElement('div');
    col.className = 'sb-col';
    col.innerHTML = `<h3>${side === 'base' ? 'Base' : 'Hover (held)'}</h3><div class="sb-preview"></div>`;
    const p = previewButton(side === 'hover');
    if (p) {
      col.querySelector('.sb-preview')!.append(p.btn);
      previews.push(p);
    }
    cols.append(col);
    column[side] = col;
  });

  const decimals = (x: Slider) => (x.step >= 1 ? 0 : x.step >= 0.1 ? 1 : x.step >= 0.01 ? 2 : 3);
  const fmt = (x: Slider, v: number) => `${v.toFixed(decimals(x))}${x.unit}`;
  type Row = { x: Slider; input: HTMLInputElement; out: HTMLOutputElement; row: HTMLElement };
  const rows: Row[] = [];

  const show = ({ x, input, out, row }: Row) => {
    const has = id(x) in changed;
    const v = has ? changed[id(x)] : defaults[id(x)];
    apply(x, has ? v : null);
    input.value = String(v);
    out.textContent = fmt(x, v);
    row.classList.toggle('is-changed', has);
  };

  for (const g of GROUPS) {
    const target = column[g.side];
    const h = document.createElement('h4');
    h.textContent = g.title;
    target.append(h);
    for (const x of g.sliders) {
      const row = document.createElement('label');
      row.innerHTML = `<div class="sb-row"><span></span><output></output></div>
        <input type="range" min="${x.min}" max="${x.max}" step="${x.step}">`;
      row.querySelector('span')!.textContent = x.label;
      const input = row.querySelector('input')!;
      const out = row.querySelector('output')!;
      const r: Row = { x, input, out, row };
      input.addEventListener('input', () => {
        const v = Number(input.value);
        if (Math.abs(v - defaults[id(x)]) < x.step / 2) delete changed[id(x)];
        else changed[id(x)] = v;
        localStorage.setItem(STORE, JSON.stringify(changed));
        show(r);
      });
      rows.push(r);
      target.append(row);
    }
  }

  const actions = document.createElement('div');
  actions.className = 'sb-actions';
  actions.innerHTML = '<button type="button" data-copy>Copy values</button><button type="button" data-reset>Reset</button>';
  body.append(actions);

  actions.querySelector<HTMLButtonElement>('[data-copy]')!.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const lines = all
      .filter((x) => id(x) in changed)
      .map((x) => {
        const v = changed[id(x)].toFixed(decimals(x));
        return x.kind === 'css' ? `${x.key}: ${v}${x.unit};` : `${OBJECTS[x.kind]![1]}.${x.key} = ${v}`;
      });
    const text = `/* secondary button */\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
    } catch {
      console.log('[secondary button tuning]\n' + text);
      btn.textContent = 'See console';
    }
    setTimeout(() => (btn.textContent = 'Copy values'), 1400);
  });

  actions.querySelector<HTMLButtonElement>('[data-reset]')!.addEventListener('click', () => {
    changed = {};
    localStorage.removeItem(STORE);
    rows.forEach(show);
  });

  document.body.append(panel);
  rows.forEach(show);
  // the previews get their lens once the panel is first opened (it needs a size)
  const details = panel.querySelector('details')!;
  details.addEventListener('toggle', () => details.open && previews.splice(0).forEach((p) => p.ready()));
}
