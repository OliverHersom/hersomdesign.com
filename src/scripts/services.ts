/**
 * Services ring (components/Services.astro).
 *
 * While the section scrolls through, the ring turns: every service passes
 * the front (3 o'clock, facing the copy) once, the first at the moment the
 * stage pins, the last as it lets go. It keeps turning on the way in and out,
 * so it is already moving as it arrives. The list is one loop round the
 * visible half of the ring: a row leaving at the top comes back in at the
 * bottom, out of sight at the back.
 *
 * Every frame on screen each row gets its angle from the front (--sv-a), how
 * close it is to the front (--sv-t: size, weight, marker), its brightness
 * (--sv-l) and its fade towards the back (--sv-o). The ring's centre is sent
 * to the backdrop (`hd:services-ring`) so the glass logo sits in it.
 *
 * The copy rises line by line as the stage arrives.
 * Reduced motion: the ring holds the still from the markup.
 */
import { gsap, SplitText, prefersReducedMotion } from './motion';
import { servicesTunerEnabled, mountServicesTuner } from './services-tuner';

const RING = {
  gap: 40, // px the longest front row keeps from the copy
};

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
  let loop = n * step;
  let fadeFrom = 84;
  let fadeTo = 104;
  let lightReach = 3.2; // rows either side of the front that brighten
  let frontScale = 1.22; // the front row's size
  let logoSize = 1; // the glass logo's size, x its fit to the ring
  let blur = 9; // the backdrop blur while the section is up
  let edgeFade = 0; // px: rows fade out over this much at the top and bottom of the screen
  let logoX = 0; // px: the glass logo, from the ring's centre
  let logoY = 0;
  let widths: number[] = []; // each row's length, px
  const last = items.map(() => '');

  // ---- layout: the ring's settings from CSS (--sv-*, also set live by the
  // slider panel); the rows shrink if the longest one at the front would run
  // into the copy ----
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
    loop = n * step;
    // rows wrap round at the back (half the loop): be gone by then
    fadeTo = Math.min(loop / 2, num(cs, '--sv-fade-to', fadeTo));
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
    if (!copy) return;
    const ringBox = ring.getBoundingClientRect();
    const copyBox = copy.getBoundingClientRect();
    // only when the copy sits beside the ring (not under it)
    if (copyBox.left < ringBox.left) return;
    const longest = Math.max(...items.map((el) => el.querySelector<HTMLElement>('.sv_w-reg')?.offsetWidth ?? 0));
    const room = copyBox.left - RING.gap - (ringBox.left + probe.offsetWidth);
    const fit = room / (longest * frontScale);
    if (fit < 1) list.style.fontSize = `${parseFloat(getComputedStyle(list).fontSize) * fit}px`;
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
  // the slider panel changed a setting
  root.addEventListener('sv:tune', relayout);

  // ---- the ring ----
  // cy: the ring's centre on screen, px
  const place = (turn: number, cy: number) => {
    const R = probe.offsetWidth;
    items.forEach((el, i) => {
      // angle from the front, wrapped round the loop: -loop/2 .. loop/2
      const a = ((((i * step - turn + loop / 2) % loop) + loop) % loop) - loop / 2;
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
          x: (r.left + logoX) / innerWidth,
          y: (r.top + logoY) / innerHeight,
          r: probe.offsetWidth / innerHeight,
          logo: logoSize,
          blur,
        },
      }),
    );
  };

  const tick = () => {
    const box = root.getBoundingClientRect();
    const pinLen = Math.max(1, box.height - innerHeight);
    // 0 as the stage pins, 1 as it lets go; beyond either end it keeps turning
    const s = -box.top / pinLen;
    const centre = ring.getBoundingClientRect();
    if (!reduce) place(s * (n - 1) * step, centre.top);
    sendCentre(centre);
  };

  new IntersectionObserver(([e]) => (e.isIntersecting ? gsap.ticker.add(tick) : gsap.ticker.remove(tick)), {
    rootMargin: '100px 0px',
  }).observe(root);
  tick();
  if (servicesTunerEnabled()) mountServicesTuner(root);

  // ---- copy: lines rise as the stage arrives ----
  if (reduce) return;
  document.fonts.ready.then(() => {
    const blocks = [...root.querySelectorAll<HTMLElement>('[data-sv-reveal]')];
    const lines = blocks.flatMap((el) =>
      el.matches('.sv_cta')
        ? [el]
        : SplitText.create(el, { type: 'lines', mask: 'lines', linesClass: 'sv_tline' }).lines,
    );
    gsap.fromTo(
      lines,
      { yPercent: 110, autoAlpha: 0 },
      {
        yPercent: 0,
        autoAlpha: 1,
        ease: 'hd.out',
        duration: 1.1,
        stagger: 0.07,
        scrollTrigger: { trigger: root, start: 'top 45%', toggleActions: 'play none none reverse' },
      },
    );
  });
}
