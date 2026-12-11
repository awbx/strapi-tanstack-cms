/**
 * A Strapi entry (one locale of a page, article or event, as the Document
 * Service returns it with `SEARCH_POPULATE`) as a search index document.
 * Pure: the plugin's `transformEntry` calls it, and so do the unit tests.
 */
import {
  clipText,
  contentPath,
  localizePath,
  richTextToSearchText,
  searchDocumentId,
  sectionsToSearchText,
  type SearchContentType,
  type SearchDocument,
} from '@cms/shared/search';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Entry = Record<string, any>;

const MEDIA = { fields: ['url', 'alternativeText', 'focalPoint'] };
const METADATA = { populate: { shareImage: MEDIA } };
const CATEGORY = { fields: ['name', 'slug'] };
const ALL = { populate: '*' };

/** The sections a page or a shared section holds, with what carries their text. */
const SECTIONS = {
  'sections.hero': { populate: { picture: MEDIA } },
  'sections.bottom-actions': ALL,
  'sections.feature-columns-group': { populate: { features: true } },
  'sections.feature-rows-group': { populate: { features: true } },
  'sections.testimonials-group': { populate: { testimonials: true } },
  'sections.large-video': ALL,
  'sections.rich-text': ALL,
  'sections.pricing': { populate: { plans: { populate: { features: true } } } },
  'sections.lead-form': ALL,
  'sections.articles-section': ALL,
  'sections.events-section': ALL,
  'sections.contact-form': ALL,
  // A form block: its title only (`intro` is not a text key; the form's own texts are not the page's).
  'sections.form': ALL,
};

/** What each type's entries are read with: the text, the category and an image. */
export const SEARCH_POPULATE: Record<SearchContentType, Record<string, unknown>> = {
  article: { coverImage: MEDIA, category: CATEGORY, metadata: METADATA },
  event: { coverImage: MEDIA, category: CATEGORY, metadata: METADATA },
  page: {
    metadata: METADATA,
    contentSections: {
      on: {
        ...SECTIONS,
        // A shared section's text is the page's (sectionsToSearchText): indexed
        // with it, in the page's locale. Re-indexed when it is published
        // (utils/shared-sections.ts).
        'sections.shared-section': { populate: { sharedSection: { populate: { sections: { on: SECTIONS } } } } },
      },
    },
  },
};

const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** The Media Library's focal point (`{ x, y }`, percent), for the result's cropped thumbnail. */
function focal(value: unknown): { x: number; y: number } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { x, y } = value as { x?: unknown; y?: unknown };
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;
  return ok(x) && ok(y) ? { x, y } : undefined;
}

function image(...candidates: unknown[]): SearchDocument['image'] {
  for (const media of candidates) {
    if (media && typeof media === 'object' && typeof (media as Entry).url === 'string' && (media as Entry).url) {
      const alt = (media as Entry).alternativeText;
      const focalPoint = focal((media as Entry).focalPoint);
      return { url: (media as Entry).url, alt: typeof alt === 'string' && alt ? alt : null, ...(focalPoint && { focalPoint }) };
    }
  }
  return null;
}

function isoDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * The index document of `entry`, or null when it must not be indexed: a
 * draft (no `publishedAt`), an entry without a document id or locale, or an
 * article or event without a slug.
 */
export function buildSearchDocument(type: SearchContentType, entry: Entry | null | undefined, defaultLocale: string): SearchDocument | null {
  if (!entry || !entry.publishedAt || typeof entry.documentId !== 'string' || typeof entry.locale !== 'string') return null;
  // Only pages have an empty slug (the home page); an article without one has no URL.
  if (type !== 'page' && (typeof entry.slug !== 'string' || !entry.slug)) return null;
  const { documentId, locale } = entry;
  const metadata: Entry = entry.metadata ?? {};
  const sections: Entry[] = Array.isArray(entry.contentSections) ? entry.contentSections : [];
  const hero = sections.find((section) => section?.__component === 'sections.hero');

  let title: string;
  let excerpt: string;
  let body: string;
  if (type === 'page') {
    title = text(metadata.metaTitle) || text(entry.shortName) || text(hero?.title) || text(entry.slug) || 'Home';
    excerpt = text(metadata.metaDescription) || text(hero?.description);
    body = sectionsToSearchText(sections);
  } else {
    title = text(entry.title);
    excerpt = text(entry.excerpt) || text(metadata.metaDescription);
    body = richTextToSearchText(type === 'article' ? entry.content : entry.description);
    if (type === 'event' && text(entry.location)) body = `${text(entry.location)} ${body}`.trim();
  }

  const category = entry.category && typeof entry.category === 'object' ? (entry.category as Entry) : null;
  return {
    id: searchDocumentId(type, documentId, locale),
    type,
    documentId,
    locale,
    title,
    excerpt,
    body: clipText(body),
    url: localizePath(contentPath(type, entry.slug), locale, defaultLocale),
    category: typeof category?.slug === 'string' ? category.slug : null,
    categoryName: typeof category?.name === 'string' ? category.name : null,
    publishedAt: isoDate(entry.publishedAt),
    image: image(entry.coverImage, metadata.shareImage, hero?.picture),
  };
}
