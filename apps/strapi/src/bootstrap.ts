import fs from 'fs';
import { set } from 'lodash';

import en from '../data/en.json';
import fr from '../data/fr.json';
import { leadFormSubmissions } from '../data/lead-form-submissions.json';
import articles from '../data/articles.json';
import events from '../data/events.json';
import { convertRichTextData, migrateRichText, richTextColumns } from './utils/rich-text';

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

interface GlobalSeed extends SeedData {
  locale?: string;
  metaTitleSuffix: string;
  metadata?: MetadataSeed;
}

interface LeadFormSubmissionSeed extends SeedData {
  email: string;
  status?: 'seen' | 'contacted' | 'ignored';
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
  author?: string;
  readingTime?: number;
  locale?: string;
  metadata?: MetadataSeed;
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
    return;
  }
  try {
    console.log('[seed] Running seed...');
    await seed();
    console.log('[seed] Done.');
  } catch (error) {
    console.error('[seed] Failed:', error);
  }
}

// ─── Seed orchestration ────────────────────────────────────────────────────────

async function seed() {
  await ensureLocale('fr', 'French (fr)');
  await ensureContentPermissions();
  await seedGlobal();
  await seedPages([...(en.pages as PageSeed[]), ...(fr.pages as PageSeed[])]);
  await seedCollection<LeadFormSubmissionSeed>('lead-form-submission', leadFormSubmissions as LeadFormSubmissionSeed[]);
  await seedCategories();
  await seedArticles();
  await seedEvents();
  await seedNavigations();
  await removeDefaultNavigation();
}

// ─── Locale ────────────────────────────────────────────────────────────────────

async function ensureLocale(code: string, name: string): Promise<void> {
  const existing = await strapi.db.query('plugin::i18n.locale').findOne({ where: { code } });
  if (!existing) {
    await strapi.db.query('plugin::i18n.locale').create({ data: { code, name } });
  }
}

// ─── Permissions ──────────────────────────────────────────────────────────────

/**
 * What the site reads (and the lead form it posts), granted to every end-user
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
    page:                    ['find', 'findOne'],
    'lead-form-submission':  ['create'],
    article:                 ['find', 'findOne'],
    event:                   ['find', 'findOne'],
    category:                ['find', 'findOne'],
  };
  const actions = [
    ...Object.entries(content).flatMap(([controller, names]) =>
      names.map((name) => `api::${controller}.${controller}.${name}`),
    ),
    // The site's menus (strapi-plugin-navigation): GET /api/navigation/render/:slug.
    'plugin::navigation.client.render',
    'plugin::navigation.client.renderChild',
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

    // In Strapi v5, locale must be a top-level option, not inside data
    const { locale, ...entryData } = seedRichText(uid, entry);
    // Seeded content is meant to be visible: publish it when the type has drafts.
    const draftAndPublish = Boolean(strapi.contentType(uid)?.options?.draftAndPublish);
    const created = await strapi.documents(uid).create({
      data: entryData as Parameters<ReturnType<typeof strapi.documents>['create']>[0]['data'],
      ...(typeof locale === 'string' ? { locale } : {}),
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
  };

  const enGlobal = en.global as GlobalSeed;
  const frGlobal = fr.global as GlobalSeed;

  const docId = await createIfNotExists('global', {}, enGlobal, { ...files });
  if (docId) await addLocaleIfNotExists('global', docId, 'fr', frGlobal, { ...files });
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

async function seedPages(pages: PageSeed[]): Promise<void> {
  const enPages = pages.filter((p) => !p.locale || p.locale === 'en');
  const frPages = pages.filter((p) => p.locale === 'fr');
  const slugToDocId = new Map<string, string>();

  for (const page of enPages) {
    const docId = await createIfNotExists('page', { slug: page.slug }, page, getPageFiles(page));
    if (docId) slugToDocId.set(page.slug, docId);
  }

  for (const page of frPages) {
    const docId = slugToDocId.get(page.slug);
    if (docId) await addLocaleIfNotExists('page', docId, 'fr', page, getPageFiles(page));
  }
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

const CATEGORIES: CategorySeed[] = [
  { name: 'Technology', slug: 'technology', description: 'Product, engineering and design at Acme', locale: 'en' },
  { name: 'Business',   slug: 'business',   description: 'How teams plan, run and grow their work',  locale: 'en' },
  { name: 'Community',  slug: 'community',  description: 'Meetups, talks and stories from our community', locale: 'en' },
];

async function seedCategories(): Promise<void> {
  for (const cat of CATEGORIES) {
    await createIfNotExists('category', { slug: cat.slug }, cat);
  }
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
  const data: SeedData = { ...entry, locale: 'en', category: await categoryId(category) };
  data.metadata ??= { metaTitle: entry.title, metaDescription: entry.excerpt, twitterCardType: 'summary_large_image' };
  await createIfNotExists(model, { slug: entry.slug }, data, cover ? { coverImage: fileData(cover) } : undefined);
}

async function seedArticles(): Promise<void> {
  // Oldest first: publishing sets publishedAt to now, and the list shows the newest first.
  for (const article of [...(articles as ArticleSeed[])].reverse()) await seedWithCover('article', article);
}

// ─── Events ───────────────────────────────────────────────────────────────────

async function seedEvents(): Promise<void> {
  for (const event of events as EventSeed[]) await seedWithCover('event', event);
}

// ─── Navigation ───────────────────────────────────────────────────────────────

async function ensureNavigation(name: string, slug: string): Promise<NavMaster> {
  const existing = await strapi.db
    .query('plugin::navigation.navigation')
    .findOne({ where: { slug, locale: 'en' } }) as NavMaster | null;
  if (existing) return existing;
  return strapi.db
    .query('plugin::navigation.navigation')
    .create({ data: { name, slug, visible: true, locale: 'en' } }) as Promise<NavMaster>;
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

async function seedNavigations(): Promise<void> {
  // Main navigation ───────────────────────────────────────────────────────────
  const mainNav = await ensureNavigation('Main Navigation', 'main-nav');

  await ensureNavItem(mainNav, { uiRouterKey: 'home' },     { title: 'Home',     type: 'INTERNAL', path: '/',         uiRouterKey: 'home',     order: 1 });
  await ensureNavItem(mainNav, { uiRouterKey: 'articles' }, { title: 'Articles', type: 'INTERNAL', path: '/articles', uiRouterKey: 'articles', order: 2 });
  await ensureNavItem(mainNav, { uiRouterKey: 'events' },   { title: 'Events',   type: 'INTERNAL', path: '/events',   uiRouterKey: 'events',   order: 3 });

  // Footer navigation ─────────────────────────────────────────────────────────
  // Column headers (WRAPPER) need an empty path, not none: the plugin prefixes
  // each child's path with its parent's, and a missing one renders "/null/...".
  const footerNav = await ensureNavigation('Footer Navigation', 'footer-nav');

  const productCol = await ensureNavItem(footerNav, { uiRouterKey: 'product' }, { title: 'Product', type: 'WRAPPER', path: '', uiRouterKey: 'product', menuAttached: false, order: 1 });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-pricing' }, { title: 'Pricing', type: 'INTERNAL', path: '/pricing',      uiRouterKey: 'footer-pricing', order: 1, parent: productCol });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-sign-up' }, { title: 'Sign up', type: 'INTERNAL', path: '/auth/sign-up', uiRouterKey: 'footer-sign-up', order: 2, parent: productCol });

  const contentCol = await ensureNavItem(footerNav, { uiRouterKey: 'content' }, { title: 'Resources', type: 'WRAPPER', path: '', uiRouterKey: 'content', menuAttached: false, order: 2 });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-articles' }, { title: 'Articles', type: 'INTERNAL', path: '/articles', uiRouterKey: 'footer-articles', order: 1, parent: contentCol });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-events' },   { title: 'Events',   type: 'INTERNAL', path: '/events',   uiRouterKey: 'footer-events',   order: 2, parent: contentCol });

  const companyCol = await ensureNavItem(footerNav, { uiRouterKey: 'company' }, { title: 'Company', type: 'WRAPPER', path: '', uiRouterKey: 'company', menuAttached: false, order: 3 });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-about' },   { title: 'About',   type: 'INTERNAL', path: '/about',   uiRouterKey: 'footer-about',   order: 1, parent: companyCol });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-contact' }, { title: 'Contact', type: 'INTERNAL', path: '/contact', uiRouterKey: 'footer-contact', order: 2, parent: companyCol });
}
