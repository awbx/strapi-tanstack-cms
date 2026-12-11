/**
 * GET requests of the submissions screens with a small shared cache: a
 * screen shows what it has at once and refreshes it in the background
 * (stale-while-revalidate), a request whose screen moved on (other page,
 * filters, submission) is aborted, and a change (status, delete, note)
 * invalidates the cached lists so every screen refetches. The admin's own
 * react-query is not a dependency of the app, hence this.
 */
import * as React from 'react';

import { useFetchClient } from '@strapi/strapi/admin';

interface Entry {
  data?: unknown;
  error?: unknown;
  /** When the data was fetched (0: stale). */
  at: number;
}

const cache = new Map<string, Entry>();
const listeners = new Set<(url: string) => void>();
const MAX_ENTRIES = 100;

function remember(url: string, entry: Entry) {
  cache.delete(url);
  cache.set(url, entry);
  // The oldest go first.
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
}

/** Marks the cached answers of URLs starting with `prefix` stale; screens showing them refetch. */
export function invalidate(prefix: string) {
  for (const [url, entry] of cache) if (url.startsWith(prefix)) entry.at = 0;
  for (const listener of listeners) listener(prefix);
}

/** Drops a cached answer (a deleted submission). */
export function forget(url: string) {
  cache.delete(url);
}

/** Puts an answer in the cache (a PUT returned the new state). */
export function prime(url: string, data: unknown) {
  remember(url, { data, at: Date.now() });
  for (const listener of listeners) listener(url);
}

const isAbort = (error: unknown, signal: AbortSignal) => signal.aborted || (error as { name?: string })?.name === 'AbortError';

export interface RequestState<T> {
  data: T | undefined;
  error: unknown;
  /** A request is on its way (the data shown may be the previous URL's). */
  loading: boolean;
  refetch: () => void;
}

/**
 * The answer of GET `url` (null: nothing to fetch). `keep`: show the
 * previous URL's answer while the new one loads (tables, so the rows do not
 * blink). `fresh`: how long a cached answer is used without a refetch.
 */
export function useRequest<T>(url: string | null, { keep = false, fresh = 15_000 }: { keep?: boolean; fresh?: number } = {}): RequestState<T> {
  const { get } = useFetchClient();
  const [version, setVersion] = React.useState(0);
  const cached = url ? cache.get(url) : undefined;
  const [state, setState] = React.useState<{ url: string | null; data?: T; error?: unknown; loading: boolean }>(() => ({ url, data: cached?.data as T | undefined, error: cached?.error, loading: !cached || cached.at === 0 }));

  React.useEffect(() => {
    if (!url) return undefined;
    const onChange = (prefix: string) => url.startsWith(prefix) && setVersion((n) => n + 1);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, [url]);

  React.useEffect(() => {
    if (!url) {
      setState({ url, loading: false });
      return undefined;
    }
    const entry = cache.get(url);
    const stale = !entry || entry.at === 0 || Date.now() - entry.at >= fresh;
    if (entry && entry.data !== undefined) setState({ url, data: entry.data as T, loading: stale });
    else setState((current) => ({ url, data: keep ? current.data : undefined, loading: true }));
    if (entry && entry.data !== undefined && !stale) return undefined;

    const controller = new AbortController();
    get<T>(url, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        remember(url, { data, at: Date.now() });
        setState({ url, data, loading: false });
      })
      .catch((error: unknown) => {
        if (isAbort(error, controller.signal)) return;
        setState((current) => ({ url, data: current.url === url ? current.data : undefined, error, loading: false }));
      });
    return () => controller.abort();
    // `version` refetches after an invalidation.
  }, [get, url, version, keep, fresh]);

  const refetch = React.useCallback(() => {
    if (url) cache.get(url) && (cache.get(url)!.at = 0);
    setVersion((n) => n + 1);
  }, [url]);

  const current = state.url === url || keep;
  return { data: current ? state.data : undefined, error: state.url === url ? state.error : undefined, loading: state.loading || state.url !== url, refetch };
}

/** The value after it stopped changing for `delay` ms (search as you type). */
export function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
