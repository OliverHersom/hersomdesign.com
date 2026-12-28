/**
 * Case studies: one entry per project, rendered by the shared template
 * (components/case/CaseStudy.astro, Figma 158:22) at /projects/<slug>.
 *
 *   Hero           full screen: the client's name and the one-line promise
 *   Project Scope  the project in one big sentence, a short intro, the facts
 *   blocks         the story, in any order: pictures (full, pair), a large
 *                  line on its own (statement), sections with a label, a
 *                  headline and a text, the client's words (quote)
 *   Next project   keep scrolling to open it (CaseNext.astro)
 *
 * Optional fields (year, stack, live, …) simply drop out when missing.
 */

import type { ImageMetadata } from 'astro';
import voltaraHero from '@/assets/case/voltara/voltara-hero.jpg';
import voltaraShowcasePoster from '@/assets/case/voltara/voltara-showcase-poster.jpg';
import voltaraLaptop from '@/assets/case/voltara/voltara-laptop.jpg';
import voltaraPhone from '@/assets/case/voltara/voltara-phone.jpg';
import voltaraHouse from '@/assets/case/voltara/voltara-house.jpg';
import voltaraTablet from '@/assets/case/voltara/voltara-tablet.jpg';
import voltaraPhoneStorage from '@/assets/case/voltara/voltara-phone-storage.jpg';
import voltaraPortrait from '@/assets/case/voltara/jana.jpg';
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
  poster?: string | ImageMetadata;
  /** stands in for a visual still to be made: dimmed, with this note over it */
  placeholder?: string;
}

/** One thing the project achieved, as a row of the results list. */
export interface Result {
  /** the figure, set large ('2.4'); without one the row is numbered 01, 02, …
   *  It is a claim about the client: only confirmed figures go live */
  value?: string;
  /** small behind the figure ('X', '%') */
  unit?: string;
  title: string;
  text: string;
}

/** The blocks a case is told with, after the Project Scope. */
export type Block =
  /** one visual across the full width */
  | { type: 'full'; media: Media }
  /** two visuals side by side, landscape or (tall) portrait */
  | { type: 'pair'; media: [Media, Media]; tall?: boolean }
  /** one large line on its own */
  | { type: 'statement'; text: string }
  /** a chapter: label and rule, headline, text in the right half */
  | { type: 'section'; label: string; heading: string; body: string[]; results?: Result[] }
  /** the client's words, in the right half */
  | { type: 'quote'; text: string; name: string; company: string; portrait?: ImageMetadata };

export interface CaseStudy {
  slug: string;
  client: string;
  /** the one-line promise under the client's name */
  title: string;
  seo: { title: string; description: string };
  facts: {
    industry: string;
    services: string[];
    stack?: string[];
    year?: string;
    /** the client's own site */
    live?: { label: string; href: string };
  };
  hero: Media;
  scope: { heading: string; body: string[] };
  blocks: Block[];
}

/**
 * A placeholder case, until the real one is written: the template filled
 * with stand-in copy and the home page card's image, so the next-project flow
 * works for every project.
 */
function placeholder(slug: string, client: string, image: ImageMetadata): CaseStudy {
  const lorem =
    'Lorem ipsum dolor sit amet, consetetur sadipscing elitr, sed diam nonumy eirmod tempor invidunt ut labore et dolore magna aliquyam erat.';
  return {
    slug,
    client,
    title: 'Case study coming soon',
    seo: {
      title: `${client} – Case study | hersom design`,
      description: `The ${client} case study by hersom design, coming soon.`,
    },
    facts: { industry: 'Placeholder', services: ['Web design', 'Branding'] },
    hero: { kind: 'image', src: image, alt: `The ${client} project` },
    scope: { heading: `Placeholder: the ${client} case study is being written.`, body: [lorem] },
    blocks: [
      { type: 'full', media: { kind: 'image', src: image, alt: `The ${client} project` } },
      { type: 'statement', text: 'Placeholder: one large line about the project.' },
      { type: 'section', label: 'Visual Identity', heading: 'Placeholder: what we created, in one sentence.', body: [lorem] },
      { type: 'section', label: 'Deliveries & Results', heading: 'Placeholder: what changed.', body: [lorem] },
    ],
  };
}

/** in the home page's order: the next project follows on from each */
export const caseStudies: CaseStudy[] = [
  {
    slug: 'voltara',
    client: 'Voltara Energy',
    title: 'Redefining Premium Energy Solutions for the individual user and beyond',
    seo: {
      title: 'Voltara – Redefining Premium Energy Solutions | hersom design',
      description:
        'Website relaunch and brand design system for Voltara, a premium provider of smart, sustainable home energy solutions.',
    },
    facts: {
      industry: 'Home Energy Systems',
      year: '2025',
      live: { label: 'voltara.energy', href: 'https://www.voltara.energy/' },
      services: ['Web Design', 'Branding', 'UI/UX', '3D & Animation'],
      stack: ['GSAP', 'Webflow', 'Astro', 'Unicorn'],
    },
    // full screen: at least 2000px wide, better 2800
    hero: { kind: 'image', src: voltaraHero, alt: 'The Voltara website on a laptop in a server rack' },
    scope: {
      heading:
        'Redesigning personal energy ecosystems and turning complex hardware into seamless digital experiences.',
      body: [
        'Voltara specializes in smart, sustainable home energy solutions. Together, we relaunched their website and digital brand presence, creating a comprehensive brand design system for future use cases and touchpoints.',
      ],
    },
    blocks: [
      {
        type: 'full',
        media: {
          kind: 'video',
          src: 'https://hersom.b-cdn.net/Voltara_Showcase_Dark.mp4',
          poster: voltaraShowcasePoster, // its first frame
          alt: 'The Voltara website in motion: the home page, product pages and the tablet view',
        },
      },
      {
        type: 'statement',
        text: 'A state-of-the-art digital design that pushes boundaries and embeds a premium feel in the user’s experience.',
      },
      {
        type: 'pair',
        media: [
          { kind: 'image', src: voltaraPhone, alt: 'The Voltara wallbox page on a phone, among blue charging cables' },
          // to come: a product render or an animation
          { kind: 'image', src: voltaraPhone, alt: '', placeholder: 'Product Render or animation' },
        ],
      },
      { type: 'full', media: { kind: 'image', src: voltaraHouse, alt: 'The Voltara product world on a laptop' } },
      {
        type: 'section',
        label: 'Visual Identity',
        heading: 'In the fiercely competitive energy sector, we created a standout lighthouse visual & Brand identity.',
        body: [
          'Voltara’s brand story and history embody a transparent and honest approach to the market, prioritizing quality over loud promotion to showcase their services.',
          'The visual language we developed ensures this ethos is clearly reflected in their digital presence, delivering an industry-leading identity that captivates audiences while highlighting premium products and the opportunities they offer to both individuals and clients.',
        ],
      },
      {
        type: 'pair',
        tall: true,
        media: [
          { kind: 'image', src: voltaraTablet, alt: 'A Voltara energy cost page on a tablet' },
          { kind: 'image', src: voltaraPhoneStorage, alt: 'A Voltara storage product on a phone' },
        ],
      },
      {
        type: 'section',
        label: 'Deliveries & Results',
        heading: 'In the fiercely competitive energy sector, we created a standout lighthouse visual & Brand identity.',
        body: [
          'Voltara’s brand story and history embody a transparent and honest approach to the market, prioritizing quality over loud promotion to showcase their services.',
        ],
        // the figures are real (confirmed by Oliver, 2026-12-28); BEFORE LAUNCH:
        // give each row its own text (all three share one for now)
        results: [
          {
            value: '3.2',
            unit: 'X',
            title: 'More Site Visitors',
            text: 'Voltara’s brand story and history embody a transparent and honest approach to the market.',
          },
          {
            value: '160',
            unit: '%',
            title: 'Brand Recognition',
            text: 'Voltara’s brand story and history embody a transparent and honest approach to the market.',
          },
          {
            value: '2.4',
            unit: 'X',
            title: 'More Leads',
            text: 'Voltara’s brand story and history embody a transparent and honest approach to the market.',
          },
        ],
      },
      {
        type: 'full',
        media: { kind: 'image', src: voltaraLaptop, alt: 'The Voltara home page on a laptop' },
      },
      {
        // STAND-IN TEXT from the design, not the client's words: replace before launch
        type: 'quote',
        text: 'After a rough quarter, we needed hands fast. Their team jumped in with clear pricing and flexible coverage for weekend rushes and supplier delays. They’ve become our first call when operations get tight.',
        name: 'Jana Terpetschnig',
        company: 'Voltara Energy',
        portrait: voltaraPortrait,
      },
    ],
  },
  placeholder('21-bitcoin', '21 Bitcoin', bitcoinCard),
  placeholder('coneva', 'coneva', conevaCard),
  placeholder('dynamis-group', 'Dynamis Group', dynamisCard),
  placeholder('jacando', 'Jacando', jacandoCard),
];

export const getCaseStudy = (slug: string) => caseStudies.find((c) => c.slug === slug);
