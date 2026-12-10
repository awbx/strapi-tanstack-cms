/**
 * Site search around the Meilisearch plugin: what the plugin leaves to its
 * admin page, done in code.
 *
 * - At boot, pages, articles and events are registered with the plugin, so
 *   publish, unpublish and delete are synced (its Document Service
 *   middleware) without anyone clicking "index" in the admin.
 * - When the index is empty or missing (a fresh Meilisearch, a lost volume),
 *   everything published is indexed once; checked at boot and every
 *   `SEARCH_CHECK_INTERVAL_MS` after.
 * - `reindexSearch` rebuilds the index from scratch (`pnpm search:reindex`).
 *
 * Meilisearch being down never stops Strapi: the boot logs a warning, edits
 * are saved (the plugin logs its sync errors), and the next check or a
 * reindex catches up.
 */
import { SEARCH_CONTENT_TYPES } from '@cms/shared/search';

import { searchSettings, type SearchSettings } from './settings';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export const SEARCH_CHECK_INTERVAL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 5000;

const uidOf = (type: string) => `api::${type}.${type}`;

/** Whether the plugin is loaded (`FEATURES.search` on). */
export const searchEnabled = (strapi: Strapi) => Boolean(strapi.plugin('meilisearch'));

/** The plugin's settings (credentials, index), read from env as config/plugins.ts does. */
export function currentSearchSettings(): SearchSettings {
  return searchSettings((key: string, fallback?: string) => process.env[key] ?? fallback);
}

export class MeilisearchError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** A call to Meilisearch's REST API with the admin key. */
export async function meilisearchRequest<T = unknown>(
  settings: SearchSettings,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${settings.host}${path}`, {
      method,
      headers: {
        ...(settings.apiKey && { authorization: `Bearer ${settings.apiKey}` }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new MeilisearchError(`Meilisearch at ${settings.host} is unreachable (${(error as Error).message})`);
  }
  const text = await res.text();
  if (!res.ok) throw new MeilisearchError(`Meilisearch ${method} ${path}: ${res.status} ${text.slice(0, 200)}`, res.status);
  return (text ? JSON.parse(text) : null) as T;
}

/** Documents in the index; 0 when it does not exist yet. */
export async function indexedDocumentCount(settings: SearchSettings): Promise<number> {
  try {
    const stats = await meilisearchRequest<{ numberOfDocuments: number }>(settings, 'GET', `/indexes/${encodeURIComponent(settings.index)}/stats`);
    return stats.numberOfDocuments;
  } catch (error) {
    if (error instanceof MeilisearchError && error.status === 404) return 0;
    throw error;
  }
}

/** Waits for Meilisearch tasks to finish; throws when one failed. */
export async function waitForTasks(settings: SearchSettings, taskUids: number[], timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  for (const uid of taskUids) {
    for (;;) {
      const task = await meilisearchRequest<{ status: string; error?: { message?: string } }>(settings, 'GET', `/tasks/${uid}`);
      if (task.status === 'succeeded') break;
      if (task.status === 'failed' || task.status === 'canceled') {
        throw new MeilisearchError(`Meilisearch task ${uid} ${task.status}: ${task.error?.message ?? ''}`);
      }
      if (Date.now() > deadline) throw new MeilisearchError(`Meilisearch task ${uid} still ${task.status} after ${timeoutMs} ms`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

/** Registers the three types with the plugin: synced on publish, unpublish and delete. */
export async function registerSearchTypes(strapi: Strapi) {
  const plugin = strapi.plugin('meilisearch');
  for (const type of SEARCH_CONTENT_TYPES) {
    await plugin.service('store').addIndexedContentType({ contentType: uidOf(type) });
    await plugin.service('lifecycle').subscribeContentType({ contentType: uidOf(type) });
  }
}

/**
 * Rebuilds the index: deletes it (stale documents and settings go with it),
 * then has the plugin index every published page, article and event in every
 * locale, with the index settings. Resolves once Meilisearch has applied it
 * when `wait` (the default).
 */
export async function reindexSearch(strapi: Strapi, { wait = true }: { wait?: boolean } = {}) {
  const settings = currentSearchSettings();
  const service = strapi.plugin('meilisearch').service('meilisearch');
  const tasks: number[] = [];
  const path = `/indexes/${encodeURIComponent(settings.index)}`;
  let exists = true;
  try {
    await meilisearchRequest(settings, 'GET', path);
  } catch (error) {
    if (!(error instanceof MeilisearchError && error.status === 404)) throw error;
    exists = false;
  }
  if (exists) {
    const deleted = await meilisearchRequest<{ taskUid: number }>(settings, 'DELETE', path);
    // Tasks on one index run in order; waiting here only makes the logs readable.
    if (wait) await waitForTasks(settings, [deleted.taskUid]);
  }
  for (const type of SEARCH_CONTENT_TYPES) {
    const uids: number[] = await service.addContentTypeInMeiliSearch({ contentType: uidOf(type) });
    tasks.push(...(uids ?? []).flat().filter((uid) => typeof uid === 'number'));
  }
  await registerSearchTypes(strapi);
  if (wait) await waitForTasks(settings, tasks);
  return { index: settings.index, documents: wait ? await indexedDocumentCount(settings) : undefined };
}

/** Whether anything is published that the index should hold. */
async function hasPublishedContent(strapi: Strapi) {
  for (const type of SEARCH_CONTENT_TYPES) {
    const count = await strapi.documents(uidOf(type)).count({ status: 'published', locale: '*' });
    if (count > 0) return true;
  }
  return false;
}

/** Indexes everything once when the index is empty but content is published. */
export async function ensureSearchIndex(strapi: Strapi) {
  const settings = currentSearchSettings();
  if ((await indexedDocumentCount(settings)) > 0) return false;
  if (!(await hasPublishedContent(strapi))) return false;
  strapi.log.info(`[search] The Meilisearch index "${settings.index}" is empty: indexing everything published.`);
  const { documents } = await reindexSearch(strapi);
  strapi.log.info(`[search] Indexed ${documents} documents in "${settings.index}".`);
  return true;
}

let timer: ReturnType<typeof setInterval> | null = null;

async function check(strapi: Strapi, when: string) {
  try {
    await ensureSearchIndex(strapi);
  } catch (error) {
    strapi.log.warn(
      `[search] ${(error as Error).message}. ${when}: content changes are not indexed while Meilisearch is down; ` +
        'the index is checked again every 10 minutes, or run `pnpm search:reindex` once it is back.',
    );
  }
}

/** At boot (src/index.ts): registers the types, then checks the index without delaying the boot. */
export async function bootstrapSearch(strapi: Strapi) {
  if (!searchEnabled(strapi)) return;
  await registerSearchTypes(strapi);
  // Not in tests: they index on their own schedule.
  if (process.env.SEARCH_SKIP_BOOT_CHECK === 'true') return;
  void check(strapi, 'At boot');
  timer = setInterval(() => void check(strapi, 'Index check'), SEARCH_CHECK_INTERVAL_MS);
  timer.unref?.();
}

export function destroySearch() {
  if (timer) clearInterval(timer);
  timer = null;
}
