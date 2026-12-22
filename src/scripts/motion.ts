/**
 * Motion core: one GSAP instance, one Lenis instance, one RAF loop.
 * Every component imports from here so plugins register exactly once
 * and Vite bundles GSAP a single time.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { CustomEase } from 'gsap/CustomEase';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger, CustomEase, SplitText);

// House curves (shared with the CSS tokens --ease-out / --ease-in-out)
CustomEase.create('hd.out', 'M0,0 C0.3,0.9 0.1,1 1,1');
CustomEase.create('hd.inOut', 'M0,0 C0.7,0 0.16,1 1,1');
// a gentler in-out: an easy start and finish, no rush through the middle
CustomEase.create('hd.soft', 'M0,0 C0.42,0 0.32,1 1,1');

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** phones and tablets: the browser scrolls the page on its own thread, ahead
 *  of any script, so what a script moves along with the scroll lags behind */
export const touchScroll = () => !window.matchMedia('(hover: hover) and (pointer: fine)').matches;

let lenis: Lenis | null = null;

export function initSmoothScroll(): Lenis | null {
  if (lenis) return lenis;
  if (prefersReducedMotion()) return null;

  lenis = new Lenis({
    lerp: 0.1,
    wheelMultiplier: 1,
    anchors: true,
    autoRaf: false,
  });

  // Lenis rides GSAP's ticker so ScrollTrigger and smooth scroll share a frame.
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis?.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);

  return lenis;
}

export const getLenis = () => lenis;

export { gsap, ScrollTrigger, CustomEase, SplitText };
