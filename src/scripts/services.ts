/**
 * Services ring (components/Services.astro).
 *
 * While the section scrolls through, the ring turns: every service passes
 * the front (3 o'clock, facing the copy) once, the first at the moment the
 * stage pins (the ring centred on screen), the last as it lets go. On the way
 * in and out it holds still. The list has a start and an end: nothing sits
 * above the first service or below the last.
 *
 * Every frame on screen each row gets its angle from the front (--sv-a), how
 * close it is to the front (--sv-t: size, weight), its brightness
 * (--sv-l) and its fade towards the back (--sv-o). The ring's centre is sent
 * to the backdrop (`hd:services-ring`) so the glass logo sits in it.
 *
 * The copy rises line by line as the stage arrives.
 * Reduced motion: the ring holds the still from the markup.
 */
import { gsap, SplitText, prefersReducedMotion } from './motion';

const RING = {
  minGap: 24, // px (and at least 3.5vw on wide screens): below it, things shrink
};

// The glass logo (a layer of the backdrop scene). Measured in the scene: its
// width is 0.72 x the viewport height x (scale + 0.2). Its scale follows the
// ring's radius r (in viewport heights), x --sv-logo.
const LOGO = {
  width: 0.72,
  maxScale: 0.22, // the editor value
  perRadius: 1.05,
};
const logoScale = (r: number, size: number) => Math.min(LOGO.maxScale, LOGO.perRadius * r) * size;

// the portrait / phone layout (as in Services.astro)
const NARROW = '(max-aspect-ratio: 1/1), (max-width: 899px)';

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export function initServices(root: HTMLElement) {
  const ring = root.querySelector<HTMLElement>('[data-sv-ring]');
  const probe = root.querySelector<HTMLElement>('[data-sv-probe]');
  const list = ring?.querySelector<HTMLElement>('.sv_list');
  const copy = root.querySelector<HTMLElement>('.sv_copy');
  const items = [...root.querySelectorAll<HTMLElement>('[data-sv-item]')];
  if (!ring || !probe || !list || !items.length) return;

  const reduce = prefersReducedMotion();
  const n = items.length;
  let step = 6.5; // degrees between rows (--sv-step)
  let fadeFrom = 84;
  let fadeTo = 104;
  let lightReach = 3.2; // rows either side of the front that brighten
  let frontScale = 1.22; // the front row's size
  let logoSize = 1; // the glass logo's size, x its fit to the ring
  let blur = 9; // the backdrop blur while the section is up
  let edgeFade = 0; // px: rows fade out over this much at the top and bottom of the screen
  let logoX = 0; // px: the glass logo, from the ring's centre (phones)
  let logoY = 0;
  let logoLeftAt: number | null = null; // px from the left: the logo's centre (wide)
  let scale = 0; // the logo's scale in the scene
  let widths: number[] = []; // each row's length, px
  const last = items.map(() => '');

  // ---- layout: the ring's settings from CSS (--sv-* in Services.astro).
  // Wide: logo, ring and copy sit side by side with the same gap between
  // each: the logo's left edge at --sv-logo-left, the copy at --sv-copy-x,
  // and logo, gap, front row (the longest), gap in between. If the gaps would
  // get too small, the rows shrink.
  // Phones: the ring sits at --sv-cx / --sv-cy with the logo in its centre;
  // the rows shrink if the longest would run into the copy. ----
  const num = (cs: CSSStyleDeclaration, name: string, fallback: number) => {
    const v = parseFloat(cs.getPropertyValue(name));
    return Number.isFinite(v) ? v : fallback;
  };
  // a length in px, vw or vh
  const px = (cs: CSSStyleDeclaration, name: string) => {
    const raw = cs.getPropertyValue(name).trim();
    const v = parseFloat(raw) || 0;
    if (raw.endsWith('vh')) return (v * innerHeight) / 100;
    if (raw.endsWith('vw')) return (v * innerWidth) / 100;
    return v;
  };
  const layout = () => {
    const cs = getComputedStyle(root);
    step = Math.max(0.5, num(cs, '--sv-step', step));
    fadeTo = num(cs, '--sv-fade-to', fadeTo);
    fadeFrom = Math.min(fadeTo - 1, num(cs, '--sv-fade-from', fadeFrom));
    lightReach = Math.max(0.5, num(cs, '--sv-light-reach', lightReach));
    frontScale = num(cs, '--sv-front', frontScale);
    logoSize = num(cs, '--sv-logo', logoSize);
    blur = num(cs, '--sv-blur', blur);
    edgeFade = px(cs, '--sv-edge-fade');
    logoX = px(cs, '--sv-logo-x');
    logoY = px(cs, '--sv-logo-y');
    last.fill('');
    list.style.fontSize = '';
    ring.style.left = '';
    logoLeftAt = null;
    const R = probe.offsetWidth;
    scale = logoScale(R / innerHeight, logoSize);
    if (!copy) return;
    const copyLeft = copy.getBoundingClientRect().left;
    const fontSize = parseFloat(getComputedStyle(list).fontSize);
    const longest = Math.max(...items.map((el) => el.querySelector<HTMLElement>('.sv_w-reg')?.offsetWidth ?? 0));
    let front = longest * frontScale; // the longest row, at the front

    if (matchMedia(NARROW).matches) {
      const ringBox = ring.getBoundingClientRect();
      // only when the copy sits beside the ring (not under it)
      if (copyLeft < ringBox.left) return;
      const fit = (copyLeft - RING.minGap - (ringBox.left + R)) / front;
      if (fit < 1) list.style.fontSize = `${fontSize * fit}px`;
      return;
    }

    let logoW = LOGO.width * innerHeight * (scale + 0.2);
    const logoLeft = px(cs, '--sv-logo-left');
    const minGap = Math.max(RING.minGap, innerWidth * 0.035);
    let gap = (copyLeft - logoLeft - logoW - front) / 2;
    if (gap < minGap) {
      // logo and rows shrink together
      const k = Math.max(0.2, (copyLeft - logoLeft - 2 * minGap) / (logoW + front));
      list.style.fontSize = `${fontSize * k}px`;
      front *= k;
      logoW *= k;
      scale = logoW / (LOGO.width * innerHeight) - 0.2;
      gap = (copyLeft - logoLeft - logoW - front) / 2;
    }
    const inner = logoLeft + logoW + gap; // where the rows start
    ring.style.left = `${inner - R}px`;
    logoLeftAt = logoLeft + logoW / 2;
  };

  // ---- Light runs narrower than Regular: spread its letters so the two
  // layers of a row stay on top of each other while they crossfade ----
  const matchWidths = () => {
    items.forEach((el) => {
      const reg = el.querySelector<HTMLElement>('.sv_w-reg');
      const light = el.querySelector<HTMLElement>('.sv_w-light');
      if (!reg || !light) return;
      light.style.letterSpacing = '';
      const fs = parseFloat(getComputedStyle(light).fontSize) || 1;
      const gaps = Math.max(1, (light.textContent ?? '').trim().length - 1);
      const extra = (reg.getBoundingClientRect().width - light.getBoundingClientRect().width) / gaps / fs;
      light.style.letterSpacing = `calc(var(--tracking) + ${extra.toFixed(4)}em)`;
    });
  };

  const relayout = () => {
    layout();
    matchWidths();
    widths = items.map((el) => el.offsetWidth);
    tick();
  };
  document.fonts.ready.then(relayout);
  new ResizeObserver(relayout).observe(root);

  // ---- the ring ----
  // cy: the ring's centre on screen, px
  const place = (turn: number, cy: number) => {
    const R = probe.offsetWidth;
    items.forEach((el, i) => {
      // angle from the front; the list has a start and an end, no wrap
      const a = i * step - turn;
      const d = Math.abs(a);
      const t = Math.max(0, 1 - d / step);
      const light = smooth(1 - d / (step * lightReach));
      let fade = 1 - smooth((d - fadeFrom) / (fadeTo - fadeFrom));
      // and towards the top and bottom of the screen, by the row's middle
      if (edgeFade > 0) {
        const y = cy + (R + (widths[i] ?? 0) / 2) * Math.sin((a * Math.PI) / 180);
        fade *= smooth(Math.min(y, innerHeight - y) / edgeFade);
      }
      const key = `${a.toFixed(2)}|${fade.toFixed(3)}`;
      if (key === last[i]) return;
      last[i] = key;
      el.style.setProperty('--sv-a', `${a.toFixed(2)}deg`);
      el.style.setProperty('--sv-t', t.toFixed(3));
      el.style.setProperty('--sv-l', light.toFixed(3));
      el.style.setProperty('--sv-o', fade.toFixed(3));
    });
  };

  // the glass logo follows the ring's centre, plus its own offset
  // (viewport fractions)
  const sendCentre = (r: DOMRect) => {
    window.dispatchEvent(
      new CustomEvent('hd:services-ring', {
        detail: {
          x: (logoLeftAt ?? r.left + logoX) / innerWidth,
          y: (r.top + logoY) / innerHeight,
          scale,
          blur,
        },
      }),
    );
  };

  const tick = () => {
    const box = root.getBoundingClientRect();
    const pinLen = Math.max(1, box.height - innerHeight);
    // 0 as the stage pins (ring centred on screen, first service at the
    // front), 1 as it lets go (last service at the front); the ring holds
    // still while the section scrolls in and out
    const s = Math.min(1, Math.max(0, -box.top / pinLen));
    const centre = ring.getBoundingClientRect();
    if (!reduce) place(s * (n - 1) * step, centre.top);
    sendCentre(centre);
  };

  new IntersectionObserver(([e]) => (e.isIntersecting ? gsap.ticker.add(tick) : gsap.ticker.remove(tick)), {
    rootMargin: '100px 0px',
  }).observe(root);
  tick();

  // ---- copy ----
  // The heading's letters sharpen out of a blur from its centre as the stage
  // scrolls up (scrubbed, like the Projects title); once it is in, the
  // paragraph's lines and the button rise out of a blur one after another.
  if (reduce) return;
  document.fonts.ready.then(() => {
    const title = root.querySelector<HTMLElement>('.sv_title');
    const text = root.querySelector<HTMLElement>('.sv_text');
    const cta = root.querySelector<HTMLElement>('.sv_cta');

    if (title) {
      const chars = SplitText.create(title, { type: 'words,chars', charsClass: 'sv_char' }).chars;
      gsap
        .timeline({ scrollTrigger: { trigger: root, start: 'top 60%', end: 'top 10%', scrub: 0.6 } })
        .fromTo(
          chars,
          { filter: 'blur(18px)', opacity: 0, yPercent: 18 },
          { filter: 'blur(0px)', opacity: 1, yPercent: 0, ease: 'power2.out', stagger: { each: 0.06, from: 'center' } },
        );
    }

    const lines = text ? SplitText.create(text, { type: 'lines', linesClass: 'sv_tline' }).lines : [];
    const rest = [...lines, ...(cta ? [cta] : [])];
    if (rest.length)
      gsap.fromTo(
        rest,
        { autoAlpha: 0, y: 24, filter: 'blur(10px)' },
        {
          autoAlpha: 1,
          y: 0,
          filter: 'blur(0px)',
          ease: 'hd.out',
          duration: 1.1,
          stagger: 0.12,
          clearProps: 'filter',
          scrollTrigger: { trigger: root, start: 'top 15%', toggleActions: 'play none none reverse' },
        },
      );
  });
}
