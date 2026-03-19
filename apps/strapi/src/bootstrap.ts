import fs from 'fs';
import { set } from 'lodash';

import en from '../data/en.json';
import fr from '../data/fr.json';
import { leadFormSubmissions } from '../data/lead-form-submissions.json';

// ─── Types ─────────────────────────────────────────────────────────────────────

type FileData = { filepath: string; originalFileName: string; size: number; mimetype: string };
type FileMap = Record<string, FileData>;

// ─── Bootstrap entry point ─────────────────────────────────────────────────────

export async function bootstrap() {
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
  await ensurePublicPermissions();
  await seedGlobal();
  await seedPages([...en.pages as any[], ...fr.pages as any[]]);
  await seedCollection('lead-form-submission', leadFormSubmissions as any[]);
  await seedCategories();
  await seedArticles();
  await seedEvents();
  await seedNavigations();
}

// ─── Locale ────────────────────────────────────────────────────────────────────

async function ensureLocale(code: string, name: string) {
  const existing = await strapi.db.query('plugin::i18n.locale').findOne({ where: { code } });
  if (!existing) {
    await strapi.db.query('plugin::i18n.locale').create({ data: { code, name } });
  }
}

// ─── Permissions ──────────────────────────────────────────────────────────────

async function ensurePublicPermissions() {
  const publicRole = await strapi.query('plugin::users-permissions.role').findOne({
    where: { type: 'public' },
  });

  const permissions: Record<string, string[]> = {
    global:                ['find'],
    page:                  ['find', 'findOne'],
    'lead-form-submission':['create'],
    article:               ['find', 'findOne'],
    event:                 ['find', 'findOne'],
    category:              ['find', 'findOne'],
  };

  for (const [controller, actions] of Object.entries(permissions)) {
    for (const action of actions) {
      const actionKey = `api::${controller}.${controller}.${action}`;
      const exists = await strapi.query('plugin::users-permissions.permission').findOne({
        where: { action: actionKey, role: publicRole.id },
      });
      if (!exists) {
        await strapi.query('plugin::users-permissions.permission').create({
          data: { action: actionKey, role: publicRole.id },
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

async function uploadFiles(entry: Record<string, unknown>, files: FileMap) {
  for (const [key, file] of Object.entries(files)) {
    const [name] = file.originalFileName.split('.');
    const [uploaded] = await strapi
      .plugin('upload')
      .service('upload')
      .upload({ files: file, data: { fileInfo: { alternativeText: name, caption: name, name } } });
    set(entry, key, uploaded.id);
  }
}

// ─── Document helpers ──────────────────────────────────────────────────────────

/** Creates a document only if none matching `where` exists in the DB. Returns documentId. */
async function createIfNotExists(
  model: string,
  where: Record<string, unknown>,
  data: Record<string, unknown>,
  files?: FileMap
): Promise<string | null> {
  try {
    const existing = await strapi.db.query(`api::${model}.${model}`).findOne({ where });
    if (existing) return (existing as any).document_id ?? (existing as any).documentId ?? null;

    const entry = { ...data };
    if (files) await uploadFiles(entry, files);
    const created = await strapi.documents(`api::${model}.${model}` as any).create({ data: entry as any });
    return (created as any)?.documentId ?? null;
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
  data: Record<string, unknown>,
  files?: FileMap
): Promise<void> {
  try {
    const existing = await strapi.db
      .query(`api::${model}.${model}`)
      .findOne({ where: { document_id: documentId, locale } });
    if (existing) return;

    const entry = { ...data };
    if (files) await uploadFiles(entry, files);
    await strapi
      .documents(`api::${model}.${model}` as any)
      .update({ documentId, locale, data: entry as any });
  } catch (e) {
    console.error(`[seed] addLocaleIfNotExists(${model}, ${locale}) failed:`, e);
  }
}

// ─── Global ────────────────────────────────────────────────────────────────────

async function seedGlobal() {
  const files: FileMap = {
    favicon:                fileData('favicon.png'),
    'metadata.shareImage':  fileData('undraw-content-team.png'),
    'navbar.logo':          fileData('logo.png'),
    'footer.logo':          fileData('logo.png'),
  };

  const [enGlobal, frGlobal] = [en.global, fr.global] as any[];
  const docId = await createIfNotExists('global', {}, enGlobal, { ...files });
  if (docId) await addLocaleIfNotExists('global', docId, 'fr', frGlobal, { ...files });
}

// ─── Pages ────────────────────────────────────────────────────────────────────

function getPageFiles(page: any): FileMap {
  const files: FileMap = {};
  if (page.slug === '') files['metadata.shareImage'] = fileData('undraw-content-team.png');

  (page.contentSections ?? []).forEach((section: any, i: number) => {
    if (section.__component === 'sections.hero') {
      files[`contentSections.${i}.picture`] = fileData('undraw-content-team.svg');

    } else if (section.__component === 'sections.feature-rows-group') {
      const media = [fileData('undraw-design-page.svg'), fileData('undraw-create-page.svg')];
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
        files[`contentSections.${i}.testimonials.${ti}.picture`] = fileData('user.png');
      });
    }
  });

  return files;
}

async function seedPages(pages: any[]) {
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

async function seedCollection(model: string, entries: any[]) {
  for (const entry of entries) {
    const where = entry.slug != null ? { slug: entry.slug }
                : entry.email != null ? { email: entry.email }
                : null;
    if (!where) continue;
    await createIfNotExists(model, where, entry);
  }
}

// ─── Categories ───────────────────────────────────────────────────────────────

const CATEGORIES = [
  { name: 'Technology', slug: 'technology', description: 'Tech articles and events',  locale: 'en' },
  { name: 'Business',   slug: 'business',   description: 'Business news and events',   locale: 'en' },
  { name: 'Community',  slug: 'community',  description: 'Community news and events',  locale: 'en' },
];

async function seedCategories() {
  for (const cat of CATEGORIES) {
    await createIfNotExists('category', { slug: cat.slug }, cat);
  }
}

// ─── Articles ─────────────────────────────────────────────────────────────────

const ARTICLES = [
  {
    title: 'Getting Started with Strapi',
    slug: 'getting-started-with-strapi',
    excerpt: 'Learn how to build your first Strapi application from scratch.',
    author: 'Editorial Team',
    readingTime: 5,
    locale: 'en',
    metadata: { metaTitle: 'Getting Started with Strapi', metaDescription: 'Learn how to build your first Strapi application.', twitterCardType: 'summary' },
  },
  {
    title: 'Building with TanStack Start',
    slug: 'building-with-tanstack-start',
    excerpt: 'A deep dive into server-side rendering with TanStack Start and React 19.',
    author: 'Editorial Team',
    readingTime: 8,
    locale: 'en',
    metadata: { metaTitle: 'Building with TanStack Start', metaDescription: 'Server-side rendering with TanStack Start.', twitterCardType: 'summary' },
  },
];

async function seedArticles() {
  for (const article of ARTICLES) {
    await createIfNotExists('article', { slug: article.slug }, article);
  }
}

// ─── Events ───────────────────────────────────────────────────────────────────

const EVENTS = [
  {
    title: 'Annual Tech Conference 2026',
    slug: 'annual-tech-conference-2026',
    excerpt: 'Join us for our annual technology conference covering the latest trends.',
    startDate: '2026-06-15T09:00:00.000Z',
    endDate: '2026-06-17T18:00:00.000Z',
    location: 'San Francisco, CA',
    eventStatus: 'upcoming',
    isFeatured: true,
    organizer: 'Editorial Team',
    locale: 'en',
    metadata: { metaTitle: 'Annual Tech Conference 2026', metaDescription: 'Our annual technology conference.', twitterCardType: 'summary' },
  },
  {
    title: 'Community Meetup – March 2026',
    slug: 'community-meetup-march-2026',
    excerpt: 'Monthly community meetup for developers and designers.',
    startDate: '2026-03-28T18:00:00.000Z',
    endDate: '2026-03-28T21:00:00.000Z',
    location: 'Online',
    eventStatus: 'upcoming',
    isFeatured: false,
    organizer: 'Community Team',
    locale: 'en',
    metadata: { metaTitle: 'Community Meetup – March 2026', metaDescription: 'Monthly community meetup.', twitterCardType: 'summary' },
  },
];

async function seedEvents() {
  for (const event of EVENTS) {
    await createIfNotExists('event', { slug: event.slug }, event);
  }
}

// ─── Navigation ───────────────────────────────────────────────────────────────

async function ensureNavigation(name: string, slug: string) {
  const existing = await strapi.db
    .query('plugin::navigation.navigation')
    .findOne({ where: { slug } });
  if (existing) return existing as { id: number };
  return strapi.db
    .query('plugin::navigation.navigation')
    .create({ data: { name, slug, visible: true } }) as Promise<{ id: number }>;
}

async function ensureNavItem(
  master: { id: number },
  where: Record<string, unknown>,
  data: {
    title: string;
    type: 'INTERNAL' | 'EXTERNAL' | 'WRAPPER';
    path?: string;
    uiRouterKey: string;
    menuAttached?: boolean;
    order: number;
    parent?: { id: number } | null;
  }
) {
  const existing = await strapi.db
    .query('plugin::navigation.navigation-item')
    .findOne({ where: { ...where, master: master.id } });
  if (existing) return existing as { id: number };
  return strapi.db.query('plugin::navigation.navigation-item').create({
    data: { ...data, menuAttached: data.menuAttached ?? true, collapsed: false, master },
  }) as Promise<{ id: number }>;
}

async function seedNavigations() {
  // Main navigation ───────────────────────────────────────────────────────────
  const mainNav = await ensureNavigation('Main Navigation', 'main-nav');

  await ensureNavItem(mainNav, { uiRouterKey: 'home' },     { title: 'Home',     type: 'INTERNAL', path: '/',         uiRouterKey: 'home',     order: 1 });
  await ensureNavItem(mainNav, { uiRouterKey: 'articles' }, { title: 'Articles', type: 'INTERNAL', path: '/articles', uiRouterKey: 'articles', order: 2 });
  await ensureNavItem(mainNav, { uiRouterKey: 'events' },   { title: 'Events',   type: 'INTERNAL', path: '/events',   uiRouterKey: 'events',   order: 3 });

  // Footer navigation ─────────────────────────────────────────────────────────
  const footerNav = await ensureNavigation('Footer Navigation', 'footer-nav');

  const contentCol = await ensureNavItem(footerNav, { uiRouterKey: 'content' }, { title: 'Content', type: 'WRAPPER', uiRouterKey: 'content', menuAttached: false, order: 1 });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-articles' }, { title: 'Articles', type: 'INTERNAL', path: '/articles', uiRouterKey: 'footer-articles', order: 1, parent: contentCol });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-events' },   { title: 'Events',   type: 'INTERNAL', path: '/events',   uiRouterKey: 'footer-events',   order: 2, parent: contentCol });

  const companyCol = await ensureNavItem(footerNav, { uiRouterKey: 'company' }, { title: 'Company', type: 'WRAPPER', uiRouterKey: 'company', menuAttached: false, order: 2 });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-about' },   { title: 'About',   type: 'INTERNAL', path: '/about',   uiRouterKey: 'footer-about',   order: 1, parent: companyCol });
  await ensureNavItem(footerNav, { uiRouterKey: 'footer-contact' }, { title: 'Contact', type: 'INTERNAL', path: '/contact', uiRouterKey: 'footer-contact', order: 2, parent: companyCol });
}
