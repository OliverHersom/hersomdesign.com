/**
 * The ?perf readout: add ?perf to the address and a small box shows how the
 * portal's world runs on this machine (pictures a second, quality level,
 * sharpness, graphics chip). ?perf=0 … ?perf=3 holds one level; so do its
 * buttons. Loaded only when asked for (portal.ts, portal-world.ts).
 */
import type { Quality } from './portal-quality';

export interface PerfSource {
  quality: Quality;
  names: string[];
  gpu: string;
  /** the picture's size in pixels, and pixels to a CSS pixel */
  size(): { w: number; h: number; dpr: number };
  /** ms until the graphics chip reports a picture done, how often it was waited for */
  chip(): { ms: number; waits: number };
}

let box: HTMLElement | null = null;
let out: HTMLElement;
let buttons: HTMLElement;

export function mountPerf() {
  if (box) return;
  box = document.createElement('div');
  box.setAttribute('data-perf', '');
  box.style.cssText =
    'position:fixed;left:12px;top:12px;z-index:99999;padding:10px 12px;border-radius:8px;background:rgba(10,10,14,.86);color:#fff;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;pointer-events:auto;max-width:min(340px,calc(100vw - 48px))';
  out = document.createElement('div');
  out.style.whiteSpace = 'pre-wrap';
  out.textContent = 'Portal readout\nScroll down to the portal';
  buttons = document.createElement('div');
  buttons.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin-top:8px';
  box.append(out, buttons);
  document.body.append(box);
}

/** hook it to the running world; call the returned function after every picture */
export function connectPerf(src: PerfSource) {
  mountPerf();
  const asked = new URLSearchParams(location.search).get('perf');
  if (asked && /^\d$/.test(asked)) src.quality.pin(+asked);

  const all: HTMLButtonElement[] = [];
  const button = (label: string, press: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'padding:3px 8px;border:1px solid rgba(255,255,255,.35);border-radius:5px;background:none;color:#fff;font:inherit;cursor:pointer';
    b.addEventListener('click', press);
    buttons.append(b);
    return b;
  };
  all.push(button('Auto', () => src.quality.pin(null)));
  src.names.forEach((n, i) => all.push(button(n, () => src.quality.pin(i))));
  const copy = button('Copy', () => {
    const done = (ok: boolean) => {
      copy.textContent = ok ? 'Copied' : 'Not copied';
      setTimeout(() => (copy.textContent = 'Copy'), 1500);
    };
    navigator.clipboard?.writeText(`${out.textContent}\n${navigator.userAgent}`).then(() => done(true), () => done(false));
  });

  let times: number[] = [];
  let at = performance.now();
  let changes = '';
  let was = src.quality.level;
  let lastPicture = 0;
  let waits = 0;
  const show = () => {
    const now = performance.now();
    const idle = now - lastPicture > 900;
    const q = src.quality;
    const s = src.size();
    const sorted = [...times].sort((a, b) => a - b);
    const total = times.reduce((a, b) => a + b, 0);
    const fps = idle || !total ? '–' : ((times.length * 1000) / total).toFixed(0);
    const worst = idle || !total ? '–' : sorted[sorted.length - 1].toFixed(0);
    out.textContent = [
      idle ? 'Portal not on screen' : `${fps} pictures/s (slowest ${worst} ms)`,
      `Level ${q.level} ${src.names[q.level]}${q.pinned ? ', held' : ', automatic'}`,
      `Sharpness ${s.dpr.toFixed(2)} (${s.w} × ${s.h}), screen ${devicePixelRatio}`,
      `Chip reports after ${src.chip().ms.toFixed(0)} ms, waited ${src.chip().waits - waits}×`,
      src.gpu,
      changes && `Changes: ${changes}`,
    ]
      .filter(Boolean)
      .join('\n');
    all.forEach((b, i) => (b.style.background = (q.pinned ? q.level + 1 : 0) === i ? 'rgba(255,255,255,.28)' : 'none'));
    times = [];
    waits = src.chip().waits;
    at = now;
  };
  setInterval(() => performance.now() - at > 1200 && show(), 500);
  show();

  return (ms: number) => {
    lastPicture = performance.now();
    if (ms > 0 && ms < 1000) times.push(ms);
    if (src.quality.level !== was) {
      changes += `${changes ? ', ' : ''}${was}→${src.quality.level}`;
      was = src.quality.level;
      show();
    } else if (lastPicture - at > 1000) show();
  };
}
