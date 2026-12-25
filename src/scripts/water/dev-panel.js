/**
 * Dev-only slider panel for the finale (glass door, platforms, arches).
 * Loaded only by `astro dev` (see portal-world.ts); never shipped in the build.
 * Moving a slider edits config.finale in memory and rebuilds the finale live
 * (the door reads its settings every frame, so it needs no rebuild).
 * "Copy" puts the current values on the clipboard, ready to paste into config.js.
 */
import { finale } from './config.js';

const door = finale.exit;

const SLIDERS = [
  ['Door'],
  [door, 'height', 3, 16, 0.1, 'height'],
  [door, 'width', 0.2, 1.2, 0.01, 'width'],
  [door, 'thick', 0.01, 0.2, 0.005, 'thickness'],
  [door, 'float', 0, 4, 0.05, 'hover height'],
  [door, 'bob', 0, 1, 0.01, 'bobbing'],
  [door, 'turn', 2, 60, 1, 'turn (sec)'],
  [door, 'shadow', 0, 2, 0.05, 'shadow'],
  ['Door glass'],
  [door, 'color', 'tint colour'],
  [door, 'tint', 0, 15, 0.1, 'tint'],
  [door, 'white', 0, 1, 0.01, 'whiteness'],
  [door, 'reflect', 0, 0.8, 0.01, 'reflection'],
  [door, 'lens', 0, 0.5, 0.01, 'bending'],
  [door, 'rainbow', 0, 6, 0.1, 'rainbow'],
  [door, 'edges', 0, 2.5, 0.05, 'edge light'],
  ['Door effects'],
  [door, 'ripple', 0, 0.6, 0.01, 'mouse waves'],
  [door, 'rippleSize', 0.4, 3, 0.05, 'wave size'],
  [door, 'rippleSpeed', 0.05, 1.5, 0.01, 'wave speed'],
  [door, 'air', 0, 1.5, 0.01, 'distortion'],
  [door, 'airReach', 0.1, 2.5, 0.05, 'its reach'],
  [door, 'airWaves', 0, 2, 0.05, 'its waves'],
  ['Way out (scene shifts up)'],
  [door, 'bow', -0.4, 0.5, 0.01, 'curved edge'],
  [door, 'melt', 0, 0.3, 0.01, 'stretch'],
  [door, 'split', 0, 3, 0.05, 'colour split'],
  [door, 'glow', 0, 2, 0.05, 'glow'],
  [door, 'film', 0, 2, 0.05, 'film look'],
  ['Platforms'],
  [finale, 'z', -300, -200, 1, 'distance (z)'],
  [finale.steps, 'scale', 0.4, 2, 0.01, 'scale'],
  [finale.steps, 'rise', 0.1, 1.5, 0.01, 'step height'],
  [finale.steps, 'tiers', 1, 12, 1, 'tiers'],
  [finale.steps, 'radius', 3, 40, 0.1, 'bottom radius'],
  [finale.steps, 'shrink', 0, 5, 0.05, 'radius step'],
  [finale.steps.center, 0, -20, 20, 0.1, 'centre x'],
  [finale.steps.center, 1, -40, -5, 0.1, 'centre z'],
  ['Cat'],
  [finale.cat, 'tier', 0, 5, 1, 'step'],
  [finale.cat, 'angle', -90, 90, 1, 'round°'],
  [finale.cat, 'size', 0.3, 5, 0.05, 'size'],
  [finale.cat, 'facing', -180, 180, 1, 'facing°'],
  [finale.cat, 'tail', 0, 3, 0.05, 'tail'],
  [finale.cat, 'head', 0, 3, 0.05, 'head'],
  [finale.cat, 'body', 0, 3, 0.05, 'body'],
  ['Orb'],
  [finale.orb, 'top', 0, 1, 1, 'on top (0/1)'],
  [finale.orb, 'radius', 0.3, 5, 0.05, 'radius'],
  [finale.orb, 'along', -10, 30, 0.1, 'along'],
  [finale.orb, 'out', -5, 15, 0.1, 'out'],
  [finale.orb, 'lift', -2, 10, 0.05, 'lift'],
  [finale.orb, 'roughness', 0, 0.6, 0.01, 'roughness'],
  [finale.orb, 'oil', 0, 1, 0.01, 'oil sheen'],
  ['Arches'],
  [finale.arches, 'scale', 0.3, 2.5, 0.01, 'scale'],
  [finale.arches, 'rotation', -90, 90, 1, 'rotation°'],
  [finale.arches, 'height', 5, 40, 0.5, 'height'],
  [finale.arches, 'depth', 0.2, 6, 0.1, 'depth'],
  [finale.arches, 'inner', 0, 40, 0.1, 'from centre'],
  [finale.arches, 'z', -100, 0, 0.5, 'z (back)'],
  [finale.arches, 'sink', 0, 10, 0.1, 'sink'],
  [finale.arches, 'lowerRight', -5, 15, 0.1, 'lower right'],
  [finale.arches, 'flip', 0, 1, 1, 'flip (0/1)'],
  [finale.arches.texture, 'amount', 0, 3, 0.05, 'texture'],
  [finale.arches.texture, 'bump', 0, 4, 0.05, 'bump'],
  ['Stone'],
  [finale.stone, 'chips', 0, 3, 0.05, 'broken pieces'],
  [finale.stone, 'size', 0.1, 2, 0.05, 'chip and dent size'],
  [finale.stone, 'dents', 0, 3, 0.05, 'dents'],
  [finale.stone, 'wear', 0, 3, 0.05, 'worn edges'],
];

const round = (v) => Math.round(v * 1000) / 1000;

function snippet() {
  const s = finale.steps;
  const value = (v) => (Array.isArray(v) ? `[${v.join(', ')}]` : typeof v === 'string' ? `'${v}'` : round(v));
  const lines = (o) => Object.entries(o).map(([key, v]) => `    ${key}: ${value(v)},`).join('\n');
  const a = finale.arches;
  return `finale.z: ${round(finale.z)}

  steps: {
    scale: ${round(s.scale)},
    rise: ${round(s.rise)},
    startY: ${round(s.startY)},
    center: [${round(s.center[0])}, ${round(s.center[1])}],
    tiers: ${s.tiers},
    radius: ${round(s.radius)},
    shrink: ${round(s.shrink)},
  },
  cat: {
    tier: ${finale.cat.tier},
    angle: ${round(finale.cat.angle)},
    size: ${round(finale.cat.size)},
    color: '${finale.cat.color}',
    facing: ${round(finale.cat.facing)},
    tail: ${round(finale.cat.tail)},
    head: ${round(finale.cat.head)},
    body: ${round(finale.cat.body)},
  },
  orb: {
    top: ${!!finale.orb.top},
    radius: ${round(finale.orb.radius)},
    along: ${round(finale.orb.along)},
    out: ${round(finale.orb.out)},
    lift: ${round(finale.orb.lift)},
    roughness: ${round(finale.orb.roughness)},
    oil: ${round(finale.orb.oil)},
  },
  arches: {
    scale: ${round(a.scale)},
    rotation: ${round(a.rotation)},
    height: ${round(a.height)},
    depth: ${round(a.depth)},
    inner: ${round(a.inner)},
    z: ${round(a.z)},
    sink: ${round(a.sink)},
    lowerRight: ${round(a.lowerRight)},
    flip: ${!!a.flip},
    texture: { amount: ${round(a.texture.amount)}, bump: ${round(a.texture.bump)} },
  },
  stone: {
    chips: ${round(finale.stone.chips)},
    size: ${round(finale.stone.size)},
    dents: ${round(finale.stone.dents)},
    wear: ${round(finale.stone.wear)},
  },
  exit: {
${lines(door)}
  },`;
}

export function mountFinalePanel(water) {
  const initial = SLIDERS.filter((row) => row.length > 1).map(([obj, key]) => obj[key]);

  const panel = document.createElement('div');
  panel.setAttribute('data-lenis-prevent', '');
  panel.style.cssText =
    'position:fixed;top:12px;right:12px;z-index:99999;width:250px;max-height:calc(100vh - 24px);overflow:auto;' +
    'background:rgba(20,20,26,.88);color:#eee;font:12px/1.3 system-ui,sans-serif;border-radius:10px;' +
    'box-shadow:0 6px 24px rgba(0,0,0,.25);backdrop-filter:blur(6px);';

  const head = document.createElement('button');
  head.type = 'button';
  head.textContent = 'Finale ▸';
  head.style.cssText =
    'all:unset;cursor:pointer;display:block;width:100%;box-sizing:border-box;padding:8px 12px;font-weight:600;';
  const body = document.createElement('div');
  body.style.cssText = 'display:none;padding:0 12px 12px;';
  head.onclick = () => {
    const open = body.style.display === 'none';
    body.style.display = open ? 'block' : 'none';
    head.textContent = open ? 'Finale ▾' : 'Finale ▸';
  };
  panel.append(head, body);

  let queued = false;
  const rebuild = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      water.rebuildFinale();
    });
  };

  const inputs = [];
  SLIDERS.forEach((row) => {
    if (row.length === 1) {
      const h = document.createElement('div');
      h.textContent = row[0];
      h.style.cssText = 'margin:10px 0 4px;font-weight:600;opacity:.7;text-transform:uppercase;font-size:10px;letter-spacing:.06em;';
      body.append(h);
      return;
    }
    const isColor = row.length === 3; // [object, key, label]
    const [obj, key, min, max, step] = row;
    const label = row[row.length - 1];
    const wrap = document.createElement('label');
    wrap.style.cssText = 'display:grid;grid-template-columns:78px 1fr 44px;gap:6px;align-items:center;margin:3px 0;';
    const name = document.createElement('span');
    name.textContent = label;
    const input = document.createElement('input');
    if (isColor) Object.assign(input, { type: 'color', value: obj[key] });
    else Object.assign(input, { type: 'range', min, max, step, value: Number(obj[key]) });
    input.style.cssText = isColor
      ? 'width:100%;height:20px;padding:0;border:0;background:none;cursor:pointer;'
      : 'width:100%;accent-color:#f6bfc4;';
    const out = document.createElement('span');
    out.style.cssText = 'text-align:right;font-variant-numeric:tabular-nums;';
    const isBool = typeof obj[key] === 'boolean';
    const show = () => (out.textContent = isColor ? '' : round(Number(obj[key])));
    show();
    input.oninput = () => {
      obj[key] = isColor ? input.value : isBool ? input.value === '1' : parseFloat(input.value);
      show();
      if (obj !== door) rebuild();
    };
    wrap.append(name, input, out);
    body.append(wrap);
    inputs.push({ obj, key, input, show, isColor });
  });

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:6px;margin-top:10px;';
  const btn = (text, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.style.cssText =
      'flex:1;padding:6px;border:0;border-radius:6px;background:#f6bfc4;color:#16161a;font:600 12px system-ui;cursor:pointer;';
    b.onclick = fn;
    actions.append(b);
    return b;
  };
  const copy = btn('Copy values', async () => {
    try {
      await navigator.clipboard.writeText(snippet());
      copy.textContent = 'Copied ✓';
    } catch {
      console.log(snippet());
      copy.textContent = 'Logged to console';
    }
    setTimeout(() => (copy.textContent = 'Copy values'), 1500);
  });
  btn('Reset', () => {
    inputs.forEach((it, i) => {
      it.obj[it.key] = initial[i];
      it.input.value = it.isColor ? initial[i] : Number(initial[i]);
      it.show();
    });
    rebuild();
  });
  body.append(actions);

  document.body.append(panel);
}
