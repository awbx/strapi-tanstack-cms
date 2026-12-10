#!/usr/bin/env node
/**
 * `pnpm search:reindex`: rebuilds the site search index from Strapi's
 * database. Deletes the Meilisearch index (stale documents and settings go
 * with it), then indexes every published page, article and event in every
 * locale, and waits until Meilisearch has applied it.
 *
 * Loads Strapi (no HTTP server, no seed) with the same env as the app:
 * locally apps/strapi/.env; in a container `node scripts/search-reindex.mjs`
 * runs the compiled app (dist/) with the container's env.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const appDir = path.resolve(import.meta.dirname, '..');
const distDir = path.join(appDir, 'dist');

// Never seed from here, and no boot-time index check racing the reindex.
process.env.SKIP_SEED = 'true';
process.env.SEARCH_SKIP_BOOT_CHECK = 'true';

const { compileStrapi, createStrapi } = require('@strapi/strapi');
// Production images ship the compiled app; elsewhere compile it as `strapi develop` does.
const context =
  process.env.NODE_ENV === 'production' && existsSync(path.join(distDir, 'src', 'search', 'sync.js'))
    ? { appDir, distDir }
    : await compileStrapi({ appDir });

const strapi = await createStrapi(context).load();
let code = 0;
try {
  const { reindexSearch, searchEnabled } = require(path.join(context.distDir, 'src', 'search', 'sync.js'));
  if (!searchEnabled(strapi)) {
    strapi.log.error('[search] Site search is off (FEATURES.search, CMS_FEATURES_SEARCH): nothing to index.');
    code = 1;
  } else {
    const { index, documents } = await reindexSearch(strapi);
    strapi.log.info(`[search] Reindexed "${index}": ${documents} documents.`);
  }
} catch (error) {
  strapi.log.error(`[search] Reindex failed: ${error instanceof Error ? error.message : error}`);
  code = 1;
}
await strapi.destroy();
process.exit(code);
