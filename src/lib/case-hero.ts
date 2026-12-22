/**
 * The case study hero image: the same picture as the project's card on the
 * home page. The card preloads exactly these files on click
 * (scripts/case-transition.ts), so the hero is ready when the card lands in
 * its place on the case page.
 */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

export const HERO_SIZES = '100vw';
const WIDTHS = [800, 1200, 1600, 2000];

/** the widest shape a case picture may take, width / height (1: at least as
 *  tall as it is wide). Wider pictures are cropped at the sides */
export const MAX_RATIO = 1;
export const caseRatio = (width: number, height: number) => Math.min(MAX_RATIO, width / height);

/** also every other case image from src/assets; `sizes`: the frame's width, in vw */
export async function heroImage(meta: ImageMetadata, sizes = HERO_SIZES) {
  const widths = WIDTHS.filter((w) => w < meta.width).concat(meta.width);
  // a cropped picture is drawn wider than its frame: ask for that many more px
  const ratio = meta.width / meta.height;
  const crop = ratio / caseRatio(meta.width, meta.height);
  const drawn = sizes.replace(/([\d.]+)vw/g, (_, n) => `${Math.round(Number(n) * crop)}vw`);
  const img = await getImage({ src: meta, widths, sizes: drawn, format: 'webp' });
  return {
    src: img.src,
    srcset: img.srcSet.attribute,
    sizes: drawn,
    width: meta.width,
    height: meta.height,
  };
}
