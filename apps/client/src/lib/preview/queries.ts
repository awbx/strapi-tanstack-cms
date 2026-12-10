/**
 * Preview mode in the app: its state (root `beforeLoad`, `usePreview`) and
 * the detail routes' queries while in it. Preview data has its own query
 * keys, so it never answers a public query.
 */
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import type { PreviewKind, PreviewState } from './preview'

const request = () => import('./request.server')

/* The cookie is httpOnly: only the server can tell whether this browser is in preview mode. */
const getPreviewState = createServerFn({ method: 'GET' }).handler(async () => (await request()).currentPreview())

const fetchPreviewDocument = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      kind: z.enum(['page', 'article', 'event']),
      slug: z.string().max(512),
      locale: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).optional(),
    }),
  )
  .handler(async ({ data }) => (await request()).previewDocument(data.kind, data.slug, data.locale))

export const previewQueries = {
  /** Read once per document load (SSR, then hydrated); entering or leaving preview reloads the page. */
  state: () =>
    queryOptions({
      queryKey: ['preview', 'state'] as const,
      queryFn: () => getPreviewState(),
      staleTime: Infinity,
    }),
}

/** Preview mode of the current page, null outside it. */
export function usePreview(): PreviewState | null {
  return useSuspenseQuery(previewQueries.state()).data
}

interface DetailOptions {
  queryKey: readonly unknown[]
  queryFn: (...args: never[]) => unknown
}

/**
 * `options` (a detail route's public query, in `locale`: the page's
 * language) as preview mode loads it: same data type, its key under
 * ['preview', status, locale], fetched by the server with the preview token.
 */
export function inPreview<O extends DetailOptions>(
  options: O,
  kind: PreviewKind,
  slug: string,
  locale: string | undefined,
  preview: PreviewState | null,
): O {
  if (!preview) return options
  return {
    ...options,
    queryKey: ['preview', preview.status, locale ?? null, ...options.queryKey] as unknown as O['queryKey'],
    queryFn: (async () => JSON.parse(await fetchPreviewDocument({ data: { kind, slug, locale } }))) as unknown as O['queryFn'],
  }
}
