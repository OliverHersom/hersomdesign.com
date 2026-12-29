/**
 * How much the portal's world draws, matched to the machine.
 *
 * The levels themselves are in water/config.js (render.levels), from the full
 * look to a light one. Most machines start at the full look; known weak
 * graphics start lower. While the portal shows, the time between pictures is
 * watched and a level is given up as soon as they come too slowly. It never
 * climbs while you look, only when the portal comes back on screen after a
 * smooth visit, and never to a level that was too slow before. So it settles
 * instead of jumping back and forth.
 */
const WATCH = {
  slowMs: 22, // pictures taking longer than this on average are too slow (60 a second = 16.7)
  verySlowMs: 45, // ...and longer than this: two levels at once
  settle: 450, // ms left out after the start or a change (new textures, first use)
  window: 700, // ms looked at before deciding
  least: 12, // ...and this many pictures at least
  smooth: 5, // this many good windows in a row: try a level higher next time
};
/** phones: 38 pictures a second still scroll well, and they take longer to get going */
const PHONE = { slowMs: 26, settle: 1200 };

export type Quality = ReturnType<typeof createQuality>;

/** the graphics chip's name, as far as the browser tells */
export function graphicsName(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
}

/** a Mac with an Apple chip, but not the big Pro, Max and Ultra ones (Safari
 *  only says "Apple GPU"; phones and tablets draw less as it is) */
const appleLaptop = (name: string) => /apple/i.test(name) && !/\b(pro|max|ultra)\b/i.test(name) && !matchMedia('(pointer: coarse)').matches;

/** the level to start with: the full look, unless the chip is known to be weak */
function firstLevel(name: string, last: number) {
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return last;
  const weak = /intel.*(hd|uhd|iris|graphics)/i.test(name) && !/\barc\b/i.test(name);
  // Apple's chips: High is where a MacBook's M3 runs smoothly
  if (appleLaptop(name)) return Math.min(1, last);
  if (weak || /radeon\(tm\) (graphics|vega|r\d)/i.test(name)) return Math.min(2, last);
  return 0;
}

export function createQuality(count: number, gpu: string, apply: (level: number) => void, phone = false) {
  const KEY = phone ? 'hd:portal-level-phone' : 'hd:portal-level'; // for this tab, so a reload starts where it settled
  const { slowMs, settle } = phone ? PHONE : WATCH;
  const last = count - 1;
  const tooSlow = new Set<number>();
  let level = firstLevel(gpu, last);
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { level: number; slow: number[] } | null;
    if (kept && kept.level >= 0 && kept.level <= last) {
      level = kept.level;
      kept.slow.forEach((l) => tooSlow.add(l));
    }
  } catch {
    /* no storage: start afresh */
  }
  if (appleLaptop(gpu)) tooSlow.add(0); // ...and it does not try Full on its own
  const first = level;
  let pinned = false; // chosen by hand (the ?perf readout)
  let locked = false; // the screen itself is slow: nothing to gain
  let firstMs = 0; // how slow it was before the first step down
  let from = first; // ...and the level that was at
  let good = 0;
  let quiet = 0; // ms still to leave out
  let spent = 0;
  let times: number[] = [];

  const restart = () => {
    quiet = settle;
    spent = 0;
    times = [];
  };
  const go = (to: number) => {
    level = to;
    good = 0;
    restart();
    apply(level);
    if (pinned) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ level, slow: [...tooSlow] }));
    } catch {
      /* no storage */
    }
  };
  restart();

  return {
    get level() {
      return level;
    },
    get pinned() {
      return pinned;
    },
    /** the portal comes on screen: after a smooth visit, try one level higher */
    enter() {
      if (!pinned && !locked && level > 0 && good >= WATCH.smooth && !tooSlow.has(level - 1)) go(level - 1);
      else restart();
    },
    /** ms since the last picture */
    sample(ms: number) {
      if (pinned || locked || ms <= 0 || ms > 1000) return;
      if (quiet > 0) {
        quiet -= ms;
        return;
      }
      times.push(ms);
      spent += ms;
      if (times.length < WATCH.least || spent < WATCH.window) return;
      // the average, without the slowest one (a hitch is no reason): on a slow
      // chip pictures come in bursts, so the middle one would look fine
      times.sort((a, b) => a - b).pop();
      const typical = times.reduce((a, b) => a + b, 0) / times.length;
      spent = 0;
      times = [];
      if (typical <= slowMs) {
        good++;
        return;
      }
      good = 0;
      if (!firstMs) {
        firstMs = typical;
        from = level;
      }
      if (level < last) {
        tooSlow.add(level);
        go(Math.min(last, level + (typical > WATCH.verySlowMs ? 2 : 1)));
      } else if (from < last && typical > 30 && typical < 36 && Math.abs(typical - firstMs) < 3) {
        // 30 a second whatever is drawn: a power saving mode holds the browser
        // back, not the graphics. Back to the better look.
        locked = true;
        tooSlow.clear();
        go(from);
      }
    },
    /** choose a level by hand; null: automatic again */
    pin(to: number | null) {
      pinned = to !== null;
      locked = false;
      firstMs = 0;
      if (to === null) {
        tooSlow.clear();
        if (appleLaptop(gpu)) tooSlow.add(0);
        go(first);
      } else go(Math.max(0, Math.min(last, to)));
    },
  };
}
