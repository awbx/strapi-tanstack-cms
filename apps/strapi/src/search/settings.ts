/**
 * Site search settings: the Meilisearch connection from env, and the index's
 * settings.
 *
 * Env: `MEILISEARCH_HOST`, `MEILISEARCH_ADMIN_KEY` (a key that can write
 * documents and settings; never the master key in production),
 * `MEILISEARCH_INDEX` (default `content`). In production a missing host or
 * key fails the boot, like the auth secrets; elsewhere the local Meilisearch
 * of docker-compose.yml is assumed.
 */
import { DEFAULT_SEARCH_INDEX } from '@cms/shared/search';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Env = any;

/** The local Meilisearch of docker-compose.yml (`MEILISEARCH_PORT`, 7700). */
export const DEV_MEILISEARCH_HOST = 'http://127.0.0.1:7700';

const EN_STOP_WORDS = [
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from', 'has', 'have', 'he', 'her', 'his', 'i',
  'if', 'in', 'into', 'is', 'it', 'its', 'of', 'on', 'or', 'our', 'she', 'so', 'than', 'that', 'the', 'their',
  'them', 'then', 'there', 'these', 'they', 'this', 'those', 'to', 'was', 'we', 'were', 'which', 'who', 'will',
  'with', 'you', 'your',
];
const FR_STOP_WORDS = [
  'au', 'aux', 'avec', 'ce', 'ces', 'cet', 'cette', 'dans', 'de', 'des', 'du', 'elle', 'en', 'est', 'et', 'eux',
  'il', 'ils', 'je', 'la', 'le', 'les', 'leur', 'leurs', 'lui', 'ma', 'mais', 'me', 'mes', 'mon', 'ne', 'nos',
  'notre', 'nous', 'ou', 'par', 'pas', 'pour', 'qu', 'que', 'qui', 'sa', 'se', 'ses', 'son', 'sur', 'ta',
  'te', 'tes', 'ton', 'tu', 'un', 'une', 'vos', 'votre', 'vous',
];

/**
 * The index's settings, applied by the plugin when it indexes a type (the
 * three types share them). A match in the title ranks above one in the
 * excerpt, above one in the body; newer first among equals. Typo tolerance
 * on; English and French stop words.
 */
export const SEARCH_INDEX_SETTINGS = {
  searchableAttributes: ['title', 'excerpt', 'body'],
  filterableAttributes: ['type', 'locale', 'category'],
  sortableAttributes: ['publishedAt'],
  rankingRules: ['words', 'typo', 'proximity', 'attribute', 'sort', 'exactness', 'publishedAt:desc'],
  typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 } },
  stopWords: [...EN_STOP_WORDS, ...FR_STOP_WORDS],
  faceting: { maxValuesPerFacet: 50 },
  pagination: { maxTotalHits: 1000 },
};

export interface SearchSettings {
  host: string;
  apiKey: string | undefined;
  index: string;
}

/** Host, key and index from env; throws in production when the host or key is missing. */
export function searchSettings(env: Env): SearchSettings {
  const host = String(env('MEILISEARCH_HOST', '') ?? '').trim().replace(/\/+$/, '');
  const apiKey = String(env('MEILISEARCH_ADMIN_KEY', '') ?? '').trim() || undefined;
  const index = String(env('MEILISEARCH_INDEX', '') ?? '').trim() || DEFAULT_SEARCH_INDEX;
  if (process.env.NODE_ENV === 'production') {
    const missing = [!host && 'MEILISEARCH_HOST', !apiKey && 'MEILISEARCH_ADMIN_KEY'].filter(Boolean);
    if (missing.length) {
      throw new Error(
        `Site search is on (FEATURES.search) but ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not set. ` +
          'Set them (README, "Search"), or turn search off with CMS_FEATURES_SEARCH=0.',
      );
    }
  }
  return { host: host || DEV_MEILISEARCH_HOST, apiKey, index };
}
