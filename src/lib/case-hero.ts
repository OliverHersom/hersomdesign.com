/**
 * Resized files for the case study pictures in src/assets.
 */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

const WIDTHS = [800, 1200, 1600, 2000];

async function files(meta: ImageMetadata, sizes: string) {
  const widths = WIDTHS.filter((w) => w < meta.width).concat(meta.width);
  const img = await getImage({ src: meta, widths, sizes, format: 'webp' });
  return { src: img.src, srcset: img.srcSet.attribute, sizes, width: meta.width, height: meta.height };
}

/** the full-screen hero: covers the screen, so on a tall one it is drawn as
 *  wide as the screen's height asks for. The home page's cards (on hover) and
 *  the next-project card load exactly these files, ahead of the page */
export const heroImage = (meta: ImageMetadata) =>
  files(meta, `max(100vw, ${Math.round((meta.width / meta.height) * 100)}vh)`);

/** every other case picture. `ratio` is its frame's shape (width / height), square
 *  at most on phones; `vw` the frame's width on larger screens */
export function caseImage(meta: ImageMetadata, ratio: number, vw = 100) {
  // a cropped picture is drawn wider than its frame: ask for that many more px
  const crop = (r: number) => Math.max(1, meta.width / meta.height / r);
  const phone = Math.round(100 * crop(Math.min(1, ratio)));
  return files(meta, `(max-width: 767px) ${phone}vw, ${Math.round(vw * crop(ratio))}vw`);
}
