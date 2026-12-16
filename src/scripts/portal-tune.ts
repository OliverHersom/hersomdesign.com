/**
 * A small panel of sliders for tuning the portal's 3D scene live. It only
 * loads when the page address has ?tune, and never ships to visitors
 * otherwise. "Copy values" copies the current settings as JSON, to paste
 * back into the code (or into a chat).
 */

export type TuneControl = {
  label: string;
  /** the name the value is copied under */
  key: string;
  min: number;
  max: number;
  step: number;
  get(): number;
  set(v: number): void;
};

export function tunePanel(title: string, controls: TuneControl[]) {
  const box = document.createElement('div');
  box.setAttribute('data-lenis-prevent', '');
  box.style.cssText = [
    'position:fixed',
    'top:16px',
    'right:16px',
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

  const defaults = controls.map((c) => c.get());
  const inputs: HTMLInputElement[] = [];
  const outs: HTMLOutputElement[] = [];
  const digits = (step: number) => Math.max(0, Math.ceil(-Math.log10(step)));

  controls.forEach((c, i) => {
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
      input.value = String(defaults[i]);
      c.set(defaults[i]);
      show();
    });
    show();
    row.append(name, out, input);
    body.append(row);
    inputs.push(input);
    outs.push(out);
  });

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
    const values = Object.fromEntries(controls.map((c, i) => [c.key, Number(Number(inputs[i].value).toFixed(digits(c.step)))]));
    const text = JSON.stringify(values, null, 2);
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
    controls.forEach((c, i) => {
      inputs[i].value = String(defaults[i]);
      c.set(defaults[i]);
      outs[i].textContent = Number(defaults[i]).toFixed(digits(c.step));
    });
  });

  document.body.append(box);
}
