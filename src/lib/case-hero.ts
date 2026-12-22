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

/** also every other case image from src/assets; `sizes` as the <img> is laid out */
export async function heroImage(meta: ImageMetadata, sizes = HERO_SIZES) {
  const widths = WIDTHS.filter((w) => w < meta.width).concat(meta.width);
  const img = await getImage({ src: meta, widths, sizes, format: 'webp' });
  return {
    src: img.src,
    srcset: img.srcSet.attribute,
    sizes,
    width: meta.width,
    height: meta.height,
  };
}
