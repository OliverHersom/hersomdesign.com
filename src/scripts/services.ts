/**
 * Services: the list makes room for the glass logo on the centre of the
 * screen (services-arc.ts). Every frame while the list is on screen, each
 * row's distance from the screen's centre sets its offset and brightness, so
 * scrolling rolls the bulge through the list. Which way it gives way (bowing
 * sideways, or parting vertically) is set by the CSS layout: --sv-mode.
 * The heading sharpens out of a blur, letter by letter, as the section
 * scrolls in (scrubbed).
 *
 * Reduced motion: the list keeps the Figma still from the markup.
 */
import { gsap, SplitText, prefersReducedMotion } from './motion';
import { arcAt } from './services-arc';

export function initServices(root: HTMLElement) {
  if (prefersReducedMotion()) return;

  const list = root.querySelector<HTMLElement>('[data-sv-list]');
  const items = [...root.querySelectorAll<HTMLElement>('[data-sv-item]')];
  const title = root.querySelector<HTMLElement>('[data-sv-title]');

  // ---- list ----
  if (list && items.length) {
    let centres: number[] = []; // row centres from the list's top, px
    let rowH = 1;
    let mode: 'side' | 'part' = 'side';
    const last = items.map(() => '');

    // (rows only ever move by transform, so their layout rects are stable)
    const layout = () => {
      const top = list.getBoundingClientRect().top;
      const shift = (el: HTMLElement) => parseFloat(el.style.getPropertyValue('--sv-y')) || 0;
      centres = items.map((el) => {
        const r = el.getBoundingClientRect();
        return r.top - shift(el) - top + r.height / 2;
      });
      rowH = items[0].offsetHeight || 1;
      mode = getComputedStyle(root).getPropertyValue('--sv-mode').trim() === 'part' ? 'part' : 'side';
    };
    layout();
    new ResizeObserver(layout).observe(root);

    // Light runs narrower than Regular, so the two layers of a row drift apart
    // along the line while they crossfade. Spread the Light letters until its
    // row is exactly as wide as the Regular one (in em, so it holds at any size).
    const matchWidths = () => {
      items.forEach((el) => {
        const reg = el.querySelector<HTMLElement>('.sv_w-reg');
        const light = el.querySelector<HTMLElement>('.sv_w-light');
        if (!reg || !light) return;
        light.style.letterSpacing = '';
        const fs = parseFloat(getComputedStyle(light).fontSize) || 1;
        const gaps = Math.max(1, (light.textContent ?? '').length - 1);
        const extra = (reg.getBoundingClientRect().width - light.getBoundingClientRect().width) / gaps / fs;
        light.style.letterSpacing = `calc(var(--tracking) + ${extra.toFixed(4)}em)`;
      });
    };
    document.fonts.ready.then(matchWidths);

    const tick = () => {
      const top = list.getBoundingClientRect().top;
      const vh = window.innerHeight;
      items.forEach((el, i) => {
        const a = arcAt(top + centres[i] - vh / 2, vh, mode, rowH);
        const key = `${a.x.toFixed(1)}|${a.y.toFixed(1)}|${a.light.toFixed(3)}|${a.fade.toFixed(3)}`;
        if (key === last[i]) return;
        last[i] = key;
        el.style.setProperty('--sv-x', `${a.x.toFixed(1)}px`);
        el.style.setProperty('--sv-y', `${a.y.toFixed(1)}px`);
        el.style.setProperty('--sv-l', a.light.toFixed(3));
        el.style.setProperty('--sv-o', a.fade.toFixed(3));
      });
    };

    new IntersectionObserver(([e]) => (e.isIntersecting ? gsap.ticker.add(tick) : gsap.ticker.remove(tick)), {
      rootMargin: '100px 0px',
    }).observe(list);
    tick();
  }

  // ---- heading: letters sharpen as the section comes in ----
  if (title) {
    document.fonts.ready.then(() => {
      const split = SplitText.create(title, { type: 'words,chars', charsClass: 'sv_char' });
      gsap.fromTo(
        split.chars,
        { filter: 'blur(14px)', opacity: 0.2 },
        {
          filter: 'blur(0px)',
          opacity: 1,
          ease: 'power2.out',
          stagger: { each: 0.05 },
          scrollTrigger: { trigger: root, start: 'top 75%', end: 'center 55%', scrub: 0.6 },
        },
      );
    });
  }
}
