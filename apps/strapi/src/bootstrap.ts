import fs from 'fs';
import { set } from 'lodash';

import en from '../data/en.json';
import fr from '../data/fr.json';
import { leadFormSubmissions } from '../data/lead-form-submissions.json';

const data = {
  globals: [en.global, fr.global],
  pages: [...en.pages, ...fr.pages],
  leadFormSubmissions,
};

/**
 * This function will be called when the app is boostrapped.
 */
export async function bootstrap() {
  const shouldImportSeedData = true;
  if (shouldImportSeedData) {
    try {
      console.log('Setting up the template...');
      await importSeedData();
      console.log('Ready to go');
    } catch (error) {
      console.log('Could not import seed data');
      console.error(error);
    }
  }
}

async function isFirstRun() {
  const pluginStore = strapi.store({
    environment: strapi.config.environment,
    type: 'type',
    name: 'setup',
  });
  const initHasRun = await pluginStore.get({ key: 'initHasRun' });
  await pluginStore.set({ key: 'initHasRun', value: true });
  return !initHasRun;
}

async function setPublicPermissions(newPermissions) {
  // Find the ID of the public role
  const publicRole = await strapi.query('plugin::users-permissions.role').findOne({
    where: {
      type: 'public',
    },
  });

  // Create the new permissions and link them to the public role
  const allPermissionsToCreate = [];
  Object.keys(newPermissions).map((controller) => {
    const actions = newPermissions[controller];
    const permissionsToCreate = actions.map((action) => {
      return strapi.query('plugin::users-permissions.permission').create({
        data: {
          action: `api::${controller}.${controller}.${action}`,
          role: publicRole.id,
        },
      });
    });
    allPermissionsToCreate.push(...permissionsToCreate);
  });
  await Promise.all(allPermissionsToCreate);
}

function getFileSizeInBytes(filePath) {
  const stats = fs.statSync(filePath);
  const fileSizeInBytes = stats['size'];
  return fileSizeInBytes;
}

function getFileData(fileName) {
  const filePath = `./data/uploads/${fileName}`;

  // Parse the file metadata
  const size = getFileSizeInBytes(filePath);
  const ext = fileName.split('.').pop();
  const mimeType = `image/${ext === 'svg' ? 'svg+xml' : ext}`;

  return {
    filepath: filePath,
    originalFileName: fileName,
    size,
    mimetype: mimeType,
  };
}

async function uploadFiles(
  entry: Record<string, unknown>,
  files: Record<string, { originalFileName: string; size: number; mimetype: string; filepath: string }>
) {
  for (const [key, file] of Object.entries(files)) {
    const [fileName] = file.originalFileName.split('.');
    const uploadedFile = await strapi
      .plugin('upload')
      .service('upload')
      .upload({
        files: file,
        data: {
          fileInfo: {
            alternativeText: fileName,
            caption: fileName,
            name: fileName,
          },
        },
      });
    set(entry, key, uploadedFile[0].id);
  }
}

// Create an entry, attach files if any, and return the documentId
async function createEntry(
  model: string,
  entry: Record<string, unknown>,
  files?: Record<string, { originalFileName: string; size: number; mimetype: string; filepath: string }>
): Promise<string | null> {
  try {
    if (files) {
      await uploadFiles(entry, files);
    }
    const created = await strapi.documents(`api::${model}.${model}` as any).create({
      data: entry as any,
    });
    return (created as any)?.documentId ?? null;
  } catch (e) {
    console.log(e);
    return null;
  }
}

// Add a localization to an existing document using update (avoids ai-localizations conflict)
async function createLocalization(
  model: string,
  documentId: string,
  locale: string,
  entry: Record<string, unknown>,
  files?: Record<string, { originalFileName: string; size: number; mimetype: string; filepath: string }>
): Promise<void> {
  try {
    const data = { ...entry };
    if (files) {
      await uploadFiles(data, files);
    }
    await strapi.documents(`api::${model}.${model}` as any).update({
      documentId,
      locale,
      data: data as any,
    });
  } catch (e) {
    console.log(e);
  }
}

function getPageFiles(page: any) {
  const files: Record<string, any> = {};

  if (page.slug === '') {
    files['metadata.shareImage'] = getFileData('undraw-content-team.png');
  }

  page.contentSections.forEach((section: any, index: number) => {
    if (section.__component === 'sections.hero') {
      files[`contentSections.${index}.picture`] = getFileData('undraw-content-team.svg');
    } else if (section.__component === 'sections.feature-rows-group') {
      const featureMedia = [
        getFileData('undraw-design-page.svg'),
        getFileData('undraw-create-page.svg'),
      ];
      section.features.forEach((_: unknown, featureIndex: number) => {
        if (featureMedia[featureIndex]) {
          files[`contentSections.${index}.features.${featureIndex}.media`] = featureMedia[featureIndex];
        }
      });
    } else if (section.__component === 'sections.feature-columns-group') {
      const featureMedia = [
        getFileData('preview.svg'),
        getFileData('devices.svg'),
        getFileData('palette.svg'),
      ];
      section.features.forEach((_: unknown, featureIndex: number) => {
        if (featureMedia[featureIndex]) {
          files[`contentSections.${index}.features.${featureIndex}.icon`] = featureMedia[featureIndex];
        }
      });
    } else if (section.__component === 'sections.testimonials-group') {
      section.logos.forEach((_: unknown, logoIndex: number) => {
        files[`contentSections.${index}.logos.${logoIndex}.logo`] = getFileData('logo.png');
      });
      section.testimonials.forEach((_: unknown, testimonialIndex: number) => {
        files[`contentSections.${index}.testimonials.${testimonialIndex}.logo`] = getFileData('logo.png');
        files[`contentSections.${index}.testimonials.${testimonialIndex}.picture`] = getFileData('user.png');
      });
    }
  });

  return files;
}

async function importPages(pages: any[]) {
  const enPages = pages.filter((p) => !p.locale || p.locale === 'en');
  const frPages = pages.filter((p) => p.locale === 'fr');

  // Map slug → documentId so FR pages can be added as localizations
  const slugToDocId = new Map<string, string>();

  for (const page of enPages) {
    const docId = await createEntry('page', page, getPageFiles(page));
    if (docId) slugToDocId.set(page.slug, docId);
  }

  for (const page of frPages) {
    const docId = slugToDocId.get(page.slug);
    if (docId) {
      await createLocalization('page', docId, 'fr', page, getPageFiles(page));
    } else {
      // Fallback: create standalone if no matching EN page found
      await createEntry('page', page, getPageFiles(page));
    }
  }
}

async function importGlobal() {
  const files = {
    favicon: getFileData('favicon.png'),
    'metadata.shareImage': getFileData('undraw-content-team.png'),
    'navbar.logo': getFileData('logo.png'),
    'footer.logo': getFileData('logo.png'),
  };

  const [enGlobal, frGlobal] = data.globals as any[];

  // Create EN global first, then add FR as localization to avoid ai-localizations conflict
  const docId = await createEntry('global', enGlobal, { ...files });
  if (docId && frGlobal) {
    await createLocalization('global', docId, 'fr', frGlobal, { ...files });
  }
}

async function importLeadFormSubmissionData() {
  for (const submission of data.leadFormSubmissions) {
    await createEntry('lead-form-submission', submission as Record<string, unknown>);
  }
}

async function importCategories() {
  const categories = [
    { name: 'Technology', slug: 'technology', description: 'Tech articles and events', locale: 'en' },
    { name: 'Business', slug: 'business', description: 'Business news and events', locale: 'en' },
    { name: 'Community', slug: 'community', description: 'Community news and events', locale: 'en' },
  ];
  for (const category of categories) {
    await createEntry('category', category);
  }
}

async function importArticles() {
  const articles = [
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
  for (const article of articles) {
    await createEntry('article', article);
  }
}

async function importEvents() {
  const events = [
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
  for (const event of events) {
    await createEntry('event', event);
  }
}

async function createNavigation(name: string, slug: string) {
  return strapi.db.query('plugin::navigation.navigation').create({
    data: { name, slug, visible: true },
  });
}

async function createNavItem(
  master: { id: number },
  item: {
    title: string;
    type: 'INTERNAL' | 'EXTERNAL' | 'WRAPPER';
    path?: string;
    externalPath?: string;
    uiRouterKey: string;
    menuAttached?: boolean;
    order: number;
    parent?: { id: number } | null;
  }
) {
  return strapi.db.query('plugin::navigation.navigation-item').create({
    data: {
      ...item,
      menuAttached: item.menuAttached ?? true,
      collapsed: false,
      master,
    },
  });
}

async function importNavigation() {
  const existing = await strapi.db.query('plugin::navigation.navigation').count({});
  if (existing > 0) return;

  // ── Main navigation ──────────────────────────────────────────────
  const mainNav = await createNavigation('Main Navigation', 'main-nav');

  await createNavItem(mainNav, { title: 'Home',     type: 'INTERNAL', path: '/',         uiRouterKey: 'home',     order: 1 });
  await createNavItem(mainNav, { title: 'Articles', type: 'INTERNAL', path: '/articles', uiRouterKey: 'articles', order: 2 });
  await createNavItem(mainNav, { title: 'Events',   type: 'INTERNAL', path: '/events',   uiRouterKey: 'events',   order: 3 });

  // ── Footer navigation (top-level = columns via WRAPPER) ──────────
  const footerNav = await createNavigation('Footer Navigation', 'footer-nav');

  const contentCol = await createNavItem(footerNav, {
    title: 'Content', type: 'WRAPPER', uiRouterKey: 'content', menuAttached: false, order: 1,
  });
  await createNavItem(footerNav, { title: 'Articles', type: 'INTERNAL', path: '/articles', uiRouterKey: 'footer-articles', order: 1, parent: contentCol });
  await createNavItem(footerNav, { title: 'Events',   type: 'INTERNAL', path: '/events',   uiRouterKey: 'footer-events',   order: 2, parent: contentCol });

  const companyCol = await createNavItem(footerNav, {
    title: 'Company', type: 'WRAPPER', uiRouterKey: 'company', menuAttached: false, order: 2,
  });
  await createNavItem(footerNav, { title: 'About',   type: 'INTERNAL', path: '/about',   uiRouterKey: 'footer-about',   order: 1, parent: companyCol });
  await createNavItem(footerNav, { title: 'Contact', type: 'INTERNAL', path: '/contact', uiRouterKey: 'footer-contact', order: 2, parent: companyCol });
}

async function importSeedData() {
  // Allow read of application content types
  await setPublicPermissions({
    global: ['find'],
    page: ['find', 'findOne'],
    'lead-form-submission': ['create'],
    article: ['find', 'findOne'],
    event: ['find', 'findOne'],
    category: ['find', 'findOne'],
  });

  await strapi.query('plugin::i18n.locale').create({
    data: {
      name: 'French (fr)',
      code: 'fr',
    },
  });

  // Create all entries
  await importGlobal();
  await importPages(data.pages);
  await importLeadFormSubmissionData();
  await importCategories();
  await importArticles();
  await importEvents();
  await importNavigation();
}
