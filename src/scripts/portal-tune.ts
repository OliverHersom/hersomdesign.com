/**
 * A small panel of sliders for tuning the portal's 3D scene live. It only
 * loads when the page address has ?tune, and never ships to visitors
 * otherwise. "Copy values" copies the current settings as JSON, to paste
 * back into the code (or into a chat).
 */

/** a slider */
export type TuneSlider = {
  label: string;
  /** the name the value is copied under */
  key: string;
  min: number;
  max: number;
  step: number;
  get(): number;
  set(v: number): void;
};
/** a row of buttons, one of them chosen (get / set: its index) */
export type TuneChoice = { label: string; options: string[]; get(): number; set(i: number): void };
/** a small heading between groups of controls */
export type TuneHeading = { heading: string };
export type TuneControl = TuneSlider | TuneChoice | TuneHeading;

/** left: put the panel on the left (so two panels sit side by side);
 *  copy: the text "Copy values" copies (default: every slider by key);
 *  reset: what "Reset" does (default: every slider back to its value at the start) */
export type TuneOptions = { left?: boolean; copy?: () => string; reset?: () => void };

const isSlider = (c: TuneControl): c is TuneSlider => 'min' in c;
const isChoice = (c: TuneControl): c is TuneChoice => 'options' in c;

/** returns refresh(): show the current values again (after they were changed elsewhere) */
export function tunePanel(title: string, controls: TuneControl[], opts: TuneOptions = {}) {
  const box = document.createElement('div');
  box.setAttribute('data-lenis-prevent', '');
  box.style.cssText = [
    'position:fixed',
    'top:16px',
    opts.left ? 'left:16px' : 'right:16px',
    'z-index:2147483000',
    'width:260px',
    'max-height:calc(100vh - 32px)',
    'overflow:auto',
    'padding:14px 16px 12px',
    'border-radius:14px',
    'background:rgba(255,255,255,0.86)',
    'backdrop-filter:blur(14px)',
    '-webkit-backdrop-filter:blur(14px)',
    'box-shadow:0 8px 30px rgba(20,20,40,0.12)',
    'font:12px/1.3 system-ui,sans-serif',
    'color:#1a1a22',
    'cursor:auto',
  ].join(';');

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;font-weight:600';
  head.textContent = title;
  const hide = document.createElement('button');
  hide.type = 'button';
  hide.textContent = '–';
  hide.title = 'Fold';
  hide.style.cssText = 'border:0;background:none;font:inherit;font-size:16px;cursor:pointer;padding:0 4px';
  head.append(hide);
  box.append(head);

  const body = document.createElement('div');
  box.append(body);
  hide.addEventListener('click', () => {
    body.hidden = !body.hidden;
    hide.textContent = body.hidden ? '+' : '–';
  });

  const sliders = controls.filter(isSlider);
  const defaults = sliders.map((c) => c.get());
  const inputs: HTMLInputElement[] = [];
  const refreshers: (() => void)[] = [];
  const digits = (step: number) => Math.max(0, Math.ceil(-Math.log10(step)));

  for (const c of controls) {
    if ('heading' in c) {
      const h = document.createElement('div');
      h.textContent = c.heading;
      h.style.cssText = 'margin:12px 0 6px;font-weight:600;font-size:11px;letter-spacing:0.04em;text-transform:uppercase;opacity:0.55';
      body.append(h);
      continue;
    }
    if (isChoice(c)) {
      const row = document.createElement('div');
      row.style.cssText = 'margin-bottom:10px';
      const name = document.createElement('div');
      name.textContent = c.label;
      name.style.cssText = 'margin-bottom:4px';
      const group = document.createElement('div');
      group.style.cssText = 'display:flex;gap:4px';
      const buttons = c.options.map((text, k) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.style.cssText = 'flex:1;padding:5px 0;border:1px solid rgba(20,20,40,0.15);border-radius:7px;font:inherit;cursor:pointer';
        b.addEventListener('click', () => {
          c.set(k);
          paint();
        });
        group.append(b);
        return b;
      });
      const paint = () =>
        buttons.forEach((b, k) => {
          const on = k === c.get();
          b.style.background = on ? '#6570fc' : '#fff';
          b.style.color = on ? '#fff' : 'inherit';
        });
      paint();
      refreshers.push(paint);
      row.append(name, group);
      body.append(row);
      continue;
    }
    const n = inputs.length;
    const row = document.createElement('label');
    row.style.cssText = 'display:grid;grid-template-columns:1fr auto;gap:2px 8px;margin-bottom:8px';
    const name = document.createElement('span');
    name.textContent = c.label;
    const out = document.createElement('output');
    out.style.cssText = 'font-variant-numeric:tabular-nums;opacity:0.7';
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(c.min);
    input.max = String(c.max);
    input.step = String(c.step);
    input.value = String(c.get());
    input.style.cssText = 'grid-column:1 / -1;width:100%;margin:0;accent-color:#6570fc';
    const show = () => (out.textContent = Number(input.value).toFixed(digits(c.step)));
    input.addEventListener('input', () => {
      c.set(Number(input.value));
      show();
    });
    // double-click a slider to put it back
    input.addEventListener('dblclick', () => {
      input.value = String(defaults[n]);
      c.set(defaults[n]);
      show();
    });
    show();
    refreshers.push(() => {
      input.value = String(c.get());
      show();
    });
    row.append(name, out, input);
    body.append(row);
    inputs.push(input);
  }
  const refresh = () => refreshers.forEach((r) => r());

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;margin-top:6px';
  const button = (text: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.style.cssText =
      'flex:1;padding:7px 0;border:1px solid rgba(20,20,40,0.15);border-radius:8px;background:#fff;font:inherit;cursor:pointer';
    actions.append(b);
    return b;
  };
  const copy = button('Copy values');
  const reset = button('Reset');
  body.append(actions);

  copy.addEventListener('click', async () => {
    const values = Object.fromEntries(sliders.map((c, i) => [c.key, Number(Number(inputs[i].value).toFixed(digits(c.step)))]));
    const text = opts.copy ? opts.copy() : JSON.stringify(values, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
    } catch {
      console.log(text);
      copy.textContent = 'In the console';
    }
    setTimeout(() => (copy.textContent = 'Copy values'), 1400);
  });
  reset.addEventListener('click', () => {
    if (opts.reset) opts.reset();
    else sliders.forEach((c, i) => c.set(defaults[i]));
    refresh();
  });

  document.body.append(box);
  return { refresh };
}
