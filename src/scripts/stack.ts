/**
 * Tech Stack: logo shuffle on glass tiles (components/TechStack.astro).
 *
 * Shuffle (after Annnimate's Logo Shuffle, on a timer instead of scroll):
 * every `interval` seconds one tile turns over, in a fresh random order per
 * pass. The outgoing mark drifts along the axis and blurs away, the incoming
 * one arrives from the far side and sharpens. The next mark is the least
 * shown one that is not on the wall, so the whole pool comes round evenly.
 * Runs only while the wall is on screen and the tab is visible.
 *
 * Glass: one WebGL canvas covers the wall, with a pane per tile (glass.ts,
 * the project images' settings). Its source is a 2D canvas the marks are
 * painted into, each at its live place, opacity and blur, so a mark bends
 * through the rim as it travels in and out. Painted only when a mark moved.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion } from './motion';
import { createGlass, type GlassShape } from './glass';

type Logo = { name: string; src: string; w: number; h: number };

const TRAVEL = 34; // % of the tile height: through the rim band and out
const OUT_FRACTION = 0.6;
const IN_OFFSET = 0.15;
const EASE = 'hd.inOut';
const AXIS = { up: -1, down: 1 } as const;
const MAX_DPR = 2;

/** the glass for the tiles (tuned with a slider panel, 10 Dec 2026): a wide,
 *  soft rim that bends gently and splits a little colour */
const STACK_GLASS = {
  bevel: 0.34,
  bevelMin: 14.5,
  bevelMax: 32.5,
  depth: 0.74,
  dispersion: 1.8,
  specular: 0.02,
  soft: 0.68,
  rimBlur: 7.5, // px: softens the bent marks at the edge
  maxDpr: MAX_DPR,
};

function shuffled<T>(a: T[]) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

export function initStack(root: HTMLElement) {
  const wall = root.querySelector<HTMLElement>('[data-stack-wall]');
  if (!wall) return;
  const tiles = Array.from(wall.querySelectorAll<HTMLElement>('[data-stack-tile]'));
  const pool: Logo[] = JSON.parse(root.dataset.stackPool || '[]');
  if (!tiles.length || !pool.length) return;

  const reduced = prefersReducedMotion();
  initReveal(root, reduced);
  if (reduced) return; // the first set stays put

  const ds = root.dataset;
  const dir = AXIS[(ds.anmLogoShuffleDirection as keyof typeof AXIS) ?? 'up'] ?? -1;
  const cfg = {
    travel: TRAVEL,
    duration: parseFloat(ds.anmLogoShuffleDuration || '1.3'),
    blur: parseFloat(ds.anmLogoShuffleBlur || '9'),
    interval: parseFloat(ds.anmLogoShuffleInterval || '1.6'),
  };

  // preload the whole pool, so a turn never waits on (or paints) a half-loaded mark
  pool.forEach((l) => (new Image().src = l.src));

  // ---- shuffle state ----
  const cellIds = tiles.map((t) => Number(t.querySelector<HTMLElement>('[data-stack-mark]')?.dataset.id ?? 0));
  const usage = new Map<number, number>();
  cellIds.forEach((id) => usage.set(id, 1));
  let queue: number[] = [];
  const turns: (gsap.core.Timeline | null)[] = tiles.map(() => null);

  const buildMark = (id: number) => {
    const l = pool[id];
    const mark = document.createElement('span');
    mark.className = 'ts_mark';
    mark.dataset.stackMark = '';
    mark.dataset.id = String(id);
    mark.style.setProperty('--w', String(l.w));
    const img = document.createElement('img');
    img.src = l.src;
    img.alt = '';
    img.width = l.w;
    img.height = l.h;
    img.decoding = 'async';
    img.addEventListener('load', () => (sig = ''), { once: true });
    mark.append(img);
    return mark;
  };

  // least shown mark that is not on the wall, random among ties
  const pick = () => {
    const free = pool.map((_, i) => i).filter((i) => !cellIds.includes(i));
    const candidates = free.length ? free : pool.map((_, i) => i);
    const min = Math.min(...candidates.map((i) => usage.get(i) ?? 0));
    const tied = candidates.filter((i) => (usage.get(i) ?? 0) === min);
    return tied[Math.floor(Math.random() * tied.length)];
  };

  const turn = (slot: number) => {
    const tile = tiles[slot];
    const id = pick();
    usage.set(id, (usage.get(id) ?? 0) + 1);
    cellIds[slot] = id;

    turns[slot]?.progress(1).kill();
    const outgoing = tile.querySelector<HTMLElement>('[data-stack-mark]');
    const incoming = buildMark(id);
    tile.prepend(incoming);
    const { travel, blur, duration } = cfg;
    gsap.set(incoming, { opacity: 0, '--b': blur, yPercent: -dir * travel, force3D: true });

    const tl = gsap.timeline({
      onComplete: () => {
        outgoing?.remove();
        turns[slot] = null;
        sig = '';
      },
    });
    if (outgoing) {
      tl.to(outgoing, { opacity: 0, '--b': blur, yPercent: dir * travel, duration: duration * OUT_FRACTION, ease: EASE }, 0);
    }
    tl.to(incoming, { opacity: 1, '--b': 0, yPercent: 0, duration, ease: EASE }, duration * IN_OFFSET);
    turns[slot] = tl;
  };

  const step = () => {
    if (!queue.length) queue = shuffled(tiles.map((_, i) => i));
    turn(queue.shift()!);
  };

  // ---- timer: only while the wall is on screen and the tab is visible ----
  let timer: gsap.core.Tween | null = null;
  let onScreen = false;
  const schedule = () => {
    timer?.kill();
    timer = onScreen && !document.hidden ? gsap.delayedCall(cfg.interval,() => (step(), schedule())) : null;
  };
  ScrollTrigger.create({
    trigger: wall,
    start: 'top bottom',
    end: 'bottom top',
    onToggle: (self) => {
      onScreen = self.isActive;
      schedule();
    },
  });
  document.addEventListener('visibilitychange', schedule);

  // ---- glass: the marks painted into a 2D canvas, refracted per tile ----
  const src = document.createElement('canvas');
  const ctx = src.getContext('2d');
  if (!ctx) return;
  let version = 0;
  let sig = '';
  let radius = 28;

  const paint = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const r = wall.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    const marks = Array.from(wall.querySelectorAll<HTMLElement>('[data-stack-mark]'));
    const state = marks.map((m) => {
      const img = m.firstElementChild as HTMLImageElement;
      const ir = img.getBoundingClientRect();
      const tile = m.parentElement!;
      // gsap writes opacity inline, on the mark (turns) and the tile (reveal)
      const o = parseFloat(m.style.opacity || '1') * parseFloat(tile.style.opacity || '1');
      const b = parseFloat(m.style.getPropertyValue('--b') || '0') || 0;
      return { img, tile, ir, o, b };
    });
    const next =
      `${w}x${h}|` +
      state.map((s) => `${s.ir.left - r.left},${s.ir.top - r.top},${s.ir.width},${s.o.toFixed(3)},${s.b.toFixed(2)},${s.img.complete}`).join('|');
    if (next === sig) return;
    sig = next;
    if (src.width !== w || src.height !== h) {
      src.width = w;
      src.height = h;
    } else ctx.clearRect(0, 0, w, h);

    for (const s of state) {
      if (s.o <= 0.002 || !s.img.complete || !s.img.naturalWidth) continue;
      const tr = s.tile.getBoundingClientRect();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect((tr.left - r.left) * dpr, (tr.top - r.top) * dpr, tr.width * dpr, tr.height * dpr, radius * dpr);
      ctx.clip();
      ctx.globalAlpha = Math.min(1, s.o);
      ctx.filter = s.b > 0.05 ? `blur(${s.b * dpr}px)` : 'none';
      ctx.drawImage(s.img, (s.ir.left - r.left) * dpr, (s.ir.top - r.top) * dpr, s.ir.width * dpr, s.ir.height * dpr);
      ctx.restore();
    }
    version++;
  };

  const panes = (): GlassShape[] => {
    const r = wall.getBoundingClientRect();
    return tiles.map((t) => {
      const tr = t.getBoundingClientRect();
      return {
        inset: [tr.top - r.top, r.right - tr.right, r.bottom - tr.bottom, tr.left - r.left],
        radius,
        scale: 1,
      };
    });
  };

  const readRadius = () => {
    radius = parseFloat(getComputedStyle(tiles[0]).borderTopLeftRadius) || 28;
    sig = '';
  };
  readRadius();
  new ResizeObserver(readRadius).observe(wall);

  createGlass({
    host: wall,
    mount: (c) => wall.append(c),
    source: () => (paint(), src),
    version: () => version,
    box: () => wall,
    panes,
    transparent: true,
    tune: STACK_GLASS,
  });
}

/** The heading's letters sharpen out of a blur from its centre as it scrolls
 *  up the screen (scrubbed, like the Services and Projects titles); the rule
 *  and paragraph come in once as the section arrives (the tiles stay put). */
function initReveal(root: HTMLElement, reduced: boolean) {
  if (reduced) return;
  const title = root.querySelector<HTMLElement>('.ts_title');
  const rule = root.querySelector('[data-stack-rule]');
  const text = root.querySelector('[data-stack-text]');

  if (title)
    document.fonts.ready.then(() => {
      const chars = SplitText.create(title, { type: 'words,chars', charsClass: 'ts_char' }).chars;
      gsap
        .timeline({ scrollTrigger: { trigger: title, start: 'top 90%', end: 'top 40%', scrub: 0.6 } })
        .fromTo(
          chars,
          { filter: 'blur(18px)', opacity: 0, yPercent: 18 },
          { filter: 'blur(0px)', opacity: 1, yPercent: 0, ease: 'power2.out', stagger: { each: 0.06, from: 'center' } },
        );
    });

  const tl = gsap.timeline({
    defaults: { ease: 'hd.out', duration: 1.1 },
    scrollTrigger: { trigger: root, start: 'top 75%', once: true },
  });
  if (rule) tl.from(rule, { scaleX: 0, duration: 1.4, ease: 'hd.inOut' }, 0.15);
  if (text) tl.from(text, { y: 20, opacity: 0 }, 0.7);
}
