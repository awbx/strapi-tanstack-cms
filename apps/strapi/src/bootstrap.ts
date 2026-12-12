import fs from 'fs';
import { set } from 'lodash';

import en from '../data/en.json';
import fr from '../data/fr.json';
import { leadFormSubmissions } from '../data/lead-form-submissions.json';
import articles from '../data/articles.json';
import articlesFr from '../data/articles.fr.json';
import events from '../data/events.json';
import eventsFr from '../data/events.fr.json';
import cookieConsent from '../data/cookie-consent.json';
import sharedSections from '../data/shared-sections.json';
import seedLocales from '../data/locales.json';
import { convertRichTextData, migrateRichText, richTextColumns } from './utils/rich-text';
import { hideLegacyAuthorField, migrateArticleAuthors } from './utils/authors';

// ─── Languages ─────────────────────────────────────────────────────────────────

/*
 * The seed's languages (data/locales.json; `pnpm create strapi-tanstack-cms`
 * writes it from the languages picked). Every locale listed is created, and on
 * a fresh database `defaultLocale` becomes Strapi's default (README
 * "Languages"). The demo content is written in English (data/en.json,
 * articles.json...) and French (data/fr.json, *.fr.json, `fr` keys): the
 * English goes to `en` when it is listed, else to the default locale; the
 * French to `fr` when it is listed and is not that locale. Other locales get
 * no content: the site shows the default locale's version with a notice until
 * editors translate it.
 */
interface SeedLocales {
  defaultLocale: string;
  locales: Array<{ code: string; name: string }>;
}
const LOCALES = seedLocales as SeedLocales;
const LOCALE_CODES = LOCALES.locales.map((locale) => locale.code);
/** Where the English demo content goes. */
const BASE = LOCALE_CODES.includes('en') ? 'en' : LOCALES.defaultLocale;
/** Where the French demo content goes, if anywhere. */
const FRENCH: string | null = LOCALE_CODES.includes('fr') && BASE !== 'fr' ? 'fr' : null;

// ─── Types ─────────────────────────────────────────────────────────────────────

type FileData = { filepath: string; originalFileName: string; size: number; mimetype: string };
type FileMap = Record<string, FileData>;
type SeedData = Record<string, unknown>;

/** Shape returned by strapi.db.query().findOne() in Strapi v5 */
interface DbEntity {
  id: number;
  documentId: string;
}

/** Minimal shape returned by the upload service */
interface UploadResult {
  id: number;
}

interface NavMaster {
  id: number;
}

interface NavItemData {
  title: string;
  type: 'INTERNAL' | 'EXTERNAL' | 'WRAPPER';
  path?: string;
  uiRouterKey: string;
  menuAttached?: boolean;
  order: number;
  parent?: NavMaster | null;
}

// ─── Seed data types ────────────────────────────────────────────────────────

interface MetadataSeed {
  metaTitle: string;
  metaDescription: string;
  twitterCardType?: string;
  twitterUsername?: string;
  shareImage?: null;
}

interface ContentSection {
  __component: string;
  features?: unknown[];
  logos?: unknown[];
  testimonials?: unknown[];
  [key: string]: unknown;
}

interface PageSeed extends SeedData {
  slug: string;
  locale?: string;
  shortName?: string;
  metadata?: MetadataSeed;
  contentSections?: ContentSection[];
}

/** A shared section: `key` is what pages name in a `sections.shared-section` (`"sharedSection": "<key>"`). */
interface SharedSectionSeed {
  key: string;
  name: string;
  sections: ContentSection[];
  fr?: { sections: ContentSection[] };
}

interface GlobalSeed extends SeedData {
  locale?: string;
  metaTitleSuffix: string;
  metadata?: MetadataSeed;
}

interface LeadFormSubmissionSeed extends SeedData {
  email: string;
  inboxStatus?: 'seen' | 'contacted' | 'ignored';
  location?: string;
}

interface CategorySeed extends SeedData {
  name: string;
  slug: string;
  description?: string;
  locale?: string;
}

interface ArticleSeed extends SeedData {
  title: string;
  slug: string;
  excerpt?: string;
  content?: string;
  /** Category slug. */
  category?: string;
  /** File in data/uploads. */
  cover?: string;
  /** Author slugs (data/en.json `authors`), the byline's order. */
  authors?: string[];
  /** Tag slugs in the default locale (data/en.json `tags`). */
  tags?: string[];
  readingTime?: number;
  locale?: string;
  metadata?: MetadataSeed;
  /** Slugs of the articles an editor picked as related (at most 3). */
  related?: string[];
}

interface AuthorSeed extends SeedData {
  name: string;
  slug: string;
  role?: string;
  /** Markdown, stored as Tiptap JSON. */
  bio?: string;
  /** File in data/uploads. */
  avatar?: string;
  socialLinks?: Array<{ text: string; url: string; newTab?: boolean }>;
}

/** An author's other language: matched by slug (the same in every locale). */
interface AuthorTranslationSeed extends SeedData {
  slug: string;
  role?: string;
  bio?: string;
}

interface TagSeed extends SeedData {
  name: string;
  slug: string;
  description?: string;
}

/** A translation of an article or event: `source` is its slug in the default locale. */
interface TranslationSeed extends SeedData {
  source: string;
  slug: string;
  title: string;
  excerpt?: string;
}

interface EventSeed extends SeedData {
  title: string;
  slug: string;
  excerpt?: string;
  description?: string;
  registrationUrl?: string;
  /** Category slug. */
  category?: string;
  /** File in data/uploads. */
  cover?: string;
  startDate: string;
  endDate?: string;
  location?: string;
  eventStatus?: 'upcoming' | 'ongoing' | 'past' | 'cancelled';
  isFeatured?: boolean;
  organizer?: string;
  locale?: string;
  metadata?: MetadataSeed;
}

// ─── Bootstrap entry point ─────────────────────────────────────────────────────

export async function bootstrap() {
  // Markdown left from Strapi's richtext fields -> Tiptap JSON (once per value).
  try {
    await migrateRichText(strapi.db.connection, richTextColumns(strapi), (message) => console.log(`[rich-text] ${message}`));
  } catch (error) {
    console.error('[rich-text] Converting Markdown values failed:', error);
  }

  // `pnpm cms-types` (openapi generate) and the integration tests boot Strapi without seeding.
  if (['1', 'true'].includes(process.env.SKIP_SEED ?? '')) {
    console.log('[seed] Skipped (SKIP_SEED).');
  } else {
    try {
      console.log('[seed] Running seed...');
      await seed();
      console.log('[seed] Done.');
    } catch (error) {
      console.error('[seed] Failed:', error);
    }
  }

  // The old free-text `author` -> Author entries (after the seed, so its authors are reused by name).
  try {
    await hideLegacyAuthorField(strapi);
    await migrateArticleAuthors(strapi, (message) => console.log(`[authors] ${message}`));
  } catch (error) {
    console.error('[authors] Moving the old author field failed:', error);
  }
}

// ─── Seed orchestration ────────────────────────────────────────────────────────

async function seed() {
  await ensureLocales();
  await ensureContentPermissions();
  await seedGlobal();
  await seedCookieConsent();
  const shared = await seedSharedSections(sharedSections as SharedSectionSeed[]);
  await seedPages([...(en.pages as PageSeed[]), ...(FRENCH ? (fr.pages as PageSeed[]) : [])], shared);
  await seedCollection<LeadFormSubmissionSeed>('lead-form-submission', leadFormSubmissions as LeadFormSubmissionSeed[]);
  await seedCategories();
  await seedAuthors();
  await seedTags();
  await seedArticles();
  await seedEvents();
  if (FRENCH) {
    await seedTranslations('article', articlesFr as TranslationSeed[], FRENCH);
    await seedTranslations('event', eventsFr as TranslationSeed[], FRENCH);
  }
  await seedNavigations();
  await removeDefaultNavigation();
  await seedRedirects();
}

// ─── Redirects ────────────────────────────────────────────────────────────────

/* Examples of editor-managed redirects (README "Redirects"), added when no rule has their `from`, like the rest of the seed. */
const REDIRECTS = [
  { from: '/blog', to: '/articles', type: '301', enabled: true, note: 'Example: the old blog URL goes to the articles.' },
  { from: '/calendar', to: '/events', type: '301', enabled: true, note: 'Example: the old calendar URL goes to the events.' },
];

async function seedRedirects(): Promise<void> {
  for (const redirect of REDIRECTS) await createIfNotExists('redirect', { from: redirect.from }, redirect);
}

// ─── Locale ────────────────────────────────────────────────────────────────────

async function ensureLocale(code: string, name: string): Promise<void> {
  const existing = await strapi.db.query('plugin::i18n.locale').findOne({ where: { code } });
  if (!existing) {
    await strapi.db.query('plugin::i18n.locale').create({ data: { code, name } });
  }
}

/**
 * The locales of data/locales.json. On a fresh database (no Global yet) the
 * listed default becomes Strapi's default, and the `en` the i18n plugin
 * creates on first start goes when it is not listed. Afterwards the admin
 * decides (Settings > Internationalization): nothing is changed back.
 */
async function ensureLocales(): Promise<void> {
  for (const { code, name } of LOCALES.locales) await ensureLocale(code, name);
  const fresh = !(await strapi.db.query('api::global.global').findOne({}));
  if (!fresh) return;
  const locales = strapi.plugin('i18n').service('locales');
  if ((await locales.getDefaultLocale()) !== LOCALES.defaultLocale) await locales.setDefaultLocale({ code: LOCALES.defaultLocale });
  if (!LOCALE_CODES.includes('en')) {
    const english = (await locales.findByCode('en')) as DbEntity | null;
    if (english) await locales.delete({ id: english.id });
  }
}

// ─── Permissions ──────────────────────────────────────────────────────────────

/**
 * What the site reads, granted to every end-user
 * role: public, authenticated and the code-defined ones (member, reviewer...,
 * created by auth-extras before this runs). A signed-in visitor's requests
 * carry their token, so Strapi checks their role, never public's: without
 * these grants the same pages would answer 403 once they sign in.
 * Only adds: a permission removed in the admin comes back at the next boot.
 */
export async function ensureContentPermissions(): Promise<void> {
  const roles = (await strapi.query('plugin::users-permissions.role').findMany({})) as Array<DbEntity & { type: string }>;
  if (!roles.some((role) => role.type === 'public')) {
    console.warn('[seed] Public role not found, skipping permissions setup');
    return;
  }

  const content: Record<string, string[]> = {
    global:                  ['find'],
    // The cookie banner's texts and policy version (apps/client/src/lib/consent).
    'cookie-consent':        ['find'],
    page:                    ['find', 'findOne'],
    // Read through the pages that place them (sections.shared-section), published only.
    'shared-section':        ['find', 'findOne'],
    // `related`: GET /api/articles/:slug/related (routes/related.ts).
    article:                 ['find', 'findOne', 'related'],
    event:                   ['find', 'findOne'],
    category:                ['find', 'findOne'],
    // The tag and author pages (/tags/<slug>, /authors/<slug>) and the bylines.
    tag:                     ['find', 'findOne'],
    author:                  ['find', 'findOne'],
  };
  const actions = [
    ...Object.entries(content).flatMap(([controller, names]) =>
      names.map((name) => `api::${controller}.${controller}.${name}`),
    ),
    // The site's menus (strapi-plugin-navigation): GET /api/navigation/render/:slug.
    'plugin::navigation.client.render',
    'plugin::navigation.client.renderChild',
    // The site's languages (its language switch): GET /api/i18n/locales, read-only.
    'plugin::i18n.locales.listLocales',
  ];

  for (const role of roles) {
    for (const action of actions) {
      const exists = await strapi.query('plugin::users-permissions.permission').findOne({
        where: { action, role: role.id },
      });
      if (!exists) {
        await strapi.query('plugin::users-permissions.permission').create({
          data: { action, role: role.id },
        });
      }
    }
  }
}

// ─── File helpers ──────────────────────────────────────────────────────────────

function fileData(fileName: string): FileData {
  const filepath = `./data/uploads/${fileName}`;
  const size = fs.statSync(filepath).size;
  const ext = fileName.split('.').pop()!;
  return { filepath, originalFileName: fileName, size, mimetype: `image/${ext === 'svg' ? 'svg+xml' : ext}` };
}

/** Alt text of the seed's photographs (apps/strapi/data/uploads, CREDITS.md). */
const SEED_ALT_TEXT: Record<string, string> = {
  'team-workshop': 'A small team working together around a table',
  'team-review': 'Colleagues reviewing work together on a laptop',
  'whiteboard-planning': 'Team mapping ideas on a glass wall with sticky notes',
  'customer-portrait': 'Portrait of Elena Marsh, Head of Operations at Larkspur Studio',
  logo: 'Acme',
  'logo-dark': 'Acme',
};

async function uploadFiles(entry: SeedData, files: FileMap): Promise<void> {
  for (const [key, file] of Object.entries(files)) {
    const [name] = file.originalFileName.split('.');
    const results = await strapi
      .plugin('upload')
      .service('upload')
      .upload({ files: file, data: { fileInfo: { alternativeText: SEED_ALT_TEXT[name] ?? name, caption: name, name } } }) as UploadResult[];
    const [uploaded] = results;
    if (uploaded) set(entry, key, uploaded.id);
  }
}

// ─── Document helpers ──────────────────────────────────────────────────────────

/** The seed's rich text is written in Markdown (readable diffs): stored as Tiptap JSON. */
function seedRichText(uid: string, entry: SeedData): SeedData {
  return convertRichTextData((model) => strapi.getModel(model as Parameters<typeof strapi.getModel>[0]), uid, entry);
}

/** Creates a document only if none matching `where` exists in the DB. Returns documentId. */
async function createIfNotExists(
  model: string,
  where: Record<string, unknown>,
  data: SeedData,
  files?: FileMap
): Promise<string | null> {
  try {
    const uid = `api::${model}.${model}` as Parameters<typeof strapi.documents>[0];
    const existing = await strapi.db.query(uid).findOne({ where }) as DbEntity | null;
    if (existing) return existing.documentId;

    const entry: SeedData = { ...data };
    if (files) await uploadFiles(entry, files);

    // In Strapi v5, locale must be a top-level option, not inside data. The
    // first version of a localized document is the English demo content's:
    // BASE, whatever the data says.
    const { locale: _locale, ...entryData } = seedRichText(uid, entry);
    const localized = Boolean(strapi.plugin('i18n').service('content-types').isLocalizedContentType(strapi.contentType(uid)));
    // Seeded content is meant to be visible: publish it when the type has drafts.
    const draftAndPublish = Boolean(strapi.contentType(uid)?.options?.draftAndPublish);
    const created = await strapi.documents(uid).create({
      data: entryData as Parameters<ReturnType<typeof strapi.documents>['create']>[0]['data'],
      ...(localized ? { locale: BASE } : {}),
      ...(draftAndPublish ? { status: 'published' as const } : {}),
    });
    return created.documentId;
  } catch (e) {
    console.error(`[seed] createIfNotExists(${model}) failed:`, e);
    return null;
  }
}

/** Adds a locale version to an existing document only if that locale doesn't already exist. */
async function addLocaleIfNotExists(
  model: string,
  documentId: string,
  locale: string,
  data: SeedData,
  files?: FileMap
): Promise<void> {
  try {
    const uid = `api::${model}.${model}` as Parameters<typeof strapi.documents>[0];
    // In Strapi v5, strapi.db.query returns entities with documentId (camelCase)
    const existing = await strapi.db.query(uid).findOne({ where: { documentId, locale } }) as DbEntity | null;
    if (existing) return;

    const entry: SeedData = { ...data };
    if (files) await uploadFiles(entry, files);

    const { locale: _locale, ...entryData } = seedRichText(uid, entry);
    await strapi.documents(uid).update({
      documentId,
      locale,
      data: entryData as Parameters<ReturnType<typeof strapi.documents>['update']>[0]['data'],
    });
    // Like the default locale's version: published when the type has drafts.
    if (strapi.contentType(uid)?.options?.draftAndPublish) {
      const documents = strapi.documents(uid) as unknown as { publish(params: { documentId: string; locale: string }): Promise<unknown> };
      await documents.publish({ documentId, locale });
    }
  } catch (e) {
    console.error(`[seed] addLocaleIfNotExists(${model}, ${locale}) failed:`, e);
  }
}

// ─── Global ────────────────────────────────────────────────────────────────────

async function seedGlobal(): Promise<void> {
  const files: FileMap = {
    favicon:               fileData('favicon.png'),
    'metadata.shareImage': fileData('team-workshop.jpeg'),
    'navbar.logo':         fileData('logo.png'),
    'footer.logo':         fileData('logo.png'),
    // Drawn for dark backgrounds: the dark theme's header, the footer band.
    'navbar.logoDark':     fileData('logo-dark.png'),
    'footer.logoDark':     fileData('logo-dark.png'),
  };

  const enGlobal = en.global as GlobalSeed;
  const frGlobal = fr.global as GlobalSeed;

  const docId = await createIfNotExists('global', {}, enGlobal, { ...files });
  if (docId && FRENCH) await addLocaleIfNotExists('global', docId, FRENCH, frGlobal, { ...files });
}

// ─── Cookie consent ───────────────────────────────────────────────────────────

/**
 * The cookie banner's texts (data/cookie-consent.json), in English and French.
 * A database that predates the type gets them at its next boot, like Global:
 * only when there is no entry (or no version in a locale) yet.
 */
async function seedCookieConsent(): Promise<void> {
  const docId = await createIfNotExists('cookie-consent', {}, cookieConsent.en);
  if (docId && FRENCH) await addLocaleIfNotExists('cookie-consent', docId, FRENCH, cookieConsent.fr);
}

// ─── Pages ────────────────────────────────────────────────────────────────────

function getPageFiles(page: PageSeed): FileMap {
  const files: FileMap = {};
  if (page.slug === '') files['metadata.shareImage'] = fileData('team-workshop.jpeg');

  (page.contentSections ?? []).forEach((section, i) => {
    if (section.__component === 'sections.hero') {
      files[`contentSections.${i}.picture`] = fileData('team-workshop.jpeg');

    } else if (section.__component === 'sections.feature-rows-group') {
      const media = [fileData('team-review.jpeg'), fileData('whiteboard-planning.jpeg')];
      (section.features ?? []).forEach((_: unknown, fi: number) => {
        if (media[fi]) files[`contentSections.${i}.features.${fi}.media`] = media[fi];
      });

    } else if (section.__component === 'sections.feature-columns-group') {
      const media = [fileData('preview.svg'), fileData('devices.svg'), fileData('palette.svg')];
      (section.features ?? []).forEach((_: unknown, fi: number) => {
        if (media[fi]) files[`contentSections.${i}.features.${fi}.icon`] = media[fi];
      });

    } else if (section.__component === 'sections.testimonials-group') {
      (section.logos ?? []).forEach((_: unknown, li: number) => {
        files[`contentSections.${i}.logos.${li}.logo`] = fileData('logo.png');
      });
      (section.testimonials ?? []).forEach((_: unknown, ti: number) => {
        files[`contentSections.${i}.testimonials.${ti}.logo`]    = fileData('logo.png');
        files[`contentSections.${i}.testimonials.${ti}.picture`] = fileData('customer-portrait.jpeg');
      });
    }
  });

  return files;
}

async function seedPages(pages: PageSeed[], shared: Map<string, string>): Promise<void> {
  const enPages = pages.filter((p) => !p.locale || p.locale === 'en').map((p) => withSharedSections(p, shared));
  const frPages = pages.filter((p) => p.locale === 'fr').map((p) => withSharedSections(p, shared));
  const slugToDocId = new Map<string, string>();

  for (const page of enPages) {
    const docId = await createIfNotExists('page', { slug: page.slug }, page, getPageFiles(page));
    if (docId) slugToDocId.set(page.slug, docId);
  }

  for (const page of frPages) {
    const docId = slugToDocId.get(page.slug);
    if (docId && FRENCH) await addLocaleIfNotExists('page', docId, FRENCH, page, getPageFiles(page));
  }
}

// ─── Shared sections ──────────────────────────────────────────────────────────

/** Seeds the shared sections (en, then fr), published. Returns their document ids by seed key. */
async function seedSharedSections(entries: SharedSectionSeed[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const { key, name, sections, fr: french } of entries) {
    const documentId = await createIfNotExists('shared-section', { name }, { name, sections });
    if (!documentId) continue;
    ids.set(key, documentId);
    if (french && FRENCH) await addLocaleIfNotExists('shared-section', documentId, FRENCH, { name, sections: french.sections });
  }
  return ids;
}

/**
 * The page with its `sections.shared-section` entries' seed keys swapped for
 * document ids (Strapi links each locale of the page to the same locale of
 * the shared section). An unknown key drops the section.
 */
function withSharedSections(page: PageSeed, shared: Map<string, string>): PageSeed {
  if (!page.contentSections) return page;
  const contentSections = page.contentSections.flatMap((section) => {
    if (section.__component !== 'sections.shared-section') return [section];
    const documentId = shared.get(String(section.sharedSection));
    return documentId ? [{ ...section, sharedSection: documentId }] : [];
  });
  return { ...page, contentSections };
}

// ─── Generic collection seeder ─────────────────────────────────────────────────

async function seedCollection<T extends SeedData>(model: string, entries: T[]): Promise<void> {
  for (const entry of entries) {
    const where =
      typeof entry.slug === 'string'  ? { slug: entry.slug } :
      typeof entry.email === 'string' ? { email: entry.email } :
      null;
    if (!where) continue;
    await createIfNotExists(model, where, entry);
  }
}

// ─── Categories ───────────────────────────────────────────────────────────────

const CATEGORIES: Array<CategorySeed & { fr: { name: string; description: string } }> = [
  { name: 'Technology', slug: 'technology', description: 'Product, engineering and design at Acme', locale: 'en',
    fr: { name: 'Technologie', description: 'Produit, ingénierie et design chez Acme' } },
  { name: 'Business',   slug: 'business',   description: 'How teams plan, run and grow their work',  locale: 'en',
    fr: { name: 'Entreprise', description: 'Comment les équipes planifient, mènent et font grandir leur travail' } },
  { name: 'Community',  slug: 'community',  description: 'Meetups, talks and stories from our community', locale: 'en',
    fr: { name: 'Communauté', description: 'Rencontres, interventions et récits de notre communauté' } },
];

async function seedCategories(): Promise<void> {
  for (const { fr: frCategory, ...cat } of CATEGORIES) {
    const docId = await createIfNotExists('category', { slug: cat.slug }, cat);
    // The slug (a uid field) is per locale in Strapi 5: the French version keeps the English one.
    if (docId && FRENCH) await addLocaleIfNotExists('category', docId, FRENCH, { ...frCategory, slug: cat.slug });
  }
}

// ─── Authors and tags ─────────────────────────────────────────────────────────

/*
 * Authors and tags (data/en.json, data/fr.json `authors` and `tags`). An
 * author's name, slug, avatar and links are the same in every language
 * (copied to the French version so saving it does not blank them); the role
 * and bio are translated. A tag is translated whole, slug included (French
 * tags are matched by `source`, the English slug).
 */
async function seedAuthors(): Promise<void> {
  const translations = new Map((fr.authors as AuthorTranslationSeed[]).map((author) => [author.slug, author]));
  for (const { avatar, ...author } of en.authors as AuthorSeed[]) {
    const docId = await createIfNotExists('author', { slug: author.slug }, author, avatar ? { avatar: fileData(avatar) } : undefined);
    const translation = translations.get(author.slug);
    if (!docId || !translation || !FRENCH) continue;
    const original = (await strapi.documents('api::author.author').findOne({ documentId: docId, locale: BASE, populate: ['avatar', 'socialLinks'] })) as
      | (DbEntity & { avatar?: { id: number } | null; socialLinks?: Array<Record<string, unknown>> })
      | null;
    await addLocaleIfNotExists('author', docId, FRENCH, {
      name: author.name,
      slug: author.slug,
      avatar: original?.avatar?.id ?? null,
      socialLinks: (original?.socialLinks ?? []).map(({ id: _id, ...link }) => link),
      ...translation,
    });
  }
}

async function seedTags(): Promise<void> {
  const translations = new Map((fr.tags as Array<TagSeed & { source: string }>).map(({ source, ...tag }) => [source, tag]));
  for (const tag of en.tags as TagSeed[]) {
    const docId = await createIfNotExists('tag', { slug: tag.slug, locale: BASE }, tag);
    const translation = translations.get(tag.slug);
    if (docId && translation && FRENCH) await addLocaleIfNotExists('tag', docId, FRENCH, translation);
  }
}

/** documentIds of the default locale's entries of `uid` by slug, in the order given. */
async function documentIdsBySlug(uid: 'api::author.author' | 'api::tag.tag', slugs: string[] | undefined): Promise<string[]> {
  if (!slugs?.length) return [];
  const found = (await strapi.db.query(uid).findMany({ where: { slug: { $in: slugs }, locale: BASE }, select: ['slug', 'documentId'] })) as Array<DbEntity & { slug: string }>;
  const bySlug = new Map(found.map((entry) => [entry.slug, entry.documentId]));
  return slugs.map((slug) => bySlug.get(slug)).filter((id): id is string => Boolean(id));
}

// ─── Articles ─────────────────────────────────────────────────────────────────

/*
 * Articles and events (data/articles.json, data/events.json): realistic
 * content to test the site with, in Markdown (converted to Tiptap JSON as it
 * is seeded, seedRichText). `category`
 * is a category slug, `cover` a file in data/uploads.
 */
async function categoryId(slug?: string): Promise<string | undefined> {
  if (!slug) return undefined;
  const category = (await strapi.db.query('api::category.category').findOne({ where: { slug } })) as DbEntity | null;
  return category?.documentId;
}

async function seedWithCover(model: 'article' | 'event', { category, cover, ...entry }: ArticleSeed | EventSeed): Promise<void> {
  const { related, authors, tags, ...fields } = entry as ArticleSeed;
  const data: SeedData = { ...fields, category: await categoryId(category) };
  if (authors?.length) data.authors = await documentIdsBySlug('api::author.author', authors);
  if (tags?.length) data.tags = await documentIdsBySlug('api::tag.tag', tags);
  // The editor's picks, by slug, set when the article is created: an existing
  // database keeps its own (or gets the automatic suggestions). Picks must be
  // older articles (later in data/articles.json) to exist by then.
  if (related?.length) data.relatedArticles = await articleIds(related);
  data.metadata ??= { metaTitle: entry.title, metaDescription: entry.excerpt, twitterCardType: 'summary_large_image' };
  await createIfNotExists(model, { slug: entry.slug }, data, cover ? { coverImage: fileData(cover) } : undefined);
}

/** English articles' documentIds by slug, in the order given. */
async function articleIds(slugs: string[]): Promise<string[]> {
  const found = (await strapi.db.query('api::article.article').findMany({
    where: { slug: { $in: slugs }, locale: BASE },
    select: ['slug', 'documentId'],
  })) as Array<DbEntity & { slug: string }>;
  const bySlug = new Map(found.map((article) => [article.slug, article.documentId]));
  return slugs.map((slug) => bySlug.get(slug)).filter((id): id is string => Boolean(id));
}

async function seedArticles(): Promise<void> {
  // Oldest first: publishing sets publishedAt to now, and the list shows the newest first.
  for (const article of [...(articles as ArticleSeed[])].reverse()) await seedWithCover('article', article);
}

// ─── Events ───────────────────────────────────────────────────────────────────

async function seedEvents(): Promise<void> {
  for (const event of events as EventSeed[]) await seedWithCover('event', event);
}

/*
 * Translations (data/articles.fr.json, data/events.fr.json): the localized
 * fields, by the default-locale slug (`source`). A uid field is per locale in
 * Strapi 5, so a translation has its own slug (the client finds it through
 * `localizations`). The fields that are not localized (dates, cover, author)
 * are shared by every locale: Strapi copies a version's values to the others
 * when it is saved, so they are copied from the default locale here rather
 * than left empty.
 */
async function seedTranslations(model: 'article' | 'event', translations: TranslationSeed[], locale: string): Promise<void> {
  const uid = `api::${model}.${model}` as Parameters<typeof strapi.documents>[0];
  const contentType = strapi.contentType(uid);
  const i18nTypes = strapi.plugin('i18n').service('content-types');
  for (const { source, ...translation } of translations) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const populate = model === 'article' ? ['coverImage', 'category', 'authors', 'tags'] : ['coverImage', 'category'];
    const original = (await strapi.documents(uid).findFirst({ filters: { slug: source }, locale: BASE, populate } as any)) as
      | (DbEntity & {
          coverImage?: { id: number } | null;
          category?: { documentId: string } | null;
          authors?: Array<{ documentId: string }>;
          tags?: Array<{ documentId: string }>;
        })
      | null;
    if (!original) continue;
    const shared = i18nTypes.copyNonLocalizedAttributes(contentType, original) as SeedData;
    await addLocaleIfNotExists(model, original.documentId, locale, {
      ...shared,
      coverImage: original.coverImage?.id ?? null,
      // The category's version in the same locale (seeded before), and the authors' and tags'.
      category: original.category?.documentId,
      ...(model === 'article' && {
        authors: (original.authors ?? []).map((author) => author.documentId),
        tags: (original.tags ?? []).map((tag) => tag.documentId),
      }),
      ...translation,
      metadata: { metaTitle: translation.title, metaDescription: translation.excerpt, twitterCardType: 'summary_large_image' },
    });
  }
}

// ─── Navigation ───────────────────────────────────────────────────────────────

/*
 * One navigation per locale: the plugin renders `?locale=` from the version
 * with that locale (same documentId, own items). Item paths are not prefixed:
 * the client adds the language prefix (/fr/about) when it renders them.
 */
async function ensureNavigation(name: string, slug: string, locale: string, documentId?: string): Promise<NavMaster & { documentId: string }> {
  const existing = await strapi.db
    .query('plugin::navigation.navigation')
    .findOne({ where: { slug, locale } }) as (NavMaster & { documentId: string }) | null;
  if (existing) return existing;
  return strapi.db
    .query('plugin::navigation.navigation')
    .create({ data: { name, slug, visible: true, locale, ...(documentId ? { documentId } : {}) } }) as Promise<NavMaster & { documentId: string }>;
}

async function ensureNavItem(
  master: NavMaster,
  where: Record<string, unknown>,
  data: NavItemData
): Promise<NavMaster> {
  const existing = await strapi.db
    .query('plugin::navigation.navigation-item')
    .findOne({ where: { ...where, master: master.id } }) as NavMaster | null;
  if (existing) return existing;
  return strapi.db.query('plugin::navigation.navigation-item').create({
    data: { ...data, menuAttached: data.menuAttached ?? true, collapsed: false, master },
  }) as Promise<NavMaster>;
}

/*
 * strapi-plugin-navigation creates an empty "Navigation" (slug `navigation`)
 * when a database has none. The site uses main-nav and footer-nav only, so
 * the default goes once ours exist, unless an editor has put items in it.
 */
async function removeDefaultNavigation(): Promise<void> {
  const defaults = (await strapi.db
    .query('plugin::navigation.navigation')
    .findMany({ where: { slug: 'navigation' } })) as NavMaster[];
  for (const navigation of defaults) {
    const items = await strapi.db.query('plugin::navigation.navigation-item').count({ where: { master: navigation.id } });
    if (items === 0) await strapi.db.query('plugin::navigation.navigation').delete({ where: { id: navigation.id } });
  }
}

type NavLabels = Record<
  'mainNav' | 'footerNav' | 'home' | 'articles' | 'events' | 'product' | 'pricing' | 'signUp' | 'resources' | 'company' | 'about' | 'contact',
  string
>;

const NAV_LABELS: Record<string, NavLabels> = {
  en: {
    mainNav: 'Main Navigation', footerNav: 'Footer Navigation', home: 'Home', articles: 'Articles', events: 'Events',
    product: 'Product', pricing: 'Pricing', signUp: 'Sign up', resources: 'Resources', company: 'Company', about: 'About', contact: 'Contact',
  },
  fr: {
    mainNav: 'Navigation principale', footerNav: 'Navigation du pied de page', home: 'Accueil', articles: 'Articles', events: 'Événements',
    product: 'Produit', pricing: 'Tarifs', signUp: 'Créer un compte', resources: 'Ressources', company: 'Entreprise', about: 'À propos', contact: 'Contact',
  },
};

async function seedNavigations(): Promise<void> {
  let mainDocumentId: string | undefined;
  let footerDocumentId: string | undefined;
  // The English labels in BASE, the French ones in FRENCH (the menus of other locales fall back to the default's).
  const menus = [{ locale: BASE, t: NAV_LABELS.en! }, ...(FRENCH ? [{ locale: FRENCH, t: NAV_LABELS.fr! }] : [])];
  for (const { locale, t } of menus) {
    // Main navigation ─────────────────────────────────────────────────────────
    const mainNav = await ensureNavigation(t.mainNav, 'main-nav', locale, mainDocumentId);
    mainDocumentId ??= mainNav.documentId;

    await ensureNavItem(mainNav, { uiRouterKey: 'home' },     { title: t.home,     type: 'INTERNAL', path: '/',         uiRouterKey: 'home',     order: 1 });
    await ensureNavItem(mainNav, { uiRouterKey: 'articles' }, { title: t.articles, type: 'INTERNAL', path: '/articles', uiRouterKey: 'articles', order: 2 });
    await ensureNavItem(mainNav, { uiRouterKey: 'events' },   { title: t.events,   type: 'INTERNAL', path: '/events',   uiRouterKey: 'events',   order: 3 });

    // Footer navigation ───────────────────────────────────────────────────────
    // Column headers (WRAPPER) need an empty path, not none: the plugin prefixes
    // each child's path with its parent's, and a missing one renders "/null/...".
    const footerNav = await ensureNavigation(t.footerNav, 'footer-nav', locale, footerDocumentId);
    footerDocumentId ??= footerNav.documentId;

    const productCol = await ensureNavItem(footerNav, { uiRouterKey: 'product' }, { title: t.product, type: 'WRAPPER', path: '', uiRouterKey: 'product', menuAttached: false, order: 1 });
    await ensureNavItem(footerNav, { uiRouterKey: 'footer-pricing' }, { title: t.pricing, type: 'INTERNAL', path: '/pricing',      uiRouterKey: 'footer-pricing', order: 1, parent: productCol });
    await ensureNavItem(footerNav, { uiRouterKey: 'footer-sign-up' }, { title: t.signUp,  type: 'INTERNAL', path: '/auth/sign-up', uiRouterKey: 'footer-sign-up', order: 2, parent: productCol });

    const contentCol = await ensureNavItem(footerNav, { uiRouterKey: 'content' }, { title: t.resources, type: 'WRAPPER', path: '', uiRouterKey: 'content', menuAttached: false, order: 2 });
    await ensureNavItem(footerNav, { uiRouterKey: 'footer-articles' }, { title: t.articles, type: 'INTERNAL', path: '/articles', uiRouterKey: 'footer-articles', order: 1, parent: contentCol });
    await ensureNavItem(footerNav, { uiRouterKey: 'footer-events' },   { title: t.events,   type: 'INTERNAL', path: '/events',   uiRouterKey: 'footer-events',   order: 2, parent: contentCol });

    const companyCol = await ensureNavItem(footerNav, { uiRouterKey: 'company' }, { title: t.company, type: 'WRAPPER', path: '', uiRouterKey: 'company', menuAttached: false, order: 3 });
    await ensureNavItem(footerNav, { uiRouterKey: 'footer-about' },   { title: t.about,   type: 'INTERNAL', path: '/about',   uiRouterKey: 'footer-about',   order: 1, parent: companyCol });
    await ensureNavItem(footerNav, { uiRouterKey: 'footer-contact' }, { title: t.contact, type: 'INTERNAL', path: '/contact', uiRouterKey: 'footer-contact', order: 2, parent: companyCol });
  }
}
