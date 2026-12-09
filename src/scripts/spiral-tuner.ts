/**
 * Slider panel for the CTA spiral (spiral.js). A design tool, not part of
 * the site: it shows on the dev server, and on the live site only with
 * `?tune` in the URL. Changes apply instantly and are kept in localStorage,
 * so they survive reloads; "Copy" puts the changed values on the clipboard
 * (to paste back into the defaults), "Reset" drops them.
 */

type Spiral = { options: Record<string, number>; set(key: string, value: number): void };

const STORE = 'hd.spiral.tune';

type Slider = { key: string; label: string; min: number; max: number; step: number };
const GROUPS: { title: string; sliders: Slider[] }[] = [
  {
    title: 'Caustics',
    sliders: [
      { key: 'leaks', label: 'Strength', min: 0, max: 3, step: 0.01 },
      { key: 'rippleSharp', label: 'Line sharpness', min: 1, max: 20, step: 0.1 },
      { key: 'rippleShadow', label: 'Shadow between lines', min: 0, max: 1, step: 0.01 },
      { key: 'rippleRound', label: 'Ripple size: round (fewer = bigger)', min: 2, max: 40, step: 1 },
      { key: 'rippleAlong', label: 'Ripple size: along (lower = bigger)', min: 0.5, max: 12, step: 0.1 },
      { key: 'rippleSpeed', label: 'Ripple speed', min: 0, max: 2, step: 0.01 },
      { key: 'rippleWarm', label: 'Cool ↔ warm', min: 0, max: 1, step: 0.01 },
    ],
  },
  {
    title: 'Cards',
    sliders: [
      { key: 'dim', label: 'Brightness', min: 0.2, max: 1.2, step: 0.01 },
      { key: 'cardSize', label: 'Size', min: 0.15, max: 0.7, step: 0.01 },
      { key: 'spawnEvery', label: 'Spacing (s between cards)', min: 0.08, max: 0.8, step: 0.01 },
      { key: 'flutter', label: 'Paper wave', min: 0, max: 3, step: 0.01 },      { key: 'pitch', label: 'Lean', min: 0, max: 1.2, step: 0.01 },
    ],
  },
  {
    title: 'Tunnel',
    sliders: [
      { key: 'tunnel', label: 'Width', min: 0.3, max: 1, step: 0.01 },
      { key: 'speed', label: 'Speed', min: 0.05, max: 1, step: 0.01 },
      { key: 'spin', label: 'Spiral twist', min: 0, max: 3, step: 0.01 },
      { key: 'drift', label: 'Rotation', min: -0.4, max: 0.4, step: 0.005 },
      { key: 'blur', label: 'Lens blur / colour split', min: 0, max: 3, step: 0.01 },
    ],
  },
];

export const tunerEnabled = () => import.meta.env.DEV || new URLSearchParams(location.search).has('tune');

/** values saved from earlier sessions, to start the scene with */
export function savedTuning(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}');
  } catch {
    return {};
  }
}

export function mountTuner(spiral: Spiral, defaults: Record<string, number>) {
  const changed: Record<string, number> = savedTuning();
  const save = () => localStorage.setItem(STORE, JSON.stringify(changed));

  const panel = document.createElement('div');
  panel.className = 'sp-tuner';
  panel.setAttribute('data-lenis-prevent', ''); // let the panel scroll itself
  panel.innerHTML = `
    <style>
      .sp-tuner { position: fixed; right: 16px; bottom: 16px; z-index: 9999; width: 290px;
        font: 12px/1.3 system-ui, sans-serif; color: #e8e8e8; background: rgb(18 18 20 / 0.88);
        backdrop-filter: blur(12px); border: 1px solid rgb(255 255 255 / 0.12); border-radius: 12px;
        box-shadow: 0 12px 40px rgb(0 0 0 / 0.5); }
      .sp-tuner summary { padding: 10px 12px; cursor: pointer; font-weight: 600; list-style: none;
        display: flex; justify-content: space-between; }
      .sp-tuner summary::after { content: '+'; opacity: 0.6; }
      .sp-tuner[open] summary::after, .sp-tuner details[open] > summary::after { content: '–'; }
      .sp-tuner .sp-body { max-height: 70vh; overflow: auto; padding: 0 12px 12px; }
      .sp-tuner h4 { margin: 12px 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em;
        opacity: 0.55; font-weight: 600; }
      .sp-tuner label { display: block; margin: 0 0 8px; }
      .sp-tuner .sp-row { display: flex; justify-content: space-between; margin-bottom: 2px; }
      .sp-tuner output { font-variant-numeric: tabular-nums; opacity: 0.7; }
      .sp-tuner .is-changed output { color: #9cc4ff; opacity: 1; }
      .sp-tuner input[type=range] { width: 100%; margin: 0; accent-color: #8fb6ff; }
      .sp-tuner .sp-actions { display: flex; gap: 8px; margin-top: 12px; }
      .sp-tuner button { flex: 1; padding: 7px 0; border-radius: 8px; border: 1px solid rgb(255 255 255 / 0.18);
        background: rgb(255 255 255 / 0.06); color: inherit; font: inherit; cursor: pointer; }
      .sp-tuner button:hover { background: rgb(255 255 255 / 0.14); }
    </style>
    <details>
      <summary>Spiral settings</summary>
      <div class="sp-body"></div>
    </details>`;
  const body = panel.querySelector<HTMLElement>('.sp-body')!;
  const fmt = (s: Slider, v: number) => (s.step >= 1 ? String(Math.round(v)) : v.toFixed(s.step < 0.01 ? 3 : 2));
  const inputs: { s: Slider; input: HTMLInputElement; out: HTMLOutputElement; row: HTMLElement }[] = [];

  for (const g of GROUPS) {
    const h = document.createElement('h4');
    h.textContent = g.title;
    body.append(h);
    for (const s of g.sliders) {
      const row = document.createElement('label');
      row.innerHTML = `<div class="sp-row"><span></span><output></output></div>
        <input type="range" min="${s.min}" max="${s.max}" step="${s.step}">`;
      row.querySelector('span')!.textContent = s.label;
      const input = row.querySelector('input')!;
      const out = row.querySelector('output')!;
      const v = spiral.options[s.key];
      input.value = String(v);
      out.textContent = fmt(s, v);
      row.classList.toggle('is-changed', s.key in changed);
      input.addEventListener('input', () => {
        const val = Number(input.value);
        spiral.set(s.key, val);
        out.textContent = fmt(s, val);
        if (val === defaults[s.key]) delete changed[s.key];
        else changed[s.key] = val;
        row.classList.toggle('is-changed', s.key in changed);
        save();
      });
      inputs.push({ s, input, out, row });
      body.append(row);
    }
  }

  const actions = document.createElement('div');
  actions.className = 'sp-actions';
  actions.innerHTML = '<button type="button" data-copy>Copy values</button><button type="button" data-reset>Reset</button>';
  body.append(actions);

  actions.querySelector<HTMLButtonElement>('[data-copy]')!.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const text = JSON.stringify(changed, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
    } catch {
      console.log('[spiral tuning]', text);
      btn.textContent = 'See console';
    }
    setTimeout(() => (btn.textContent = 'Copy values'), 1400);
  });

  actions.querySelector<HTMLButtonElement>('[data-reset]')!.addEventListener('click', () => {
    for (const { s, input, out, row } of inputs) {
      const v = defaults[s.key];
      spiral.set(s.key, v);
      input.value = String(v);
      out.textContent = fmt(s, v);
      row.classList.remove('is-changed');
    }
    for (const k of Object.keys(changed)) delete changed[k];
    save();
  });

  document.body.append(panel);
  return () => panel.remove();
}
