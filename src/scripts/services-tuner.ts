/**
 * Slider panel for the Services ring (Services.astro, services.ts). A design
 * tool, not part of the site: it shows on the dev server, and on the live
 * site only with `?tune` in the URL.
 *
 * Every slider is one of the section's --sv-* settings, set inline on the
 * section, so it applies at once. The wide layout and the portrait / phone
 * layout keep their own values (the panel works on whichever is showing).
 * They are kept in localStorage; "Copy CSS" puts the changed ones on the
 * clipboard as CSS lines to paste into Services.astro, "Reset" drops them.
 */

type Slider = {
  prop: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  /** current value in `unit` when the CSS value is not a plain number of it */
  measure?: (root: HTMLElement) => number;
};

const GROUPS: { title: string; sliders: Slider[] }[] = [
  {
    title: 'Ring',
    sliders: [
      { prop: '--sv-r', label: 'Radius (inner edge of the text)', unit: 'vh', min: 8, max: 60, step: 0.5,
        measure: (root) => ((root.querySelector<HTMLElement>('[data-sv-probe]')?.offsetWidth ?? 0) / innerHeight) * 100 },
      { prop: '--sv-cx', label: 'Centre: across', unit: 'vw', min: -60, max: 50, step: 0.5 },
      { prop: '--sv-cy', label: 'Centre: up / down', unit: '%', min: 10, max: 90, step: 0.5 },
      { prop: '--sv-step', label: 'Spacing between services (°)', unit: '', min: 2, max: 16, step: 0.1 },
      { prop: '--sv-fade-from', label: 'Fade starts (° from the front)', unit: '', min: 20, max: 150, step: 1 },
      { prop: '--sv-fade-to', label: 'Fully faded (° from the front)', unit: '', min: 30, max: 180, step: 1 },
      { prop: '--sv-edge-fade', label: 'Fade at top & bottom of screen', unit: 'vh', min: 0, max: 50, step: 0.5 },
    ],
  },
  {
    title: 'Text',
    sliders: [
      { prop: '--sv-fs', label: 'Text size', unit: 'px', min: 8, max: 40, step: 0.5,
        measure: (root) => parseFloat(getComputedStyle(root.querySelector('.sv_list') ?? root).fontSize) },
      { prop: '--sv-front', label: 'Front service size', unit: '', min: 1, max: 2, step: 0.01 },
      { prop: '--sv-dim', label: 'Brightness of the others', unit: '', min: 0, max: 1, step: 0.01 },
      { prop: '--sv-light-reach', label: 'Glow around the front (services)', unit: '', min: 0.5, max: 10, step: 0.1 },
      { prop: '--sv-copy-x', label: 'Copy starts at', unit: 'vw', min: 30, max: 80, step: 0.5 },
    ],
  },
  {
    title: 'Scene & scroll',
    sliders: [
      { prop: '--sv-logo', label: 'Logo size (x fit to ring)', unit: '', min: 0.3, max: 4, step: 0.01 },
      { prop: '--sv-logo-x', label: 'Logo across (from ring centre)', unit: 'vw', min: -40, max: 80, step: 0.5 },
      { prop: '--sv-logo-y', label: 'Logo up / down (from ring centre)', unit: 'vh', min: -50, max: 50, step: 0.5 },
      { prop: '--sv-blur', label: 'Background blur (hero 3.5)', unit: '', min: 0, max: 20, step: 0.1 },
      { prop: '--sv-length', label: 'Section length (scroll)', unit: 'vh', min: 150, max: 900, step: 10 },
    ],
  },
];

const NARROW = '(max-aspect-ratio: 1/1), (max-width: 899px)';
const storeKey = () => `hd.services.tune.${matchMedia(NARROW).matches ? 'narrow' : 'wide'}`;

export const servicesTunerEnabled = () => import.meta.env.DEV || new URLSearchParams(location.search).has('tune');

const load = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(storeKey()) || '{}');
  } catch {
    return {};
  }
};

export function mountServicesTuner(root: HTMLElement) {
  const all = GROUPS.flatMap((g) => g.sliders);
  const apply = (s: Slider, v: number) => root.style.setProperty(s.prop, `${v}${s.unit}`);
  const notify = () => root.dispatchEvent(new Event('sv:tune'));

  let changed: Record<string, number> = {};
  let defaults: Record<string, number> = {};

  // the CSS value of a setting, with nothing set inline
  const readDefault = (s: Slider) => {
    const inline = root.style.getPropertyValue(s.prop);
    root.style.removeProperty(s.prop);
    const raw = getComputedStyle(root).getPropertyValue(s.prop).trim();
    const plain = new RegExp(`^-?[\\d.]+${s.unit.replace('%', '\\%')}$`).test(raw);
    const v = plain ? parseFloat(raw) : (s.measure?.(root) ?? parseFloat(raw));
    if (inline) root.style.setProperty(s.prop, inline);
    return Math.round(v / s.step) * s.step;
  };

  const panel = document.createElement('div');
  panel.className = 'sv-tuner';
  panel.setAttribute('data-lenis-prevent', '');
  panel.innerHTML = `
    <style>
      .sv-tuner { position: fixed; left: 16px; bottom: 16px; z-index: 9999; width: 290px;
        font: 12px/1.3 system-ui, sans-serif; color: #e8e8e8; background: rgb(18 18 20 / 0.88);
        backdrop-filter: blur(12px); border: 1px solid rgb(255 255 255 / 0.12); border-radius: 12px;
        box-shadow: 0 12px 40px rgb(0 0 0 / 0.5); }
      .sv-tuner summary { padding: 10px 12px; cursor: pointer; font-weight: 600; list-style: none;
        display: flex; justify-content: space-between; gap: 8px; }
      .sv-tuner summary small { font-weight: 400; opacity: 0.55; margin-right: auto; }
      .sv-tuner summary::after { content: '+'; opacity: 0.6; }
      .sv-tuner details[open] > summary::after { content: '–'; }
      .sv-tuner .sv-body { max-height: 70vh; overflow: auto; padding: 0 12px 12px; }
      .sv-tuner h4 { margin: 12px 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em;
        opacity: 0.55; font-weight: 600; }
      .sv-tuner label { display: block; margin: 0 0 8px; }
      .sv-tuner .sv-row { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 2px; }
      .sv-tuner output { font-variant-numeric: tabular-nums; opacity: 0.7; white-space: nowrap; }
      .sv-tuner .is-changed output { color: #9cc4ff; opacity: 1; }
      .sv-tuner input[type=range] { width: 100%; margin: 0; accent-color: #8fb6ff; }
      .sv-tuner .sv-actions { display: flex; gap: 8px; margin-top: 12px; }
      .sv-tuner button { flex: 1; padding: 7px 0; border-radius: 8px; border: 1px solid rgb(255 255 255 / 0.18);
        background: rgb(255 255 255 / 0.06); color: inherit; font: inherit; cursor: pointer; }
      .sv-tuner button:hover { background: rgb(255 255 255 / 0.14); }
    </style>
    <details>
      <summary>Services ring <small data-mode></small></summary>
      <div class="sv-body"></div>
    </details>`;
  const body = panel.querySelector<HTMLElement>('.sv-body')!;
  const modeLabel = panel.querySelector<HTMLElement>('[data-mode]')!;
  const decimals = (s: Slider) => (s.step >= 1 ? 0 : s.step >= 0.1 ? 1 : 2);
  const fmt = (s: Slider, v: number) => `${v.toFixed(decimals(s))}${s.unit}`;
  const rows: { s: Slider; input: HTMLInputElement; out: HTMLOutputElement; row: HTMLElement }[] = [];

  for (const g of GROUPS) {
    const h = document.createElement('h4');
    h.textContent = g.title;
    body.append(h);
    for (const s of g.sliders) {
      const row = document.createElement('label');
      row.innerHTML = `<div class="sv-row"><span></span><output></output></div>
        <input type="range" min="${s.min}" max="${s.max}" step="${s.step}">`;
      row.querySelector('span')!.textContent = s.label;
      const input = row.querySelector('input')!;
      const out = row.querySelector('output')!;
      input.addEventListener('input', () => {
        const v = Number(input.value);
        apply(s, v);
        out.textContent = fmt(s, v);
        if (Math.abs(v - defaults[s.prop]) < s.step / 2) {
          delete changed[s.prop];
          root.style.removeProperty(s.prop);
        } else changed[s.prop] = v;
        row.classList.toggle('is-changed', s.prop in changed);
        localStorage.setItem(storeKey(), JSON.stringify(changed));
        notify();
      });
      rows.push({ s, input, out, row });
      body.append(row);
    }
  }

  // (re)load for the layout that is showing: its CSS defaults, then its saved values
  const sync = () => {
    all.forEach((s) => root.style.removeProperty(s.prop));
    defaults = Object.fromEntries(all.map((s) => [s.prop, readDefault(s)]));
    changed = load();
    Object.entries(changed).forEach(([prop, v]) => {
      const s = all.find((x) => x.prop === prop);
      if (s) apply(s, v);
    });
    rows.forEach(({ s, input, out, row }) => {
      const v = changed[s.prop] ?? defaults[s.prop];
      input.value = String(v);
      out.textContent = fmt(s, v);
      row.classList.toggle('is-changed', s.prop in changed);
    });
    modeLabel.textContent = matchMedia(NARROW).matches ? 'portrait / phone' : 'wide';
    notify();
  };

  const actions = document.createElement('div');
  actions.className = 'sv-actions';
  actions.innerHTML = '<button type="button" data-copy>Copy CSS</button><button type="button" data-reset>Reset</button>';
  body.append(actions);

  actions.querySelector<HTMLButtonElement>('[data-copy]')!.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const lines = Object.entries(changed).map(([prop, v]) => {
      const s = all.find((x) => x.prop === prop)!;
      return `${prop}: ${v.toFixed(decimals(s))}${s.unit};`;
    });
    const text = `/* ${modeLabel.textContent} */\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
    } catch {
      console.log('[services tuning]\n' + text);
      btn.textContent = 'See console';
    }
    setTimeout(() => (btn.textContent = 'Copy CSS'), 1400);
  });

  actions.querySelector<HTMLButtonElement>('[data-reset]')!.addEventListener('click', () => {
    localStorage.removeItem(storeKey());
    sync();
  });

  document.body.append(panel);
  // fonts change the measured text size; the layout switch changes everything
  document.fonts.ready.then(sync);
  matchMedia(NARROW).addEventListener('change', sync);
  sync();
}
