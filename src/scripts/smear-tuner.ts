/**
 * Temporary dev panel: sliders for the footer wordmark's smear (footer.ts).
 * Changes the live smear settings object; "Copy values" puts them on the
 * clipboard. Loaded on the dev server only.
 */
import { getLenis } from './motion';

type Ctl = { key: string; label: string; hint: string; min: number; max: number; step: number };

const CONTROLS: Ctl[] = [
  { key: 'radius', label: 'Reach', hint: 'how far round the cursor it pushes', min: 0.02, max: 0.8, step: 0.01 },
  { key: 'force', label: 'Force', hint: 'how hard a move pushes', min: 0, max: 60, step: 0.5 },
  { key: 'warp', label: 'Distortion', hint: 'how far the letters shift', min: 0, max: 0.1, step: 0.001 },
  { key: 'aberration', label: 'Colour fringe', hint: 'width of the RGB split', min: 0, max: 0.6, step: 0.005 },
  { key: 'relax', label: 'Linger', hint: 'how long it takes to settle', min: 0.5, max: 0.99, step: 0.005 },
  { key: 'falloffCap', label: 'Core strength', hint: 'peak right at the cursor', min: 1, max: 30, step: 0.5 },
  { key: 'velLerp', label: 'Responsiveness', hint: 'how fast it picks up a move', min: 0.05, max: 1, step: 0.01 },
  { key: 'velIdle', label: 'Coast', hint: 'keeps moving after the mouse stops', min: 0.5, max: 0.99, step: 0.005 },
];

export function initSmearTuner(smear: Record<string, number>) {
  if (document.querySelector('[data-smear-tuner]')) return;
  const start = { ...smear };

  const panel = document.createElement('div');
  panel.dataset.smearTuner = '';
  panel.dataset.lenisPrevent = '';
  panel.innerHTML = `
    <style>
      [data-smear-tuner]{position:fixed;left:16px;bottom:16px;z-index:1000;width:280px;max-height:calc(100vh - 32px);overflow:auto;
        padding:14px 16px;border:1px solid rgb(255 255 255/.12);border-radius:16px;background:rgb(12 12 14/.92);
        backdrop-filter:blur(12px);color:#fff;font:12px/1.3 system-ui,sans-serif}
      [data-smear-tuner] label{display:grid;grid-template-columns:1fr auto;gap:2px 8px;margin-bottom:9px}
      [data-smear-tuner] small{grid-column:1/-1;opacity:.45;font-size:10.5px}
      [data-smear-tuner] input{grid-column:1/-1;width:100%;accent-color:#fff}
      [data-smear-tuner] output{font-variant-numeric:tabular-nums;opacity:.7}
      [data-smear-tuner] .row{display:flex;gap:8px;margin-top:8px}
      [data-smear-tuner] button{flex:1;padding:7px 10px;border:1px solid rgb(255 255 255/.18);border-radius:999px;background:none;color:inherit;font:inherit;cursor:pointer}
      [data-smear-tuner] button:hover{background:rgb(255 255 255/.08)}
      [data-smear-tuner].is-min .body{display:none}
    </style>
    <div class="row" style="margin-top:0"><strong style="flex:1;align-self:center">Footer logo smear</strong><button data-min style="flex:0">–</button></div>
    <div class="body">
      <div data-c style="margin-top:10px"></div>
      <div class="row"><button data-go>Go to footer</button><button data-reset>Reset</button></div>
      <div class="row"><button data-copy>Copy values</button></div>
    </div>`;

  const decimals = (step: number) => (String(step).split('.')[1] ?? '').length;
  const host = panel.querySelector('[data-c]')!;
  const inputs: [Ctl, HTMLInputElement, HTMLOutputElement][] = [];

  CONTROLS.forEach((c) => {
    const label = document.createElement('label');
    label.innerHTML = `<span>${c.label}</span><output></output><small>${c.hint}</small><input type="range" min="${c.min}" max="${c.max}" step="${c.step}">`;
    const input = label.querySelector('input')!;
    const out = label.querySelector('output')!;
    const show = () => (out.textContent = smear[c.key].toFixed(decimals(c.step)));
    input.value = String(smear[c.key]);
    show();
    input.addEventListener('input', () => {
      smear[c.key] = parseFloat(input.value);
      show();
    });
    inputs.push([c, input, out]);
    host.appendChild(label);
  });

  panel.querySelector('[data-go]')!.addEventListener('click', () => {
    const y = document.documentElement.scrollHeight;
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(y, { duration: 1.2 });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  });
  panel.querySelector('[data-reset]')!.addEventListener('click', () => {
    Object.assign(smear, start);
    inputs.forEach(([c, input, out]) => {
      input.value = String(smear[c.key]);
      out.textContent = smear[c.key].toFixed(decimals(c.step));
    });
  });
  panel.querySelector('[data-min]')!.addEventListener('click', (e) => {
    panel.classList.toggle('is-min');
    (e.currentTarget as HTMLElement).textContent = panel.classList.contains('is-min') ? '+' : '–';
  });
  panel.querySelector('[data-copy]')!.addEventListener('click', async (e) => {
    const out = Object.fromEntries(CONTROLS.map((c) => [c.key, smear[c.key]]));
    const text = JSON.stringify(out, null, 2);
    await navigator.clipboard?.writeText(text).catch(() => {});
    console.log(text);
    const b = e.currentTarget as HTMLElement;
    b.textContent = 'Copied';
    setTimeout(() => (b.textContent = 'Copy values'), 1200);
  });

  document.body.appendChild(panel);
}
