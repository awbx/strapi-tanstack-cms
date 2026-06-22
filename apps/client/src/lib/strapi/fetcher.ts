/**
 * Strapi API client for server-side data fetching
 * Works with TanStack Start server functions
 */

import qs from "qs";

// On the server (SSR) prefer STRAPI_INTERNAL_URL so requests reach Strapi over
// the internal Docker network; the browser-facing VITE_STRAPI_URL stays public.
const STRAPI_URL =
  (typeof process !== "undefined" && process.env?.STRAPI_INTERNAL_URL) ||
  import.meta.env.VITE_STRAPI_URL ||
  "http://localhost:1337";

/**
 * Options for Strapi API queries
 */
export interface StrapiQueryOptions {
  /** Population configuration (deep fetching of relations) */
  populate?: Record<string, unknown>;
  /** Filters for querying data */
  filters?: Record<string, unknown>;
  /** Locale for i18n */
  locale?: string;
  /** Pagination options */
  pagination?: {
    page?: number;
    pageSize?: number;
  };
  /** Sort options */
  sort?: string | string[];
  /** Publication state (live, preview) */
  publicationState?: "live" | "preview";
}

/**
 * Generic Strapi API client
 * Fetches data from Strapi REST API with type safety
 *
 * @example
 * ```ts
 * const result = await strapiClient<StrapiResponse<StrapiPage>>('pages', {
 *   filters: { slug: 'home' },
 *   populate: pagePopulate,
 * })
 * ```
 */
export async function strapiClient<T>(
  endpoint: string,
  options?: StrapiQueryOptions
): Promise<T | null> {
  const params = {
    populate: options?.populate ?? {},
    filters: options?.filters ?? {},
    locale: options?.locale ?? "en",
    publicationState: options?.publicationState ?? "live",
    pagination: options?.pagination ?? { page: 1, pageSize: 100 },
    ...(options?.sort && { sort: options.sort }),
  };

  const queryString = qs.stringify(params, {
    encodeValuesOnly: true,
  });

  const url = `${STRAPI_URL}/api/${endpoint}?${queryString}`;

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
      // Enable caching for production
      ...(process.env.NODE_ENV === "production" && {
        next: { revalidate: 60 }, // Cache for 60 seconds
      }),
    });

    if (!response.ok) {
      console.error(
        `Strapi fetch failed: ${response.status} ${response.statusText}`
      );
      console.error(`URL: ${url}`);
      return null;
    }

    const data = await response.json();
    return data as T;
  } catch (error) {
    console.error("Strapi fetch error:", error);
    console.error(`URL: ${url}`);
    return null;
  }
}

/**
 * Unwrap Strapi response to get the first data item
 * Useful for single-type or filtered queries that should return one result
 */
export function unwrapStrapiResponse<T>(response: any): T | null {
  if (!response?.data) return null;

  // Handle collection responses (array)
  if (Array.isArray(response.data)) {
    if (response.data.length === 0) return null;
    const firstItem = response.data[0];
    return firstItem?.attributes
      ? ({ id: firstItem.id, ...firstItem.attributes } as T)
      : null;
  }

  // Handle single-type responses (object)
  if (response.data.attributes) {
    return { id: response.data.id, ...response.data.attributes } as T;
  }

  return null;
}
