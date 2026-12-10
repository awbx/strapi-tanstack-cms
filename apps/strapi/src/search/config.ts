/**
 * Site search: the configuration of the official Meilisearch plugin
 * (`strapi-plugin-meilisearch`, `config/plugins.ts`) when `SEARCH_FEATURES`
 * is on. Pages, articles and events go to one index (`MEILISEARCH_INDEX`,
 * default `content`), one document per published locale, shaped by
 * `buildSearchDocument`; the connection and index settings are in
 * settings.ts.
 */
import { SEARCH_CONTENT_TYPES, type SearchContentType } from '@cms/shared/search';

import { SEARCH_POPULATE, buildSearchDocument } from './document';
import { defaultLocale } from './locale';
import { SEARCH_INDEX_SETTINGS, searchSettings } from './settings';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Env = any;

/** The plugin's configuration: credentials, and per type its index, query, filter, transform and settings. */
export function searchPluginConfig(env: Env) {
  const { host, apiKey, index } = searchSettings(env);
  const types = Object.fromEntries(
    SEARCH_CONTENT_TYPES.map((type: SearchContentType) => [
      type,
      {
        indexName: index,
        // Every locale, published versions only.
        entriesQuery: { locale: '*', status: 'published', populate: SEARCH_POPULATE[type] },
        // Entries the builder refuses are left out before the transform: a
        // null there would abort the plugin's whole batch.
        filterEntry: async ({ entry }: { entry: Record<string, unknown> }) =>
          buildSearchDocument(type, entry, await defaultLocale()) !== null,
        transformEntry: async ({ entry }: { entry: Record<string, unknown> }) =>
          buildSearchDocument(type, entry, await defaultLocale()),
        settings: SEARCH_INDEX_SETTINGS,
      },
    ]),
  );
  return { host, ...(apiKey && { apiKey }), ...types };
}
