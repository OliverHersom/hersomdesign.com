/**
 * Case studies: one entry per project, rendered by the shared template
 * (components/case/CaseStudy.astro) at /projects/<slug>.
 *
 * Every case tells the same story, in the same order, so a visitor always
 * knows where they are:
 *
 *   Hero        who the client is, the one-line promise, the facts
 *   01 Context  where the client stood and what they asked for
 *   02 Challenge the problem in one sentence, then why it was hard
 *   03 Approach the 2–4 principles the solution stands on
 *   The work    the visuals, told as a sequence of blocks (full, pair,
 *               split with text, statement) — the only free-form part
 *   04 Delivered what was made, as label / value pairs
 *   05 Outcome  what changed: numbers if there are any, a client quote
 *   Next case   keep scrolling to open the next project (CaseNext.astro)
 *
 * Optional fields (year, stats, quote, …) simply drop out when missing.
 */

import type { ImageMetadata } from 'astro';
import voltaraCard from '@/assets/projects/voltara.jpg';
import voltara2 from '@/assets/case/voltara/voltara-2.jpg';
import voltara3 from '@/assets/case/voltara/voltara-3.jpg';
import voltara6 from '@/assets/case/voltara/voltara-6.jpg';
import voltara7 from '@/assets/case/voltara/voltara-7.jpg';
import voltara8 from '@/assets/case/voltara/voltara-8.jpg';
import bitcoinCard from '@/assets/projects/21-bitcoin.jpg';
import conevaCard from '@/assets/projects/coneva.jpg';
import dynamisCard from '@/assets/projects/dynamis-group.jpg';
import jacandoCard from '@/assets/projects/jacando.jpg';

export interface Media {
  kind: 'image' | 'video';
  /** a remote URL, or an image in src/assets (resized at build time) */
  src: string | ImageMetadata;
  alt: string;
  /** intrinsic size, so the space is reserved before it loads */
  width?: number;
  height?: number;
  /** video only: a still shown until it plays */
  poster?: string;
}

/** The blocks "The work" is told with. */
export type Visual =
  /** one visual across the full width */
  | { type: 'full'; media: Media; caption?: string }
  /** two visuals side by side */
  | { type: 'pair'; media: [Media, Media]; caption?: string }
  /** a visual beside a short text */
  | { type: 'split'; media: Media; title?: string; text: string; side?: 'left' | 'right' }
  /** one large line on its own */
  | { type: 'statement'; text: string };

export interface CaseStudy {
  slug: string;
  client: string;
  /** the one-line promise under the client's name */
  title: string;
  intro: string;
  seo: { title: string; description: string };
  facts: {
    industry: string;
    services: string[];
    year?: string;
    /** the client's own site */
    live?: { label: string; href: string };
  };
  hero: Media;
  context: { heading: string; body: string[] };
  challenge: { heading: string; body: string[] };
  approach: { heading: string; intro?: string; principles: { title: string; text: string }[] };
  work: Visual[];
  delivered: { label: string; value: string }[];
  outcome: {
    heading: string;
    body: string[];
    stats?: { value: string; label: string }[];
    quote?: { text: string; name: string; role: string; portrait?: string };
  };
}

/**
 * A placeholder case, until the real one is written: the template filled
 * with stand-in copy and the home page card's image, so the card transition
 * and the next-project flow work for every project.
 */
function placeholder(slug: string, client: string, image: ImageMetadata): CaseStudy {
  const lorem =
    'Lorem ipsum dolor sit amet, consetetur sadipscing elitr, sed diam nonumy eirmod tempor invidunt ut labore et dolore magna aliquyam erat.';
  return {
    slug,
    client,
    title: 'Case study coming soon',
    intro: `Placeholder: the ${client} case study is being written. ${lorem}`,
    seo: {
      title: `${client} – Case study | hersom design`,
      description: `The ${client} case study by hersom design, coming soon.`,
    },
    facts: { industry: 'Placeholder', services: ['Web design', 'Branding'] },
    hero: { kind: 'image', src: image, alt: `The ${client} project` },
    context: { heading: 'Placeholder: where the client stood.', body: [lorem] },
    challenge: { heading: 'Placeholder: the problem in one sentence.', body: [lorem] },
    approach: {
      heading: 'Placeholder: the principles the solution stands on.',
      principles: [
        { title: 'Principle one', text: lorem },
        { title: 'Principle two', text: lorem },
        { title: 'Principle three', text: lorem },
      ],
    },
    work: [{ type: 'statement', text: 'Placeholder: the visuals of this project go here.' }],
    delivered: [
      { label: 'Website', value: 'Placeholder' },
      { label: 'Brand', value: 'Placeholder' },
    ],
    outcome: { heading: 'Placeholder: what changed.', body: [lorem] },
  };
}

/** in the home page's order: the next project follows on from each */
export const caseStudies: CaseStudy[] = [
  {
    slug: 'voltara',
    client: 'Voltara',
    title: 'Redefining Premium Energy Solutions',
    intro:
      'Voltara specializes in smart, sustainable home energy solutions. Together, we relaunched their website and digital brand presence, creating a comprehensive brand design system for future use cases and touchpoints.',
    seo: {
      title: 'Voltara – Redefining Premium Energy Solutions | hersom design',
      description:
        'Website relaunch and brand design system for Voltara, a premium provider of smart, sustainable home energy solutions.',
    },
    facts: {
      industry: 'Smart home energy',
      services: ['Website relaunch', 'Web design', 'Brand design system', 'Digital branding'],
      live: { label: 'voltara.energy', href: 'https://www.voltara.energy/' },
    },
    // the home page card's image: the card flies into this spot (case-transition.ts)
    hero: { kind: 'image', src: voltaraCard, alt: 'The Voltara website shown on devices' },
    context: {
      heading: 'A premium energy brand that lets its quality speak.',
      body: [
        'Voltara’s brand story and history embody a transparent and honest approach to the market, prioritizing quality over loud promotion to showcase their services.',
      ],
    },
    challenge: {
      // draft copy, built from the live case study: review before launch
      heading: 'Stand out in a fiercely competitive energy sector, without shouting.',
      body: [
        'The new presence had to carry Voltara’s quiet, quality-first attitude into every touchpoint, present premium hardware and software products side by side without blurring them, and give the brand a system it can grow into.',
      ],
    },
    approach: {
      heading: 'A standout lighthouse visual identity.',
      principles: [
        {
          title: 'A defined visual core',
          text: 'The core brand colors, along with the font and image style, define the key visual identity.',
        },
        {
          title: 'Light and dark, with purpose',
          text: 'A thoughtful mix of light and dark sections establishes contrast, clear website structure, and effectively separates hardware and software products.',
        },
        {
          title: 'Product meets interface',
          text: 'The fusion of industrial design products with UI elements and animation defined the standout style of Voltara’s brand appearance.',
        },
      ],
    },
    work: [
      {
        type: 'split',
        media: { kind: 'image', src: voltara2, alt: 'The Voltara wallbox page on a phone, among blue charging cables' },
        text: 'A state-of-the-art digital design that pushes boundaries and embeds a premium feel in the user’s experience.',
      },
      {
        type: 'full',
        media: { kind: 'image', src: voltara3, alt: 'The Voltara home page on a laptop: lower energy costs with smart control' },
      },
      { type: 'statement', text: 'A sophisticated and intuitive digital experience.' },
      {
        type: 'pair',
        media: [
          { kind: 'image', src: voltara6, alt: 'A Voltara energy cost page on a tablet' },
          { kind: 'image', src: voltara7, alt: 'A Voltara storage product on a phone' },
        ],
        caption: 'Hardware and software, each in its own world.',
      },
      {
        type: 'full',
        media: { kind: 'image', src: voltara8, alt: 'The Voltara product world on a laptop' },
      },
    ],
    delivered: [
      { label: 'Website', value: 'Relaunch of voltara.energy' },
      { label: 'Brand', value: 'A design system for future use cases and touchpoints' },
      { label: 'Products', value: 'Separate worlds for hardware and software' },
      { label: 'Motion', value: 'UI animation fused with industrial product renders' },
    ],
    outcome: {
      heading: 'An industry-leading identity that captivates.',
      body: [
        'The visual language we developed ensures this ethos is clearly reflected in their digital presence, delivering an industry-leading identity that captivates audiences while highlighting premium products and the opportunities they offer to both individuals and clients.',
      ],
      // stats and the client quote (Jana Terpetschnig, Voltara Energy) go here once we have them
    },
  },
  placeholder('21-bitcoin', '21 Bitcoin', bitcoinCard),
  placeholder('coneva', 'coneva', conevaCard),
  placeholder('dynamis-group', 'Dynamis Group', dynamisCard),
  placeholder('jacando', 'Jacando', jacandoCard),
];

export const getCaseStudy = (slug: string) => caseStudies.find((c) => c.slug === slug);
